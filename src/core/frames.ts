/**
 * Reads allowance figures from frames of a model WebSocket OpenCode already receives (OpenAI's Responses socket, used
 * for ChatGPT sign-in). A frame is parsed only when its text mentions a rate or usage limit, and only up to 64 KiB, so
 * ordinary streaming frames cost one substring search. The frame itself is never changed.
 *
 * Accepted shapes (snake or camel case), found up to four levels deep:
 * - `rate_limits: { primary: {...}, secondary: {...} }` with `used_percent`, `window_minutes`, `resets_at` (epoch
 *   seconds) or `reset_after_seconds` / `resets_in_seconds`.
 * - an error object whose `code` or `type` is `usage_limit_reached` or `rate_limit_exceeded`, read as a throttle.
 */
import { epochMs, kindFromSeconds, percent, type AllowanceWindow, type Throttle } from "./allowance"

export const FRAME_LIMIT = 64 * 1024
const HINT = /rate_?limit|usage_?limit|ratelimit/i

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }
type Obj = { [key: string]: Json }

const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value)
const pick = (obj: Obj, ...names: string[]): Json | undefined => {
  for (const name of names) if (name in obj) return obj[name]
  return undefined
}
const n = (value: Json | undefined): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value)) ? Number(value) : undefined)

function find(value: Json, names: readonly string[], depth = 0): Obj | undefined {
  if (depth > 4 || !value || typeof value !== "object") return undefined
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = find(item, names, depth + 1)
      if (hit) return hit
    }
    return undefined
  }
  for (const name of names) if (isObj(value[name])) return value[name] as Obj
  for (const key of Object.keys(value)) {
    const hit = find(value[key]!, names, depth + 1)
    if (hit) return hit
  }
  return undefined
}

function slotWindow(slot: string, raw: Obj, now: number, model?: string): AllowanceWindow | undefined {
  const used = percent(n(pick(raw, "used_percent", "usedPercent")))
  if (used === undefined) return undefined
  const minutes = n(pick(raw, "window_minutes", "windowMinutes", "windowDurationMins"))
  const seconds = minutes === undefined ? undefined : minutes * 60
  const at = epochMs(n(pick(raw, "resets_at", "resetsAt", "reset_at")))
  const after = n(pick(raw, "reset_after_seconds", "resets_in_seconds", "resetsInSeconds", "resetAfterSeconds"))
  return {
    id: `openai-codex:${slot}`,
    kind: kindFromSeconds(seconds),
    scope: slot,
    windowSeconds: seconds,
    usedPercent: used,
    resetsAt: at ?? (after === undefined ? undefined : now + after * 1000),
    observedAt: now,
    source: "socket-frame",
    fields: Object.keys(raw).map(k => `rate_limits.${slot}.${k}`),
    model,
  }
}

export interface FrameReading {
  readonly windows: AllowanceWindow[]
  readonly throttle?: Throttle
}

export function readFrame(frame: string, input: { now: number; model?: string }): FrameReading | undefined {
  if (frame.length > FRAME_LIMIT || !HINT.test(frame)) return undefined
  let data: Json
  try {
    data = JSON.parse(frame) as Json
  } catch {
    return undefined
  }
  const { now, model } = input
  const windows: AllowanceWindow[] = []
  const limits = find(data, ["rate_limits", "rateLimits"])
  if (limits) {
    for (const slot of ["primary", "secondary"]) {
      const raw = limits[slot]
      if (!isObj(raw)) continue
      const window = slotWindow(slot, raw, now, model)
      if (window) windows.push(window)
    }
  }
  let throttle: Throttle | undefined
  const error = isObj(data) && isObj(data.error) ? data.error : isObj(data) && typeof data.type === "string" && /error/.test(data.type) ? data : undefined
  if (error) {
    const code = [pick(error, "code"), pick(error, "type")].find(v => typeof v === "string") as string | undefined
    if (code && /usage_limit_reached|rate_limit_exceeded/.test(code)) {
      const after = n(pick(error, "resets_in_seconds", "reset_after_seconds"))
      const message = pick(error, "message")
      throttle = { at: now, retryAfterMs: after === undefined ? undefined : after * 1000, message: typeof message === "string" ? message.slice(0, 200) : code, model }
    }
  }
  if (windows.length === 0 && !throttle) return undefined
  return { windows, throttle }
}
