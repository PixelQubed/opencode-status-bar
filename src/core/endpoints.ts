/**
 * Documented usage and balance endpoints that accept the API key OpenCode already holds for the provider. Each is one
 * GET to a fixed HTTPS address, read by the server part on a slow schedule; see docs/providers.md for the evidence.
 *
 * Boundaries, enforced here and in the service:
 * - only these addresses, only with the key of the provider's own integration, redirects refused;
 * - skipped when the provider is configured with another endpoint (the key may not belong to this one);
 * - the key is never stored, logged, returned or shown; error text is scrubbed of it;
 * - never a model request, and nothing is estimated: a figure is the provider's own, or there is none.
 * Pure parsers only, so they are tested without a network.
 */
import { percent, usedFrom, type AllowanceWindow, type Balance, type WindowKind } from "./allowance"

export const ENDPOINT_TIMEOUT_MS = 12_000
export const ENDPOINT_MAX_BYTES = 256 * 1024

export interface Figures {
  readonly windows: AllowanceWindow[]
  readonly balances: Balance[]
  /** The account answered but has nothing to show (a key without a credit limit). */
  readonly empty?: "no-limit"
}

export interface EndpointSource {
  readonly id: string
  /** The provider the figures are recorded under. */
  readonly providerID: string
  /** OpenCode provider ids that use this endpoint's key; the first one OpenCode knows decides the integration. */
  readonly providers: readonly string[]
  /** Used when OpenCode's provider record names no integration. */
  readonly integrationID: string
  readonly url: string
  /** A provider configured with a base URL on another host is skipped. */
  readonly hosts: readonly string[]
  readonly intervalMs: number
  parse(body: unknown, now: number): Figures
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)
const none: Figures = { windows: [], balances: [] }

/** OpenCode Go with an API key: `{ usage: { rolling, weekly, monthly } }`, each `{ percent, status, resetsAt }`. */
export function parseGoUsage(body: unknown, now: number): Figures {
  const usage = isObj(body) && isObj(body.usage) ? body.usage : undefined
  if (!usage) return none
  const windows: AllowanceWindow[] = []
  for (const name of ["rolling", "weekly", "monthly"] as const) {
    const w = usage[name]
    if (!isObj(w)) continue
    const used = percent(num(w.percent))
    if (used === undefined) continue
    const resets = typeof w.resetsAt === "string" ? Date.parse(w.resetsAt) : num(w.resetsAt)
    windows.push({
      id: `opencode-go:${name}`,
      kind: name,
      scope: `go-${name}`,
      usedPercent: used,
      limited: used >= 100 || w.status === "rate-limited" ? true : undefined,
      resetsAt: resets !== undefined && Number.isFinite(resets) ? (resets < 1e11 ? resets * 1000 : resets) : undefined,
      observedAt: now,
      source: "provider-endpoint",
      basis: "reported",
      fields: [`usage.${name}.percent`, `usage.${name}.resetsAt`],
    })
  }
  return { windows, balances: [] }
}

/** The next reset of an OpenRouter key limit: midnight UTC, Mondays for weekly, the first of the month (documented). */
export function openRouterReset(period: string, now: number): number | undefined {
  const d = new Date(now)
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  if (period === "daily") return midnight + 86_400_000
  if (period === "weekly") {
    const days = (8 - d.getUTCDay()) % 7 || 7
    return midnight + days * 86_400_000
  }
  if (period === "monthly") return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)
  return undefined
}

/**
 * OpenRouter `GET /api/v1/key`: `{ data: { limit, limit_remaining, limit_reset, usage, ... } }`, amounts in US dollars
 * of credit. A key without a limit has nothing to show as an allowance; its spending is consumption, not a quota.
 */
export function parseOpenRouterKey(body: unknown, now: number): Figures {
  const data = isObj(body) && isObj(body.data) ? body.data : undefined
  if (!data) return none
  const limit = num(data.limit)
  if (limit === undefined || limit <= 0) return { ...none, empty: "no-limit" }
  const remaining = num(data.limit_remaining)
  const period = typeof data.limit_reset === "string" ? data.limit_reset.toLowerCase() : undefined
  const kinds: Record<string, WindowKind> = { daily: "daily", weekly: "weekly", monthly: "monthly" }
  const resetsAt = period ? openRouterReset(period, now) : undefined
  return {
    windows: [
      {
        id: "openrouter:key-limit",
        kind: (period && kinds[period]) || "budget",
        scope: period ? `credit-${period}` : "credit",
        limit,
        remaining: remaining === undefined ? undefined : Math.max(0, remaining),
        usedPercent: usedFrom(limit, remaining === undefined ? undefined : Math.max(0, remaining)),
        unit: "usd",
        limited: remaining !== undefined && remaining <= 0 ? true : undefined,
        resetsAt,
        resetBasis: resetsAt !== undefined ? "calculated" : undefined,
        observedAt: now,
        source: "provider-endpoint",
        basis: "reported",
        fields: ["data.limit", "data.limit_remaining", "data.limit_reset"],
      },
    ],
    balances: [],
  }
}

/** DeepSeek `GET /user/balance`: `{ is_available, balance_infos: [{ currency, total_balance, ... }] }` (amounts as strings). */
export function parseDeepSeekBalance(body: unknown, now: number): Figures {
  if (!isObj(body) || !Array.isArray(body.balance_infos)) return none
  const balances: Balance[] = []
  for (const info of body.balance_infos.slice(0, 4)) {
    if (!isObj(info) || typeof info.currency !== "string" || !/^[A-Z]{3}$/.test(info.currency)) continue
    const amount = num(info.total_balance)
    if (amount === undefined) continue
    balances.push({
      id: `deepseek:${info.currency}`,
      amount,
      currency: info.currency,
      exhausted: body.is_available === false || amount <= 0 ? true : undefined,
      observedAt: now,
      source: "provider-endpoint",
      basis: "reported",
      fields: ["is_available", "balance_infos[].total_balance", "balance_infos[].currency"],
    })
  }
  return { windows: [], balances }
}

/** Moonshot `GET /v1/users/me/balance` on api.moonshot.ai: `{ data: { available_balance, voucher_balance, cash_balance } }` in US dollars. */
export function parseMoonshotBalance(body: unknown, now: number): Figures {
  const data = isObj(body) && isObj(body.data) ? body.data : undefined
  const amount = num(data?.available_balance)
  if (amount === undefined) return none
  return {
    windows: [],
    balances: [{ id: "moonshot:available", amount, currency: "USD", exhausted: amount <= 0 ? true : undefined, observedAt: now, source: "provider-endpoint", basis: "reported", fields: ["data.available_balance"] }],
  }
}

/** Vercel AI Gateway `GET /v1/credits`: `{ balance, total_used }` in US dollars. */
export function parseVercelCredits(body: unknown, now: number): Figures {
  const amount = isObj(body) ? num(body.balance) : undefined
  if (amount === undefined) return none
  return {
    windows: [],
    balances: [{ id: "vercel:credits", amount, currency: "USD", exhausted: amount <= 0 ? true : undefined, observedAt: now, source: "provider-endpoint", basis: "reported", fields: ["balance"] }],
  }
}

export const ENDPOINTS: readonly EndpointSource[] = [
  // OpenCode's server makes this same request for a Go connection; recorded with OpenCode's own figures, and skipped
  // while OpenCode's usage route already reports Go.
  { id: "opencode-go", providerID: "opencode", providers: ["opencode-go"], integrationID: "opencode-go", url: "https://opencode.ai/zen/go/v1/usage", hosts: ["opencode.ai"], intervalMs: 5 * 60_000, parse: parseGoUsage },
  { id: "openrouter", providerID: "openrouter", providers: ["openrouter"], integrationID: "openrouter", url: "https://openrouter.ai/api/v1/key", hosts: ["openrouter.ai"], intervalMs: 10 * 60_000, parse: parseOpenRouterKey },
  { id: "deepseek", providerID: "deepseek", providers: ["deepseek"], integrationID: "deepseek", url: "https://api.deepseek.com/user/balance", hosts: ["api.deepseek.com"], intervalMs: 15 * 60_000, parse: parseDeepSeekBalance },
  { id: "moonshot", providerID: "moonshotai", providers: ["moonshotai"], integrationID: "moonshotai", url: "https://api.moonshot.ai/v1/users/me/balance", hosts: ["api.moonshot.ai"], intervalMs: 15 * 60_000, parse: parseMoonshotBalance },
  { id: "vercel", providerID: "vercel", providers: ["vercel", "vercel-ai-gateway"], integrationID: "vercel", url: "https://ai-gateway.vercel.sh/v1/credits", hosts: ["ai-gateway.vercel.sh"], intervalMs: 15 * 60_000, parse: parseVercelCredits },
]

/** Whether a configured base URL points at one of the endpoint's documented hosts (no base URL: the default host). */
export function sameHost(baseURL: unknown, hosts: readonly string[]): boolean {
  if (baseURL === undefined || baseURL === null || baseURL === "") return true
  if (typeof baseURL !== "string") return false
  try {
    const url = new URL(baseURL)
    return url.protocol === "https:" && hosts.includes(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Text that is safe to show: the secret removed, control characters flattened, length capped. */
export function scrub(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) if (secret.length >= 6) out = out.split(secret).join("[redacted]")
  return out
    .replace(/(bearer|key|token|authorization)[\s:=]+[\w.~+/-]{8,}/gi, "$1 [redacted]")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 140)
}
