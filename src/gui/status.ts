/**
 * The bar's reactive model. Everything is read from data the host has already synced (`ServerRef.data`), the
 * routed composer, this plugin's own server part, and the Antigravity plugin's state. The only requests it makes, all
 * local to the OpenCode server or the app (none reaches a provider, none is a model request):
 * - `vcs.sync` and `mcp.server.sync` once per workspace when the host has not read them yet;
 * - `vcs.status`, a local Git read, for the working tree: after session activity, on a branch change, when the user
 *   opens the branch detail, and on the user's chosen timer (none by default);
 * - this plugin's `snapshot` when its server part announces a change;
 * - the Antigravity plugin's `getState` while an Antigravity model is routed, on the user's chosen interval;
 * - OpenCode's usage endpoint only when the user asks, or on opening its detail when the user chose that.
 * Values that every window needs (working tree, Antigravity state) are fetched by one window and shared, see
 * `core/shared.ts`. Every timer, listener and subscription is acquired through the ledger so it is released on dispose.
 */
import { createEffect, createMemo, createSignal, onCleanup, type Accessor } from "solid-js"
import { createKeyed, type Context, type MountedSession, type ServerRef } from "@opencode/plugin/gui"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import type { AllowanceWindow, Snapshot, Throttle } from "../core/allowance"
import type { Diagnostics } from "../core/ledger"
import { ACP_SECONDS, GIT_SECONDS, type Prefs } from "../core/prefs"
import { lastObserved } from "../core/provenance"
import { contextUsage, observedModel, running, treeTotals, type SessionLike, type Tokens } from "../core/session-stats"
import { sharedValue, type Shared } from "../core/shared"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, family, fromAcpState, fromUsageLimits, parseSnapshot, type AcpState, type UsageLimits } from "../core/sources"
import { activityState, compactions, mcpHealth, summariseTree, type TreeSummary } from "../core/workspace"
import { AntigravityRpc, StatusRpc } from "../rpc"

export type Link = "ready" | "unavailable" | "loading"

export interface ProviderView {
  readonly providerID: string
  /** The name shown: the user's own name for it, else OpenCode's. */
  readonly name: string
  /** OpenCode's own name for it. */
  readonly defaultName: string
  readonly windows: readonly AllowanceWindow[]
  readonly throttle?: Throttle
  /** The provider of the routed session's model, or of one of its subagents. */
  readonly active: boolean
  /** Connected or configured in OpenCode, whether or not it has reported anything. */
  readonly installed: boolean
  /** When the newest window was observed. */
  readonly observedAt?: number
}

type Ref = { directory: string; workspaceID?: string }

const safe = <T>(read: () => T): T | undefined => {
  try {
    return read()
  } catch {
    return undefined
  }
}

const USAGE_MIN_GAP_MS = 5 * 60_000
const RELOAD_MIN_GAP_MS = 30_000

/** The last readings of the sources that exist only while a session is routed, kept for global monitoring. */
export interface UsageCache {
  read(): unknown
  write(value: unknown): void
}

export function createStatus(ctx: Context, prefs: Accessor<Prefs>, diag: Diagnostics, cache?: UsageCache) {
  const ledger = diag.ledger("status")
  onCleanup(() => ledger.dispose())

  // A clock for countdowns and staleness; the bar redraws minutes, an open detail view seconds.
  const [now, setNow] = createSignal(Date.now())
  const [fast, setFast] = createSignal(false)
  createKeyed(
    () => (fast() ? "fast" : "slow"),
    mode => {
      onCleanup(ledger.interval(() => setNow(Date.now()), mode === "fast" ? 1000 : 15_000))
      setNow(Date.now())
    },
  )

  const session: Accessor<MountedSession | undefined> = () => ctx.sessions.current()
  const server = createMemo<ServerRef | undefined>(() => {
    const routed = session()?.server
    if (routed) return routed
    for (const id of ctx.servers.list()) {
      const ref = ctx.servers.get(id)
      if (ref?.builtin) return ref
    }
    const first = ctx.servers.list()[0]
    return first ? ctx.servers.get(first) : undefined
  })
  const ref = createMemo<Ref | undefined>(
    () => {
      const location = session()?.location
      return location ? { directory: location.directory, workspaceID: location.workspaceID } : undefined
    },
    undefined,
    { equals: (a, b) => a?.directory === b?.directory && a?.workspaceID === b?.workspaceID },
  )

  // ---- Server, runtime health and branch
  const connection = () => {
    const s = server()
    if (!s) return undefined
    return { name: s.name, url: s.url, connected: s.connected, compatible: s.compatible, local: s.local, builtin: s.builtin }
  }

  const mcp = createMemo(() => {
    const s = server()
    const r = ref()
    if (!s || !r) return undefined
    return mcpHealth(safe(() => s.data.location.mcp.server.list(r as never)) as never)
  })
  createKeyed(
    () => {
      const s = server()
      const r = ref()
      return s && r && mcp() === undefined ? { s, r } : undefined
    },
    ({ s, r }) => void s.data.location.mcp.server.sync(r as never).catch(() => undefined),
    { equals: (a, b) => a.s === b.s && a.r === b.r },
  )

  const vcs = createMemo(() => {
    const s = server()
    const r = ref()
    if (!s || !r) return undefined
    return safe(() => s.data.location.vcs.info(r as never))
  })
  // Read the branch once per workspace if the host has not; the OpenCode server reads Git locally.
  createKeyed(
    () => {
      const s = server()
      const r = ref()
      return s && r && vcs() === undefined ? { s, r } : undefined
    },
    ({ s, r }) => void s.data.location.vcs.sync(r as never).catch(() => undefined),
    { equals: (a, b) => a.s === b.s && a.r === b.r },
  )

  // ---- Session data
  const data = () => session()?.server.data
  const messages = createMemo(() => {
    const s = session()
    if (!s?.id) return []
    return safe(() => s.server.data.session.message.list(s.id)) ?? []
  })
  const info = createMemo(() => {
    const s = session()
    if (!s?.id) return undefined
    return safe(() => s.server.data.session.get(s.id))
  })
  /** What the routed session says about itself: its title and when it started, last changed and became busy. */
  const facts = createMemo(() => {
    const i = info()
    return i ? { title: i.title, created: i.time.created, updated: i.time.updated, busy: i.time.busy } : undefined
  })
  const step = createMemo(() => safe(() => lastAssistantWithUsage(messages(), info()?.revert?.messageID)))
  const selected = () => safe(() => ctx.screen.current()?.composer.model())
  const observed = createMemo(() => observedModel(messages() as never))

  const catalogue = (providerID: string | undefined, modelID: string | undefined) => {
    const s = server()
    const r = ref()
    if (!s || !providerID) return undefined
    const providers = safe(() => s.data.location.provider.list(r as never))
    const models = safe(() => s.data.location.model.list(r as never))
    return {
      provider: providers?.findLast(p => p.id === providerID),
      model: modelID ? models?.findLast(m => m.providerID === providerID && m.id === modelID && m.status !== "deprecated") : undefined,
    }
  }
  const providerName = (providerID: string) => catalogue(providerID, undefined)?.provider?.name ?? providerID

  const model = createMemo(() => {
    const o = observed()
    const sel = selected()
    const current = o ?? (sel ? { id: sel.modelID, providerID: sel.providerID, variant: sel.variant, reasoning: 0 } : undefined)
    if (!current) return undefined
    const entry = catalogue(current.providerID, current.id)
    return {
      id: current.id,
      providerID: current.providerID,
      name: entry?.model?.name ?? current.id,
      provider: entry?.provider?.name ?? current.providerID,
      observedVariant: o?.variant,
      observed: o !== undefined,
      reasoning: o?.reasoning ?? 0,
      selected: sel ? { id: sel.modelID, providerID: sel.providerID, variant: sel.variant } : undefined,
      limit: entry?.model?.limit,
    }
  })

  const context = createMemo(() => {
    const s = step()
    if (!s) return undefined
    const limit = catalogue(s.model.providerID, s.model.id)?.model?.limit.context
    const usage = contextUsage(s, limit)
    return usage ? { ...usage, tokens: s.tokens as Tokens } : undefined
  })

  const compaction = createMemo(() => (session()?.id ? compactions(messages() as never) : undefined))

  const tokens = createMemo(() => {
    const s = session()
    const d = data()
    if (!s?.id || !d) return undefined
    const ids = safe(() => d.session.family(s.id)) ?? [s.id]
    const list = (ids.includes(s.id) ? ids : [s.id, ...ids]).map(id => safe(() => d.session.get(id)) as SessionLike | undefined)
    return { ...treeTotals(list), last: step()?.tokens as Tokens | undefined }
  })

  const sessions = createMemo(() => {
    const d = server()?.data
    if (!d) return undefined
    const active = safe(() => d.session.active()) ?? []
    const summary = running(active, id => safe(() => d.session.get(id)) as SessionLike | undefined)
    return { ...summary, background: session()?.background ?? [] }
  })

  /** The routed session's own state: what it is doing and whether it is waiting for the user. */
  const activity = createMemo(() => {
    const s = session()
    const d = data()
    if (!s?.id || !d) return undefined
    const status = safe(() => d.session.status(s.id))
    const permissions = safe(() => d.session.permission.list(s.id))?.length ?? 0
    const forms = safe(() => d.session.form.list(s.id, ref() as never))?.length ?? 0
    return {
      state: activityState(status, permissions + forms),
      waiting: permissions + forms,
      queued: safe(() => d.session.pending.list(s.id))?.length ?? 0,
      agent: info()?.agent as string | undefined,
    }
  })

  // ---- Working tree: a local Git read, shared between windows
  const [tree, setTree] = createSignal<TreeSummary | undefined>()
  const [treeAt, setTreeAt] = createSignal<number | undefined>()
  let gitShared: Shared | undefined
  const gitWanted = () => {
    const p = prefs()
    const w = p.widgets.find(item => item.id === "branch")
    return p.visible && p.gitStatus && w?.on === true
  }
  createKeyed(
    () => {
      const s = server()
      const r = ref()
      return s && r && gitWanted() && vcs() ? { s, directory: r.directory, refresh: prefs().gitRefresh } : undefined
    },
    key => {
      setTree(undefined)
      setTreeAt(undefined)
      const shared = sharedValue<TreeSummary | undefined>({
        key: `git:${key.s.id}:${key.directory}`,
        freshMs: 5_000,
        intervalMs: GIT_SECONDS[key.refresh] * 1000,
        fetch: async signal => summariseTree((await key.s.client.vcs.status({ location: { directory: key.directory } }, { signal })).data),
        onValue: (value, at) => {
          setTree(value)
          setTreeAt(at)
        },
      })
      gitShared = shared
      const release = ledger.add("channels", shared.dispose)
      onCleanup(() => {
        release()
        if (gitShared === shared) gitShared = undefined
      })
    },
    { equals: (a, b) => a.s === b.s && a.directory === b.directory && a.refresh === b.refresh },
  )
  const refreshGit = () => gitShared?.refresh()
  // Files change while the agent works: read again when the routed session stops running, and on a branch change.
  createKeyed(
    () => (activity()?.state === "running" ? "running" : undefined),
    () => onCleanup(refreshGit),
  )
  createKeyed(
    () => vcs()?.branch.current ?? null,
    () => refreshGit(),
  )

  // ---- Allowances: this plugin's server part
  const [snapshot, setSnapshot] = createSignal<Snapshot | undefined>()
  const [snapshotAt, setSnapshotAt] = createSignal<number | undefined>()
  const [link, setLink] = createSignal<Link>("loading")
  let pending: Promise<void> | undefined
  let lastReload = 0
  const reload = (force = true) => {
    if (pending) return pending
    if (!force && Date.now() - lastReload < RELOAD_MIN_GAP_MS) return Promise.resolve()
    lastReload = Date.now()
    pending = ctx.client
      .rpc(StatusRpc)
      .snapshot({})
      .then(value => {
        const parsed = parseSnapshot(value)
        setSnapshot(parsed)
        setSnapshotAt(Date.now())
        setLink(parsed ? "ready" : "unavailable")
      })
      .catch(() => {
        setLink("unavailable")
      })
      .finally(() => {
        pending = undefined
      })
    return pending
  }
  void reload()
  const stopEvents = safe(() => ctx.client.rpc(StatusRpc).events.on("changed", () => void reload(), { signal: ctx.signal }))
  if (stopEvents) onCleanup(ledger.add("subscriptions", stopEvents))
  // The server restarts or the window returns: read again once, at most every 30 seconds.
  createKeyed(
    () => server()?.connected,
    () => void reload(false),
  )
  onCleanup(
    ledger.listen(window, "focus", () => {
      void reload(false)
      refreshGit()
    }),
  )

  // ---- Allowances: OpenCode's own Go meters and Console budgets, as the host synced them
  const opencodeUsage = createMemo(() => {
    const s = server()
    if (!s) return undefined
    return safe(() => s.data.location.usage.limits(ref() as never)) as UsageLimits | null | undefined
  })
  const [usageSeen, setUsageSeen] = createSignal(Date.now())
  const [usageSynced, setUsageSynced] = createSignal<number | undefined>()
  createKeyed(opencodeUsage, () => setUsageSeen(Date.now()))
  const refreshOpencode = async () => {
    const s = server()
    if (!s) return
    const ok = await s.data.location.usage
      .sync(ref() as never)
      .then(() => true)
      .catch(() => false)
    if (!ok) return
    setUsageSeen(Date.now())
    setUsageSynced(Date.now())
  }
  /** On opening OpenCode's allowance detail, when the user chose that and the figures are older than five minutes. */
  const refreshOpencodeOnOpen = () => {
    if (prefs().usageRefresh !== "open") return
    const at = usageSynced()
    if (at !== undefined && Date.now() - at < USAGE_MIN_GAP_MS) return
    void refreshOpencode()
  }

  // ---- Allowances: the Antigravity plugin's cooldown while one of its models is routed, shared between windows
  const [acp, setAcp] = createSignal<AcpState | undefined>()
  const [acpAt, setAcpAt] = createSignal<number | undefined>()
  createKeyed(
    () => {
      const m = model()
      const s = session()
      const seconds = ACP_SECONDS[prefs().acpRefresh]
      return m && s?.id && seconds > 0 && m.providerID === ANTIGRAVITY_PROVIDER ? { sessionID: s.id, seconds } : undefined
    },
    ({ sessionID, seconds }) => {
      const shared = sharedValue<AcpState>({
        key: `acp:${sessionID}`,
        freshMs: 5_000,
        intervalMs: seconds * 1000,
        fetch: signal => ctx.client.rpc(AntigravityRpc).getState({ sessionID }, { signal }) as Promise<AcpState>,
        onValue: (value, at) => {
          setAcp(value)
          setAcpAt(at)
        },
      })
      const release = ledger.add("channels", shared.dispose)
      onCleanup(() => {
        release()
        setAcp(undefined)
        setAcpAt(undefined)
      })
    },
    { equals: (a, b) => a.sessionID === b.sessionID && a.seconds === b.seconds },
  )

  // ---- Global monitoring: the sources that exist only with a routed session keep their last reading. The reading keeps
  // its own observation time, so it ages and turns stale like any other figure.
  const liveGo = createMemo(() => fromUsageLimits(opencodeUsage(), usageSeen()))
  const liveCooldown = createMemo(() => {
    const at = acpAt()
    return acp() && at !== undefined ? fromAcpState(acp(), at) : []
  })
  const remembered = createMemo(() => parseSnapshot({ version: 1, revision: 0, capture: true, providers: cache?.read() })?.providers ?? [])
  createEffect(() => {
    if (!cache || !prefs().globalUsage) return
    const go = liveGo()
    const cooldown = liveCooldown()
    if (go.length === 0 && cooldown.length === 0) return
    const keep = remembered().filter(p => (p.providerID === OPENCODE_PROVIDER && go.length === 0) || (p.providerID === ANTIGRAVITY_PROVIDER && cooldown.length === 0))
    const now = Date.now()
    cache.write([
      ...keep,
      ...(go.length ? [{ providerID: OPENCODE_PROVIDER, windows: go, updatedAt: now }] : []),
      ...(cooldown.length ? [{ providerID: ANTIGRAVITY_PROVIDER, windows: cooldown, updatedAt: now }] : []),
    ])
  })

  // ---- Providers in play: the routed session's model and every subagent's, so a subagent on another provider shows
  // its allowance too. Read from the session records the host already holds.
  /** What the server part has seen of a provider's responses; undefined when it predates this reporting. */
  const seenOf = (providerID: string) => snapshot()?.seen?.find(s => family(s.providerID) === family(providerID))
  const activeReads = () => snapshot()?.active?.enabled === true
  const activeResults = () => snapshot()?.active?.results ?? []
  const setActiveReads = async (enabled: boolean) => {
    await ctx.client.rpc(StatusRpc).setActive({ enabled }).catch(() => undefined)
    await reload()
  }
  /** Where the user says the Codex CLI is (empty: found by itself), and whether the server part can find it. */
  const codexPath = () => snapshot()?.active?.codexPath ?? ""
  const codexFound = () => snapshot()?.active?.codexFound === true
  const setCodexPath = async (value: string) => {
    await ctx.client.rpc(StatusRpc).setActive({ codexPath: value }).catch(() => undefined)
    await reload()
  }
  const refreshActive = async () => {
    await ctx.client.rpc(StatusRpc).refreshActive({}).catch(() => undefined)
    await reload()
  }
  /** The server part answers and reports what it observes, so it is the current one. */
  const serverCurrent = () => link() === "ready" && snapshot()?.seen !== undefined

  const providersInPlay = createMemo(() => {
    const ids = new Set<string>()
    const current = model()?.providerID
    if (current) ids.add(current)
    const d = data()
    const s = session()
    if (d && s?.id) {
      for (const id of safe(() => d.session.family(s.id)) ?? []) {
        const providerID = safe(() => d.session.get(id)?.model?.providerID)
        if (providerID) ids.add(providerID)
      }
    }
    return [...ids]
  })

  // ---- Installed providers: those with a connection (stored credential or environment variable) on their
  // integration, and any the configuration enables explicitly (custom providers). Disabled ones are left out.
  const installedProviders = createMemo(() => {
    const s = server()
    const r = ref()
    if (!s) return [] as { id: string; name: string }[]
    const providers = safe(() => s.data.location.provider.list(r as never)) ?? []
    const connected = new Set((safe(() => s.data.location.integration.list(r as never)) ?? []).filter(i => i.connections.length > 0).map(i => i.id as string))
    return providers
      .filter(p => p.activation !== "disabled" && (p.activation === "enabled" || (p.integrationID !== undefined && connected.has(p.integrationID as string))))
      .map(p => ({ id: p.id as string, name: p.name }))
  })

  const providers = createMemo<ProviderView[]>(() => {
    const byID = new Map<string, { windows: AllowanceWindow[]; throttle?: Throttle }>()
    const put = (id: string, windows: readonly AllowanceWindow[], throttle?: Throttle) => {
      const entry = byID.get(id) ?? { windows: [] }
      // A window read two ways (a response and a direct read, or OpenCode's own data) keeps its newest observation.
      for (const w of windows) {
        const at = entry.windows.findIndex(known => known.id === w.id)
        if (at < 0) entry.windows.push(w)
        else if (w.observedAt >= entry.windows[at]!.observedAt) entry.windows[at] = w
      }
      if (throttle && (!entry.throttle || throttle.at > entry.throttle.at)) entry.throttle = throttle
      byID.set(id, entry)
    }
    for (const p of snapshot()?.providers ?? []) put(p.providerID, p.windows, p.throttle)
    const global = prefs().globalUsage
    const kept = (id: string) => (global ? remembered().find(p => p.providerID === id)?.windows ?? [] : [])
    const go = liveGo()
    const goWindows = go.length ? go : kept(OPENCODE_PROVIDER)
    if (goWindows.length) put(OPENCODE_PROVIDER, goWindows)
    const cooldown = liveCooldown()
    const cooldownWindows = cooldown.length ? cooldown : kept(ANTIGRAVITY_PROVIDER)
    if (cooldownWindows.length) put(ANTIGRAVITY_PROVIDER, cooldownWindows)
    const inPlay = providersInPlay()
    const installed = installedProviders()
    // A provider is listed even without telemetry, so the bar can say it is unknown instead of leaving it out.
    for (const id of [...inPlay, ...installed.map(p => p.id)]) {
      if (byID.has(id)) continue
      if (![...byID.keys()].some(known => family(known) === family(id))) byID.set(id, { windows: [] })
    }
    const isInstalled = (providerID: string) => installed.some(p => family(p.id) === family(providerID))
    const custom = prefs().providerNames
    return [...byID].map(([providerID, entry]) => ({
      providerID,
      name: custom[providerID] ?? installed.find(p => p.id === providerID)?.name ?? providerName(providerID),
      defaultName: installed.find(p => p.id === providerID)?.name ?? providerName(providerID),
      windows: entry.windows,
      throttle: entry.throttle,
      active: inPlay.some(id => family(id) === family(providerID)),
      installed: isInstalled(providerID),
      observedAt: lastObserved(entry.windows),
    }))
  })

  return {
    now,
    setFast,
    session,
    connection,
    mcp,
    vcs,
    tree,
    treeAt,
    refreshGit,
    directory: () => session()?.directory,
    worktree: () => session()?.local === false,
    model,
    context,
    compaction,
    tokens,
    sessions,
    activity,
    facts,
    providers,
    seenOf,
    serverCurrent,
    activeReads,
    activeResults,
    setActiveReads,
    codexPath,
    codexFound,
    setCodexPath,
    refreshActive,
    link,
    capture: () => snapshot()?.capture ?? true,
    snapshotAt,
    usageSynced,
    reload,
    refreshOpencode,
    refreshOpencodeOnOpen,
    hasOpencodeUsage: () => opencodeUsage() !== undefined && opencodeUsage() !== null,
  }
}

export type Status = ReturnType<typeof createStatus>
