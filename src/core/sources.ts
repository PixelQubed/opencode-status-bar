/**
 * Adapters from telemetry OpenCode or another plugin already exposes into allowance windows, and validation of the
 * server part's snapshot as the window receives it. All pure.
 */
import { epochMs, percent, usedFrom, type AllowanceWindow, type ProviderAllowance, type Seen, type Snapshot, type WindowKind } from "./allowance"

/** The provider id under which OpenCode's own Go allowance and Console budgets are listed. */
export const OPENCODE_PROVIDER = "opencode"
/** The Antigravity ACP plugin's provider id. */
export const ANTIGRAVITY_PROVIDER = "antigravity-acp"

interface Meter {
  readonly percent: number
  readonly limited: boolean
  readonly resetsAt: number
}

/** The shape of OpenCode's `UsageLimitsInfo` this adapter reads (2.4.5). */
export interface UsageLimits {
  readonly go?: { readonly rolling?: Meter; readonly weekly?: Meter; readonly monthly?: Meter }
  readonly budgets?: readonly {
    readonly id: string
    readonly limit: number
    readonly spent: number
    readonly resetsAt: number
    readonly per?: string
    readonly scope?: string
  }[]
}

/** OpenCode Go meters and Console budgets, exactly as the server reported them. */
export function fromUsageLimits(info: UsageLimits | null | undefined, observedAt: number): AllowanceWindow[] {
  if (!info) return []
  const windows: AllowanceWindow[] = []
  const kinds: Record<string, WindowKind> = { rolling: "rolling", weekly: "weekly", monthly: "monthly" }
  for (const name of ["rolling", "weekly", "monthly"] as const) {
    const meter = info.go?.[name]
    if (!meter || typeof meter.percent !== "number") continue
    windows.push({
      id: `opencode-go:${name}`,
      kind: kinds[name]!,
      scope: `go-${name}`,
      usedPercent: percent(meter.percent),
      limited: meter.limited === true ? true : undefined,
      resetsAt: epochMs(meter.resetsAt),
      observedAt,
      source: "opencode-usage",
      fields: [`go.${name}.percent`, `go.${name}.limited`, `go.${name}.resetsAt`],
    })
  }
  for (const budget of info.budgets ?? []) {
    if (typeof budget.limit !== "number" || typeof budget.spent !== "number") continue
    windows.push({
      id: `opencode-budget:${budget.id}`,
      kind: "budget",
      scope: "budget",
      limit: budget.limit,
      remaining: Math.max(0, budget.limit - budget.spent),
      usedPercent: usedFrom(budget.limit, Math.max(0, budget.limit - budget.spent)),
      unit: "usd",
      limited: budget.spent >= budget.limit && budget.limit > 0 ? true : undefined,
      resetsAt: epochMs(budget.resetsAt),
      observedAt,
      source: "opencode-usage",
      fields: [`budgets[${budget.id}].limit`, `budgets[${budget.id}].spent`, `budgets[${budget.id}].resetsAt`],
    })
  }
  return windows
}

/** The Antigravity ACP plugin's per-session state, as far as this bar reads it. */
export interface AcpState {
  readonly cooldownUntil?: number | null
  readonly lastError?: string | null
}

/**
 * An exhausted window while the Antigravity plugin holds a quota cooldown. The plugin reports no percentages, so
 * outside a cooldown there is nothing to show and the allowance stays unknown.
 */
export function fromAcpState(state: AcpState | undefined, now: number): AllowanceWindow[] {
  const until = state?.cooldownUntil
  if (typeof until !== "number" || until <= now) return []
  return [
    {
      id: "antigravity:cooldown",
      kind: "cooldown",
      scope: "cooldown",
      limited: true,
      resetsAt: until,
      status: typeof state?.lastError === "string" ? state.lastError.slice(0, 180) : undefined,
      observedAt: now,
      source: "acp-cooldown",
      fields: ["cooldownUntil", "lastError"],
    },
  ]
}

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

function window(value: unknown): AllowanceWindow | undefined {
  if (!isObj(value)) return undefined
  if (typeof value.id !== "string" || typeof value.kind !== "string" || typeof value.observedAt !== "number" || typeof value.source !== "string") return undefined
  const optNum = (key: string) => (typeof value[key] === "number" && Number.isFinite(value[key]) ? (value[key] as number) : undefined)
  return {
    id: value.id,
    kind: value.kind as WindowKind,
    scope: typeof value.scope === "string" ? value.scope : undefined,
    windowSeconds: optNum("windowSeconds"),
    usedPercent: percent(optNum("usedPercent")),
    remaining: optNum("remaining"),
    limit: optNum("limit"),
    unit: typeof value.unit === "string" ? (value.unit as AllowanceWindow["unit"]) : undefined,
    resetsAt: optNum("resetsAt"),
    limited: value.limited === true ? true : undefined,
    status: typeof value.status === "string" ? value.status : undefined,
    observedAt: value.observedAt,
    source: value.source as AllowanceWindow["source"],
    fields: Array.isArray(value.fields) ? value.fields.filter((f): f is string => typeof f === "string") : [],
    model: typeof value.model === "string" ? value.model : undefined,
  }
}

/** The server part's snapshot, keeping only well-formed providers and windows. */
export function parseSnapshot(value: unknown): Snapshot | undefined {
  if (!isObj(value) || value.version !== 1 || !Array.isArray(value.providers)) return undefined
  const providers: ProviderAllowance[] = []
  for (const p of value.providers) {
    if (!isObj(p) || typeof p.providerID !== "string" || !Array.isArray(p.windows)) continue
    const throttle = isObj(p.throttle) && typeof p.throttle.at === "number" ? (p.throttle as unknown as ProviderAllowance["throttle"]) : undefined
    providers.push({
      providerID: p.providerID,
      windows: p.windows.map(window).filter((w): w is AllowanceWindow => w !== undefined),
      throttle,
      updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
    })
  }
  const seen: Seen[] = []
  for (const s of Array.isArray(value.seen) ? value.seen : []) {
    if (!isObj(s) || typeof s.providerID !== "string") continue
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
    seen.push({ providerID: s.providerID, responses: n(s.responses), frames: n(s.frames), matched: n(s.matched), lastAt: n(s.lastAt), hints: Array.isArray(s.hints) ? s.hints.filter((h): h is string => typeof h === "string").slice(0, 20) : [] })
  }
  const activeRaw = isObj(value.active) ? value.active : undefined
  const active = activeRaw
    ? {
        enabled: activeRaw.enabled === true,
        codexPath: typeof activeRaw.codexPath === "string" ? activeRaw.codexPath.slice(0, 400) : "",
        codexFound: activeRaw.codexFound === true,
        results: (Array.isArray(activeRaw.results) ? activeRaw.results : [])
          .filter(isObj)
          .filter(r => typeof r.id === "string" && typeof r.name === "string")
          .map(r => ({
            id: r.id as string,
            name: r.name as string,
            at: typeof r.at === "number" ? r.at : 0,
            state: r.state === "ok" || r.state === "none" ? (r.state as "ok" | "none") : ("error" as const),
            message: typeof r.message === "string" ? r.message.slice(0, 140) : "",
          })),
      }
    : undefined
  return { version: 1, revision: typeof value.revision === "number" ? value.revision : 0, capture: value.capture !== false, providers, seen: Array.isArray(value.seen) ? seen : undefined, active }
}

/** The family of a provider id, for grouping OpenAI and Anthropic variants such as `openai-oauth`. */
export function family(providerID: string): string {
  const id = providerID.toLowerCase()
  if (id.startsWith("openai") || id === "chatgpt" || id.startsWith("codex")) return "openai"
  if (id.startsWith("anthropic") || id.startsWith("claude")) return "anthropic"
  if (id.startsWith("antigravity") || id === "google-agy") return "antigravity"
  if (id === OPENCODE_PROVIDER || id.startsWith("opencode")) return "opencode"
  return id
}
