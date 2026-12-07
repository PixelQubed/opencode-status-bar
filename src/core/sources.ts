/**
 * Adapters from telemetry OpenCode or another plugin already exposes into allowance windows, and validation of the
 * server part's snapshot as the window receives it. All pure.
 */
import { epochMs, percent, usedFrom, type AllowanceWindow, type ProviderAllowance, type Seen, type Snapshot, type WindowKind } from "./allowance"
import { DEFAULT_ACCOUNT, parseSeen, parseThrottle, parseWindow, type TelemetryState } from "./telemetry"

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
  /** The Console workspace the figures belong to: the account of this source. */
  readonly workspace?: { readonly id: string; readonly name?: string }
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
      basis: "reported",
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
      basis: "configured",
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
      basis: "observed",
      fields: ["cooldownUntil", "lastError"],
    },
  ]
}

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** A 0.1.x server part's snapshot (version 1), keeping only well-formed providers and windows. */
export function parseSnapshot(value: unknown): Snapshot | undefined {
  if (!isObj(value) || value.version !== 1 || !Array.isArray(value.providers)) return undefined
  const providers: ProviderAllowance[] = []
  for (const p of value.providers) {
    if (!isObj(p) || typeof p.providerID !== "string" || !Array.isArray(p.windows)) continue
    providers.push({
      providerID: p.providerID,
      windows: p.windows.map(parseWindow).filter((w): w is AllowanceWindow => w !== undefined),
      throttle: parseThrottle(p.throttle),
      updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
    })
  }
  const seen: Seen[] = parseSeen(value.seen)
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

/** A 0.1.x snapshot as a version 2 state: every figure current, no accounts, no source health. */
export function legacyState(snapshot: Snapshot): TelemetryState {
  return {
    version: 2,
    revision: snapshot.revision,
    capture: snapshot.capture,
    providers: snapshot.providers.map(p => ({ providerID: p.providerID, account: { key: DEFAULT_ACCOUNT }, current: true, windows: p.windows, balances: [], throttle: p.throttle, updatedAt: p.updatedAt })),
    sources: [],
    seen: snapshot.seen ?? [],
    settings: { endpoints: false, tools: snapshot.active?.enabled === true, codexPath: snapshot.active?.codexPath ?? "", codexFound: snapshot.active?.codexFound === true },
  }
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
