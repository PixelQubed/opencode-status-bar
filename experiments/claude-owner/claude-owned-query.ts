/** Fixture-only sketch for the OpenCode Claude Agent process owner. This module is not a Status Bar integration. */
interface UsageQuery {
  usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET?(options: { skipBehaviors: true }): Promise<unknown>
}

export interface OwnedClaudeQuery {
  /** Opaque identity of the owner's existing server, account, entitlement and process generation. */
  readonly binding: object
  /** The live Query already held by the owner's registry. */
  readonly query: UsageQuery
  /** An idle owner can grant a control read without delaying normal work. */
  readonly state: "idle" | "busy" | "retired"
}

interface Window {
  readonly id: string
  readonly usedPercent: number
  readonly resetsAt?: number
  readonly observedAt: number
}

interface Overage {
  readonly enabled: boolean
  readonly limitMinor?: number
  readonly usedMinor?: number
  readonly usedPercent?: number
  readonly currency?: string
  readonly observedAt: number
}

export interface UsageReceipt {
  readonly source: "claude-agent-sdk-experimental"
  readonly retrievedAt: number
  readonly windows: readonly Window[]
  readonly overage?: Overage
}

type Result = { status: "ok"; snapshot: UsageReceipt } | { status: "unavailable" | "failed" | "timed-out" }
const unavailable: Result = { status: "unavailable" }
const failed: Result = { status: "failed" }
const timedOut: Result = { status: "timed-out" }
const knownWindows = ["five_hour", "seven_day", "seven_day_oauth_apps", "seven_day_opus", "seven_day_sonnet"] as const
const record = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const percentage = (value: unknown): number | undefined => typeof value === "number" && value >= 0 && value <= 100 ? value : undefined
const minorUnits = (value: unknown): number | undefined => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : undefined
const instant = (value: unknown): number | undefined => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return undefined
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function project(reply: unknown, retrievedAt: number, previous?: UsageReceipt): UsageReceipt | undefined {
  if (!record(reply) || reply.rate_limits_available !== true || !record(reply.rate_limits)) return undefined
  const limits = reply.rate_limits
  const windows = new Map(previous?.windows.map(window => [window.id, window]))
  let sawWindow = false
  function accept(id: string, value: unknown) {
    if (!record(value)) return
    const usedPercent = percentage(value.utilization)
    const resetsAt = instant(value.resets_at)
    if (usedPercent === undefined || (value.resets_at != null && resetsAt === undefined)) return
    if (resetsAt !== undefined && resetsAt <= retrievedAt) return
    const before = windows.get(id)
    sawWindow = true
    if (before?.usedPercent === usedPercent && before.resetsAt === resetsAt) return
    windows.set(id, { id, usedPercent, resetsAt, observedAt: retrievedAt })
  }
  for (const id of knownWindows) accept(id, limits[id])
  if (Array.isArray(limits.model_scoped)) {
    for (const entry of limits.model_scoped.slice(0, 24)) {
      if (!record(entry) || typeof entry.display_name !== "string") continue
      const code = /^(?:claude )?((?:opus|sonnet|fable|haiku)(?: [\d.]{1,12})?)$/i.exec(entry.display_name)?.[1]
      if (code) accept(`weekly:${code.toLowerCase().replace(" ", "-")}`, entry)
    }
  }

  let overage = previous?.overage
  const extra = limits.extra_usage
  const sawOverage = record(extra) && typeof extra.is_enabled === "boolean"
  if (sawOverage && record(extra) && typeof extra.is_enabled === "boolean") {
    const measured = {
      enabled: extra.is_enabled,
      limitMinor: minorUnits(extra.monthly_limit),
      usedMinor: minorUnits(extra.used_credits),
      usedPercent: percentage(extra.utilization),
      currency: typeof extra.currency === "string" && /^[A-Z]{3}$/.test(extra.currency) ? extra.currency : undefined,
    }
    if (!overage || Object.entries(measured).some(([key, value]) => overage?.[key as keyof Overage] !== value)) {
      overage = { ...measured, observedAt: retrievedAt }
    }
  }
  if (!sawWindow && !sawOverage) return undefined
  return { source: "claude-agent-sdk-experimental", retrievedAt, windows: [...windows.values()], overage }
}

/** Peek must be lookup-only. The eventual provider integration needs the registry's own compatible-session lease. */
export function createOwnedClaudeUsage(peekOwner: () => OwnedClaudeQuery | undefined, now = Date.now, timeoutMs = 4_000) {
  const snapshots = new WeakMap<OwnedClaudeQuery, { binding: object; query: UsageQuery; value: UsageReceipt }>()
  const inFlight = new WeakMap<OwnedClaudeQuery, { binding: object; query: UsageQuery; result: Promise<Result> }>()
  const ownerFor = (binding: object) => {
    try {
      const owner = peekOwner()
      return owner?.binding === binding && owner.state !== "retired" ? owner : undefined
    } catch {
      return undefined
    }
  }
  const sameOwner = (owner: OwnedClaudeQuery, binding: object, query: UsageQuery) => ownerFor(binding) === owner && owner.query === query && owner.state === "idle"
  const cached = (owner: OwnedClaudeQuery, binding: object, query: UsageQuery) => {
    const entry = snapshots.get(owner)
    return entry?.binding === binding && entry.query === query ? entry.value : undefined
  }

  return {
    peek(binding: object): UsageReceipt | undefined {
      const owner = ownerFor(binding)
      return owner ? cached(owner, binding, owner.query) : undefined
    },
    refresh(binding: object): Promise<Result> {
      const owner = ownerFor(binding)
      if (owner?.state !== "idle") return Promise.resolve(unavailable)
      const query = owner.query
      const read = query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET
      if (typeof read !== "function") return Promise.resolve(unavailable)
      const pending = inFlight.get(owner)
      if (pending) return pending.binding === binding && pending.query === query ? pending.result : Promise.resolve(unavailable)

      let expired = false
      let timer: ReturnType<typeof setTimeout> | undefined
      const limit = new Promise<Result>(resolve => {
        timer = setTimeout(() => { expired = true; resolve(timedOut) }, timeoutMs)
      })
      const work = Promise.resolve().then(async (): Promise<Result> => {
        if (!sameOwner(owner, binding, query)) return unavailable
        try {
          const reply = await read.call(query, { skipBehaviors: true })
          if (expired || !sameOwner(owner, binding, query)) return unavailable
          const value = project(reply, now(), cached(owner, binding, query))
          if (!value) return unavailable
          snapshots.set(owner, { binding, query, value })
          return { status: "ok", snapshot: value }
        } catch {
          return expired || !sameOwner(owner, binding, query) ? unavailable : failed
        }
      }).finally(() => {
        clearTimeout(timer)
        inFlight.delete(owner)
      })
      const result = Promise.race([limit, work])
      inFlight.set(owner, { binding, query, result })
      return result
    },
  }
}
