import { describe, expect, test } from "bun:test"
import { DEFAULT_LOOK, GAUGE_STYLES, SINGLE_STYLES, arcGeometry, barGeometry, capacity, concentricGeometry, dotGeometry, lit, needleGeometry, needleTurn, partOpacity, ringGeometry, segmentGeometry, singleOf, stackGeometry, verticalGeometry, type GaugeLook } from "../src/core/gauge"
import { DEFAULT_PREFS, anyCentred, barMetrics, cleanFont, fontStack, normalise, stored, type Prefs } from "../src/core/prefs"
import { applies, definitionsFor, optionOf, setOption } from "../src/core/widget-options"

const base = { ring: 14, line: 1.5 }
const look = (patch: Partial<GaugeLook> = {}): GaugeLook => ({ ...DEFAULT_LOOK, ...patch })

describe("the defaults draw what the bar drew before", () => {
  test("a 22 × 4 px bar with round ends, and a ring of the bar's size and line", () => {
    expect(barGeometry(look(), base)).toEqual({ w: 22, h: 4, radius: 2 })
    expect(ringGeometry(look(), base)).toEqual({ d: 14, line: 1.5, round: true })
    const m = barMetrics(DEFAULT_PREFS)
    expect([Number(m["--osb-ring-n"]), Number(m["--osb-ring-px"])]).toEqual([14, 1.5])
  })
  test("an earlier store's bar-wide gauge becomes the widgets' own, only where it is not their default", () => {
    // Revision 3 wrote the bar-wide gauge; revision 4 moves it.
    const r3 = (patch: object) => normalise({ ...stored(DEFAULT_PREFS), revision: 3, ...patch } as never)
    expect(r3({ gauge: "ring" }).widgetOptions).toEqual({})
    expect(r3({ gauge: "bar" }).widgetOptions).toEqual({ allowance: { gauge: "bar" }, context: { gauge: "bar" } })
    // A provider's own "none" (figures only) from before is still valid.
    expect(optionOf(r3({ widgetOptions: { "allowance:openai": { gauge: "none" } } }), "allowance:openai", "gauge")).toBe("none")
  })
})

describe("every style fits the bar's height", () => {
  for (const size of [50, 100]) {
    for (const thickness of [50, 100, 200]) {
      test(`size ${size} %, thickness ${thickness} %`, () => {
        const l = look({ size, thickness, rows: 3 })
        const heights = [
          ringGeometry(l, base).d,
          arcGeometry(l, base).h,
          barGeometry(l, base).h,
          segmentGeometry(l, base).h,
          verticalGeometry(l, base).h,
          dotGeometry(l, base).h,
          stackGeometry(l, base, 3).h,
          concentricGeometry(l, base, 3).d,
        ]
        for (const h of heights) expect(h).toBeLessThanOrEqual(base.ring)
      })
    }
  }
  test("dots give up rows that would not fit; segments never go under a pixel", () => {
    expect(dotGeometry(look({ rows: 3, thickness: 200 }), base).rows).toBe(2)
    expect(segmentGeometry(look({ segments: 24, length: 12, segmentGap: 2 }), base).n).toBe(4)
  })
})

describe("several windows in one gauge", () => {
  test("a group draws as many windows as it has room for, at least one", () => {
    expect(capacity(look({ style: "stack" }), base)).toBe(6)
    // 7 px holds two 1.5 px rows 4 px apart, not three.
    expect(capacity(look({ style: "stack", size: 50, rowGap: 4 }), base)).toBe(2)
    expect(capacity(look({ style: "concentric" }), base)).toBe(3)
    expect(capacity(look({ style: "concentric", thickness: 200, rowGap: 4 }), base)).toBe(1)
    expect(capacity(look({ style: "bar" }), base)).toBe(1)
  })
  test("stacked rows share the height evenly, centred; rings step inwards", () => {
    const s = stackGeometry(look({ style: "stack" }), base, 3)
    expect(s.row).toBe(4)
    expect(s.tops).toEqual([0, 5, 10])
    expect(stackGeometry(look({ style: "stack" }), base, 4).row).toBe(2.75)
    expect(concentricGeometry(look({ style: "concentric" }), base, 3).radii).toEqual([6.25, 3.75, 1.25])
  })
  test("a group drawing one share is its single counterpart", () => {
    expect(singleOf("stack")).toBe("bar")
    expect(singleOf("concentric")).toBe("ring")
    expect(SINGLE_STYLES).not.toContain("stack")
  })
})

test("a share lights whole cells, then part of the next", () => {
  expect(lit(35, 10)).toEqual([1, 1, 1, 0.5, 0, 0, 0, 0, 0, 0])
  expect(lit(-5, 3)).toEqual([0, 0, 0])
  expect(lit(140, 2)).toEqual([1, 1])
})

describe("segments and dots are drawn on whole device pixels", () => {
  const whole = (v: number) => Math.abs(v - Math.round(v)) < 1e-6
  for (const dpr of [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5]) {
    test(`at ${dpr}× every segment, dot and gap is the same whole number of device pixels`, () => {
      for (const length of [8, 22, 40, 64])
        for (const segments of [3, 10, 24])
          for (const segmentGap of [0, 1, 2, 4]) {
            const l = look({ length, segments, segmentGap })
            const s = segmentGeometry(l, { ...base, dpr })
            expect(s.n).toBeGreaterThanOrEqual(1)
            expect(whole(s.seg * dpr) && s.seg * dpr >= 1).toBe(true)
            expect(whole(s.gap * dpr)).toBe(true)
            expect(whole(s.h * dpr)).toBe(true)
            // One step between every two segments, and the bar ends at the last one.
            const steps = new Set(s.xs.slice(1).map((x, i) => Math.round((x - s.xs[i]!) * dpr * 1000)))
            expect(steps.size).toBeLessThanOrEqual(1)
            expect(Math.abs(s.xs.at(-1)! + s.seg - s.w)).toBeLessThan(1e-9)
            expect(s.radius).toBeLessThanOrEqual(s.seg / 2)
            const d = dotGeometry(l, { ...base, dpr })
            expect(whole(d.dot * dpr) && whole(d.gap * dpr) && whole(d.rowGap * dpr)).toBe(true)
            expect(d.h).toBeLessThanOrEqual(base.ring + 1 / dpr)
          }
    })
  }
  test("a 1.3 px segment is no longer asked for: the bar keeps whole segments and the nearest length", () => {
    // 10 segments with 1 px gaps in 22 px were 1.3 px each, drawn 1 or 2 px wide; now 1 px each, 19 px in all.
    const s = segmentGeometry(look({ length: 22, segments: 10, segmentGap: 1 }), { ...base, dpr: 1 })
    expect(s.seg).toBe(1)
    expect(s.w).toBe(19)
    const at125 = segmentGeometry(look({ length: 22, segments: 10, segmentGap: 1 }), { ...base, dpr: 1.25 })
    expect(at125.seg * 1.25).toBe(2)
    expect(at125.gap * 1.25).toBe(1)
  })
})

test("a part-lit segment fades in rather than being cut off", () => {
  expect(partOpacity(0)).toBe(0)
  expect(partOpacity(1)).toBe(1)
  expect(partOpacity(0.5)).toBe(0.6)
  expect(partOpacity(0.01)).toBeGreaterThan(0.2)
  // Stronger as more of it is lit, never past full.
  const steps = [0.1, 0.3, 0.5, 0.7, 0.9].map(partOpacity)
  expect([...steps].sort((a, b) => a - b)).toEqual(steps)
  expect(Math.max(...steps)).toBeLessThan(1)
})

describe("options", () => {
  const listed = (id: string, options: Record<string, unknown>) => {
    let all = {}
    for (const [k, v] of Object.entries(options)) all = setOption(all, id, k, v as never)
    const p = { ...DEFAULT_PREFS, widgetOptions: all }
    return definitionsFor(id)
      .filter(d => d.group === "gauge" && d.key !== "gauge" && (!d.when || d.when(k => optionOf(p, id, k))))
      .map(d => d.key)
  }
  test("only the options a style uses are listed", () => {
    expect(listed("allowance", { gauge: "ring" })).toEqual(["centre", "needle", "gaugeSize", "thickness", "rounding", "colour", "motion"])
    expect(listed("context", { gauge: "arc" })).toEqual(["needle", "gaugeSize", "thickness", "rounding", "colour", "motion"])
    expect(listed("allowance", { gauge: "segments" })).toEqual(["gaugeLength", "thickness", "segments", "segmentGap", "rounding", "colour", "motion"])
    expect(listed("allowance", { gauge: "dots" })).toEqual(["thickness", "segments", "segmentGap", "rows", "rowGap", "rounding", "colour", "motion"])
    expect(listed("allowance", { gauge: "stack" })).toEqual(["gaugeLength", "gaugeSize", "thickness", "rowGap", "rounding", "colour", "motion"])
    expect(listed("allowance", { gauge: "none" })).toEqual([])
  })
  test("each provider can draw in its own style over every provider's", () => {
    let all = setOption({}, "allowance", "gauge", "concentric")
    all = setOption(all, "allowance:openai", "gauge", "dots")
    const p = { ...DEFAULT_PREFS, widgetOptions: all }
    expect(optionOf(p, "allowance:anthropic", "gauge")).toBe("concentric")
    expect(optionOf(p, "allowance:openai", "gauge")).toBe("dots")
  })
  test("the context window, one figure, takes an earlier bar-wide group style as its single counterpart", () => {
    const r3 = (gauge: string) => normalise({ ...stored(DEFAULT_PREFS), revision: 3, gauge } as never)
    expect(optionOf(r3("stack"), "context", "gauge")).toBe("bar")
    expect(optionOf(r3("concentric"), "context", "gauge")).toBe("ring")
    expect(optionOf(r3("dots"), "context", "gauge")).toBe("dots")
  })
  test("every earlier bar-wide style migrates, and an unknown one is the ring", () => {
    for (const gauge of GAUGE_STYLES) expect(optionOf(normalise({ ...stored(DEFAULT_PREFS), revision: 3, gauge } as never), "allowance", "gauge")).toBe(gauge)
    expect(normalise({ ...stored(DEFAULT_PREFS), revision: 3, gauge: "sparkle" } as never).widgetOptions).toEqual({})
  })
})

describe("revision 4: the bar-wide look becomes each widget's", () => {
  const r3 = (patch: object) => normalise({ ...stored(DEFAULT_PREFS), revision: 3, ...patch } as never)
  test("the density becomes every widget's presentation, and a widget that followed it shows what it showed", () => {
    const p = r3({ density: "detailed", widgetOptions: { branch: { presentation: "compact" }, "allowance:openai": { presentation: "inherit" } } })
    expect(optionOf(p, "server", "presentation")).toBe("detailed")
    expect(optionOf(p, "clock", "presentation")).toBe("detailed")
    expect(optionOf(p, "branch", "presentation")).toBe("compact")
    expect(optionOf(p, "allowance:openai", "presentation")).toBe("detailed")
    // Compact density: a stored "inherit" is the standard presentation, and nothing else gains an option.
    expect(r3({ density: "compact", widgetOptions: { server: { presentation: "inherit" } } }).widgetOptions).toEqual({ server: { presentation: "standard" } })
  })
  test("the ring's centre and weight go to each widget drawing a ring, a provider's own style included", () => {
    const p = r3({ ringCenter: "percent", ringWeightPct: 65, widgetOptions: { "allowance:openai": { gauge: "arc" }, "allowance:x": { gauge: "bar" } } })
    expect([optionOf(p, "allowance", "centre"), optionOf(p, "context", "centre")]).toEqual(["percent", "percent"])
    expect([optionOf(p, "allowance", "thickness"), optionOf(p, "allowance:openai", "thickness"), optionOf(p, "allowance:x", "thickness")]).toEqual([65, 65, 100])
    expect(p.widgetOptions["allowance:openai"]).toEqual({ gauge: "arc" })
    // The context window's ring takes the icon only where its icon was in the cell; a candidate's mark "inside" is the icon centre.
    expect(optionOf(r3({ ringCenter: "icon" }), "context", "centre")).toBe("none")
    expect(optionOf(r3({ ringCenter: "icon", contextIcon: true, widgetOptions: { context: { icon: true } } }), "context", "centre")).toBe("icon")
    const inside = r3({ widgetOptions: { allowance: { iconAt: "inside" } } })
    expect(inside.widgetOptions.allowance).toEqual({ centre: "icon" })
  })
  test("a revision 4 store round-trips, and still writes the nearest bar-wide fields for earlier versions", () => {
    let o = setOption({}, "allowance", "gauge", "dots")
    o = setOption(o, "server", "presentation", "detailed")
    const p: Prefs = { ...DEFAULT_PREFS, widgetDefaults: { font: "Inter, sans-serif" }, widgetOptions: o }
    const s = stored(p)
    expect(normalise(s as never)).toEqual(p)
    expect([s.gauge, s.ringCenter, s.density, s.typeface, s.face]).toEqual(["bar", "none", "compact", "host", "custom"])
    const ring = stored({ ...DEFAULT_PREFS, widgetOptions: setOption(setOption({}, "allowance", "centre", "icon"), "allowance", "thickness", 150) })
    expect([ring.gauge, ring.ringCenter, ring.ringWeightPct, ring.ringWeight]).toEqual(["ring", "icon", 150, "bold"])
  })
  test("a ring that holds something is drawn larger, and so is the bar's cell height", () => {
    const p = { ...DEFAULT_PREFS, widgetOptions: setOption({}, "allowance:openai", "centre", "percent") }
    expect(anyCentred(DEFAULT_PREFS)).toBe(false)
    expect(anyCentred(p)).toBe(true)
    expect(Number(barMetrics(p, true)["--osb-ring-n"])).toBeGreaterThan(Number(barMetrics(p)["--osb-ring-n"]))
  })
})

describe("needles", () => {
  test("a ring's needle turns from the top, a semicircle's from the left", () => {
    expect([needleTurn(0, false), needleTurn(25, false), needleTurn(100, false), needleTurn(140, false)]).toEqual([0, 90, 360, 360])
    expect([needleTurn(0, true), needleTurn(50, true), needleTurn(100, true)]).toEqual([-90, 0, 90])
  })
  test("it reaches the line, and stops short of what a ring holds", () => {
    expect(needleGeometry(5.5, 1.5, false)).toEqual({ tail: 0, tip: 5.5, width: 1.13, hub: 1.13 })
    expect(needleGeometry(5.5, 1.5, true).tail).toBeGreaterThan(3)
    expect(needleGeometry(5.5, 1.5, true).hub).toBe(0)
  })
})

describe("custom fonts", () => {
  test("names are kept, anything else is dropped", () => {
    expect(cleanFont(` "Fira Sans", Inter ;} body{color:red , monospace`)).toBe("Fira Sans, Inter body color red, monospace")
    expect(cleanFont(42)).toBe("")
    expect(cleanFont("a".repeat(400)).length).toBe(120)
  })
  test("each name is quoted, generic families are not, and the app's type follows", () => {
    expect(fontStack("Fira Sans, Monospace")).toBe(`"Fira Sans", monospace, var(--v2-font-family-sans, system-ui, sans-serif)`)
    expect(fontStack(" , ")).toBeUndefined()
  })
})

describe("options follow what governs them", () => {
  const listed = (id: string, options: Record<string, unknown>) => {
    let all = {}
    for (const [k, v] of Object.entries(options)) all = setOption(all, id, k, v as never)
    const p = { ...DEFAULT_PREFS, widgetOptions: all }
    return definitionsFor(id).filter(d => applies(p, id, d)).map(d => d.key)
  }
  test("a ring holding the icon hides where the icon would sit", () => {
    expect(listed("allowance", { centre: "icon" })).not.toContain("iconAt")
    expect(listed("allowance", { centre: "icon", gauge: "bar" })).toContain("iconAt")
    expect(listed("context", { centre: "icon" })).not.toContain("icon")
    expect(listed("allowance", { mark: "name" })).not.toContain("iconAt")
  })
  test("details are listed only where the presentation shows them", () => {
    expect(listed("allowance", {})).not.toContain("labels")
    expect(listed("allowance", { presentation: "detailed" })).toContain("labels")
    expect(listed("allowance", { presentation: "compact" })).not.toContain("reset")
    expect(listed("branch", { presentation: "detailed", status: false })).not.toContain("files")
    expect(listed("branch", { presentation: "detailed" })).toContain("lines")
    expect(listed("context", { gauge: "none" })).not.toContain("percent")
    expect(listed("tokens", {})).not.toContain("input")
    expect(listed("tokens", { total: false })).toContain("input")
  })
  test("the presentation comes first: it decides what the rest are", () => {
    expect(definitionsFor("clock")[0]!.key).toBe("presentation")
    expect(definitionsFor("acme.thing").map(d => d.key)).toEqual(["presentation", "labelCase", "font", "scale", "padding", "yield", "keep"])
  })
})
