import { describe, expect, test } from "bun:test"
import { durationMs, readHeaders } from "../src/core/headers"

const now = Date.UTC(2026, 11, 5, 12, 0, 0)
const h = (entries: Record<string, string>) => new Headers(entries)

describe("Anthropic subscription (unified) headers", () => {
  test("reads each claim as its own window, utilisation as a fraction", () => {
    const reset5h = Math.floor(now / 1000) + 3600
    const { windows } = readHeaders(
      h({
        "anthropic-ratelimit-unified-5h-utilization": "0.42",
        "anthropic-ratelimit-unified-5h-reset": String(reset5h),
        "anthropic-ratelimit-unified-5h-status": "allowed",
        "anthropic-ratelimit-unified-7d-utilization": "0.9",
        "anthropic-ratelimit-unified-7d-status": "allowed_warning",
        "anthropic-ratelimit-unified-7d_opus-utilization": "1",
        "anthropic-ratelimit-unified-7d_opus-status": "rejected",
        "anthropic-ratelimit-unified-status": "allowed",
        "anthropic-ratelimit-unified-overage-status": "rejected",
      }),
      { now, model: "claude-x" },
    )
    const byId = Object.fromEntries(windows.map(w => [w.id, w]))
    expect(Object.keys(byId).sort()).toEqual(["anthropic-unified:5h", "anthropic-unified:7d", "anthropic-unified:7d_opus"])
    expect(byId["anthropic-unified:5h"]).toMatchObject({ kind: "five-hour", usedPercent: 42, resetsAt: reset5h * 1000, status: "allowed", model: "claude-x" })
    expect(byId["anthropic-unified:7d"]).toMatchObject({ kind: "weekly", usedPercent: 90, status: "allowed_warning" })
    expect(byId["anthropic-unified:7d_opus"]).toMatchObject({ kind: "weekly", scope: "7d_opus", usedPercent: 100, limited: true })
    expect(byId["anthropic-unified:5h"]!.fields).toContain("anthropic-ratelimit-unified-5h-utilization")
  })

  test("a value above 1 is read as a percentage, never scaled again", () => {
    const { windows } = readHeaders(h({ "anthropic-ratelimit-unified-5h-utilization": "37.5" }), { now })
    expect(windows[0]!.usedPercent).toBe(37.5)
  })
})

describe("Anthropic API headers", () => {
  test("derives the used share only from a reported limit and remaining", () => {
    const { windows } = readHeaders(
      h({
        "anthropic-ratelimit-requests-limit": "50",
        "anthropic-ratelimit-requests-remaining": "40",
        "anthropic-ratelimit-requests-reset": "2026-12-05T12:01:00Z",
        "anthropic-ratelimit-tokens-remaining": "1000",
      }),
      { now },
    )
    const requests = windows.find(w => w.id === "anthropic-api:requests")!
    expect(requests).toMatchObject({ kind: "minute", limit: 50, remaining: 40, usedPercent: 20, unit: "requests", resetsAt: now + 60_000 })
    const tokens = windows.find(w => w.id === "anthropic-api:tokens")!
    expect(tokens.usedPercent).toBeUndefined()
    expect(tokens.remaining).toBe(1000)
  })
})

describe("ChatGPT plan (x-codex) headers", () => {
  test("reads primary and secondary windows with their lengths", () => {
    const { windows } = readHeaders(
      h({
        "x-codex-primary-used-percent": "12",
        "x-codex-primary-window-minutes": "300",
        "x-codex-primary-reset-after-seconds": "600",
        "x-codex-secondary-used-percent": "55.5",
        "x-codex-secondary-window-minutes": "10080",
        "x-codex-secondary-reset-at": String(Math.floor(now / 1000) + 86_400),
      }),
      { now },
    )
    expect(windows.find(w => w.id === "openai-codex:primary")).toMatchObject({ kind: "five-hour", usedPercent: 12, resetsAt: now + 600_000, windowSeconds: 18_000 })
    expect(windows.find(w => w.id === "openai-codex:secondary")).toMatchObject({ kind: "weekly", usedPercent: 55.5, resetsAt: now + 86_400_000 })
  })
})

describe("OpenAI-style x-ratelimit headers", () => {
  test("reads requests and tokens with duration resets", () => {
    const { windows } = readHeaders(
      h({
        "x-ratelimit-limit-requests": "500",
        "x-ratelimit-remaining-requests": "0",
        "x-ratelimit-reset-requests": "1m30s",
        "x-ratelimit-limit": "9",
      }),
      { now },
    )
    expect(windows).toHaveLength(1)
    expect(windows[0]).toMatchObject({ id: "ratelimit:requests", usedPercent: 100, remaining: 0, resetsAt: now + 90_000 })
  })

  test("durations", () => {
    expect(durationMs("6m0s")).toBe(360_000)
    expect(durationMs("20ms")).toBe(20)
    expect(durationMs("1h2m3.5s")).toBe(3_723_500)
    expect(durationMs("2")).toBe(2000)
    expect(durationMs("soon")).toBeUndefined()
  })
})

describe("responses without allowance headers", () => {
  test("read as nothing", () => {
    expect(readHeaders(h({ "content-type": "text/event-stream" }), { now, status: 200 })).toEqual({ windows: [], throttle: undefined })
  })

  test("a 429 is a throttle notice, not a window", () => {
    const reading = readHeaders(h({ "retry-after": "30" }), { now, status: 429, model: "m" })
    expect(reading.windows).toEqual([])
    expect(reading.throttle).toEqual({ at: now, status: 429, retryAfterMs: 30_000, model: "m" })
  })

  test("accepts name/value pairs as well as Headers", () => {
    const { windows } = readHeaders([["X-Codex-Primary-Used-Percent", "3"]], { now })
    expect(windows[0]!.usedPercent).toBe(3)
  })
})
