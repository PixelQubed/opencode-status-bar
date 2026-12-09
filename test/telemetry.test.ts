import { describe, expect, test } from "bun:test"
import { basisOf } from "../src/core/provenance"
import { fromClaudeNative, parseState, throttleFromRetry } from "../src/core/telemetry"

const now = Date.UTC(2026, 11, 6, 12)
const resetSeconds = Math.floor(now / 1000) + 3600

describe("Claude Agent's recorded rate limit", () => {
  test("keyed directly: one window per type, utilisation as a fraction, reset in seconds", () => {
    const [found] = fromClaudeNative({ rateLimit: { status: "allowed_warning", rateLimitType: "five_hour", utilization: 0.82, resetsAt: resetSeconds } }, now)
    expect(found!.providerID).toBe("claude-agent")
    expect(found!.windows).toHaveLength(1)
    expect(found!.windows[0]).toMatchObject({ id: "anthropic-unified:5h", kind: "five-hour", usedPercent: 82, status: "allowed_warning", resetsAt: resetSeconds * 1000, source: "session-event", basis: "observed" })
  })
  test("keyed by the provider, with per-window figures from newer CLIs", () => {
    const found = fromClaudeNative(
      {
        "claude-agent": {
          rateLimit: {
            status: "allowed",
            rateLimitType: "seven_day",
            resetsAt: resetSeconds,
            unifiedWindows: [
              { rateLimitType: "five_hour", utilization: 0.1, status: "allowed" },
              { type: "seven_day_opus", utilization: 40, status: "allowed" },
            ],
          },
        },
      },
      now,
    )
    expect(found.map(f => f.providerID)).toEqual(["claude-agent"])
    expect(found[0]!.windows.map(w => [w.id, w.usedPercent])).toEqual([
      ["anthropic-unified:7d", undefined],
      ["anthropic-unified:5h", 10],
      ["anthropic-unified:7d_opus", 40],
    ])
  })
  test("a status without utilisation is a state, never a percentage; overage and unknown types are ignored", () => {
    const [found] = fromClaudeNative({ rateLimit: { status: "rejected", rateLimitType: "seven_day_sonnet", resetsAt: resetSeconds } }, now)
    expect(found!.windows[0]).toMatchObject({ id: "anthropic-unified:7d_sonnet", limited: true })
    expect(found!.windows[0]!.usedPercent).toBeUndefined()
    expect(fromClaudeNative({ rateLimit: { status: "allowed", rateLimitType: "overage" } }, now)).toEqual([])
    expect(fromClaudeNative({ rateLimit: { status: "weird", rateLimitType: "five_hour" } }, now)).toEqual([])
    expect(fromClaudeNative({ anthropic: { cacheCreation: 1 } }, now)).toEqual([])
    expect(fromClaudeNative(null, now)).toEqual([])
  })
})

describe("retries", () => {
  test("a rate limit or quota refusal becomes a throttle without its text; other failures do not", () => {
    expect(throttleFromRetry({ type: "api", message: "Rate limit reached for org-123", status: 429 }, 30_000, now, "m")).toEqual({ at: now, status: 429, retryAfterMs: 30_000, model: "m" })
    expect(throttleFromRetry({ type: "api", message: "RESOURCE_EXHAUSTED", retryAfterMs: 5000 }, 1000, now)).toMatchObject({ retryAfterMs: 5000 })
    expect(throttleFromRetry({ type: "network", message: "socket hang up" }, 1000, now)).toBeUndefined()
    expect(JSON.stringify(throttleFromRetry({ message: "quota exceeded for org-secret" }, 1, now))).not.toContain("org-secret")
  })
})

describe("state validation", () => {
  test("keeps well-formed providers, sources and settings; rejects other versions", () => {
    const state = parseState({
      version: 2,
      revision: 4,
      capture: true,
      providers: [
        { providerID: "deepseek", account: { key: "credential:a", integrationID: "deepseek", label: "Work" }, current: true, windows: [], balances: [{ id: "deepseek:USD", amount: 4.2, currency: "USD", observedAt: now, source: "provider-endpoint", basis: "reported", fields: [] }, { id: 3 }], updatedAt: now },
        { providerID: 7 },
      ],
      sources: [{ id: "endpoint:deepseek", tier: "endpoint", state: "ok", reason: "ok", at: now }, { id: "x", tier: "bogus", state: "ok" }],
      // A 1.0 server's settings had the local tools; CLI reads are on unless the server says otherwise.
      settings: { endpoints: false, tools: true, codexPath: "C:/codex.exe", codexFound: true },
    })!
    expect(state.providers).toHaveLength(1)
    expect(state.providers[0]!.balances).toHaveLength(1)
    expect(state.providers[0]!.account.label).toBe("Work")
    expect(state.sources.map(s => s.id)).toEqual(["endpoint:deepseek"])
    expect(state.settings).toEqual({ endpoints: false, cli: true, cliOff: [] })
    expect(parseState({ version: 2, revision: 1, providers: [], sources: [], seen: [], settings: { cli: false, cliOff: ["codex", 3], bridge: "node x" } })!.settings).toEqual({ endpoints: true, cli: false, cliOff: ["codex"], bridge: "node x" })
    expect(parseState({ version: 1, providers: [] })).toBeUndefined()
  })
  test("a window's basis is its own when stated, else implied by its source", () => {
    const base = { id: "w", kind: "weekly" as const, observedAt: now, fields: [] }
    expect(basisOf({ ...base, source: "provider-endpoint", basis: "calculated" })).toBe("calculated")
    expect(basisOf({ ...base, source: "provider-usage" })).toBe("reported")
    expect(basisOf({ ...base, kind: "budget", source: "opencode-usage" })).toBe("configured")
    expect(basisOf({ ...base, source: "response-headers" })).toBe("observed")
    expect(basisOf(undefined)).toBe("unavailable")
  })
})
