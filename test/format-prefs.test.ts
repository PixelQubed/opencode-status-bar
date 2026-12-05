import { describe, expect, test } from "bun:test"
import { age, compact, countdown, middle, pct, usd } from "../src/core/format"
import { DEFAULT_PREFS, WIDGETS, move, normalise, side } from "../src/core/prefs"
import { i18n } from "../src/i18n"

describe("format", () => {
  test("countdown never reads lower than the time left", () => {
    expect(countdown(0)).toBe("0s")
    expect(countdown(1500)).toBe("2s")
    expect(countdown(60_001)).toBe("2m")
    expect(countdown(2 * 3_600_000 + 14 * 60_000)).toBe("2h 14m")
    expect(countdown(3 * 86_400_000 + 4 * 3_600_000)).toBe("3d 4h")
    expect(countdown(86_400_000)).toBe("1d")
  })
  test("age, counts and percentages", () => {
    expect(age(10_000)).toBe("<1m")
    expect(age(5 * 60_000)).toBe("5m")
    expect(age(2 * 86_400_000)).toBe("2d")
    expect(compact(12_345)).toBe("12.3K")
    expect(pct(42)).toBe("42%")
    expect(pct(2.5)).toBe("2.5%")
    expect(usd(0.004)).toBe("$0.004")
    expect(usd(1.5)).toBe("$1.50")
  })
  test("middle truncation keeps both ends", () => {
    expect(middle("feat/material-picker", 12)).toBe("feat/m…icker")
    expect(middle("main", 12)).toBe("main")
  })
})

describe("preferences", () => {
  test("defaults list every widget once", () => {
    expect(normalise(undefined)).toEqual(DEFAULT_PREFS)
    expect(DEFAULT_PREFS.widgets.map(w => w.id).sort()).toEqual([...WIDGETS].sort())
  })
  test("repairs saved values from another version", () => {
    const p = normalise({
      visible: false,
      warnAt: 33 as never,
      staleMinutes: 60,
      allowanceDisplay: "remaining" as never,
      widgets: [{ id: "tokens", on: false, side: "start" }, { id: "nope", on: true, side: "end" }, { id: "tokens", on: true, side: "end" }],
    })
    expect(p.visible).toBe(false)
    expect(p.warnAt).toBe(80)
    expect(p.staleMinutes).toBe(60)
    expect(p.allowanceDisplay).toBe("used")
    expect(p.widgets[0]).toEqual({ id: "tokens", on: false, side: "start" })
    expect(p.widgets).toHaveLength(WIDGETS.length)
  })
  test("sides and moves", () => {
    expect(side(DEFAULT_PREFS, "start")).toEqual(["server", "branch", "sessions"])
    const moved = move(DEFAULT_PREFS.widgets, "branch", -1)
    expect(moved.map(w => w.id).slice(0, 2)).toEqual(["branch", "server"])
    expect(move(DEFAULT_PREFS.widgets, "server", -1)).toEqual([...DEFAULT_PREFS.widgets])
  })
})

test("every widget and window kind has copy", () => {
  const en = i18n.en as Record<string, string>
  for (const id of WIDGETS) {
    expect(en[`widget.${id}`]).toBeDefined()
    expect(en[`widget.${id}.description`]).toBeDefined()
  }
  for (const kind of ["five-hour", "daily", "weekly", "monthly", "rolling", "minute", "cooldown", "budget", "other"]) expect(en[`kind.${kind}`]).toBeDefined()
  for (const state of ["stale", "exhausted", "warning", "unknown", "ok"]) expect(en[`allowance.state.${state}`]).toBeDefined()
  for (const source of ["response-headers", "socket-frame", "opencode-usage", "acp-cooldown"]) expect(en[`allowance.source.${source}`]).toBeDefined()
})
