import { describe, expect, test } from "bun:test"
import type { AllowanceWindow } from "../src/core/allowance"
import { MAX_SAMPLES, UsageHistory, carryPeriods, charted, parsePeriods, periodFits, project, startsNewPeriod } from "../src/core/history"
import { TelemetryStore } from "../src/core/store"

const H = 3_600_000
const t0 = Date.UTC(2026, 11, 8, 10)
const win = (used: number, at: number, extra: Partial<AllowanceWindow> = {}): AllowanceWindow => ({
  id: "a:5h", kind: "five-hour", usedPercent: used, resetsAt: t0 + 5 * H, observedAt: at, source: "response-headers", fields: [], ...extra,
})

describe("UsageHistory", () => {
  test("records samples within a period and collapses runs of equal values", () => {
    const h = new UsageHistory()
    h.record("k", win(10, t0 + 1 * H))
    h.record("k", win(10, t0 + 1.5 * H))
    h.record("k", win(10, t0 + 2 * H))
    h.record("k", win(20, t0 + 3 * H))
    const p = h.get("k", t0 + 3 * H)!
    expect(p.startsAt).toBe(t0)
    expect(p.samples).toEqual([{ at: t0 + H, used: 10 }, { at: t0 + 2 * H, used: 10 }, { at: t0 + 3 * H, used: 20 }])
    // An older or repeated observation adds nothing.
    expect(h.record("k", win(5, t0 + 2.5 * H))).toBe(false)
  })

  test("a reset starts a new period; a reset time read slightly differently does not", () => {
    const h = new UsageHistory()
    h.record("k", win(40, t0 + 4 * H))
    h.record("k", win(42, t0 + 4.5 * H, { resetsAt: t0 + 5 * H + 60_000 }))
    expect(h.get("k", t0 + 4.5 * H)!.samples).toHaveLength(2)
    h.record("k", win(3, t0 + 5.5 * H, { resetsAt: t0 + 10 * H }))
    const p = h.get("k", t0 + 5.5 * H)!
    expect(p.samples).toEqual([{ at: t0 + 5.5 * H, used: 3 }])
    expect(p.startsAt).toBe(t0 + 5 * H)
    // Once the reset has passed with nothing new, there is no current period.
    expect(h.get("k", t0 + 11 * H)).toBeUndefined()
  })

  test("bounded, and only windows with a share, a reset and a long enough period", () => {
    const h = new UsageHistory()
    for (let i = 0; i < MAX_SAMPLES * 2; i++) h.record("k", win(i % 2 ? 10 : 20, t0 + i * 1000))
    const s = h.get("k", t0)!.samples
    expect(s.length).toBeLessThanOrEqual(MAX_SAMPLES)
    expect(s.at(-1)!.at).toBe(t0 + (MAX_SAMPLES * 2 - 1) * 1000)
    expect(charted(win(1, t0, { kind: "minute", windowSeconds: 60 }))).toBe(false)
    expect(charted(win(1, t0, { resetsAt: undefined }))).toBe(false)
    expect(charted(win(1, t0, { usedPercent: undefined }))).toBe(false)
    expect(charted(win(1, t0, { kind: "other" }))).toBe(true)
  })

  test("survives a store round trip, and anything malformed is dropped when read", () => {
    const store = new TelemetryStore()
    store.observe("a", { key: "acc" }, { windows: [win(10, t0 + H)] }, t0 + H)
    store.observe("a", { key: "acc" }, { windows: [win(30, t0 + 2 * H)] }, t0 + 2 * H)
    const saved = JSON.parse(JSON.stringify(store.serialize(t0 + 2 * H)))
    const again = new TelemetryStore(saved)
    expect(again.historyOf("a", "acc", t0 + 2 * H)["a:5h"]!.samples.map(s => s.used)).toEqual([10, 30])
    // A store from 1.0 (no history) loads with none.
    expect(new TelemetryStore({ version: 2, entries: saved.entries }).historyOf("a", "acc", t0 + 2 * H)).toEqual({})
    expect(parsePeriods({ x: { resetsAt: "soon", samples: [] }, y: { resetsAt: t0, samples: [{ at: 1, used: 500 }, { at: 0, used: 1 }, "z"] } })).toEqual({ y: { resetsAt: t0, startsAt: undefined, samples: [{ at: 1, used: 100 }] } })
  })

  test("history goes with its window", () => {
    const store = new TelemetryStore()
    store.observe("a", { key: "acc" }, { windows: [win(10, t0 + H)] }, t0 + H)
    store.remove(() => true)
    expect(store.historyOf("a", "acc", t0 + H)).toEqual({})
  })
})

describe("project", () => {
  const period = { resetsAt: t0 + 5 * H, startsAt: t0, samples: [{ at: t0 + H, used: 10 }, { at: t0 + 2 * H, used: 40 }] }
  test("the pace since the period began, straight to the reset", () => {
    const p = project(period, 40, t0 + 2 * H)!
    expect(p.atReset).toBe(100)
    expect(p.runsOutAt).toBe(t0 + 5 * H)
    expect(p.even).toBe(40)
    const slow = project(period, 20, t0 + 2 * H)!
    expect(slow.atReset).toBeCloseTo(50)
    expect(slow.runsOutAt).toBeUndefined()
    const fast = project(period, 80, t0 + 2 * H)!
    expect(fast.runsOutAt).toBe(t0 + 2.5 * H)
  })
  test("nothing too early, after the reset, or without a start and enough samples", () => {
    expect(project(period, 1, t0 + 60_000)).toBeUndefined()
    expect(project(period, 50, t0 + 6 * H)).toBeUndefined()
    const loose = { resetsAt: t0 + 30 * H, samples: [{ at: t0, used: 10 }] }
    expect(project(loose, 12, t0 + 60_000)).toBeUndefined()
    expect(project(loose, 20, t0 + 10 * H)!.atReset).toBeCloseTo(40)
  })
})

describe("carryPeriods", () => {
  const H = 3_600_000
  const period = (resetsAt: number) => ({ resetsAt, startsAt: resetsAt - 5 * H, samples: [{ at: resetsAt - 4 * H, used: 10 }] })
  const now = 1_000 * H

  test("a read with a window's period replaces the one drawn", () => {
    const fresh = period(now + 2 * H)
    expect(carryPeriods({ "5h": period(now + 2 * H) }, { "5h": fresh }, [{ id: "5h", resetsAt: now + 2 * H }], now)["5h"]).toBe(fresh)
  })

  test("a read without a window's period keeps the one drawn while it is the window's current period", () => {
    const had = period(now + 2 * H)
    // A failed read, and a reset time read a few seconds differently.
    expect(carryPeriods({ "5h": had }, {}, [{ id: "5h", resetsAt: now + 2 * H + 3_000 }], now)["5h"]).toBe(had)
  })

  test("a period that has reset, or is not the window's, is not carried", () => {
    expect(carryPeriods({ "5h": period(now - 1) }, {}, [{ id: "5h", resetsAt: now + 5 * H }], now)["5h"]).toBeUndefined()
    expect(carryPeriods({ "5h": period(now + 2 * H) }, {}, [{ id: "5h", resetsAt: now + 7 * H }], now)["5h"]).toBeUndefined()
    expect(carryPeriods({ gone: period(now + 2 * H) }, {}, [{ id: "5h", resetsAt: now + 2 * H }], now).gone).toBeUndefined()
  })

  test("the first read is taken as it is", () => {
    expect(carryPeriods(undefined, {}, [{ id: "5h", resetsAt: now + 2 * H }], now)).toEqual({})
  })
})

describe("a period is drawn only while it is the window's own", () => {
  const H = 3_600_000
  const now = 1_000 * H
  const period = { resetsAt: now + 2 * H, startsAt: now - 3 * H, samples: [{ at: now - H, used: 40 }] }

  test("the same period: its reset read a little differently, or moved on with the share still rising (a rolling window)", () => {
    expect(periodFits(period, { resetsAt: now + 2 * H + 3_000, observedAt: now, usedPercent: 41 }, now)).toBe(true)
    expect(periodFits(period, { resetsAt: now + 3 * H, observedAt: now, usedPercent: 45 }, now)).toBe(true)
  })

  test("not once it is over, or figures from after its reset began the next one", () => {
    expect(periodFits(period, { resetsAt: now + 7 * H, observedAt: now + 2 * H + 60_000, usedPercent: 2 }, now + 2 * H + 60_000)).toBe(false)
    expect(periodFits(period, { resetsAt: now + 2 * H, observedAt: now, usedPercent: 40 }, now + 2 * H)).toBe(false)
    // The reset moved on by hours and the share fell: a new period, though the clock has not reached the old reset.
    expect(startsNewPeriod(period, { resetsAt: now + 7 * H, observedAt: now, usedPercent: 3 })).toBe(true)
    expect(periodFits(period, { resetsAt: now + 7 * H, observedAt: now, usedPercent: 3 }, now)).toBe(false)
  })

  test("the server part records by the same rule", () => {
    const h = new UsageHistory()
    const w = (observedAt: number, resetsAt: number, usedPercent: number) => win(usedPercent, observedAt, { resetsAt })
    h.record("k", w(now - H, now + 2 * H, 40))
    const before = h.get("k", now)!
    const next = w(now, now + 7 * H, 3)
    expect(startsNewPeriod(before, next)).toBe(true)
    h.record("k", next)
    expect(h.get("k", now)!.samples).toEqual([{ at: now, used: 3 }])
  })

  test("a carried period must also still be the window's", () => {
    const had = { "5h": period }
    expect(carryPeriods(had, {}, [{ id: "5h", resetsAt: now + 2 * H, observedAt: now, usedPercent: 41 }], now)["5h"]).toBe(period)
    expect(carryPeriods(had, {}, [{ id: "5h", resetsAt: now + 2 * H, observedAt: now + 2 * H, usedPercent: 1 }], now)["5h"]).toBeUndefined()
  })
})