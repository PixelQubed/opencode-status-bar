import { describe, expect, test } from "bun:test"
import { CELL_RANK, NEVER, fit, ghostOf, overflowRank, shedRank, yieldOrder, type Rankable } from "../src/core/layout"

describe("shedRank", () => {
  test("stages give way in order, whatever the priority", () => {
    expect(shedRank({ priority: "high" }, 0)).toBeLessThan(shedRank({ priority: "low" }, 1))
    expect(shedRank({ priority: "high" }, 2)).toBeLessThan(shedRank({ priority: "low" }, 3))
  })
  test("within a stage, low priority gives way first", () => {
    expect(shedRank({ priority: "low" }, 1)).toBeLessThan(shedRank({ priority: "medium" }, 1))
    expect(shedRank({ priority: "medium" }, 1)).toBeLessThan(shedRank({ priority: "high" }, 1))
  })
  test("a widget's yield moves its parts a stage earlier or later, or keeps them", () => {
    expect(shedRank({ priority: "high", yield: "early" }, 1)).toBeLessThan(shedRank({ priority: "low" }, 1))
    expect(shedRank({ priority: "low", yield: "late" }, 1)).toBeGreaterThan(shedRank({ priority: "high" }, 1))
    expect(shedRank({ priority: "low", yield: "never" }, 0)).toBe(NEVER)
  })
})

describe("overflowRank", () => {
  test("low cells move after the secondary figures and before the last details", () => {
    expect(overflowRank("low")).toBeGreaterThan(shedRank({ priority: "high" }, 2))
    expect(overflowRank("low")).toBeLessThan(shedRank({ priority: "low" }, 3))
  })
  test("medium and high cells move after every detail; pinned last", () => {
    expect(overflowRank("medium")).toBeGreaterThan(shedRank({ priority: "high", yield: "late" }, 3))
    expect(overflowRank("high")).toBeGreaterThan(overflowRank("medium"))
    expect(overflowRank("low", "pinned")).toBe(CELL_RANK.pinned)
    expect(overflowRank("low", "high")).toBe(CELL_RANK.high)
  })
})

describe("yieldOrder", () => {
  test("ascending rank, ties from the end of the bar, never-ranked left out", () => {
    const items = [
      { id: "a", rank: 1, order: 0 },
      { id: "b", rank: 1, order: 2 },
      { id: "c", rank: 0, order: 1 },
      { id: "d", rank: NEVER, order: 3 },
    ]
    expect(yieldOrder(items).map(i => i.id)).toEqual(["c", "b", "a"])
  })
})

type P = Rankable & { key: string }
type C = Rankable & { id: string }

describe("fit", () => {
  /** A bar of fixed room whose parts and cells have known widths. */
  const bar = (room: number, parts: { key: string; rank: number; order: number; w: number }[], cells: { id: string; rank: number; order: number; w: number }[]) => {
    const hidden = new Set<string>()
    const out = new Set<string>()
    const width = () =>
      cells.filter(c => !out.has(c.id)).reduce((s, c) => s + c.w, 0) + parts.filter(p => !hidden.has(p.key) && !out.has(String(p.order))).reduce((s, p) => s + p.w, 0)
    return {
      overflow: () => width() - room,
      shed: (p: P) => void hidden.add(p.key),
      out: (c: C) => void out.add(c.id),
    }
  }

  test("does nothing when everything fits", () => {
    const b = bar(100, [{ key: "x", rank: 0, order: 0, w: 10 }], [{ id: "0", rank: 50, order: 0, w: 50 }])
    expect(fit<P, C>({ parts: [{ key: "x", rank: 0, order: 0 }], cells: [{ id: "0", rank: 50, order: 0 }], ...b })).toEqual({ shed: [], out: [], overflow: 0 })
  })

  test("hides parts in rank order and stops as soon as it fits", () => {
    const parts = [
      { key: "label", rank: 20_000, order: 0, w: 30 },
      { key: "reset", rank: 10_000, order: 1, w: 20 },
      { key: "name", rank: 40_000, order: 1, w: 25 },
    ]
    const cells = [
      { id: "0", rank: CELL_RANK.high, order: 0, w: 40 },
      { id: "1", rank: CELL_RANK.high, order: 1, w: 40 },
    ]
    const b = bar(110, parts, cells)
    const result = fit<P, C>({ parts, cells, ...b })
    expect(result.shed.map(p => p.key)).toEqual(["reset", "label"])
    expect(result.out).toEqual([])
    expect(result.overflow).toBe(0)
  })

  test("moves a low-priority cell before the last details, and parts before cells of the same rank", () => {
    const parts = [{ key: "name", rank: 40_000, order: 0, w: 25 }]
    const cells = [
      { id: "0", rank: CELL_RANK.high, order: 0, w: 40 },
      { id: "1", rank: CELL_RANK.low, order: 1, w: 30 },
    ]
    const b = bar(70, parts, cells)
    const result = fit<P, C>({ parts, cells, ...b })
    expect(result.out.map(c => c.id)).toEqual(["1"])
    expect(result.shed).toEqual([])
  })

  test("reports what is left when nothing more can give way", () => {
    const parts = [{ key: "kept", rank: NEVER, order: 0, w: 500 }]
    const b = bar(100, parts, [])
    expect(fit<P, C>({ parts, cells: [], ...b })).toEqual({ shed: [], out: [], overflow: 400 })
  })
})

describe("ghostOf", () => {
  test("reserves at least two digits per number", () => {
    expect(ghostOf("9%")).toBe("00%")
    expect(ghostOf("4h 7m")).toBe("00h 00m")
    expect(ghostOf("1,234")).toBe("00,000")
    expect(ghostOf("US$12.48")).toBe("US$00.00")
  })
})
