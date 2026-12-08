/**
 * Placements: the bottom bar only while the host has no other window slot, the bottom bar drawing exactly with the
 * top-level preferences, and a bar's own layout and look over the shared preferences.
 */
import { describe, expect, test } from "bun:test"
import { PLACEMENTS, SLOT_OF, offered, prefsFor } from "../src/core/placement"
import { DEFAULT_PREFS } from "../src/core/prefs"
import { HOST_PLACEMENTS, SUPPORTED } from "../src/gui/placements"

describe("placements", () => {
  test("only the bottom bar, in the host's window.bottom slot (OpenCode has no window.top)", () => {
    expect(SUPPORTED).toEqual({ bottom: true, top: false })
    expect(HOST_PLACEMENTS).toEqual([{ placement: "bottom", at: "window.bottom" }])
  })
  test("a placement is offered once its slot is supported, in order", () => {
    expect(offered({ bottom: true, top: false })).toEqual(["bottom"])
    expect(offered({ bottom: true, top: true })).toEqual(["bottom", "top"])
    expect(PLACEMENTS.map(p => SLOT_OF[p])).toEqual(["window.bottom", "window.top"])
  })
  test("the bottom bar draws with the preferences as stored, unchanged", () => {
    expect(prefsFor(DEFAULT_PREFS, "bottom")).toBe(DEFAULT_PREFS)
  })
  test("a bar's own layout and look go over the shared preferences; the rest is shared", () => {
    const widgets = [{ id: "clock", on: true, side: "end" as const }]
    const top = prefsFor(DEFAULT_PREFS, "top", { top: { widgets, density: 50, visible: true } })
    expect(top.widgets).toEqual(widgets)
    expect(top.density).toBe(50)
    expect(top.widgetOptions).toBe(DEFAULT_PREFS.widgetOptions)
    expect(top.providerNames).toBe(DEFAULT_PREFS.providerNames)
    // Another bar's own does not reach this one.
    expect(prefsFor(DEFAULT_PREFS, "bottom", { top: { density: 50 } })).toBe(DEFAULT_PREFS)
  })
})
