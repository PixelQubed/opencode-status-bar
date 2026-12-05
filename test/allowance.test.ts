import { describe, expect, test } from "bun:test"
import { classify, epochMs, headline, kindFromSeconds, usedFrom, type AllowanceWindow } from "../src/core/allowance"
import { Tracker, RETENTION_MS } from "../src/core/tracker"

const now = Date.UTC(2026, 11, 5, 12, 0, 0)
const opts = { now, staleAfterMs: 30 * 60_000, warnAt: 80 }
const w = (over: Partial<AllowanceWindow>): AllowanceWindow => ({ id: "x", kind: "five-hour", observedAt: now, source: "response-headers", fields: [], ...over })

describe("classification keeps unknown, stale and exhausted apart", () => {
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
  test("stale once the window has reset since it was observed", () => {
    expect(classify(w({ limited: true, resetsAt: now - 1 }), opts)).toBe("stale")
  })
})

test("headline leads with the most severe current window", () => {
  const windows = [w({ id: "a", usedPercent: 50 }), w({ id: "b", usedPercent: 85, kind: "weekly" }), w({ id: "c", usedPercent: 100, observedAt: 0 })]
  expect(headline(windows, opts)!.id).toBe("b")
  expect(headline([], opts)).toBeUndefined()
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

describe("tracker", () => {
  test("an empty reading changes nothing", () => {
    const t = new Tracker()
    expect(t.observe("openai", { windows: [] }, now)).toBe(false)
    expect(t.revision).toBe(0)
  })

  test("an observation replaces the window with the same id and keeps others", () => {
    const t = new Tracker()
    let calls = 0
    t.onChange(() => calls++)
    t.observe("anthropic", { windows: [w({ id: "5h", usedPercent: 10 }), w({ id: "7d", usedPercent: 20 })] }, now)
    t.observe("anthropic", { windows: [w({ id: "5h", usedPercent: 15 })] }, now + 1)
    const p = t.snapshot(true, now + 1).providers[0]!
    expect(p.windows.map(x => [x.id, x.usedPercent])).toEqual([["5h", 15], ["7d", 20]])
    expect(calls).toBe(2)
  })

  test("restores what it saved, ignores malformed data and drops expired windows", () => {
    const t = new Tracker()
    t.observe("openai", { windows: [w({ id: "p", usedPercent: 1 })] }, now)
    const restored = new Tracker([...t.serialize(now), { providerID: 3 }, null, "x"])
    expect(restored.snapshot(true, now).providers).toHaveLength(1)
    expect(restored.snapshot(true, now + RETENTION_MS + 1).providers).toHaveLength(0)
    expect(new Tracker("garbage").snapshot(false, now)).toEqual({ version: 1, revision: 0, capture: false, providers: [] })
  })
})
