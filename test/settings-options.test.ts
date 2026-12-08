import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, addWidget, anyCentred, barMetrics, hideHostContext, kindOf, moveShown, normalise, resetWidget, side, stored } from "../src/core/prefs"

/** The default layout as a store before revision 3 held it: widgets only. */
const WIDGETS_ONLY = DEFAULT_PREFS.widgets.filter(w => kindOf(w.id) === "widget")
import { WIDGET_OPTIONS, LAYOUT_OPTIONS, PRESENTATION_OPTION, globalValue, optionOf } from "../src/core/widget-options"
import { i18n } from "../src/i18n"

describe("widgets in the bar", () => {
  test("added at the end of their side, removed by leaving the bar, moved among those shown", () => {
    let widgets = addWidget(DEFAULT_PREFS.widgets, "model")
    const p = normalise({ ...DEFAULT_PREFS, widgets })
    expect(side(p, "start")).toEqual(["server", "branch", "model"])
    widgets = moveShown(widgets, "model", -1)
    expect(side(normalise({ ...DEFAULT_PREFS, widgets }), "start")).toEqual(["server", "model", "branch"])
    // Moving past the first shown widget changes nothing.
    expect(moveShown(widgets, "server", -1)).toEqual(widgets)
    // Resetting a place keeps the widget in (or out of) the bar.
    expect(resetWidget(widgets, "model").find(w => w.id === "model")!.on).toBe(true)
    expect(resetWidget(DEFAULT_PREFS.widgets, "clock").find(w => w.id === "clock")!.on).toBe(false)
  })
  test("a centred widget is stored as the end side with centre, which earlier versions read as the end", () => {
    const widgets = DEFAULT_PREFS.widgets.map(w => (w.id === "branch" ? { ...w, side: "centre" as const } : w))
    const out = stored(normalise({ ...DEFAULT_PREFS, widgets }))
    expect(out.widgets.find(w => w.id === "branch")).toEqual({ id: "branch", on: true, side: "end", centre: true })
    const back = normalise(out as Parameters<typeof normalise>[0])
    expect(side(back, "centre")).toEqual(["branch"])
    expect(side(back, "start")).toEqual(["server"])
  })
  test("a 1.1.0 candidate's placed dividers are kept as dividers, and gain no drawn ones", () => {
    const widgets = [...WIDGETS_ONLY, { id: "divider:7", on: true, side: "start" as const }]
    const p = normalise({ widgets } as never)
    expect(p.widgets.filter(w => w.id.startsWith("divider:")).map(w => w.id)).toEqual(["divider:7"])
  })
})

describe("revision 2 migration", () => {
  // A 1.0 store as it was written: every field, no revision.
  const v10 = {
    visible: true,
    widgets: WIDGETS_ONLY,
    warnAt: 80,
    staleMinutes: 30,
    allowanceDisplay: "used",
    allowanceScope: "all",
    contextWarnAt: 80,
    contextIcon: false,
    contextPercent: true,
    hideHostContext: true,
    gitStatus: true,
    providerStyle: "icon",
    size: "medium",
    spacing: "normal",
    ringWeight: "normal",
    compact: false,
  } as const
  test("a default store gains no widget options and keeps every measurement", () => {
    const p = normalise(v10 as never)
    expect(p.widgetOptions).toEqual({})
    expect([globalValue(p, "scale"), globalValue(p, "padding"), p.gap]).toEqual([100, 100, 4])
    expect(barMetrics(p)).toEqual(barMetrics(DEFAULT_PREFS))
  })
  test("changed widget settings become the widgets' own options", () => {
    const p = normalise({ ...v10, warnAt: 90, allowanceDisplay: "left", contextWarnAt: 70, contextIcon: true, contextPercent: false, hideHostContext: false, gitStatus: false, providerStyle: "both" } as never)
    expect(p.widgetOptions).toEqual({
      context: { icon: true, percent: false, warnAt: 70, hideHost: false },
      branch: { status: false },
      allowance: { mark: "both", display: "left", warnAt: 90 },
    })
    expect(hideHostContext(p)).toBe(false)
  })
  test("a widget's own choice is kept over the earlier global setting", () => {
    const p = normalise({ ...v10, contextIcon: true, widgetOptions: { context: { icon: false } } } as never)
    expect(optionOf(p, "context", "icon")).toBe(false)
  })
  test("steps become percentages that draw the same measurements", () => {
    const small = normalise({ ...v10, size: "small", spacing: "loose", ringWeight: "bold" } as never)
    expect([globalValue(small, "scale"), globalValue(small, "padding"), small.gap]).toEqual([90, 200, 10])
    // The ring weight is now the thickness of each widget's ring: 150 % of the 1.5 px line.
    expect([optionOf(small, "allowance", "thickness"), optionOf(small, "context", "thickness")]).toEqual([150, 150])
    const m = barMetrics(small)
    expect([m["--osb-fs"], m["--osb-size-cell"], m["--osb-ring-n"], m["--osb-gap"], m["--osb-padx"], m["--osb-inner"], m["--osb-ring-px"]]).toEqual(["10px", "16px", "12", "10px", "12px", "8px", "1.5"])
    const centred = normalise({ ...v10, size: "large", ringCenter: "percent" } as never)
    expect(anyCentred(centred)).toBe(true)
    const large = barMetrics(centred, anyCentred(centred))
    expect([large["--osb-fs"], large["--osb-size-cell"], large["--osb-ring-n"]]).toEqual(["12px", "22px", "24"])
  })
  test("compact mode becomes compact spacing (a shorter bar) and the allowance's compact presentation", () => {
    const p = normalise({ ...v10, compact: true } as never)
    expect([globalValue(p, "padding"), p.gap]).toEqual([50, 2])
    expect(p.widgetOptions).toEqual({ allowance: { presentation: "compact" } })
    const m = barMetrics(p)
    expect([m["--osb-gap"], m["--osb-padx"], m["--osb-inner"], m["--osb-trim"]]).toEqual(["2px", "5px", "4px", "4px"])
  })
  test("the tightest spacing keeps a gap between cells and room inside them", () => {
    const m = barMetrics(normalise({ ...v10, spacing: "tight" } as never))
    expect([m["--osb-gap"], m["--osb-padx"], m["--osb-inner"]]).toEqual(["1px", "3px", "3px"])
  })
  test("once stored at revision 2, nothing migrates again (a reset option stays reset)", () => {
    const p = normalise({ ...v10, contextIcon: true } as never)
    const reset = { ...p, widgetOptions: {} }
    const again = normalise(stored(reset) as never)
    expect(again.widgetOptions).toEqual({})
    // ...while the earlier fields are still written for an earlier version, from the current choices.
    expect(stored(p).contextIcon).toBe(true)
    expect(stored(reset).contextIcon).toBe(false)
  })
  test("percentages are kept within their ranges and on their steps", () => {
    const p = normalise({ revision: 5, sizePct: 500, densityPct: 33, gapPx: 40 } as never)
    expect([globalValue(p, "scale"), globalValue(p, "padding"), p.gap]).toEqual([130, 35, 12])
  })
})
describe("option copy", () => {
  const en = i18n.en as Record<string, string>
  const copy = (family: string, key: string, suffix = "") => en[`opt.${family}.${key}${suffix}`] ?? en[`opt.${key}${suffix}`]
  test("every option and every named choice has wording", () => {
    const missing: string[] = []
    for (const [family, defs] of Object.entries({ ...WIDGET_OPTIONS, contributed: [] })) {
      for (const def of [PRESENTATION_OPTION, ...defs, ...LAYOUT_OPTIONS]) {
        if (!copy(family, def.key)) missing.push(`${family}.${def.key}`)
        for (const value of def.choices ?? []) if (typeof value !== "number" && !copy(family, def.key, `.${value}`)) missing.push(`${family}.${def.key}.${value}`)
      }
    }
    expect(missing).toEqual([])
  })
})
