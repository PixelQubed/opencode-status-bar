import { describe, expect, test } from "bun:test"
import { readHeaders } from "../src/core/headers"
import { family, parseSnapshot } from "../src/core/sources"
import { TelemetryStore } from "../src/core/store"

const account = { key: "default" }

const now = Date.UTC(2026, 11, 6)

describe("custom and built-in providers", () => {
  test("a custom provider with OpenAI-style headers is tracked under its own id, apart from built-in ones", () => {
    const store = new TelemetryStore()
    const custom = readHeaders([["x-ratelimit-limit-requests", "100"], ["x-ratelimit-remaining-requests", "40"], ["x-ratelimit-reset-requests", "30s"]], { now, status: 200 })
    const builtin = readHeaders(
      [["anthropic-ratelimit-unified-5h-utilization", "0.5"], ["anthropic-ratelimit-unified-5h-reset", String(Math.floor(now / 1000) + 3600)]],
      { now, status: 200 },
    )
    expect(store.observe("my-gateway", account, custom, now)).toBe(true)
    expect(store.observe("anthropic", account, builtin, now)).toBe(true)
    const ids = store.list(now).map(p => p.providerID).sort()
    expect(ids).toEqual(["anthropic", "my-gateway"])
  })
  test("custom ids are never folded into a built-in family", () => {
    expect(family("my-gateway")).toBe("my-gateway")
    expect(family("openai-oauth")).toBe("openai")
    expect(family("anthropic-work")).toBe("anthropic")
  })
  test("readings survive a restart: the stored form restores every provider, custom included", () => {
    const first = new TelemetryStore()
    first.observe("my-gateway", account, readHeaders([["x-ratelimit-limit-requests", "100"], ["x-ratelimit-remaining-requests", "40"]], { now, status: 200 }), now)
    const second = new TelemetryStore(first.serialize(now))
    expect(second.list(now).map(p => p.providerID)).toEqual(["my-gateway"])
  })
  test("the client keeps a stored reading of a session-bound source through the snapshot parser", () => {
    const parsed = parseSnapshot({
      version: 1,
      revision: 0,
      capture: true,
      providers: [{ providerID: "opencode", windows: [{ id: "opencode:rolling", kind: "rolling", observedAt: now, usedPercent: 12 }], updatedAt: now }],
    })
    expect(parsed?.providers[0]?.providerID).toBe("opencode")
  })
})
