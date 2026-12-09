import { describe, expect, test } from "bun:test"
import { classify, classifyBalance, epochMs, headline, kindFromSeconds, usedFrom, type AllowanceWindow } from "../src/core/allowance"
import { RETENTION_MS, TelemetryStore } from "../src/core/store"

const now = Date.UTC(2026, 11, 5, 12, 0, 0)
const opts = { now, staleAfterMs: 30 * 60_000, warnAt: 80 }
const w = (over: Partial<AllowanceWindow>): AllowanceWindow => ({ id: "x", kind: "five-hour", observedAt: now, source: "response-headers", fields: [], ...over })

describe("classification keeps unknown, expired, stale and exhausted apart", () => {
  test("nothing observed is unknown", () => expect(classify(undefined, opts)).toBe("unknown"))
  test("a window without a figure or status is unknown", () => expect(classify(w({}), opts)).toBe("unknown"))
  test("ok below the threshold", () => expect(classify(w({ usedPercent: 10 }), opts)).toBe("ok"))
  test("warning at the threshold or when the provider says so", () => {
    expect(classify(w({ usedPercent: 80 }), opts)).toBe("warning")
    expect(classify(w({ usedPercent: 5, status: "allowed_warning" }), opts)).toBe("warning")
  })
  test("exhausted when limited, at 100 % or nothing remains", () => {
    expect(classify(w({ limited: true }), opts)).toBe("exhausted")
    expect(classify(w({ usedPercent: 100 }), opts)).toBe("exhausted")
    expect(classify(w({ remaining: 0 }), opts)).toBe("exhausted")
  })
  test("stale when old, even if it said exhausted", () => {
    expect(classify(w({ usedPercent: 100, observedAt: now - 31 * 60_000 }), opts)).toBe("stale")
  })
  test("expired once the window has reset since it was observed, whatever it said: never ok or exhausted", () => {
    expect(classify(w({ limited: true, resetsAt: now - 1 }), opts)).toBe("expired")
    expect(classify(w({ usedPercent: 0, resetsAt: now - 1 }), opts)).toBe("expired")
    expect(classify(w({ usedPercent: 53, resetsAt: now - 1, observedAt: now - 2 * 86_400_000 }), opts)).toBe("expired")
    // Its reset still ahead, an old figure is stale, not expired.
    expect(classify(w({ usedPercent: 23, resetsAt: now + 3_600_000, observedAt: now - 2 * 86_400_000 }), opts)).toBe("stale")
  })
  test("an expired window never leads a current one, even a stale one", () => {
    const windows = [w({ id: "5h", usedPercent: 90, resetsAt: now - 1 }), w({ id: "7d", kind: "weekly", usedPercent: 23, resetsAt: now + 86_400_000, observedAt: now - 2 * 86_400_000 })]
    expect(headline(windows, opts)!.id).toBe("7d")
  })
})

describe("a fresh figure refreshes its window even when the share is unchanged", () => {
  test("the same share read again moves the observation on, and the window is no longer stale", () => {
    const store = new TelemetryStore()
    const account = { key: "" }
    const at = now - 2 * 86_400_000
    store.observe("anthropic", account, { windows: [w({ id: "5h", usedPercent: 40, resetsAt: now + 3_600_000, observedAt: at })] }, at)
    expect(classify(store.find("anthropic", "")!.windows[0], opts)).toBe("stale")
    expect(store.observe("anthropic", account, { windows: [w({ id: "5h", usedPercent: 40, resetsAt: now + 3_600_000, observedAt: now })] }, now)).toBe(true)
    const seen = store.find("anthropic", "")!
    expect(seen.windows[0]!.observedAt).toBe(now)
    expect(seen.updatedAt).toBe(now)
    expect(classify(seen.windows[0], opts)).toBe("ok")
  })
  test("an older reading never replaces a newer one", () => {
    const store = new TelemetryStore()
    store.observe("anthropic", { key: "" }, { windows: [w({ id: "5h", usedPercent: 40, observedAt: now })] }, now)
    store.observe("anthropic", { key: "" }, { windows: [w({ id: "5h", usedPercent: 10, observedAt: now - 60_000 })] }, now)
    expect(store.find("anthropic", "")!.windows[0]!.usedPercent).toBe(40)
  })
})

test("headline leads with the most severe current window", () => {
  const windows = [w({ id: "a", usedPercent: 50 }), w({ id: "b", usedPercent: 85, kind: "weekly" }), w({ id: "c", usedPercent: 100, observedAt: 0 })]
  expect(headline(windows, opts)!.id).toBe("b")
  expect(headline([], opts)).toBeUndefined()
})

test("headline never leads with a window that has reset since it was seen", () => {
  // As a live store held them: both a day old, the five-hour window over 28 hours ago, the weekly still running.
  const old = now - 30 * 3600_000
  const windows = [w({ id: "5h", usedPercent: 53, observedAt: old, resetsAt: now - 28 * 3600_000 }), w({ id: "7d", kind: "weekly", usedPercent: 23, observedAt: old, resetsAt: now + 31 * 3600_000 })]
  expect(headline(windows, opts)!.id).toBe("7d")
  // With nothing else to show it still leads, and the bar says it has reset (gui/widgets.tsx).
  expect(headline([windows[0]!], opts)!.id).toBe("5h")
})

test("helpers", () => {
  expect(usedFrom(200, 50)).toBe(75)
  expect(usedFrom(0, 0)).toBeUndefined()
  expect(usedFrom(10, undefined)).toBeUndefined()
  expect(kindFromSeconds(18_000)).toBe("five-hour")
  expect(kindFromSeconds(604_800)).toBe("weekly")
  expect(kindFromSeconds(60)).toBe("minute")
  expect(epochMs(1_765_000_000)).toBe(1_765_000_000_000)
  expect(epochMs(1_765_000_000_000)).toBe(1_765_000_000_000)
  expect(epochMs(0)).toBeUndefined()
})

describe("balances", () => {
  const opts = { now: 1_000_000, staleAfterMs: 60_000, warnAt: 80 }
  const b = { id: "x", amount: 5, currency: "USD", observedAt: opts.now, source: "provider-endpoint" as const, basis: "reported" as const, fields: [] }
  test("are exhausted only when the provider says so or at zero, stale when old, never a warning", () => {
    expect(classifyBalance(undefined, opts)).toBe("unknown")
    expect(classifyBalance(b, opts)).toBe("ok")
    expect(classifyBalance({ ...b, amount: 0.01 }, opts)).toBe("ok")
    expect(classifyBalance({ ...b, amount: 0 }, opts)).toBe("exhausted")
    expect(classifyBalance({ ...b, exhausted: true }, opts)).toBe("exhausted")
    expect(classifyBalance({ ...b, observedAt: opts.now - 120_000 }, opts)).toBe("stale")
  })
})

describe("store", () => {
  const me = { key: "credential:a", integrationID: "anthropic" }
  test("an empty reading changes nothing", () => {
    const t = new TelemetryStore()
    expect(t.observe("openai", me, { windows: [] }, now)).toBe(false)
    expect(t.revision).toBe(0)
  })

  test("an observation replaces the window with the same id and keeps others; an older one never wins", () => {
    const t = new TelemetryStore()
    let calls = 0
    t.onChange(() => calls++)
    t.observe("anthropic", me, { windows: [w({ id: "5h", usedPercent: 10 }), w({ id: "7d", usedPercent: 20 })] }, now)
    t.observe("anthropic", me, { windows: [w({ id: "5h", usedPercent: 15, observedAt: now + 1 })] }, now + 1)
    expect(t.observe("anthropic", me, { windows: [w({ id: "5h", usedPercent: 99, observedAt: now - 5 })] }, now + 2)).toBe(false)
    const p = t.list(now + 1)[0]!
    expect(p.windows.map(x => [x.id, x.usedPercent])).toEqual([["5h", 15], ["7d", 20]])
    expect(calls).toBe(2)
  })

  test("accounts are kept apart", () => {
    const t = new TelemetryStore()
    t.observe("anthropic", me, { windows: [w({ id: "5h", usedPercent: 10 })] }, now)
    t.observe("anthropic", { key: "credential:b", integrationID: "anthropic" }, { windows: [w({ id: "5h", usedPercent: 70 })] }, now)
    expect(t.list(now).map(e => [e.account.key, e.windows[0]!.usedPercent])).toEqual([["credential:a", 10], ["credential:b", 70]])
  })

  test("a complete reading replaces its own source's earlier figures only", () => {
    const t = new TelemetryStore()
    t.observe("opencode", { key: "workspace:w" }, { windows: [w({ id: "budget:1", source: "opencode-usage" }), w({ id: "budget:2", source: "opencode-usage" }), w({ id: "h", source: "response-headers" })] }, now)
    t.observe("opencode", { key: "workspace:w" }, { windows: [w({ id: "budget:1", source: "opencode-usage" })] }, now, { replace: "opencode-usage" })
    expect(t.list(now)[0]!.windows.map(x => x.id).sort()).toEqual(["budget:1", "h"])
  })

  test("restores what it saved, ignores malformed data and drops expired figures", () => {
    const t = new TelemetryStore()
    t.observe("openai", me, { windows: [w({ id: "p", usedPercent: 1 })], balances: [{ id: "usd", amount: 3, currency: "USD", observedAt: now, source: "provider-endpoint", basis: "reported", fields: [] }] }, now)
    const saved = t.serialize(now)
    const restored = new TelemetryStore({ ...saved, entries: [...saved.entries, { providerID: 3 }, null, "x"] })
    expect(restored.list(now)).toHaveLength(1)
    expect(restored.list(now)[0]!.balances).toHaveLength(1)
    expect(restored.list(now + RETENTION_MS + 1)).toHaveLength(0)
    expect(new TelemetryStore("garbage").list(now)).toEqual([])
  })

  test("0.1.x figures load without an account, as unattributed", () => {
    const restored = new TelemetryStore([{ providerID: "openai", windows: [w({ id: "p", usedPercent: 4 })], updatedAt: now }])
    expect(restored.list(now).map(e => [e.providerID, e.account.key])).toEqual([["openai", "unattributed"]])
  })

  test("contributed figures are never stored", () => {
    const t = new TelemetryStore()
    t.observe("x", { key: "contrib:p" }, { windows: [w({ id: "c" })] }, now, { persist: false })
    expect(t.serialize(now).entries).toEqual([])
    expect(t.list(now)).toHaveLength(1)
  })
})
