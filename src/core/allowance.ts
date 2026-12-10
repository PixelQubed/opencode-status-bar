/**
 * The allowance model shared by the server capture and the window.
 *
 * An allowance window is only ever built from values a provider or OpenCode reported. Nothing here estimates a
 * percentage: a window without a reported or exactly derivable figure keeps `usedPercent` undefined, and the window
 * shows what it does know (a reset time, an exhausted flag) instead.
 */

/** How long a window lasts, as the provider names it or as its length implies. */
export type WindowKind = "five-hour" | "daily" | "weekly" | "monthly" | "rolling" | "minute" | "cooldown" | "budget" | "other"

/** Where an observation came from. Shown in the detail view, so the user can judge it. */
export type SourceKind =
  | "response-headers" // headers of a model response OpenCode received
  | "socket-frame" // a frame of a model WebSocket OpenCode received
  | "session-event" // an event OpenCode recorded for a session (Claude Agent's rate-limit metadata, a retry)
  | "opencode-usage" // OpenCode's own usage endpoint (Go allowance and Console budgets)
  | "acp-cooldown" // the Antigravity ACP plugin's quota cooldown
  | "provider-endpoint" // a provider's documented usage or balance endpoint, read with the key OpenCode holds
  | "local-tool" // a coding-agent CLI's documented usage read, with its own sign-in (core/cli.ts)
  | "contributed" // another plugin published it through the telemetry contract
  | "provider-usage" // 0.1.x: a direct usage read; kept so stored figures still load

/**
 * How a figure was arrived at. Never blended: a window has one basis.
 * - observed: read from traffic or state OpenCode already had (headers, frames, session events, a plugin's state);
 * - reported: a usage or balance figure a provider or OpenCode's server published for the account;
 * - calculated: derived exactly from reported figures by a documented rule (never from token counts);
 * - configured: a limit someone set, with the reported spend against it;
 * - estimated: a contributor's projection, labelled as such; Status Bar itself never estimates.
 */
export type Basis = "observed" | "reported" | "calculated" | "configured" | "estimated"

export interface AllowanceWindow {
  /** Stable within a provider, e.g. `anthropic-unified:5h`. */
  readonly id: string
  readonly kind: WindowKind
  /** Provider wording of the window, e.g. `7d_opus`, when it is more specific than `kind`. */
  readonly scope?: string
  /** The window's length in seconds, when reported. */
  readonly windowSeconds?: number
  /** Percentage used, 0–100, as reported or derived exactly from reported remaining and limit. */
  readonly usedPercent?: number
  readonly remaining?: number
  readonly limit?: number
  readonly unit?: "requests" | "tokens" | "input-tokens" | "output-tokens" | "usd"
  /** When the window resets, epoch milliseconds. */
  readonly resetsAt?: number
  /** The provider said this window is exhausted or rejecting requests. */
  readonly limited?: boolean
  /** Provider status word, e.g. `allowed_warning`. */
  readonly status?: string
  /** Time of the evidence in epoch milliseconds. Reading a cached value does not change it. */
  readonly observedAt: number
  /** When the provider observed this figure, if supplied, in epoch milliseconds. */
  readonly providerObservedAt?: number
  /** When the source retrieved the figure, in epoch milliseconds. This is not an observation clock. */
  readonly retrievedAt?: number
  readonly source: SourceKind
  /** The raw header or field names the window was read from. */
  readonly fields: readonly string[]
  /** The model whose response carried the observation. */
  readonly model?: string
  /** How the figure was arrived at; absent in figures stored by 0.1.x, where the source implies it. */
  readonly basis?: Basis
  /** Set when the reset time was calculated from a documented rule rather than reported. */
  readonly resetBasis?: "calculated"
}

/** Money or credit left on an account: never a percentage, and never confused with an allowance window. */
export interface Balance {
  /** Stable within a provider, e.g. `deepseek:USD`. */
  readonly id: string
  readonly amount: number
  /** ISO 4217 code, or `credits` for a provider's own unit. */
  readonly currency: string
  /** The provider said the balance does not cover further use. */
  readonly exhausted?: boolean
  /** Time of the evidence in epoch milliseconds. Reading a cached value does not change it. */
  readonly observedAt: number
  /** When the provider observed this figure, if supplied, in epoch milliseconds. */
  readonly providerObservedAt?: number
  /** When the source retrieved the figure, in epoch milliseconds. This is not an observation clock. */
  readonly retrievedAt?: number
  readonly source: SourceKind
  readonly basis: Basis
  readonly fields: readonly string[]
}

/** A provider's own throttling notice (HTTP 429 or a retry delay), kept apart from allowance windows. */
export interface Throttle {
  readonly at: number
  readonly status?: number
  readonly retryAfterMs?: number
  readonly message?: string
  readonly model?: string
  /**
   * The provider refused because the plan's usage limit is reached (OpenAI's documented Sign in with ChatGPT code
   * `subscription_sharing_usage_limit_exceeded`). It names no window and no reset time, and none is assumed.
   */
  readonly planLimit?: boolean
}

export interface ProviderAllowance {
  readonly providerID: string
  readonly windows: readonly AllowanceWindow[]
  readonly throttle?: Throttle
  readonly updatedAt: number
}

/** What the server part has seen of one provider's responses since it started: counts and header names, never values. */
export interface Seen {
  readonly providerID: string
  readonly responses: number
  readonly frames: number
  /** Responses and frames that carried an allowance figure. */
  readonly matched: number
  readonly lastAt: number
  /** Names of rate-limit-looking headers on responses that carried no figure this plugin understands. */
  readonly hints: readonly string[]
}

export interface Snapshot {
  readonly version: 1
  readonly revision: number
  readonly capture: boolean
  readonly providers: readonly ProviderAllowance[]
  readonly seen?: readonly Seen[]
  /** Opt-in active usage reads: whether they are on, and the last attempt per source. */
  readonly active?: { readonly enabled: boolean; readonly results: readonly ActiveResultView[]; readonly codexPath: string; readonly codexFound: boolean }
}

export interface ActiveResultView {
  readonly id: string
  readonly name: string
  readonly at: number
  readonly state: "ok" | "none" | "error"
  readonly message: string
}

/**
 * What the bar says about a window.
 * - `unknown`: no figure was ever reported (unavailable).
 * - `expired`: the window has reset since its figure was observed: the figure describes a window that is over, and the
 *   current share is unknown until a new figure arrives (a reset never means the whole allowance is left).
 * - `stale`: the figure is older than the stale limit, its window still running.
 * - `exhausted`: the provider reported it exhausted, rejecting, or at 100 %.
 * - `warning`: at or above the warning threshold, or the provider said it is close.
 * - `ok`: reported and below the threshold.
 */
export type AllowanceState = "unknown" | "expired" | "stale" | "exhausted" | "warning" | "ok"

export interface ClassifyOptions {
  readonly now: number
  readonly staleAfterMs: number
  readonly warnAt: number
}

/** When the evidence was observed, using the provider's timestamp where available. */
export function evidenceTime(figure: Partial<Pick<AllowanceWindow, "providerObservedAt" | "observedAt">>): number | undefined {
  return figure.providerObservedAt ?? figure.observedAt
}

export function classify(window: AllowanceWindow | undefined, options: ClassifyOptions): AllowanceState {
  if (!window) return "unknown"
  // A window that has reset since it was observed no longer describes the present, whatever it said.
  if (window.resetsAt !== undefined && window.resetsAt <= options.now) return "expired"
  const at = evidenceTime(window)
  if (at === undefined || !Number.isFinite(at) || at > options.now) return "unknown"
  if (options.now - at > options.staleAfterMs) return "stale"
  if (window.limited || (window.usedPercent !== undefined && window.usedPercent >= 100) || window.remaining === 0) return "exhausted"
  if (window.usedPercent === undefined && window.status === undefined) return "unknown"
  if (window.status === "allowed_warning") return "warning"
  if (window.usedPercent !== undefined && window.usedPercent >= options.warnAt) return "warning"
  return "ok"
}

/**
 * A balance has no percentage and no threshold: it is exhausted when the provider says so (or it is at or below
 * zero), stale when old, and otherwise simply shown.
 */
export function classifyBalance(balance: Balance | undefined, options: ClassifyOptions): AllowanceState {
  if (!balance) return "unknown"
  const at = evidenceTime(balance)
  if (at === undefined || !Number.isFinite(at) || at > options.now) return "unknown"
  if (options.now - at > options.staleAfterMs) return "stale"
  if (balance.exhausted || balance.amount <= 0) return "exhausted"
  return "ok"
}

/** The window has reset since its figure was observed: the figure describes a window that is over. */
export function hasReset(window: AllowanceWindow, now: number): boolean {
  return window.resetsAt !== undefined && window.resetsAt <= now
}

/** Severity order for choosing what a compact chip shows first. */
const rank: Record<AllowanceState, number> = { exhausted: 4, warning: 3, ok: 2, stale: 1, expired: 0, unknown: 0 }

/**
 * The window a compact chip leads with: the most severe current one, then the most used, then the shortest. A window
 * that has reset since it was seen comes last, so an old figure from a window that is over never leads a running one.
 */
export function headline(windows: readonly AllowanceWindow[], options: ClassifyOptions): AllowanceWindow | undefined {
  const order = (w: AllowanceWindow) => [hasReset(w, options.now) ? -1 : rank[classify(w, options)], w.usedPercent ?? -1, -(w.windowSeconds ?? Number.MAX_SAFE_INTEGER)] as const
  return [...windows].sort((a, b) => {
    const x = order(a)
    const y = order(b)
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (y[i] as number) - (x[i] as number)
    return 0
  })[0]
}

/** Display order of windows in the detail view: shortest first, then by id. */
export function ordered(windows: readonly AllowanceWindow[]): AllowanceWindow[] {
  const weight: Record<WindowKind, number> = { cooldown: 0, minute: 1, "five-hour": 2, rolling: 3, daily: 4, weekly: 5, monthly: 6, budget: 7, other: 8 }
  return [...windows].sort((a, b) => weight[a.kind] - weight[b.kind] || (a.windowSeconds ?? 0) - (b.windowSeconds ?? 0) || a.id.localeCompare(b.id))
}

/** Clamps a reported percentage into 0–100 and rounds to one decimal place; undefined for anything not finite. */
export function percent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10
}

/** The used percentage implied exactly by a reported limit and remaining amount. */
export function usedFrom(limit: number | undefined, remaining: number | undefined): number | undefined {
  if (limit === undefined || remaining === undefined || !(limit > 0) || remaining < 0) return undefined
  return percent(((limit - remaining) / limit) * 100)
}

/** The kind a window length implies, in seconds. */
export function kindFromSeconds(seconds: number | undefined): WindowKind {
  if (seconds === undefined) return "other"
  if (seconds <= 120) return "minute"
  if (Math.abs(seconds - 5 * 3600) <= 60) return "five-hour"
  if (Math.abs(seconds - 86_400) <= 3600) return "daily"
  if (Math.abs(seconds - 7 * 86_400) <= 3600) return "weekly"
  if (seconds >= 28 * 86_400 && seconds <= 31 * 86_400) return "monthly"
  return "other"
}

/** Epoch milliseconds from a value that may be seconds or milliseconds since the epoch. */
export function epochMs(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value) || value <= 0) return undefined
  // Seconds stay below 1e11 until the year 5138; milliseconds have been above 1e12 since 2001.
  return value < 1e11 ? Math.round(value * 1000) : Math.round(value)
}
