import { describe, expect, test } from "bun:test"
import { bool, choice, createOptionSpace, familyOfList, range, valid } from "../src/core/option-space"
import { DEFAULT_PREFS, type Prefs } from "../src/core/prefs"

// A small space of its own, stored where the detail views' choices are, to test the shared rules on their own.
const SIZE = range("size", "show", 10, 50, 5, 20, "%")
const MODE = choice("mode", "show", ["a", "b"] as const, "a")
const EXTRA = bool("extra", "show", false, o => o("mode") === "b")
const family = familyOfList([SIZE, MODE, EXTRA])
const space = createOptionSpace({
  stored: { options: "detailOptions", defaults: "detailDefaults", enforced: "detailEnforced" },
  familyOf: id => (id.startsWith("item:") ? "item" : id),
  definitions: () => family,
  globals: () => [SIZE, MODE],
})
const prefs = (patch: Partial<Prefs>): Prefs => ({ ...DEFAULT_PREFS, detailOptions: {}, detailDefaults: {}, detailEnforced: [], ...patch })

describe("option space", () => {
  test("a value comes from the enforced default, the own choice, the family's, the default for every item, then the option", () => {
    expect(space.optionOf(prefs({}), "item:x", "size")).toBe(20)
    expect(space.sourceOf(prefs({}), "item:x", "size")).toBe("default")
    const every = prefs({ detailDefaults: { size: 30 } })
    expect([space.optionOf(every, "item:x", "size"), space.sourceOf(every, "item:x", "size")]).toEqual([30, "every"])
    const family = prefs({ detailDefaults: { size: 30 }, detailOptions: { item: { size: 35 } } })
    expect([space.optionOf(family, "item:x", "size"), space.sourceOf(family, "item:x", "size")]).toEqual([35, "family"])
    const own = prefs({ detailDefaults: { size: 30 }, detailOptions: { item: { size: 35 }, "item:x": { size: 40 } } })
    expect([space.optionOf(own, "item:x", "size"), space.sourceOf(own, "item:x", "size")]).toEqual([40, "own"])
    const locked = { ...own, detailEnforced: ["size"] }
    expect([space.optionOf(locked, "item:x", "size"), space.sourceOf(locked, "item:x", "size")]).toEqual([30, "enforced"])
  })

  test("a stored value its definition does not accept is passed over", () => {
    const p = prefs({ detailOptions: { "item:x": { size: 22, mode: "c" } }, detailDefaults: { size: 7 } })
    expect(space.optionOf(p, "item:x", "size")).toBe(20)
    expect(space.optionOf(p, "item:x", "mode")).toBe("a")
    expect(valid(SIZE, 25)).toBe(true)
    expect(valid(SIZE, 22)).toBe(false)
  })

  test("an option enforced without a default of its own enforces the option's default", () => {
    const p = prefs({ detailOptions: { "item:x": { mode: "b" } }, detailEnforced: ["mode"] })
    expect(space.optionOf(p, "item:x", "mode")).toBe("a")
    expect(space.own(p, "item:x", "mode")).toBe("b")
  })

  test("whether an option applies follows the item's other options", () => {
    expect(space.applies(prefs({}), "item:x", EXTRA)).toBe(false)
    expect(space.applies(prefs({ detailOptions: { "item:x": { mode: "b" } } }), "item:x", EXTRA)).toBe(true)
  })

  test("changes are new records in the space's own part of the preferences", () => {
    const p = prefs({ detailOptions: { "item:x": { size: 40 } } })
    expect(space.set(p, "item:x", "size", undefined)).toEqual({ detailOptions: {} })
    expect(space.setDefault(p, "mode", "b")).toEqual({ detailDefaults: { mode: "b" } })
    expect(space.setLocked(prefs({ detailEnforced: ["mode"] }), "size", true)).toEqual({ detailEnforced: ["mode", "size"] })
    expect(space.setLocked(prefs({ detailEnforced: ["mode"] }), "mode", false)).toEqual({ detailEnforced: [] })
    expect(p.detailOptions).toEqual({ "item:x": { size: 40 } })
  })

  test("stored records are repaired: known options with accepted values, shared keys once", () => {
    expect(space.normaliseOptions({ "item:x": { size: 40, mode: "z", other: 1 }, "bad id!": { size: 40 }, empty: {} })).toEqual({ "item:x": { size: 40 } })
    expect(space.normaliseDefaults({ size: 45, extra: true, mode: 3 })).toEqual({ size: 45 })
    expect(space.normaliseEnforced(["size", "size", "extra", 4])).toEqual(["size"])
  })

  test("a resolved value is kept for its preferences object, and a new object resolves afresh", () => {
    const p = prefs({ detailOptions: { "item:x": { size: 40 } } })
    expect(space.optionOf(p, "item:x", "size")).toBe(40)
    const next = { ...p, ...space.set(p, "item:x", "size", 45) }
    expect(space.optionOf(next, "item:x", "size")).toBe(45)
    expect(space.optionOf(p, "item:x", "size")).toBe(40)
  })
})
