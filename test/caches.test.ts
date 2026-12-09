import { describe, expect, test } from "bun:test"
import { detailApplies, detailDefinitionsFor, detailOptionOf, detailSourceOf } from "../src/core/detail-options"
import { clock, pct, whole } from "../src/core/format"
import { DEFAULT_PREFS, normalise, stored, type Prefs } from "../src/core/prefs"
import { definitionsFor, optionOf, sourceOf } from "../src/core/widget-options"

// The preferences, option definitions, resolved options and formatters are cached. A cache must never answer with a
// value the current preferences would not give.
const save = (from: Prefs, patch: Partial<Prefs>) => stored(normalise({ ...from, ...patch }))

describe("preferences normalise once per stored value", () => {
  test("the same stored value gives the same preferences, already normalised preferences themselves", () => {
    const raw = stored(DEFAULT_PREFS)
    const a = normalise(raw)
    expect(normalise(raw)).toBe(a)
    expect(normalise(a)).toBe(a)
  })

  test("a new stored value gives new preferences with its values", () => {
    const a = normalise(stored(DEFAULT_PREFS))
    const b = normalise(save(a, { staleMinutes: 60 }))
    expect(b).not.toBe(a)
    expect(b.staleMinutes).toBe(60)
    expect(a.staleMinutes).toBe(DEFAULT_PREFS.staleMinutes)
  })

  test("equal stored values from different saves normalise equally", () => {
    expect(normalise(stored(DEFAULT_PREFS))).toEqual(normalise(stored(DEFAULT_PREFS)))
  })
})

describe("resolved options follow every change of the preferences", () => {
  const base = normalise(stored(DEFAULT_PREFS))

  test("a widget's own choice, its family's, the defaults and enforcement", () => {
    expect(optionOf(base, "allowance:anthropic", "gauge")).toBe("ring")
    const family = normalise(save(base, { widgetOptions: { allowance: { gauge: "bar" } } }))
    expect(optionOf(family, "allowance:anthropic", "gauge")).toBe("bar")
    expect(sourceOf(family, "allowance:anthropic", "gauge")).toBe("family")
    const own = normalise(save(family, { widgetOptions: { allowance: { gauge: "bar" }, "allowance:anthropic": { gauge: "arc" } } }))
    expect(optionOf(own, "allowance:anthropic", "gauge")).toBe("arc")
    const every = normalise(save(own, { widgetDefaults: { gauge: "segments" }, widgetEnforced: ["gauge"] }))
    expect(optionOf(every, "allowance:anthropic", "gauge")).toBe("segments")
    // Earlier preferences keep their own answers.
    expect(optionOf(base, "allowance:anthropic", "gauge")).toBe("ring")
    expect(optionOf(own, "allowance:anthropic", "gauge")).toBe("arc")
  })

  test("a detail view's option, its source and what applies", () => {
    const graph = def("allowance", "graph")
    expect(detailOptionOf(base, "allowance:openai", "layout")).toBe("cards")
    expect(detailApplies(base, "allowance:openai", graph)).toBe(true)
    const combined = normalise(save(base, { detailOptions: { allowance: { layout: "combined" } } }))
    expect(detailOptionOf(combined, "allowance:openai", "layout")).toBe("combined")
    expect(detailSourceOf(combined, "allowance:openai", "layout")).toBe("family")
    // The card's graph style applies to cards only: the cached answer for the earlier preferences does not leak.
    expect(detailApplies(combined, "allowance:openai", graph)).toBe(false)
    expect(detailApplies(base, "allowance:openai", graph)).toBe(true)
    const locked = normalise(save(combined, { detailOptions: { allowance: { layout: "combined", width: 320 } }, detailDefaults: { width: 480 }, detailEnforced: ["width"] }))
    expect(detailOptionOf(locked, "allowance:openai", "width")).toBe(480)
    expect(detailSourceOf(locked, "allowance:openai", "width")).toBe("enforced")
    const unlocked = normalise(save(locked, { detailEnforced: [] }))
    expect(detailOptionOf(unlocked, "allowance:openai", "width")).toBe(320)
  })

  test("definitions are built once per family; an unknown view shares one list", () => {
    expect(detailDefinitionsFor("allowance:a")).toBe(detailDefinitionsFor("allowance:b"))
    expect(detailDefinitionsFor("acme.widget")).toBe(detailDefinitionsFor("other.widget"))
    expect(definitionsFor("allowance:a")).toBe(definitionsFor("allowance"))
    expect(definitionsFor("acme.widget")).toBe(definitionsFor("other.widget"))
    expect(definitionsFor("divider:1").map(d => d.key)).toContain("lineWeight")
  })
})

describe("formatters are reused without changing their output", () => {
  test("by locale and options", () => {
    expect(pct(42, "en")).toBe("42%")
    expect(pct(4.5, "en")).toBe("4.5%")
    expect(pct(42, "en")).toBe("42%")
    expect(pct(42, "de")).toBe(new Intl.NumberFormat("de", { style: "percent", maximumFractionDigits: 0 }).format(0.42))
    expect(whole(1234567, "en")).toBe("1,234,567")
    expect(whole(1234567, "de")).toBe("1.234.567")
    const day = Date.UTC(2026, 11, 9, 12, 0)
    expect(clock(day, day, "en")).toBe(new Intl.DateTimeFormat("en", { hour: "2-digit", minute: "2-digit" }).format(day))
    expect(clock(day + 2 * 86_400_000, day, "en")).toBe(new Intl.DateTimeFormat("en", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(day + 2 * 86_400_000))
  })
})

function def(id: string, key: string) {
  return detailDefinitionsFor(id).find(d => d.key === key)!
}
