import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { DEFAULT_PREFS, normalise, type Prefs } from "../src/core/prefs"
import { WIDGET_OPTIONS, anyOverrides, definitionsFor, hasOverrides, normaliseOptions, optionOf, optionsOf, resetOptions, setOption, sourceOf } from "../src/core/widget-options"

const withOptions = (widgetOptions: Prefs["widgetOptions"], extra: Partial<Prefs> = {}): Prefs => ({ ...DEFAULT_PREFS, ...extra, widgetOptions })

describe("defaults follow the global settings", () => {
  test("a 1.0 store has no options and keeps its look", () => {
    // As 1.0 wrote it: the steps, the widget settings as global fields, no widget options and no revision.
    const stored = { ...DEFAULT_PREFS, size: "medium", spacing: "normal", ringWeight: "normal", gauge: "bar", contextIcon: true, providerStyle: "both" } as never as Parameters<typeof normalise>[0]
    // 1.0 had neither widget options nor a gap of its own.
    delete (stored as { widgetOptions?: unknown }).widgetOptions
    delete (stored as { gap?: unknown }).gap
    const p = normalise(stored)
    // Only what differs from a widget's own default becomes its option, the bar's gauge included.
    expect(p.widgetOptions).toEqual({ context: { icon: true, gauge: "bar" }, allowance: { mark: "both", gauge: "bar" } })
    expect(optionOf(p, "context", "gauge")).toBe("bar")
    expect(optionOf(p, "context", "icon")).toBe(true)
    expect(optionOf(p, "allowance:anthropic", "mark")).toBe("both")
    expect(optionOf(p, "branch", "status")).toBe(true)
    expect(optionOf(normalise({ ...(stored as object), gitStatus: false } as never), "branch", "status")).toBe(false)
    expect(optionOf(p, "server", "presentation")).toBe("standard")
  })
  test("a provider draws every allowance's gauge until it has its own", () => {
    const p = withOptions({ allowance: { gauge: "bar" }, "allowance:anthropic": { gauge: "arc" } })
    expect(optionOf(p, "allowance:openai", "gauge")).toBe("bar")
    expect(optionOf(p, "allowance:anthropic", "gauge")).toBe("arc")
    expect(optionOf(p, "context", "gauge")).toBe("ring")
  })
})

describe("allowance options", () => {
  test("one provider's choice wins over every allowance's, which wins over the default", () => {
    const p = withOptions({ allowance: { reset: false, gauge: "bar" }, "allowance:anthropic": { reset: true } })
    expect(optionOf(p, "allowance:anthropic", "reset")).toBe(true)
    expect(optionOf(p, "allowance:openai", "reset")).toBe(false)
    expect(optionOf(p, "allowance:anthropic", "gauge")).toBe("bar")
    expect(sourceOf(p, "allowance:anthropic", "reset")).toBe("own")
    expect(sourceOf(p, "allowance:anthropic", "gauge")).toBe("family")
    expect(sourceOf(p, "allowance:anthropic", "percent")).toBe("default")
  })
})

describe("contributed widgets", () => {
  test("have the layout options only", () => {
    expect(definitionsFor("acme.build").map(d => d.key)).toEqual(["presentation", "labelCase", "font", "scale", "padding", "yield", "keep"])
    expect(optionOf(withOptions({ "acme.build": { keep: "pinned" } }), "acme.build", "keep")).toBe("pinned")
    expect(optionOf(DEFAULT_PREFS, "acme.build", "gauge")).toBeUndefined()
  })
})

describe("setting and resetting", () => {
  test("stores only what the user chose, and removes empty widgets", () => {
    let all = setOption({}, "branch", "sync", true)
    expect(all).toEqual({ branch: { sync: true } })
    all = setOption(all, "context", "percent", false)
    expect(hasOverrides(withOptions(all), "branch")).toBe(true)
    all = setOption(all, "branch", "sync", undefined)
    expect(all).toEqual({ context: { percent: false } })
    expect(resetOptions(all, "context")).toEqual({})
    expect(anyOverrides(withOptions(resetOptions(all)))).toBe(false)
  })
  test("every option of a widget resolves", () => {
    const resolved = optionsOf(DEFAULT_PREFS, "tokens")
    for (const def of definitionsFor("tokens")) expect(resolved[def.key]).toBeDefined()
  })
})

describe("normaliseOptions", () => {
  test("drops unknown widgets, options and invalid values; keeps the rest", () => {
    const saved = {
      branch: { sync: true, files: "yes", nonsense: 1 },
      context: { gauge: "pie", warnAt: 70 },
      "allowance:open-router": { windows: "all" },
      "Bad Id!": { presentation: "compact" },
      tokens: "not a record",
      empty: {},
    }
    expect(normaliseOptions(saved)).toEqual({ branch: { sync: true }, context: { warnAt: 70 }, "allowance:open-router": { windows: "all" } })
    expect(normaliseOptions(null)).toEqual({})
    expect(normaliseOptions([1, 2])).toEqual({})
  })
  test("every built-in default is itself a valid value", () => {
    for (const id of Object.keys(WIDGET_OPTIONS))
      for (const def of definitionsFor(id)) {
        const d = def.default(DEFAULT_PREFS)
        expect(normaliseOptions({ [id]: { [def.key]: d } })).toEqual({ [id]: { [def.key]: d } })
      }
  })
})

describe("stored schema", () => {
  // The fragment gui.tsx adds to the host store's schema; the store decodes with it.
  const fragment = Schema.Record(Schema.String, Schema.Record(Schema.String, Schema.Union([Schema.String, Schema.Number, Schema.Boolean])))
  test("accepts the options the bar stores", () => {
    const value = { branch: { sync: true }, title: { length: 48 }, "allowance:anthropic": { mark: "icon" } }
    expect(Schema.decodeUnknownSync(fragment)(value)).toEqual(value)
  })
})
