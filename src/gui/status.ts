/**
 * The bar's reactive model. Everything is read from data the host has already synced (`ServerRef.data`), the
 * routed composer, this plugin's own server part, and the Antigravity plugin's state. The only requests it makes:
 * - `vcs.sync` once per workspace when the branch has not been read yet (a local Git read by the OpenCode server);
 * - the server part's `snapshot` when it announces a change (local; no network);
 * - the Antigravity plugin's `getState` while an Antigravity model is routed (local; no network);
 * - OpenCode's usage endpoint only when the user presses "Ask OpenCode again".
 */
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js"
import { createKeyed, type Context, type MountedSession, type ServerRef } from "@opencode/plugin/gui"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import type { AllowanceWindow, Snapshot, Throttle } from "../core/allowance"
import { contextUsage, observedModel, running, treeTotals, type SessionLike, type Tokens } from "../core/session-stats"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, family, fromAcpState, fromUsageLimits, parseSnapshot, type AcpState, type UsageLimits } from "../core/sources"
import { AntigravityRpc, StatusRpc } from "../rpc"

export type Link = "ready" | "unavailable" | "loading"

export interface ProviderView {
  readonly providerID: string
  readonly name: string
  readonly windows: readonly AllowanceWindow[]
  readonly throttle?: Throttle
  /** The provider of the routed session's model. */
  readonly active: boolean
}

type Ref = { directory: string; workspaceID?: string }

const safe = <T>(read: () => T): T | undefined => {
  try {
    return read()
  } catch {
    return undefined
  }
}

export function createStatus(ctx: Context) {
  // A clock for countdowns and staleness; the bar redraws minutes, an open detail view seconds.
  const [now, setNow] = createSignal(Date.now())
  const [fast, setFast] = createSignal(false)
  createKeyed(
    () => (fast() ? "fast" : "slow"),
    mode => {
      const timer = setInterval(() => setNow(Date.now()), mode === "fast" ? 1000 : 15_000)
      setNow(Date.now())
      onCleanup(() => clearInterval(timer))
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

  // ---- Server and branch
  const connection = () => {
    const s = server()
    if (!s) return undefined
    return { name: s.name, url: s.url, connected: s.connected, compatible: s.compatible, local: s.local, builtin: s.builtin }
  }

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

  // ---- Allowances: this plugin's server part
  const [snapshot, setSnapshot] = createSignal<Snapshot | undefined>()
  const [link, setLink] = createSignal<Link>("loading")
  let pending: Promise<void> | undefined
  const reload = () => {
    if (pending) return pending
    pending = ctx.client
      .rpc(StatusRpc)
      .snapshot({})
      .then(value => {
        const parsed = parseSnapshot(value)
        setSnapshot(parsed)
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
  const stopEvents = safe(() =>
    ctx.client.rpc(StatusRpc).events.on("changed", () => void reload(), { signal: ctx.signal }),
  )
  if (stopEvents) onCleanup(stopEvents)
  // The server restarts or the window returns: read again once.
  createKeyed(
    () => server()?.connected,
    () => void reload(),
  )
  const onFocus = () => void reload()
  window.addEventListener("focus", onFocus)
  onCleanup(() => window.removeEventListener("focus", onFocus))

  // ---- Allowances: OpenCode's own Go meters and Console budgets, as the host synced them
  const opencodeUsage = createMemo(() => {
    const s = server()
    if (!s) return undefined
    return safe(() => s.data.location.usage.limits(ref() as never)) as UsageLimits | null | undefined
  })
  const [usageSeen, setUsageSeen] = createSignal(Date.now())
  createKeyed(opencodeUsage, () => setUsageSeen(Date.now()))
  const refreshOpencode = async () => {
    const s = server()
    if (!s) return
    await s.data.location.usage.sync(ref() as never).catch(() => undefined)
    setUsageSeen(Date.now())
  }

  // ---- Allowances: the Antigravity plugin's cooldown while one of its models is routed
  const [acp, setAcp] = createSignal<AcpState | undefined>()
  createKeyed(
    () => {
      const m = model()
      const s = session()
      return m && s?.id && m.providerID === ANTIGRAVITY_PROVIDER ? s.id : undefined
    },
    sessionID => {
      const read = () =>
        ctx.client
          .rpc(AntigravityRpc)
          .getState({ sessionID }, { signal: ctx.signal })
          .then(state => setAcp(state as AcpState))
          .catch(() => setAcp(undefined))
      void read()
      const timer = setInterval(read, 20_000)
      onCleanup(() => {
        clearInterval(timer)
        setAcp(undefined)
      })
    },
  )

  const providers = createMemo<ProviderView[]>(() => {
    const byID = new Map<string, { windows: AllowanceWindow[]; throttle?: Throttle }>()
    const put = (id: string, windows: readonly AllowanceWindow[], throttle?: Throttle) => {
      const entry = byID.get(id) ?? { windows: [] }
      entry.windows.push(...windows)
      if (throttle && (!entry.throttle || throttle.at > entry.throttle.at)) entry.throttle = throttle
      byID.set(id, entry)
    }
    for (const p of snapshot()?.providers ?? []) put(p.providerID, p.windows, p.throttle)
    const go = fromUsageLimits(opencodeUsage(), usageSeen())
    if (go.length) put(OPENCODE_PROVIDER, go)
    const cooldown = fromAcpState(acp(), now())
    if (cooldown.length) put(ANTIGRAVITY_PROVIDER, cooldown)
    const activeID = model()?.providerID
    if (activeID && !byID.has(activeID)) {
      // The routed provider is listed even without telemetry, so the bar can say it is unknown.
      const match = [...byID.keys()].find(id => family(id) === family(activeID))
      if (!match) byID.set(activeID, { windows: [] })
    }
    return [...byID].map(([providerID, entry]) => ({
      providerID,
      name: providerName(providerID),
      windows: entry.windows,
      throttle: entry.throttle,
      active: activeID !== undefined && family(providerID) === family(activeID),
    }))
  })

  return {
    now,
    setFast,
    session,
    connection,
    vcs,
    directory: () => session()?.directory,
    worktree: () => session()?.local === false,
    model,
    context,
    tokens,
    sessions,
    providers,
    link,
    capture: () => snapshot()?.capture ?? true,
    reload,
    refreshOpencode,
    hasOpencodeUsage: () => opencodeUsage() !== undefined && opencodeUsage() !== null,
  }
}

export type Status = ReturnType<typeof createStatus>
