import { describe, expect, test } from "bun:test"
import {
  anyDetailChoices,
  detailApplies,
  detailDefinitionsFor,
  detailOptionOf,
  detailSourceOf,
  normaliseDetailDefaults,
  normaliseDetailEnforced,
  normaliseDetailOptions,
} from "../src/core/detail-options"
import { DEFAULT_PREFS, normalise, stored, type Prefs } from "../src/core/prefs"
import { optionOf } from "../src/core/widget-options"

const with_ = (patch: Partial<Prefs>): Prefs => normalise({ ...DEFAULT_PREFS, ...patch })
const def = (id: string, key: string) => detailDefinitionsFor(id).find(d => d.key === key)!

describe("detail views keep their look until the user changes it", () => {
  test("every default draws the view as it was", () => {
    const p = DEFAULT_PREFS
    expect(detailOptionOf(p, "allowance", "layout")).toBe("cards")
    expect(detailOptionOf(p, "allowance", "graph")).toBe("area")
    expect(detailOptionOf(p, "allowance", "chartHeight")).toBe(36)
    expect(detailOptionOf(p, "allowance", "projection")).toBe(true)
    expect(detailOptionOf(p, "allowance", "even")).toBe(true)
    expect(detailOptionOf(p, "allowance", "display")).toBe("widget")
    expect(detailOptionOf(p, "allowance:openai", "width")).toBe("auto")
    expect(detailOptionOf(p, "context", "graph")).toBe("meter")
    expect(detailOptionOf(p, "branch", "fileCount")).toBe(8)
    expect(anyDetailChoices(p)).toBe(false)
  })
  test("a 1.0 store, and one from an earlier 1.1.0 candidate, have no detail choices", () => {
    const earlier = { ...stored(DEFAULT_PREFS) } as Record<string, unknown>
    delete earlier.detailOptions
    delete earlier.detailDefaults
    delete earlier.detailEnforced
    const p = normalise(earlier as Parameters<typeof normalise>[0])
    expect(p.detailOptions).toEqual({})
    expect(p.detailDefaults).toEqual({})
    expect(p.detailEnforced).toEqual([])
  })
  test("detail choices are kept through the store", () => {
    const p = with_({ detailOptions: { allowance: { graph: "segments" } }, detailDefaults: { width: 360 }, detailEnforced: ["width"] })
    const back = normalise(stored(p) as Parameters<typeof normalise>[0])
    expect(back.detailOptions).toEqual({ allowance: { graph: "segments" } })
    expect(back.detailDefaults).toEqual({ width: 360 })
    expect(back.detailEnforced).toEqual(["width"])
  })
})

describe("a detail view's options are its own", () => {
  test("independent of the widget in the bar", () => {
    const p = with_({ widgetOptions: { allowance: { gauge: "segments" } }, detailOptions: { allowance: { graph: "line" } } })
    expect(optionOf(p, "allowance", "gauge")).toBe("segments")
    expect(detailOptionOf(p, "allowance", "graph")).toBe("line")
  })
  test("own, then every allowance's, then the defaults for every view, then the option's own", () => {
    const p = with_({ detailOptions: { allowance: { chartHeight: 60 }, "allowance:openai": { chartHeight: 80 } }, detailDefaults: { spacing: 10 } })
    expect(detailOptionOf(p, "allowance:openai", "chartHeight")).toBe(80)
    expect(detailSourceOf(p, "allowance:openai", "chartHeight")).toBe("own")
    expect(detailOptionOf(p, "allowance:anthropic", "chartHeight")).toBe(60)
    expect(detailSourceOf(p, "allowance:anthropic", "chartHeight")).toBe("family")
    expect(detailOptionOf(p, "context", "spacing")).toBe(10)
    expect(detailSourceOf(p, "context", "spacing")).toBe("every")
    expect(detailSourceOf(p, "context", "padding")).toBe("default")
  })
  test("a locked option applies to every view and keeps each view's own choice for later", () => {
    const p = with_({ detailOptions: { allowance: { width: 480 } }, detailDefaults: { width: 320 }, detailEnforced: ["width"] })
    expect(detailOptionOf(p, "allowance", "width")).toBe(320)
    expect(detailSourceOf(p, "allowance", "width")).toBe("enforced")
    expect(p.detailOptions.allowance?.width).toBe(480)
    const unlocked = with_({ ...p, detailEnforced: [] })
    expect(detailOptionOf(unlocked, "allowance", "width")).toBe(480)
  })
  test("only options that apply to the chosen style are listed", () => {
    const meter = with_({ detailOptions: { allowance: { graph: "meter" } } })
    expect(detailApplies(meter, "allowance", def("allowance", "chartHeight"))).toBe(false)
    expect(detailApplies(meter, "allowance", def("allowance", "lineWidth"))).toBe(false)
    expect(detailApplies(meter, "allowance", def("allowance", "crosshair"))).toBe(false)
    expect(detailApplies(meter, "allowance", def("allowance", "rounding"))).toBe(true)
    const area = DEFAULT_PREFS
    expect(detailApplies(area, "allowance", def("allowance", "segments"))).toBe(false)
    expect(detailApplies(area, "allowance", def("allowance", "lineWidth"))).toBe(true)
    expect(detailApplies(area, "allowance", def("allowance", "tooltipValues"))).toBe(true)
    const noTip = with_({ detailOptions: { allowance: { tooltip: false } } })
    expect(detailApplies(noTip, "allowance", def("allowance", "tooltipValues"))).toBe(false)
    const combined = with_({ detailOptions: { allowance: { layout: "combined" } } })
    expect(detailApplies(combined, "allowance", def("allowance", "graph"))).toBe(false)
    expect(detailApplies(combined, "allowance", def("allowance", "sync"))).toBe(false)
    expect(detailApplies(combined, "allowance", def("allowance", "legend"))).toBe(true)
    const stacked = with_({ detailOptions: { allowance: { layout: "stacked" } } })
    expect(detailApplies(stacked, "allowance", def("allowance", "projection"))).toBe(true)
    expect(detailApplies(stacked, "allowance", def("allowance", "crosshair"))).toBe(false)
    const spark = with_({ detailOptions: { allowance: { graph: "sparkline" } } })
    expect(detailApplies(spark, "allowance", def("allowance", "crosshair"))).toBe(false)
    expect(detailApplies(spark, "allowance", def("allowance", "projection"))).toBe(true)
    expect(detailApplies(stacked, "allowance", def("allowance", "rounding"))).toBe(true)
  })
  test("every view has the shared options; views without their own have only those", () => {
    expect(detailDefinitionsFor("server").map(d => d.key)).toEqual(["font", "scale", "padding", "spacing", "width", "colour", "motion"])
    expect(detailDefinitionsFor("my-plugin.widget").map(d => d.key)).toEqual(detailDefinitionsFor("server").map(d => d.key))
  })
})

describe("stored detail choices are repaired", () => {
  test("unknown views, options and values are dropped", () => {
    expect(
      normaliseDetailOptions({
        allowance: { graph: "pie", chartHeight: 37, layout: "stacked", nonsense: 1 },
        context: { width: 10_000, tokens: false },
        "bad id!": { width: 320 },
      }),
    ).toEqual({ allowance: { layout: "stacked" }, context: { tokens: false } })
    expect(normaliseDetailDefaults({ width: 320, graph: "line", font: 'Evil"; }' })).toEqual({ width: 320 })
    expect(normaliseDetailEnforced(["width", "width", "graph", 3])).toEqual(["width"])
  })
})
