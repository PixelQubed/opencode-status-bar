import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, MAX_DIVIDERS, addDivider, isDivider, normalise, removeWidget } from "../src/core/prefs"
import { WIDGET_OPTIONS, LAYOUT_OPTIONS } from "../src/core/widget-options"
import { i18n } from "../src/i18n"

describe("placed dividers", () => {
  test("added at the end with the next free number, removed, and kept through normalising", () => {
    let widgets = addDivider(DEFAULT_PREFS.widgets)
    expect(widgets.at(-1)).toEqual({ id: "divider:1", on: true, side: "start" })
    widgets = addDivider(widgets, "end")
    expect(widgets.at(-1)).toEqual({ id: "divider:2", on: true, side: "end" })
    const p = normalise({ ...DEFAULT_PREFS, widgets })
    expect(p.widgets.filter(w => isDivider(w.id)).map(w => w.id)).toEqual(["divider:1", "divider:2"])
    widgets = removeWidget(widgets, "divider:1")
    expect(widgets.some(w => w.id === "divider:1")).toBe(false)
    expect(addDivider(widgets).at(-1)!.id).toBe("divider:1")
  })
  test("at most the allowed number, also in a hand-edited store", () => {
    let widgets = DEFAULT_PREFS.widgets
    for (let i = 0; i < MAX_DIVIDERS + 3; i++) widgets = addDivider(widgets)
    expect(widgets.filter(w => isDivider(w.id)).length).toBe(MAX_DIVIDERS)
    const flood = [...DEFAULT_PREFS.widgets, ...Array.from({ length: 40 }, (_, i) => ({ id: `divider:${i + 1}`, on: true, side: "start" as const }))]
    expect(normalise({ ...DEFAULT_PREFS, widgets: flood }).widgets.filter(w => isDivider(w.id)).length).toBe(MAX_DIVIDERS)
    expect(isDivider("divider:x")).toBe(false)
    expect(isDivider("divider:1234")).toBe(false)
  })
})

describe("option copy", () => {
  const en = i18n.en as Record<string, string>
  const copy = (family: string, key: string, suffix = "") => en[`opt.${family}.${key}${suffix}`] ?? en[`opt.${key}${suffix}`]
  test("every option and every named choice has wording", () => {
    const missing: string[] = []
    for (const [family, defs] of Object.entries({ ...WIDGET_OPTIONS, contributed: [] })) {
      for (const def of [...defs, ...LAYOUT_OPTIONS]) {
        if (!copy(family, def.key)) missing.push(`${family}.${def.key}`)
        for (const value of def.choices ?? []) if (typeof value !== "number" && !copy(family, def.key, `.${value}`)) missing.push(`${family}.${def.key}.${value}`)
      }
    }
    expect(missing).toEqual([])
  })
})
