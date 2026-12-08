import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, SPACER_WIDTH, addItem, itemsOn, kindOf, normalise, placeAt, removeItem, setSpacer, showWidget, side, step, stored, type WidgetPref } from "../src/core/prefs"

/** A layout as stores before revision 3 held it: widgets only. */
const WIDGETS_ONLY = DEFAULT_PREFS.widgets.filter(w => kindOf(w.id) === "widget")
const ids = (list: readonly WidgetPref[], which: "start" | "centre" | "end") => itemsOn(list, which).map(w => w.id)

describe("the dividers earlier versions drew become placed ones, once", () => {
  test("a default store keeps its divider before the context window", () => {
    const p = normalise({ widgets: WIDGETS_ONLY } as never)
    expect(side(p, "start")).toEqual(["server", "branch"])
    expect(side(p, "end")).toEqual(["allowance", "divider:1", "context"])
    expect(p.widgets).toEqual(DEFAULT_PREFS.widgets)
  })
  test("tokens and the context window share one divider before the first of them", () => {
    const widgets = WIDGETS_ONLY.map(w => (w.id === "tokens" ? { ...w, on: true } : w))
    expect(side(normalise({ widgets } as never), "end")).toEqual(["allowance", "divider:1", "tokens", "context"])
  })
  test("nothing before the context window on its side, no divider", () => {
    const widgets = WIDGETS_ONLY.map(w => (w.id === "allowance" ? { ...w, side: "start" as const } : w))
    expect(side(normalise({ widgets } as never), "end")).toEqual(["context"])
  })
  test("the Dividers setting becomes a divider before every widget after the first on each side", () => {
    const p = normalise({ widgets: WIDGETS_ONLY, separators: true } as never)
    expect(side(p, "start")).toEqual(["server", "divider:1", "branch"])
    expect(side(p, "end")).toEqual(["allowance", "divider:2", "context"])
  })
  test("a revision 2 store (this release's earlier candidates) gains the default divider too", () => {
    const p = normalise({ revision: 2, widgets: WIDGETS_ONLY, sizePct: 100 } as never)
    expect(side(p, "end")).toEqual(["allowance", "divider:1", "context"])
  })
  test("once stored at revision 3, a removed divider stays removed", () => {
    const p = { ...DEFAULT_PREFS, widgets: removeItem(DEFAULT_PREFS.widgets, "divider:1") }
    expect(side(normalise(stored(p) as never), "end")).toEqual(["allowance", "context"])
  })
})

describe("the store", () => {
  test("holds every item under layout, and the widgets alone under widgets for earlier versions", () => {
    let widgets = addItem(DEFAULT_PREFS.widgets, "flex", "start").widgets
    widgets = addItem(widgets, "spacer", "centre").widgets
    widgets = placeAt(widgets, "branch", "centre", 0)
    const out = stored({ ...DEFAULT_PREFS, widgets })
    expect(out.layout.map(w => w.id)).toEqual(widgets.map(w => w.id))
    expect(out.layout.find(w => w.id === "spacer:1")).toEqual({ id: "spacer:1", on: true, side: "start", flex: true })
    expect(out.layout.find(w => w.id === "spacer:2")).toEqual({ id: "spacer:2", on: true, side: "centre", width: SPACER_WIDTH })
    expect(out.widgets.some(w => kindOf(w.id) !== "widget")).toBe(false)
    expect(out.widgets.find(w => w.id === "branch")).toEqual({ id: "branch", on: true, side: "end", centre: true })
    // Read back exactly.
    expect(normalise(out as never).widgets).toEqual(widgets)
  })
  test("separators is written on only when every widget after the first on its side has a divider", () => {
    expect(stored(DEFAULT_PREFS).separators).toBe(false)
    expect(stored(normalise({ widgets: WIDGETS_ONLY, separators: true } as never)).separators).toBe(true)
  })
  test("spacer widths are kept in range; bad items are dropped", () => {
    const p = normalise({
      layout: [
        { id: "spacer:1", on: true, side: "start", width: 400 },
        { id: "spacer:2", on: false, side: "end", width: "x" },
        { id: "divider:x", on: true, side: "start" },
        { id: "spacer:3", on: true, side: "centre", flex: true },
      ],
    } as never)
    expect(p.widgets.filter(w => kindOf(w.id) !== "widget")).toEqual([
      { id: "spacer:1", on: true, side: "start", width: 64 },
      { id: "spacer:2", on: true, side: "end", width: SPACER_WIDTH },
      { id: "spacer:3", on: true, side: "centre", flex: true },
    ])
  })
})

describe("arranging", () => {
  test("an item goes to any place on any side, an empty one included", () => {
    let w = placeAt(DEFAULT_PREFS.widgets, "context", "start", 1)
    expect(ids(w, "start")).toEqual(["server", "context", "branch"])
    w = placeAt(w, "server", "centre", 0)
    expect(ids(w, "centre")).toEqual(["server"])
    w = placeAt(w, "branch", "end", 99)
    expect(ids(w, "end")).toEqual(["allowance", "divider:1", "branch"])
  })
  test("the keyboard steps one place, and on into the next side at either end", () => {
    let w = step(DEFAULT_PREFS.widgets, "branch", -1)
    expect(ids(w, "start")).toEqual(["branch", "server"])
    w = step(w, "server", 1)
    expect(ids(w, "start")).toEqual(["branch"])
    expect(ids(w, "centre")).toEqual(["server"])
    w = step(w, "server", 1)
    expect(ids(w, "end")).toEqual(["server", "allowance", "divider:1", "context"])
    w = step(w, "server", -1)
    expect(ids(w, "centre")).toEqual(["server"])
    // At either end of the bar nothing moves.
    expect(step(DEFAULT_PREFS.widgets, "server", -1)).toEqual([...DEFAULT_PREFS.widgets])
    expect(step(DEFAULT_PREFS.widgets, "context", 1)).toEqual([...DEFAULT_PREFS.widgets])
  })
  test("adding and removing", () => {
    const added = addItem(DEFAULT_PREFS.widgets, "divider", "start")
    expect(added.id).toBe("divider:2")
    expect(ids(added.widgets, "start")).toEqual(["server", "branch", "divider:2"])
    // A removed divider is gone; a removed widget stays, out of the bar, with its place.
    expect(removeItem(added.widgets, "divider:2").some(w => w.id === "divider:2")).toBe(false)
    const out = removeItem(DEFAULT_PREFS.widgets, "branch")
    expect(out.find(w => w.id === "branch")).toEqual({ id: "branch", on: false, side: "start" })
    expect(ids(showWidget(out, "branch", "centre"), "centre")).toEqual(["branch"])
  })
  test("a spacer is fixed or flexible", () => {
    const { widgets, id } = addItem(DEFAULT_PREFS.widgets, "spacer", "end")
    const flex = setSpacer(widgets, id, { flex: true })
    expect(flex.find(w => w.id === id)).toEqual({ id, on: true, side: "end", flex: true })
    const fixed = setSpacer(flex, id, { flex: false, width: 30 })
    expect(fixed.find(w => w.id === id)).toEqual({ id, on: true, side: "end", width: 30 })
  })
})
