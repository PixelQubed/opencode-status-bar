/**
 * Reads allowance figures from the headers of a model response OpenCode already received. Reads headers only: the
 * body is never touched, so streaming is unaffected, and no request is ever made.
 *
 * Families (see docs/telemetry.md for the field references and what remains unverified):
 * - `anthropic-ratelimit-unified-<claim>-{utilization,reset,status}`: Claude subscription windows (5h, 7d, 7d_<model>).
 * - `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}`: Anthropic API limits.
 * - `x-codex-{primary,secondary}-{used-percent,window-minutes,reset-after-seconds,reset-at}`: ChatGPT plan windows.
 * - `x-ratelimit-{limit,remaining,reset}-{requests,tokens}`: OpenAI-style API limits, used by several providers.
 */
import { epochMs, kindFromSeconds, percent, usedFrom, type AllowanceWindow, type Throttle, type WindowKind } from "./allowance"

export type HeaderSource = Iterable<readonly [string, string]> | { forEach(callback: (value: string, key: string) => void): void }

export interface HeaderReading {
  readonly windows: AllowanceWindow[]
  readonly throttle?: Throttle
}

/** Lower-cased header map from a `Headers` object or name/value pairs. */
export function headerMap(source: HeaderSource): Map<string, string> {
  const map = new Map<string, string>()
  if (typeof (source as { forEach?: unknown }).forEach === "function" && !(Symbol.iterator in (source as object))) {
    ;(source as { forEach(callback: (value: string, key: string) => void): void }).forEach((value, key) => map.set(key.toLowerCase(), value))
    return map
  }
  for (const [key, value] of source as Iterable<readonly [string, string]>) map.set(key.toLowerCase(), value)
  return map
}

const num = (value: string | undefined): number | undefined => {
  if (value === undefined || value.trim() === "") return undefined
  const n = Number(value)
  return Number.isFinite(n) ? n : undefined
}

/** `1h2m3.5s`, `6m0s`, `20ms` or plain seconds, as milliseconds. */
export function durationMs(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const text = value.trim()
  const plain = num(text)
  if (plain !== undefined) return plain * 1000
  const re = /(\d+(?:\.\d+)?)(ms|h|m|s)/g
  let total = 0
  let consumed = 0
  for (const match of text.matchAll(re)) {
    const n = Number(match[1])
    const unit = match[2]
    total += unit === "h" ? n * 3_600_000 : unit === "m" ? n * 60_000 : unit === "s" ? n * 1000 : n
    consumed += match[0].length
  }
  return consumed === text.length && consumed > 0 ? total : undefined
}

/** A reset given as an absolute time: epoch seconds, epoch milliseconds or an RFC 3339 date. */
function absolute(value: string | undefined): number | undefined {
  if (value === undefined) return undefined
  const n = num(value)
  if (n !== undefined) return epochMs(n)
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

const claimKind = (claim: string): { kind: WindowKind; seconds?: number } => {
  if (/^5h(_|$)/.test(claim)) return { kind: "five-hour", seconds: 5 * 3600 }
  if (/^7d(_|$)/.test(claim)) return { kind: "weekly", seconds: 7 * 86_400 }
  if (/^1d(_|$)/.test(claim)) return { kind: "daily", seconds: 86_400 }
  return { kind: "other" }
}

function anthropicUnified(h: Map<string, string>, now: number, model?: string): AllowanceWindow[] {
  const claims = new Map<string, Map<string, string>>()
  for (const [key, value] of h) {
    const match = /^anthropic-ratelimit-unified-(.+)-(utilization|reset|status)$/.exec(key)
    if (!match) continue
    const claim = match[1]!
    // Overage is pay-as-you-go spending beyond the plan, not an allowance window.
    if (claim.startsWith("overage")) continue
    const fields = claims.get(claim) ?? new Map<string, string>()
    fields.set(match[2]!, value)
    claims.set(claim, fields)
  }
  const windows: AllowanceWindow[] = []
  for (const [claim, fields] of claims) {
    const raw = num(fields.get("utilization"))
    // Reported as a fraction of 1; a value above 1 can only be a percentage.
    const used = raw === undefined ? undefined : percent(raw <= 1 ? raw * 100 : raw)
    const status = fields.get("status")?.trim().toLowerCase()
    const { kind, seconds } = claimKind(claim)
    if (used === undefined && status === undefined) continue
    windows.push({
      id: `anthropic-unified:${claim}`,
      kind,
      scope: claim,
      windowSeconds: seconds,
      usedPercent: used,
      resetsAt: absolute(fields.get("reset")),
      limited: status === "rejected" ? true : undefined,
      status,
      observedAt: now,
      source: "response-headers",
      fields: [...fields.keys()].map(f => `anthropic-ratelimit-unified-${claim}-${f}`),
      model,
    })
  }
  return windows
}

function limitTriplets(
  h: Map<string, string>,
  pattern: RegExp,
  family: string,
  units: Record<string, AllowanceWindow["unit"]>,
  reset: (value: string | undefined) => number | undefined,
  now: number,
  model?: string,
): AllowanceWindow[] {
  const groups = new Map<string, Map<string, string>>()
  for (const [key, value] of h) {
    const match = pattern.exec(key)
    if (!match) continue
    const { field, resource } = match.groups as { field: string; resource: string }
    if (!(resource in units)) continue
    const group = groups.get(resource) ?? new Map<string, string>()
    group.set(field, key)
    groups.set(resource, group)
  }
  const windows: AllowanceWindow[] = []
  for (const [resource, keys] of groups) {
    const limit = num(h.get(keys.get("limit") ?? ""))
    const remaining = num(h.get(keys.get("remaining") ?? ""))
    if (limit === undefined && remaining === undefined) continue
    windows.push({
      id: `${family}:${resource}`,
      kind: "minute",
      scope: resource,
      limit,
      remaining,
      usedPercent: usedFrom(limit, remaining),
      unit: units[resource],
      resetsAt: reset(h.get(keys.get("reset") ?? "")),
      observedAt: now,
      source: "response-headers",
      fields: [...keys.values()],
      model,
    })
  }
  return windows
}

function codex(h: Map<string, string>, now: number, model?: string): AllowanceWindow[] {
  const windows: AllowanceWindow[] = []
  for (const slot of ["primary", "secondary"]) {
    const name = (field: string) => `x-codex-${slot}-${field}`
    const used = percent(num(h.get(name("used-percent"))))
    if (used === undefined) continue
    const minutes = num(h.get(name("window-minutes")))
    const seconds = minutes === undefined ? undefined : minutes * 60
    const after = num(h.get(name("reset-after-seconds")))
    const at = epochMs(num(h.get(name("reset-at"))))
    windows.push({
      id: `openai-codex:${slot}`,
      kind: kindFromSeconds(seconds),
      scope: slot,
      windowSeconds: seconds,
      usedPercent: used,
      resetsAt: at ?? (after === undefined ? undefined : now + after * 1000),
      observedAt: now,
      source: "response-headers",
      fields: ["used-percent", "window-minutes", "reset-after-seconds", "reset-at"].map(name).filter(f => h.has(f)),
      model,
    })
  }
  return windows
}

function retryAfter(h: Map<string, string>, now: number): number | undefined {
  const ms = num(h.get("retry-after-ms"))
  if (ms !== undefined) return ms
  const value = h.get("retry-after")
  if (value === undefined) return undefined
  const seconds = num(value)
  if (seconds !== undefined) return seconds * 1000
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined
}

/**
 * Every allowance window the headers report, and a throttle notice for a 429. A response without allowance headers
 * reads as nothing: it never clears what an earlier response reported.
 */
export function readHeaders(source: HeaderSource, input: { now: number; status?: number; model?: string }): HeaderReading {
  const h = headerMap(source)
  const { now, model } = input
  const windows = [
    ...anthropicUnified(h, now, model),
    ...limitTriplets(
      h,
      /^anthropic-ratelimit-(?<resource>requests|tokens|input-tokens|output-tokens)-(?<field>limit|remaining|reset)$/,
      "anthropic-api",
      { requests: "requests", tokens: "tokens", "input-tokens": "input-tokens", "output-tokens": "output-tokens" },
      absolute,
      now,
      model,
    ),
    ...codex(h, now, model),
    ...limitTriplets(
      h,
      /^x-ratelimit-(?<field>limit|remaining|reset)-(?<resource>requests|tokens)$/,
      "ratelimit",
      { requests: "requests", tokens: "tokens" },
      value => {
        const ms = durationMs(value)
        return ms === undefined ? undefined : now + ms
      },
      now,
      model,
    ),
  ]
  const throttle: Throttle | undefined =
    input.status === 429 ? { at: now, status: 429, retryAfterMs: retryAfter(h, now), model } : undefined
  return { windows, throttle }
}
