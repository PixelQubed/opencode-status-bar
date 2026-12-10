/**
 * The bar's reactive model. Everything is read from data the host has already synced (`ServerRef.data`), the
 * routed composer, this plugin's own server part (which owns every allowance figure, see src/telemetry/service.ts),
 * and the Antigravity plugin's state. The only requests it makes, all local to the OpenCode server or the app (none
 * reaches a provider, none is a model request):
 * - `vcs.sync` and `mcp.server.sync` once per workspace when the host has not read them yet;
 * - `vcs.status`, a local Git read, for the working tree: after session activity, on a branch change, when the user
 *   opens the branch detail, and on the user's chosen timer (none by default);
 * - this plugin's `state` when its server part announces a change, and `report` with the two readings below;
 * - the Antigravity plugin's `getState` while an Antigravity model is routed, on the user's chosen interval;
 * - OpenCode's usage route every five minutes while OpenCode is signed in (or only on opening its detail).
 * Values that every window needs (working tree, OpenCode's usage, Antigravity state) are fetched by one window and
 * shared, see
 * `core/shared.ts`. Every timer, listener and subscription is acquired through the ledger so it is released on dispose.
 */
import { createEffect, createMemo, createSignal, on, onCleanup, type Accessor } from "solid-js"
import { createKeyed, type Context, type MountedSession, type ServerRef } from "@opencode/plugin/gui"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import type { AllowanceWindow, Balance, Throttle } from "../core/allowance"
import { json } from "../core/json"
import type { Diagnostics } from "../core/ledger"
import { ACP_SECONDS, GIT_SECONDS, type Prefs } from "../core/prefs"
import { lastObserved } from "../core/provenance"
import { readableName } from "../core/provider-logo"
import { contextUsage, observedModel, running, treeTotals, type SessionLike, type Tokens } from "../core/session-stats"
import { sharedValue, type Shared } from "../core/shared"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, family, legacyState, parseSnapshot, type AcpState } from "../core/sources"
import { accountGroups, parseState, type SourceSettings, type TelemetryState } from "../core/telemetry"
import { activityState, compactions, mcpHealth, summariseTree, type TreeSummary } from "../core/workspace"
import { parseGitSync, type GitSyncResult } from "../core/git-sync"
import { parsePeriods, type Period } from "../core/history"
import { optionOf } from "../core/widget-options"
import { AntigravityRpc, StatusRpc } from "../rpc"

export type Link = "ready" | "unavailable" | "loading"

export interface ProviderView {
  readonly providerID: string
  /** The name shown: the user's own name for it, else OpenCode's. */
  readonly name: string
  /** OpenCode's own name for it. */
  readonly defaultName: string
  readonly windows: readonly AllowanceWindow[]
  /** Money or credit left; never shown as a percentage. */
  readonly balances: readonly Balance[]
  readonly throttle?: Throttle
  /** OpenCode's label for the account in use, when it has one. */
  readonly account?: string
  readonly unverified?: boolean
  /** Figures of other accounts the service keeps but does not show as current. */
  readonly others: number
  /**
   * Which accounts the figures shown are of (OpenCode's connection keys, never a secret; never shown). A view keeps what
   * it read of one account's history for that account alone, so a switch never draws another account's periods.
   */
  readonly accountKey: string
  /** Further current entitlements available separately in the detail view. */
  readonly otherScopes?: readonly ProviderView[]
  /** The plugin that published these figures, when another plugin did. */
  readonly contributor?: string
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
const USAGE_INTERVAL_MS = 5 * 60_000
const RELOAD_MIN_GAP_MS = 30_000

export function createStatus(ctx: Context, prefs: Accessor<Prefs>, diag: Diagnostics) {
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
  const providerName = (providerID: string) => catalogue(providerID, undefined)?.provider?.name ?? readableName(providerID)

  const model = createMemo(() => {
    const o = observed()
    const sel = selected()
    const current = o ?? (sel ? { id: sel.modelID, providerID: sel.providerID, variant: sel.variant, reasoning: 0 } : undefined)
    if (!current) return undefined
    const entry = catalogue(current.providerID, current.id)
    // The model selected for the next prompt, named from the catalogue, for a widget set to show it rather than the
    // model of the latest step.
    const chosen = sel ? catalogue(sel.providerID, sel.modelID) : undefined
    return {
      id: current.id,
      providerID: current.providerID,
      name: entry?.model?.name ?? current.id,
      provider: entry?.provider?.name ?? current.providerID,
      observedVariant: o?.variant,
      observed: o !== undefined,
      reasoning: o?.reasoning ?? 0,
      selected: sel ? { id: sel.modelID, providerID: sel.providerID, variant: sel.variant, name: chosen?.model?.name ?? sel.modelID, provider: chosen?.provider?.name ?? sel.providerID } : undefined,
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
    // The whole tree (the session and its subagents), and the routed session alone.
    return { ...treeTotals(list), own: treeTotals([list.find(x => x?.id === s.id)]), last: step()?.tokens as Tokens | undefined }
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
  const branchOn = () => {
    const p = prefs()
    return p.visible && p.widgets.find(item => item.id === "branch")?.on === true
  }
  // The branch widget's own options decide (each defaults to the global settings): working-tree status, and the opt-in
  // commits ahead of and behind the upstream.
  const gitWanted = () => branchOn() && optionOf(prefs(), "branch", "status") === true
  const syncWanted = () => branchOn() && optionOf(prefs(), "branch", "sync") === true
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
  let readSync = () => {}
  const refreshGit = () => {
    gitShared?.refresh()
    readSync()
  }
  // Files change while the agent works: read again when the routed session stops running, and on a branch change.
  createKeyed(
    () => (activity()?.state === "running" ? "running" : undefined),
    () => onCleanup(refreshGit),
  )
  createKeyed(
    () => vcs()?.branch.current ?? null,
    () => refreshGit(),
  )

  // ---- Telemetry: this plugin's server part owns every figure; the window renders its state
  const [state, setState] = createSignal<TelemetryState | undefined>()
  /** A 0.1.x server part answered (it has not been restarted since the update). */
  const [legacy, setLegacy] = createSignal(false)
  const [snapshotAt, setSnapshotAt] = createSignal<number | undefined>()
  const [link, setLink] = createSignal<Link>("loading")
  // A different server or directory invalidates even a delayed read across A -> B -> A.
  const route = createMemo(() => {
    const selected = server()
    const directory = ref()?.directory
    if (!selected?.connected || !selected.compatible) return undefined
    const options = { location: directory ? { directory } : undefined, signal: ctx.signal }
    return { server: selected, options, rpc: selected.client.rpc(StatusRpc) }
  })
  let routeRevision = 0
  const [routeEpoch, setRouteEpoch] = createSignal(0)
  type Route = NonNullable<ReturnType<typeof route>>
  const accept = (value: unknown, target: Route) => {
    if (route() !== target || ctx.signal.aborted) return false
    const parsed = parseState(value)
    if (!parsed) return false
    setState(parsed.nativeGeneration ? parsed : { ...parsed, providers: parsed.providers.map(p => ({ ...p, account: { ...p.account, unverified: true } })) })
    setLegacy(false)
    setSnapshotAt(Date.now())
    setLink("ready")
    return true
  }
  let pending: Promise<void> | undefined
  let lastReload = 0
  let invalidated = false
  const reload = (force = true) => {
    const target = route()
    if (!target) return Promise.resolve()
    if (pending) return pending
    if (!force && Date.now() - lastReload < RELOAD_MIN_GAP_MS) return Promise.resolve()
    lastReload = Date.now()
    const read = target.rpc.state({}, target.options)
      .then(value => {
        if (!invalidated && route() === target && !accept(value, target)) throw new Error("Unsupported telemetry state")
      })
      .catch(async () => {
        if (invalidated || route() !== target || ctx.signal.aborted) return
        const old = parseSnapshot(await target.rpc.snapshot({}, target.options).catch(() => undefined))
        if (route() !== target || ctx.signal.aborted) return
        const legacySnapshot = old ? legacyState(old) : undefined
        setState(legacySnapshot && { ...legacySnapshot, providers: legacySnapshot.providers.map(p => ({ ...p, account: { ...p.account, unverified: true } })) })
        setLegacy(old !== undefined)
        setSnapshotAt(Date.now())
        setLink(old ? "ready" : "unavailable")
      })
      .finally(() => {
        if (pending !== read) return
        pending = undefined
        if (invalidated) {
          invalidated = false
          void reload()
        }
      })
    pending = read
    return read
  }
  createEffect(on(route, target => {
    pending = undefined
    invalidated = false
    lastReload = 0
    setRouteEpoch(++routeRevision)
    setState(undefined)
    setLegacy(false)
    setSnapshotAt(undefined)
    setLink(target ? "loading" : "unavailable")
    if (!target) return
    const stop = target.rpc.events.on("changed", () => {
      if (route() !== target) return
      if (pending) invalidated = true
      else void reload()
    }, { signal: ctx.signal })
    onCleanup(ledger.add("subscriptions", stop))
    void reload()
  }))
  onCleanup(
    ledger.listen(window, "focus", () => {
      void reload(false)
      refreshGit()
    }),
  )
  /** The server part answers with this version's state, so it is the current one. */
  const serverCurrent = () => link() === "ready" && !legacy()

  // ---- Commits ahead of and behind the upstream: read by this plugin's server part, where the repository is, only
  // while the option is on; at the moments the working tree is read (activity stops, branch change, focus, the Git
  // timer) and at most once every 20 seconds per directory for all windows (the server part keeps the answer).
  const [sync, setSync] = createSignal<GitSyncResult | undefined>()
  const [syncAt, setSyncAt] = createSignal<number | undefined>()
  let syncFor: { directory: string } | undefined
  readSync = () => {
    const key = syncFor
    if (!key || !serverCurrent()) return
    const target = route()
    if (!target) return
    void target.rpc
      .gitSync({ directory: key.directory }, target.options)
      .then(value => {
        if (syncFor !== key || route() !== target) return
        setSync(parseGitSync(value))
        setSyncAt(Date.now())
      })
      // A server part from before 1.1.0 has no such method; the option then shows nothing.
      .catch(() => syncFor === key && setSync(undefined))
  }
  createKeyed(
    () => {
      const r = ref()
      return r && syncWanted() && vcs()?.branch.current && serverCurrent() ? { directory: r.directory, refresh: prefs().gitRefresh } : undefined
    },
    key => {
      syncFor = key
      setSync(undefined)
      setSyncAt(undefined)
      readSync()
      const every = GIT_SECONDS[key.refresh]
      if (every > 0) onCleanup(ledger.interval(readSync, every * 1000))
      onCleanup(() => {
        if (syncFor === key) syncFor = undefined
        setSync(undefined)
      })
    },
    { equals: (a, b) => a.directory === b.directory && a.refresh === b.refresh },
  )

  // A cache access has no source timestamp. Only a completed native route read can be reported as fresh.
  const [usageSynced, setUsageSynced] = createSignal<number | undefined>()
  const selectedNative = createMemo(() => {
    const target = route()
    const generation = state()?.nativeGeneration
    return target && generation ? { target, generation } : undefined
  }, undefined, { equals: (a, b) => a?.target === b?.target && a?.generation === b?.generation })
  const opencodeSignedIn = () => {
    const target = route()
    return target && (safe(() => target.server.data.location.integration.list(target.options.location as never)) ?? [])
      .some(i => i.id === OPENCODE_PROVIDER && i.connections.length > 0)
  }
  let usageShared: Shared | undefined
  let readNative: (() => Promise<void>) | undefined
  createKeyed(selectedNative, selection => {
    const { target, generation } = selection
    const report = async () => {
      const result = await target.server.client.experimental.usage.limits({ location: target.options.location }, { signal: ctx.signal })
      if (selectedNative() !== selection || ctx.signal.aborted) return
      const at = Date.now()
      const reply = await target.rpc.report({ kind: "opencode-usage", freshness: "refreshed", generation, observedAt: at, limits: json(result.data) }, target.options)
      if (selectedNative() === selection && (reply as { accepted?: boolean } | undefined)?.accepted) setUsageSynced(at)
    }
    setUsageSynced(undefined)
    createKeyed(() => prefs().usageRefresh === "auto" && opencodeSignedIn() ? true : undefined, () => {
      const shared = sharedValue({
        key: "usage:" + target.server.id + ":" + generation,
        freshMs: USAGE_MIN_GAP_MS, intervalMs: USAGE_INTERVAL_MS,
        fetch: async () => { await report(); return true },
        onValue: () => undefined,
      })
      usageShared = shared
      onCleanup(ledger.add("channels", shared.dispose))
      onCleanup(() => { if (usageShared === shared) usageShared = undefined })
    })
    readNative = report
    onCleanup(() => { readNative = undefined; setUsageSynced(undefined) })
  })
  const refreshOpencode = async () => {
    if (usageShared) usageShared.refresh()
    else await readNative?.().catch(() => undefined)
  }
  const refreshOpencodeOnOpen = () => {
    if (prefs().usageRefresh !== "open") return
    const at = usageSynced()
    if (at === undefined || Date.now() - at >= USAGE_MIN_GAP_MS) void refreshOpencode()
  }

  // The old, unbound GUI cache is retained untouched for historical review.
  // ACP reports describe a single running session. Keep both the transport and its state in that scope.
  createKeyed(() => {
    const m = model(), current = session(), target = route(), generation = state()?.nativeGeneration
    const seconds = ACP_SECONDS[prefs().acpRefresh]
    return target && generation && m?.providerID === ANTIGRAVITY_PROVIDER && current?.id && seconds > 0
      ? { target, generation, sessionID: current.id, seconds } : undefined
  }, ({ target, generation, sessionID, seconds }) => {
    const shared = sharedValue<AcpState>({
      key: "acp:" + target.server.id + ":" + generation + ":" + sessionID,
      freshMs: 5_000, intervalMs: seconds * 1000,
      fetch: signal => target.server.client.rpc(AntigravityRpc).getState({ sessionID }, { ...target.options, signal }) as Promise<AcpState>,
      onValue: (value, at) => {
        if (route() !== target || state()?.nativeGeneration !== generation || session()?.id !== sessionID) return
        void target.rpc.report({ kind: "acp-cooldown", sessionID, generation, observedAt: at, state: json({ cooldownUntil: value.cooldownUntil ?? null, lastError: value.lastError ?? null }) }, target.options).catch(() => undefined)
      },
    })
    onCleanup(ledger.add("channels", shared.dispose))
  }, { equals: (a, b) => a.target === b.target && a.generation === b.generation && a.sessionID === b.sessionID && a.seconds === b.seconds })

  // ---- Sources: their health and switches live in the server part
  const sources = () => state()?.sources ?? []
  const sourceSettings = (): SourceSettings | undefined => (legacy() ? undefined : state()?.settings)
  const setSources = async (patch: { endpoints?: boolean; cli?: boolean; cliOff?: string[] }) => {
    const target = route()
    if (!target) return
    await target.rpc
      .setSources(patch, target.options)
      .catch(() => undefined)
    if (route() === target) await reload()
  }
  /** Writes the Claude Code status line bridge; the command for the user to add to Claude Code, or undefined. */
  const prepareBridge = async (): Promise<string | undefined> => {
    const target = route()
    if (!target) return undefined
    const value = (await target.rpc
      .prepareBridge({}, target.options)
      .catch(() => undefined)) as { command?: unknown; state?: unknown } | undefined
    if (route() !== target) return undefined
    await reload()
    return typeof value?.command === "string" ? value.command : undefined
  }
  const refreshSources = async () => {
    const target = route()
    if (!target) return
    await target.rpc
      .refresh({}, target.options)
      .catch(() => undefined)
    if (route() === target) await reload()
  }
  /**
   * Whether the bar can ask for a provider's figures: OpenCode's usage route, or a documented endpoint or local tool
   * that is on and set up. Other figures arrive only with model responses, so there is nothing to ask.
   */
  const pollable = (providerID: string) =>
    providerID === OPENCODE_PROVIDER ||
    sources().some(s => (s.tier === "endpoint" || s.tier === "tool") && s.providerID !== undefined && family(s.providerID) === family(providerID) && s.state !== "off" && s.state !== "none")
  /**
   * Asks for fresh figures (each source at most once a minute): every source and OpenCode's meters, or for one
   * provider only what can be asked for it. A provider with nothing to ask is read again from the server part.
   */
  const refresh = async (providerID?: string) => {
    if (providerID === undefined) return void (await Promise.all([refreshOpencode(), refreshSources()]))
    if (providerID === OPENCODE_PROVIDER) return refreshOpencode()
    if (pollable(providerID)) return refreshSources()
    return reload()
  }
  /** History belongs to this routed server and the exact account displayed. */
  const history = async (providerID: string, accountKey?: string): Promise<Record<string, Period>> => {
    const target = route()
    if (!target || !accountKey || !serverCurrent() || !state()?.nativeGeneration) return {}
    const value = await target.rpc.history({ providerID, accountKey }, target.options).catch(() => undefined)
    return route() === target && !ctx.signal.aborted ? parsePeriods(value) : {}
  }

  // ---- Providers in play: the routed session's model and every subagent's, so a subagent on another provider shows
  // its allowance too. Read from the session records the host already holds.
  /** What the server part has seen of a provider's responses. */
  const seenOf = (providerID: string) => state()?.seen.find(s => family(s.providerID) === family(providerID))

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
    const inPlay = providersInPlay(), installed = installedProviders()
    const groups = accountGroups(state()?.providers ?? [], session()?.id)
    for (const id of [...inPlay, ...installed.map(p => p.id)]) {
      if (![...groups.keys()].some(known => family(known) === family(id))) groups.set(id, { current: [], others: 0 })
    }
    const custom = prefs().providerNames
    return [...groups].map(([providerID, group]) => {
      const name = installed.find(p => p.id === providerID)?.name ?? providerName(providerID)
      const common = { providerID, name: custom[providerID] ?? name, defaultName: name, others: group.others,
        active: inPlay.some(id => family(id) === family(providerID)), installed: installed.some(p => family(p.id) === family(providerID)) }
      const scopes: ProviderView[] = group.current.map(p => ({
        ...common, accountKey: p.account.key, account: p.account.label, unverified: p.account.unverified, windows: p.windows,
        balances: p.balances, throttle: p.throttle, contributor: p.contributor,
        observedAt: lastObserved([...p.windows, ...p.balances]),
      }))
      const first = scopes[0]
      return first ? { ...first, otherScopes: scopes.slice(1) } : { ...common, accountKey: "", windows: [], balances: [] }
    })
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
    /** Commits ahead of and behind the upstream, while the branch widget's option asks for them. */
    sync: () => {
      const s = sync()
      return s?.ok ? s.sync : undefined
    },
    /** Why there are no such figures: the branch has no upstream, or they could not be read. */
    syncProblem: () => {
      const s = sync()
      return s && !s.ok ? s.reason : undefined
    },
    syncAt,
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
    sources,
    sourceSettings,
    setSources,
    prepareBridge,
    refresh,
    pollable,
    history,
    link,
    capture: () => state()?.capture ?? true,
    snapshotAt,
    routeEpoch,
    legacyHistory: () => state()?.legacyHistory,
    usageSynced,
    reload,
    refreshOpencode,
    refreshOpencodeOnOpen,
  }
}

export type Status = ReturnType<typeof createStatus>
