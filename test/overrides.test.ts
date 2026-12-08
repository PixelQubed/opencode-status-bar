/**
 * Revisions 5 and 6: the bar's look as Overrides. Revision 5 split the spacing into a density and the gap between
 * items; revision 6 makes the size, the density (now the padding) and the type the defaults for every widget in
 * Overrides, each of which a widget can also set for itself. A migrated store draws exactly what it drew.
 */
import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, REVISION, barMetrics, barScale, fontOf, gapIn, metricsOf, normalise, paddingOf, stored, type Prefs } from "../src/core/prefs"
import { definitionsFor, everyApplies, globalDefinitions, globalValue, normaliseDefaults, normaliseEnforced, optionOf, sourceOf } from "../src/core/widget-options"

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
const look = (p: Prefs) => [globalValue(p, "scale"), globalValue(p, "padding"), globalValue(p, "font")]

describe("migration to Overrides", () => {
  test("every spacing becomes a padding default and a gap that draw exactly what it drew", () => {
    for (let sp = 0; sp <= 200; sp += 5) {
      const p = normalise({ revision: 4, sizePct: 100, spacingPct: sp } as never)
      expect(globalValue(p, "padding")).toBe(sp)
      expect(pick(barMetrics(p))).toEqual(before(sp))
    }
  })
  test("a store from before the percentages keeps its spacing too", () => {
    expect(pick(barMetrics(normalise({ spacing: "tight" } as never)))).toEqual(before(0))
    expect(pick(barMetrics(normalise({ compact: true } as never)))).toEqual(before(50))
  })
  test("a revision 5 store's density, size and type become the defaults for every widget", () => {
    const p = normalise({ revision: 5, densityPct: 40, sizePct: 110, gapPx: 7.5, face: "mono", labelCase: "upper", widgetDefaults: {} } as never)
    expect(p.widgetDefaults).toEqual({ font: "mono", scale: 110, padding: 40 })
    expect(p.gap).toBe(7.5)
    // Revision 5 had moved the label style already.
    expect(p.widgetDefaults.labelCase).toBeUndefined()
    const custom = normalise({ revision: 5, face: "custom", font: 'Inter; } body { color: red }, "Segoe UI"' } as never)
    expect(custom.widgetDefaults).toEqual({ font: "Inter body color red, Segoe UI" })
    expect(fontOf(custom.widgetDefaults.font)).toBe('"Inter body color red", "Segoe UI", var(--v2-font-family-sans, system-ui, sans-serif)')
  })
  test("the defaults draw what the bar-wide settings drew", () => {
    const was = normalise({ revision: 5, densityPct: 40, sizePct: 110, gapPx: 4 } as never)
    expect(barMetrics(was)).toEqual(metricsOf({ scale: 110, padding: 40, gap: 4 }))
  })
  test("a default store gains no defaults: its look is unchanged until a choice is made", () => {
    expect(normalise({ revision: 5, densityPct: 100, sizePct: 100, gapPx: 4, face: "host" } as never).widgetDefaults).toEqual({})
    expect(normalise(undefined).widgetDefaults).toEqual({})
  })
  test("a choice already in the defaults is kept over the bar-wide setting", () => {
    const p = normalise({ revision: 5, densityPct: 40, widgetDefaults: { padding: 150 } } as never)
    expect(p.widgetDefaults).toEqual({ padding: 150 })
  })
  test("the bar's label style becomes the default label style for every widget", () => {
    const p = normalise({ revision: 4, labelCase: "upper" } as never)
    expect(p.widgetDefaults).toEqual({ labelCase: "upper" })
    expect(p.widgetEnforced).toEqual([])
    for (const id of ["clock", "allowance", "context", "acme.build"]) expect(optionOf(p, id, "labelCase")).toBe("upper")
    expect(sourceOf(p, "clock", "labelCase")).toBe("every")
    expect(normalise({ revision: 4, labelCase: "sentence" } as never).widgetDefaults).toEqual({})
  })
  test("a revision 6 store does not migrate the bar-wide fields again", () => {
    // A revision 6 store writes them for earlier versions; reading it takes the defaults as they are.
    const p = normalise({ revision: 6, densityPct: 40, sizePct: 110, face: "mono", gapPx: 3, widgetDefaults: {} } as never)
    expect(p.widgetDefaults).toEqual({})
    expect(look(p)).toEqual([100, 100, "host"])
  })
  test("stored and read again, nothing changes; earlier versions still read the nearest look", () => {
    const p: Prefs = {
      ...DEFAULT_PREFS,
      gap: 1.7,
      developer: true,
      widgetDefaults: { labelCase: "upper", presentation: "detailed", padding: 35, scale: 110, font: "mono" },
      widgetEnforced: ["presentation", "font"],
    }
    const s = stored(p) as Record<string, unknown>
    expect(s.revision).toBe(REVISION)
    expect([s.densityPct, s.sizePct, s.gapPx, s.spacingPct, s.labelCase, s.face, s.typeface]).toEqual([35, 110, 1.7, 35, "upper", "mono", "mono"])
    expect(normalise(s as never)).toEqual(p)
    const named = stored({ ...DEFAULT_PREFS, widgetDefaults: { font: "Inter, Segoe UI" } }) as Record<string, unknown>
    expect([named.face, named.typeface, named.font]).toEqual(["custom", "host", "Inter, Segoe UI"])
  })
})

describe("padding, size, font and gap", () => {
  test("the gap is kept to the tenth, within its range", () => {
    expect([gapIn(1.7), gapIn(1.74), gapIn(-3), gapIn(40), gapIn("4"), gapIn(Number.NaN)]).toEqual([1.7, 1.7, 0, 12, 4, 4])
  })
  test("the padding sets the room inside widgets and the bar's height, not the gap", () => {
    const a = metricsOf({ scale: 100, padding: 0, gap: 4 })
    expect(a["--osb-gap"]).toBe("4px")
    expect([a["--osb-padx"], a["--osb-inner"], a["--osb-trim"]]).toEqual(["3px", "3px", "4px"])
  })
  test("a widget's padding follows the default unless it has its own", () => {
    const p = { ...DEFAULT_PREFS, widgetDefaults: { padding: 60 } }
    expect(optionOf(p, "clock", "padding")).toBe(60)
    expect(sourceOf(p, "clock", "padding")).toBe("every")
    expect(sourceOf(DEFAULT_PREFS, "clock", "padding")).toBe("default")
    const own = { ...p, widgetOptions: { clock: { padding: 150 } } }
    expect(optionOf(own, "clock", "padding")).toBe(150)
    expect(paddingOf(100)).toEqual({ "--osb-padx": "8px", "--osb-inner": "5px" })
  })
  test("the bar is as tall as its largest widget", () => {
    expect(barScale(DEFAULT_PREFS)).toBe(100)
    const big = { ...DEFAULT_PREFS, widgetOptions: { allowance: { scale: 120 } } }
    expect(barScale(big)).toBe(120)
    // A widget out of the bar does not count.
    expect(barScale({ ...DEFAULT_PREFS, widgetOptions: { clock: { scale: 130 } } })).toBe(100)
    // A smaller widget does not shrink the bar below the default.
    expect(barScale({ ...DEFAULT_PREFS, widgetDefaults: { scale: 110 }, widgetOptions: { allowance: { scale: 90 } } })).toBe(110)
  })
  test("each widget has a font and a size of its own", () => {
    for (const id of ["clock", "allowance", "context", "acme.build"]) expect(definitionsFor(id).map(d => d.key).slice(0, 4)).toEqual(["presentation", "labelCase", "font", "scale"])
    const p = { ...DEFAULT_PREFS, widgetDefaults: { font: "mono" }, widgetOptions: { clock: { font: "Georgia", scale: 90 } } }
    expect([optionOf(p, "clock", "font"), optionOf(p, "branch", "font"), optionOf(p, "clock", "scale")]).toEqual(["Georgia", "mono", 90])
  })
  test("a font is OpenCode's type, its code font or cleaned names", () => {
    expect(fontOf("host")).toBeUndefined()
    expect(fontOf("mono")).toBe("var(--v2-font-family-code, ui-monospace, monospace)")
    expect(fontOf("Georgia")).toBe('"Georgia", var(--v2-font-family-sans, system-ui, sans-serif)')
    expect(normaliseDefaults({ font: "x;}" })).toEqual({})
    expect(normaliseDefaults({ font: "Georgia, serif" })).toEqual({ font: "Georgia, serif" })
    expect(normaliseDefaults({ font: 3 })).toEqual({})
  })
})

describe("untrusted values never reach CSS unchecked", () => {
  const hostile = ['x"; } body { display: none } .y { "', "a;b", "url(https://x.test/f)", "x\\22", "</style>", "x\u0000y", "@import 'x'"]
  test("a saved font, for every widget or one, is kept only when it is already clean", () => {
    for (const font of hostile) {
      expect(normaliseDefaults({ font })).toEqual({})
      expect(normalise({ revision: 6, widgetDefaults: { font }, widgetOptions: { clock: { font } } } as never).widgetOptions).toEqual({})
    }
  })
  test("a migrated custom font is cleaned, and its CSS is quoted names with no syntax of its own", () => {
    for (const font of hostile) {
      const p = normalise({ revision: 5, face: "custom", font } as never)
      const css = fontOf(p.widgetDefaults.font) ?? ""
      const names = css.replace(/, var\(--v2-font-family-sans, system-ui, sans-serif\)$/, "")
      expect(names).not.toMatch(/[;{}()<>@\\\u0000]/)
      for (const part of names ? names.split(", ") : []) expect(part).toMatch(/^"[\p{L}\p{N} ._-]+"$|^[a-z-]+$/u)
    }
  })
  test("numbers are kept to their ranges and steps", () => {
    expect(normaliseDefaults({ scale: 1e9, padding: -5, thickness: 33 })).toEqual({})
    expect(normalise({ revision: 6, widgetOptions: { clock: { scale: "120px" as never, padding: 1.5 } } } as never).widgetOptions).toEqual({})
  })
  test("Developer mode is a plain switch", () => {
    for (const developer of ["true", 1, {}, null]) expect(normalise({ revision: 6, developer } as never).developer).toBe(false)
    expect(normalise({ revision: 6, developer: true } as never).developer).toBe(true)
  })
})

describe("Overrides: defaults and locks", () => {
  const base: Prefs = { ...DEFAULT_PREFS, widgetOptions: { clock: { presentation: "compact", font: "Georgia" }, allowance: { gauge: "bar" } } }
  test("a default reaches every widget without a choice of its own", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed" } }
    expect(optionOf(p, "clock", "presentation")).toBe("compact")
    expect(sourceOf(p, "clock", "presentation")).toBe("own")
    expect(optionOf(p, "branch", "presentation")).toBe("detailed")
    expect(sourceOf(p, "branch", "presentation")).toBe("every")
  })
  test("a lock enforces the default over each widget's own choice, which returns when it is unlocked", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed", gauge: "ring", font: "mono" }, widgetEnforced: ["presentation", "gauge", "font"] }
    expect(optionOf(p, "clock", "presentation")).toBe("detailed")
    expect(sourceOf(p, "clock", "presentation")).toBe("enforced")
    expect(optionOf(p, "allowance", "gauge")).toBe("ring")
    expect(optionOf(p, "clock", "font")).toBe("mono")
    // The own choices are kept underneath.
    expect(p.widgetOptions.clock).toEqual({ presentation: "compact", font: "Georgia" })
    const released = { ...p, widgetEnforced: [] }
    expect(optionOf(released, "clock", "presentation")).toBe("compact")
    expect(optionOf(released, "allowance", "gauge")).toBe("bar")
    expect(optionOf(released, "clock", "font")).toBe("Georgia")
  })
  test("locking an option with no default enforces the option's default", () => {
    const p = { ...base, widgetEnforced: ["presentation", "font"] }
    expect(optionOf(p, "clock", "presentation")).toBe("standard")
    expect(optionOf(p, "clock", "font")).toBe("host")
    expect(sourceOf(p, "clock", "presentation")).toBe("enforced")
  })
  test("a default a widget cannot take is not given to it", () => {
    const p = { ...base, widgetDefaults: { gauge: "ring" }, widgetEnforced: ["gauge"] }
    expect(optionOf(p, "clock", "gauge")).toBeUndefined()
    expect(optionOf(p, "context", "gauge")).toBe("ring")
  })
  test("dividers and spacers take nothing from Overrides", () => {
    const p = { ...base, widgetDefaults: { presentation: "detailed", padding: 0 }, widgetEnforced: ["presentation", "padding"] }
    expect(optionOf(p, "divider:1", "presentation")).toBeUndefined()
    expect(optionOf(p, "spacer:1", "padding")).toBeUndefined()
    expect(sourceOf(p, "divider:1", "lineOpacity")).toBe("default")
  })
  test("saved defaults and locks are repaired", () => {
    expect(normaliseDefaults({ presentation: "detailed", labelCase: "shout", bogus: 1, padding: 55, scale: 400 })).toEqual({ presentation: "detailed", padding: 55 })
    expect(normaliseDefaults("x")).toEqual({})
    expect(normaliseEnforced(["gauge", "gauge", "bogus", 3, "font"])).toEqual(["gauge", "font"])
    expect(normaliseEnforced(undefined)).toEqual([])
  })
  test("an override is listed while a widget in the bar uses it, or while it is set", () => {
    const def = (key: string) => globalDefinitions().find(d => d.key === key)!
    for (const key of ["font", "scale", "padding"]) expect(everyApplies(DEFAULT_PREFS, def(key))).toBe(true)
    expect(everyApplies(DEFAULT_PREFS, def("labelCase"))).toBe(false)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetOptions: { branch: { presentation: "detailed" } } }, def("labelCase"))).toBe(true)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetDefaults: { labelCase: "upper" } }, def("labelCase"))).toBe(true)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetEnforced: ["labelCase"] }, def("labelCase"))).toBe(true)
    // A ring's centre: the allowance draws a ring by default; with bars only, it is not listed.
    expect(everyApplies(DEFAULT_PREFS, def("centre"))).toBe(true)
    expect(everyApplies({ ...DEFAULT_PREFS, widgetOptions: { allowance: { gauge: "bar" }, context: { gauge: "bar" } } }, def("centre"))).toBe(false)
  })
  test("every override has one definition, Font, Size and Padding among them", () => {
    const keys = globalDefinitions().map(d => d.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const key of ["font", "scale", "padding", "labelCase", "presentation"]) expect(keys).toContain(key)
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
