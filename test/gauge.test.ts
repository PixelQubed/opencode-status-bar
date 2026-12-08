import { describe, expect, test } from "bun:test"
import { DEFAULT_LOOK, GAUGE_STYLES, SINGLE_STYLES, arcGeometry, barGeometry, capacity, concentricGeometry, dotGeometry, lit, ringGeometry, segmentGeometry, singleOf, stackGeometry, verticalGeometry, type GaugeLook } from "../src/core/gauge"
import { DEFAULT_PREFS, barMetrics, normalise, stored } from "../src/core/prefs"
import { definitionsFor, optionOf, setOption } from "../src/core/widget-options"

const base = { ring: 14, line: 1.5 }
const look = (patch: Partial<GaugeLook> = {}): GaugeLook => ({ ...DEFAULT_LOOK, ...patch })

describe("the defaults draw what the bar drew before", () => {
  test("a 22 × 4 px bar with round ends, and a ring of the bar's size and line", () => {
    expect(barGeometry(look(), base)).toEqual({ w: 22, h: 4, radius: 2 })
    expect(ringGeometry(look(), base)).toEqual({ d: 14, line: 1.5, round: true })
    const m = barMetrics(DEFAULT_PREFS)
    expect([Number(m["--osb-ring-n"]), Number(m["--osb-ring-px"])]).toEqual([14, 1.5])
  })
  test("an existing store's gauge and options are kept, and its widgets gain no options", () => {
    for (const gauge of ["bar", "ring"]) {
      const p = normalise({ ...stored(DEFAULT_PREFS), gauge } as never)
      expect(p.gauge).toBe(gauge as never)
      expect(optionOf(p, "allowance", "gauge")).toBe(gauge)
      expect(p.widgetOptions).toEqual({})
    }
    // A provider's own "none" (figures only) from before is still valid.
    const p = normalise({ ...stored(DEFAULT_PREFS), widgetOptions: { "allowance:openai": { gauge: "none" } } } as never)
    expect(optionOf(p, "allowance:openai", "gauge")).toBe("none")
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
    expect(listed("allowance", { gauge: "ring" })).toEqual(["gaugeSize", "thickness", "rounding", "colour", "motion"])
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
  test("the context window, one figure, draws a bar-wide group style as its single counterpart", () => {
    expect(optionOf({ ...DEFAULT_PREFS, gauge: "stack" }, "context", "gauge")).toBe("bar")
    expect(optionOf({ ...DEFAULT_PREFS, gauge: "concentric" }, "context", "gauge")).toBe("ring")
    expect(optionOf({ ...DEFAULT_PREFS, gauge: "dots" }, "context", "gauge")).toBe("dots")
  })
  test("every style is a valid bar-wide choice, and an unknown one falls back", () => {
    for (const gauge of GAUGE_STYLES) expect(normalise({ ...stored(DEFAULT_PREFS), gauge } as never).gauge).toBe(gauge)
    expect(normalise({ ...stored(DEFAULT_PREFS), gauge: "sparkle" } as never).gauge).toBe(DEFAULT_PREFS.gauge)
  })
})
