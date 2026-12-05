import { describe, expect, test } from "bun:test"
import { FRAME_LIMIT, readFrame } from "../src/core/frames"

const now = Date.UTC(2026, 11, 5, 12, 0, 0)

describe("socket frames", () => {
  test("ordinary streaming frames are not parsed", () => {
    expect(readFrame(JSON.stringify({ type: "response.output_text.delta", delta: "hello" }), { now })).toBeUndefined()
  })

  test("reads nested rate_limits in snake case", () => {
    const frame = JSON.stringify({
      type: "codex.rate_limits",
      rate_limits: {
        primary: { used_percent: 30, window_minutes: 300, resets_at: Math.floor(now / 1000) + 120 },
        secondary: { used_percent: 4, window_minutes: 10080, reset_after_seconds: 3600 },
      },
    })
    const reading = readFrame(frame, { now, model: "gpt" })!
    expect(reading.windows.map(w => [w.id, w.kind, w.usedPercent, w.resetsAt, w.source])).toEqual([
      ["openai-codex:primary", "five-hour", 30, now + 120_000, "socket-frame"],
      ["openai-codex:secondary", "weekly", 4, now + 3_600_000, "socket-frame"],
    ])
  })

  test("reads camel case deeper in the frame", () => {
    const frame = JSON.stringify({ event: { payload: { rateLimits: { primary: { usedPercent: 99.6, windowMinutes: 300 } } } } })
    expect(readFrame(frame, { now })!.windows[0]).toMatchObject({ usedPercent: 99.6, kind: "five-hour" })
  })

  test("a slot without a percentage is not invented", () => {
    const frame = JSON.stringify({ rate_limits: { primary: { window_minutes: 300 } } })
    expect(readFrame(frame, { now })).toBeUndefined()
  })

  test("a usage-limit error is a throttle", () => {
    const frame = JSON.stringify({ type: "error", error: { code: "usage_limit_reached", message: "Limit reached", resets_in_seconds: 90 } })
    expect(readFrame(frame, { now })!.throttle).toEqual({ at: now, retryAfterMs: 90_000, message: "Limit reached", model: undefined })
  })

  test("malformed and oversized frames are ignored", () => {
    expect(readFrame("{rate_limits", { now })).toBeUndefined()
    expect(readFrame(`{"rate_limits":{"primary":{"used_percent":1}},"pad":"${"x".repeat(FRAME_LIMIT)}"}`, { now })).toBeUndefined()
  })
})
