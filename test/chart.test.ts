import { describe, expect, test } from "bun:test"
import { emptyTimeline, evenAt, fractionOf, noHistory, pointerFraction, readAt, settle, stillTimeline, timeAt, timeline } from "../src/core/chart"

const H = 3_600_000
// A five-hour period that started at 0 and resets at 5 h; observations at 1 h (10 %) and 2 h (20 %), now 3 h at 30 %.
const period = { startsAt: 0, resetsAt: 5 * H, samples: [{ at: 1 * H, used: 10 }, { at: 2 * H, used: 20 }] }
const t = timeline(period, 30, 3 * H, 3 * H)

describe("one time axis for the graph, its crosshair and its tooltip", () => {
  test("the latest figure joins the observations; the period spans start to reset", () => {
    expect(t.start).toBe(0)
    expect(t.end).toBe(5 * H)
    expect(t.samples.map(s => s.used)).toEqual([10, 20, 30])
  })
  test("fractions and moments map both ways", () => {
    expect(timeAt(t, 0.5)).toBe(2.5 * H)
    expect(fractionOf(t, 2.5 * H)).toBe(0.5)
    expect(fractionOf(t, -H)).toBe(0)
    expect(fractionOf(t, 9 * H)).toBe(1)
  })
  test("a pointer is read from its position in the area's box, clamped to it, mirrored right to left", () => {
    expect(pointerFraction(150, { left: 100, width: 200 })).toBe(0.25)
    expect(pointerFraction(50, { left: 100, width: 200 })).toBe(0)
    expect(pointerFraction(400, { left: 100, width: 200 })).toBe(1)
    expect(pointerFraction(150, { left: 100, width: 200 }, true)).toBe(0.75)
    expect(pointerFraction(150, { left: 100, width: 0 })).toBe(0)
  })
})

describe("a moment reads as recorded, held, projected or none", () => {
  test("before the first observation there is nothing", () => {
    expect(readAt(t, 0.5 * H)).toMatchObject({ kind: "none", even: 10 })
    expect(readAt(t, 0.5 * H).used).toBeUndefined()
  })
  test("an observation's own moment is recorded", () => {
    expect(readAt(t, 2 * H)).toMatchObject({ kind: "recorded", used: 20, observedAt: 2 * H })
  })
  test("between observations the earlier one holds, with its own time; nothing is interpolated", () => {
    expect(readAt(t, 2.5 * H)).toMatchObject({ kind: "held", used: 20, observedAt: 2 * H, even: 50 })
  })
  test("after now the pace so far is projected, never shown as observed", () => {
    // 30 % in 3 h: 10 % an hour, 50 % at the reset.
    expect(t.projectionEnd).toEqual({ at: 5 * H, used: 50 })
    expect(readAt(t, 4 * H)).toMatchObject({ kind: "projected", used: 40 })
    expect(readAt(t, 4 * H).observedAt).toBeUndefined()
  })
  test("a pace that runs out before the reset ends its projection at 100 %", () => {
    const fast = timeline({ startsAt: 0, resetsAt: 5 * H, samples: [] }, 80, 2 * H, 2 * H)
    expect(fast.projectionEnd).toEqual({ at: 2.5 * H, used: 100 })
    // Once used up at this pace, it stays used up until the reset.
    expect(readAt(fast, 3 * H)).toMatchObject({ kind: "projected", used: 100 })
  })
  test("without a known start there is no even pace", () => {
    const loose = timeline({ resetsAt: 5 * H, samples: [{ at: 1 * H, used: 10 }] }, 12, 2 * H, 2 * H)
    expect(loose.startKnown).toBe(false)
    expect(evenAt(loose, 2 * H)).toBeUndefined()
    expect(readAt(loose, 1.5 * H)).toMatchObject({ kind: "held", used: 10 })
  })
})

describe("snap or continuous tracking", () => {
  test("continuous reads the pointer's own moment", () => {
    expect(settle(t, 1.9 * H, false, 0.2 * H)).toBe(1.9 * H)
  })
  test("snap settles on the nearest observation or now within the distance, else stays", () => {
    expect(settle(t, 1.9 * H, true, 0.2 * H)).toBe(2 * H)
    expect(settle(t, 2.9 * H, true, 0.2 * H)).toBe(3 * H)
    expect(settle(t, 4.5 * H, true, 0.2 * H)).toBe(4.5 * H)
  })
})

describe("why a window has no graph", () => {
  test("demonstration figures, no reset time, or not recorded yet", () => {
    expect(noHistory({ resetsAt: 1, usedPercent: 3 }, undefined, true)).toBe("sample")
    expect(noHistory({ usedPercent: 3 }, undefined, false)).toBe("no-reset")
    expect(noHistory({ resetsAt: 1, usedPercent: 3 }, undefined, false)).toBe("no-period")
    expect(noHistory({ resetsAt: 1, usedPercent: 3 }, period, false)).toBeUndefined()
  })
})

describe("a graph for a stale window or one with nothing recorded", () => {
  test("a stale window keeps what was recorded, ends at its last observation and projects nothing", () => {
    // Observed at 3 h; now 4.5 h, past the stale limit.
    const still = stillTimeline(timeline(period, 30, 3 * H, 4.5 * H))
    expect(still.samples.map(s => s.used)).toEqual([10, 20, 30])
    expect(still.now).toBe(3 * H)
    expect(still.projection).toBeUndefined()
    expect(still.projectionEnd).toBeUndefined()
    expect(still.stale).toBe(true)
    // Past its last observation nothing is read, neither held nor projected.
    expect(readAt(still, 4 * H).kind).toBe("none")
    expect(readAt(still, 2 * H)).toMatchObject({ kind: "recorded", used: 20 })
  })
  test("an empty period spans the window's length up to its reset, with nothing in it", () => {
    const empty = emptyTimeline(5 * H, 5 * H, 2 * H)
    expect([empty.start, empty.end, empty.now, empty.samples.length, empty.startKnown]).toEqual([0, 5 * H, 2 * H, 0, true])
    expect(empty.projection).toBeUndefined()
    expect(readAt(empty, 1 * H).kind).toBe("none")
    expect(emptyTimeline(5 * H, 5 * H, 9 * H).now).toBe(5 * H)
  })
})
