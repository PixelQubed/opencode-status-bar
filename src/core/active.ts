/**
 * Active usage reads: the opt-in way to learn a plan's usage when no response has carried it. The server part reads a
 * connected account's credential from OpenCode's own store and makes one GET to that provider's usage endpoint.
 *
 * Boundaries, enforced here and in `src/active.ts`:
 * - a fixed allowlist of endpoints below; nothing else is ever requested, and redirects are refused;
 * - the credential stays in the server part: it is sent only to its own endpoint, never stored, logged, returned over
 *   RPC or shown, and error text is scrubbed of it;
 * - never a model request: these are usage reads, one per source every few minutes, shared by every window;
 * - nothing is estimated: a figure is the provider's own, or there is none.
 * Pure functions only, so the parsing is tested without a network.
 */
import { epochMs, kindFromSeconds, percent, type AllowanceWindow } from "./allowance"

export const ACTIVE_INTERVAL_MS = 5 * 60_000
export const ACTIVE_MIN_GAP_MS = 60_000
export const ACTIVE_TIMEOUT_MS = 12_000
export const ACTIVE_MAX_BYTES = 256 * 1024

export interface ActiveSource {
  readonly id: string
  /** Display name for the diagnostics line. */
  readonly name: string
  /** The OpenCode integration whose connection supplies the credential. */
  readonly integrationID: string
  /** The credential type that can read this endpoint; anything else is skipped, not guessed at. */
  readonly credential: "key" | "oauth"
  readonly url: string
  /** The provider id the figures are recorded under. */
  readonly providerID: string
  parse(body: unknown, now: number): AllowanceWindow[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)

/** OpenCode Go with an API key: `{ usage: { rolling, weekly, monthly } }`, each `{ percent, status, resetsAt }`. */
export function parseGoUsage(body: unknown, now: number): AllowanceWindow[] {
  const usage = isObj(body) && isObj(body.usage) ? body.usage : undefined
  if (!usage) return []
  const windows: AllowanceWindow[] = []
  for (const name of ["rolling", "weekly", "monthly"] as const) {
    const w = usage[name]
    if (!isObj(w)) continue
    const used = percent(num(w.percent))
    if (used === undefined) continue
    const resets = typeof w.resetsAt === "string" ? Date.parse(w.resetsAt) : NaN
    windows.push({
      id: `opencode-go:${name}`,
      kind: name,
      scope: `go-${name}`,
      usedPercent: used,
      limited: used >= 100 || w.status === "rate-limited" ? true : undefined,
      resetsAt: Number.isFinite(resets) ? resets : undefined,
      observedAt: now,
      source: "provider-usage",
      fields: [`usage.${name}.percent`, `usage.${name}.resetsAt`],
    })
  }
  return windows
}

/** ChatGPT plan usage: `{ rate_limit: { primary_window, secondary_window } }`, each with used_percent and a window length. */
export function parseChatgptUsage(body: unknown, now: number): AllowanceWindow[] {
  const limit = isObj(body) && isObj(body.rate_limit) ? body.rate_limit : undefined
  if (!limit) return []
  const windows: AllowanceWindow[] = []
  for (const slot of ["primary", "secondary"] as const) {
    const w = limit[`${slot}_window`]
    if (!isObj(w)) continue
    const used = percent(num(w.used_percent))
    if (used === undefined) continue
    const seconds = num(w.limit_window_seconds)
    const after = num(w.reset_after_seconds)
    const at = epochMs(num(w.reset_at))
    windows.push({
      // The same id the response headers use, so a direct read and a header observation replace each other.
      id: `openai-codex:${slot}`,
      kind: kindFromSeconds(seconds),
      scope: slot,
      windowSeconds: seconds,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: at ?? (after === undefined ? undefined : now + after * 1000),
      observedAt: now,
      source: "provider-usage",
      fields: [`rate_limit.${slot}_window.used_percent`, `rate_limit.${slot}_window.reset_at`],
    })
  }
  return windows
}

export const SOURCES: readonly ActiveSource[] = [
  { id: "opencode-go", name: "OpenCode Go", integrationID: "opencode-go", credential: "key", url: "https://opencode.ai/zen/go/v1/usage", providerID: "opencode", parse: parseGoUsage },
  { id: "chatgpt", name: "ChatGPT plan", integrationID: "openai", credential: "oauth", url: "https://chatgpt.com/backend-api/wham/usage", providerID: "openai", parse: parseChatgptUsage },
]

/** One source's last attempt, as shown in the diagnostics. Never contains a credential. */
export interface ActiveResult {
  readonly id: string
  readonly name: string
  readonly at: number
  /** `ok`, `none` (not connected or a credential type this read cannot use) or `error`. */
  readonly state: "ok" | "none" | "error"
  readonly message: string
}

/** Text that is safe to show: the secret removed, control characters flattened, length capped. */
export function scrub(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) if (secret.length >= 6) out = out.split(secret).join("[redacted]")
  return out.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)
}
