/**
 * Revision 5: Density in place of Spacing, the gap between items in the organiser, label style and padding per
 * widget, the defaults for every widget and the options enforced for every widget, and the options of dividers and
 * spacers.
 */
import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, REVISION, barMetrics, gapIn, normalise, paddingOf, stored, type Prefs } from "../src/core/prefs"
import { definitionsFor, everyApplies, globalDefinitions, normaliseDefaults, normaliseEnforced, optionOf, sourceOf } from "../src/core/widget-options"

/** What revision 4 drew for a spacing: the gap, the room inside a widget and the bar's trim. */
function before(sp: number) {
  const along = (v: number, pts: [number, number][]) => {
    if (v <= pts[0]![0]) return pts[0]![1]
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1]!
      const [x1, y1] = pts[i]!
      if (v <= x1) return y0 + ((v - x0) / (x1 - x0)) * (y1 - y0)
    }
    return pts[pts.length - 1]![1]
  }
  const px = (n: number) => `${Math.round(Math.max(0, n) * 100) / 100}px`
  return {
    "--osb-gap": px(along(sp, [[0, 1], [50, 2], [100, 4], [200, 10]])),
    "--osb-padx": px(along(sp, [[0, 3], [50, 5], [100, 8], [200, 12]])),
    "--osb-inner": px(along(sp, [[0, 3], [50, 4], [100, 5], [200, 8]])),
    "--osb-trim": px(Math.min(4, Math.max(0, along(sp, [[50, 4], [100, 0]])))),
  }
}
const pick = (m: Record<string, string>) => ({ "--osb-gap": m["--osb-gap"], "--osb-padx": m["--osb-padx"], "--osb-inner": m["--osb-inner"], "--osb-trim": m["--osb-trim"] })

describe("revision 5 migration", () => {
  test("every spacing becomes a density and a gap that draw exactly what it drew", () => {
    for (let sp = 0; sp <= 200; sp += 5) {
      const p = normalise({ revision: 4, sizePct: 100, spacingPct: sp } as never)
      expect(p.density).toBe(sp)
      expect(pick(barMetrics(p))).toEqual(before(sp))
    }
  })
  test("a store from before the percentages keeps its spacing too", () => {
    expect(pick(barMetrics(normalise({ spacing: "tight" } as never)))).toEqual(before(0))
    expect(pick(barMetrics(normalise({ compact: true } as never)))).toEqual(before(50))
  })
  test("the bar's label style becomes the default label style for every widget", () => {
    const p = normalise({ revision: 4, labelCase: "upper" } as never)
    expect(p.widgetDefaults).toEqual({ labelCase: "upper" })
    expect(p.widgetEnforced).toEqual([])
    for (const id of ["clock", "allowance", "context", "acme.build"]) expect(optionOf(p, id, "labelCase")).toBe("upper")
    expect(sourceOf(p, "clock", "labelCase")).toBe("every")
    // Sentence case was the default: nothing to carry.
    expect(normalise({ revision: 4, labelCase: "sentence" } as never).widgetDefaults).toEqual({})
  })
  test("a revision 5 store keeps its own density and gap, and earlier fields do not migrate again", () => {
    const p = normalise({ revision: 5, densityPct: 40, gapPx: 7.5, spacingPct: 150, labelCase: "upper", widgetDefaults: {} } as never)
    expect([p.density, p.gap]).toEqual([40, 7.5])
    expect(p.widgetDefaults).toEqual({})
  })
  test("stored and read again, nothing changes; earlier versions still read their spacing and label style", () => {
    const p: Prefs = { ...DEFAULT_PREFS, density: 35, gap: 1.7, widgetDefaults: { labelCase: "upper", presentation: "detailed" }, widgetEnforced: ["presentation"] }
    const s = stored(p) as Record<string, unknown>
    expect(s.revision).toBe(REVISION)
    expect([s.densityPct, s.gapPx, s.spacingPct, s.labelCase]).toEqual([35, 1.7, 35, "upper"])
    const again = normalise(s as never)
    expect([again.density, again.gap, again.widgetDefaults, again.widgetEnforced]).toEqual([35, 1.7, p.widgetDefaults, ["presentation"]])
  })
})

describe("density and gap", () => {
  test("the gap is kept to the tenth, within its range", () => {
    expect([gapIn(1.7), gapIn(1.74), gapIn(-3), gapIn(40), gapIn("4"), gapIn(Number.NaN)]).toEqual([1.7, 1.7, 0, 12, 4, 4])
  })
  test("density sets the room inside widgets and the bar's height, not the gap", () => {
    const a = barMetrics({ size: 100, density: 0, gap: 4 })
    expect(a["--osb-gap"]).toBe("4px")
    expect([a["--osb-padx"], a["--osb-inner"], a["--osb-trim"]]).toEqual(["3px", "3px", "4px"])
  })
  test("a widget's padding follows the density unless it has its own", () => {
    const p = { ...DEFAULT_PREFS, density: 60 }
    expect(optionOf(p, "clock", "padding")).toBe(60)
    expect(sourceOf(p, "clock", "padding")).toBe("default")
    const own = { ...p, widgetOptions: { clock: { padding: 150 } } }
    expect(optionOf(own, "clock", "padding")).toBe(150)
    expect(paddingOf(100)).toEqual({ "--osb-padx": "8px", "--osb-inner": "5px" })
  })
})

describe("every widget: defaults and enforced options", () => {
  const base: Prefs = { ...DEFAULT_PREFS, widgetOptions: { clock: { presentation: "compact" }, allowance: { gauge: "bar" } } }
  test("a default reaches every widget without a choice of its own", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed" } }
    expect(optionOf(p, "clock", "presentation")).toBe("compact")
    expect(sourceOf(p, "clock", "presentation")).toBe("own")
    expect(optionOf(p, "branch", "presentation")).toBe("detailed")
    expect(sourceOf(p, "branch", "presentation")).toBe("every")
  })
  test("an enforced option overrides each widget's own choice, which returns when released", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed", gauge: "ring" }, widgetEnforced: ["presentation", "gauge"] }
    expect(optionOf(p, "clock", "presentation")).toBe("detailed")
    expect(sourceOf(p, "clock", "presentation")).toBe("enforced")
    expect(optionOf(p, "allowance", "gauge")).toBe("ring")
    // The own choice is kept underneath.
    expect(p.widgetOptions.clock).toEqual({ presentation: "compact" })
    const released = { ...p, widgetEnforced: [] }
    expect(optionOf(released, "clock", "presentation")).toBe("compact")
    expect(optionOf(released, "allowance", "gauge")).toBe("bar")
  })
  test("enforcing an option with no default of its own enforces the option's default", () => {
    const p = { ...base, widgetEnforced: ["presentation"] }
    expect(optionOf(p, "clock", "presentation")).toBe("standard")
    expect(sourceOf(p, "clock", "presentation")).toBe("enforced")
  })
  test("a default a widget cannot take is not given to it", () => {
    // The clock has no gauge; a gauge default reaches only the widgets that draw one.
    const p = { ...base, widgetDefaults: { gauge: "ring" }, widgetEnforced: ["gauge"] }
    expect(optionOf(p, "clock", "gauge")).toBeUndefined()
    expect(optionOf(p, "context", "gauge")).toBe("ring")
  })
  test("dividers and spacers take nothing from every widget", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed" }, widgetEnforced: ["presentation"] }
    expect(optionOf(p, "divider:1", "presentation")).toBeUndefined()
    expect(sourceOf(p, "divider:1", "lineOpacity")).toBe("default")
  })
  test("saved defaults and locks are repaired", () => {
    expect(normaliseDefaults({ presentation: "detailed", labelCase: "shout", bogus: 1, padding: 55 })).toEqual({ presentation: "detailed" })
    expect(normaliseDefaults("x")).toEqual({})
    expect(normaliseEnforced(["gauge", "gauge", "bogus", 3])).toEqual(["gauge"])
    expect(normaliseEnforced(undefined)).toEqual([])
  })
  test("a default is listed while a widget in the bar uses it, or while it is set", () => {
    const def = (key: string) => globalDefinitions().find(d => d.key === key)!
    // Labels show in the detailed presentation: listed once one widget is detailed.
    expect(everyApplies(DEFAULT_PREFS, def("labelCase"))).toBe(false)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetOptions: { branch: { presentation: "detailed" } } }, def("labelCase"))).toBe(true)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetDefaults: { labelCase: "upper" } }, def("labelCase"))).toBe(true)
    // A ring's centre: the allowance draws a ring by default; with bars only, it is not listed.
    expect(everyApplies(DEFAULT_PREFS, def("centre"))).toBe(true)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetOptions: { allowance: { gauge: "bar" }, context: { gauge: "bar" } } }, def("centre"))).toBe(false)
  })
  test("every shared option has one definition", () => {
    const keys = globalDefinitions().map(d => d.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys).toContain("labelCase")
    expect(keys).not.toContain("padding")
  })
})

describe("dividers and spacers", () => {
  test("a divider's options default to the line it always drew", () => {
    expect(definitionsFor("divider:3").map(d => d.key)).toEqual(["lineOpacity", "lineWeight", "lineHeight", "lineMargin"])
    expect(["lineOpacity", "lineWeight", "lineHeight", "lineMargin"].map(k => optionOf(DEFAULT_PREFS, "divider:3", k))).toEqual([100, 1, 12, 0])
  })
  test("a spacer keeps its width unless set to shrink first", () => {
    expect(definitionsFor("spacer:2").map(d => d.key)).toEqual(["whenTight"])
    expect(optionOf(DEFAULT_PREFS, "spacer:2", "whenTight")).toBe("keep")
  })
})
