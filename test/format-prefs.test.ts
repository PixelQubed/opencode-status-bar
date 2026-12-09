import { describe, expect, test } from "bun:test"
import { age, compact, countdown, middle, money, pct, usd } from "../src/core/format"
import { DEFAULT_PREFS, WIDGETS, hideHostContext, kindOf, move, normalise, resetWidget, scopeOf, side } from "../src/core/prefs"
import { optionOf, optionsOf } from "../src/core/widget-options"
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

describe("money", () => {
  test("in its own currency, never as a percentage; an unknown code follows the number", () => {
    expect(money(95.5, "USD")).toBe("$95.50")
    expect(money(110, "CNY")).toContain("110.00")
    expect(money(0.004, "USD")).toBe("$0.004")
    expect(money(3, "credits")).toBe("3.00 credits")
  })
})

describe("preferences", () => {
  test("defaults list every widget once", () => {
    expect(normalise(undefined)).toEqual(DEFAULT_PREFS)
    expect(DEFAULT_PREFS.widgets.filter(w => kindOf(w.id) === "widget").map(w => w.id).sort()).toEqual([...WIDGETS].sort())
  })
  test("repairs saved values from another version", () => {
    const p = normalise({
      visible: false,
      warnAt: 33 as never,
      staleMinutes: 60,
      allowanceDisplay: "remaining" as never,
      widgets: [{ id: "tokens", on: false, side: "start" }, { id: "Not valid", on: true, side: "end" }, { id: "tokens", on: true, side: "end" }],
    })
    expect(p.visible).toBe(false)
    expect(optionOf(p, "allowance", "warnAt")).toBe(80)
    expect(p.staleMinutes).toBe(60)
    expect(optionOf(p, "allowance", "display")).toBe("used")
    expect(p.widgets[0]).toEqual({ id: "tokens", on: false, side: "start" })
    expect(p.widgets.filter(w => kindOf(w.id) === "widget")).toHaveLength(WIDGETS.length)
  })
  test("keeps contributed widget ids that are well formed and drops the rest", () => {
    const p = normalise({ widgets: [{ id: "acme.build", on: true, side: "start" }, { id: "Bad Id!", on: true, side: "end" }, { id: "../x", on: true, side: "end" }] })
    expect(p.widgets[0]).toEqual({ id: "acme.build", on: true, side: "start" })
    expect(p.widgets.some(w => w.id === "Bad Id!" || w.id === "../x")).toBe(false)
    expect(p.widgets.filter(w => kindOf(w.id) === "widget")).toHaveLength(WIDGETS.length + 1)
  })
  test("migrates the first candidate's labels flag, as every widget's presentation", () => {
    expect(optionOf(normalise({ labels: true } as never), "server", "presentation")).toBe("detailed")
    expect(optionOf(normalise({ labels: true, density: "compact" } as never), "server", "presentation")).toBe("standard")
    expect(optionOf(normalise({} as never), "server", "presentation")).toBe("standard")
  })
  test("provider list, intervals and thresholds fall back to defaults when invalid", () => {
    const p = normalise({ providerHidden: ["openai", 3, "openai", ""] as never, gitRefresh: "1s" as never, acpRefresh: "1m", contextWarnAt: 55 as never, usageRefresh: "open" })
    expect(p.providerHidden).toEqual(["openai"])
    expect(p.gitRefresh).toBe("activity")
    expect(p.acpRefresh).toBe("1m")
    expect(optionOf(p, "context", "warnAt")).toBe(80)
    expect(p.usageRefresh).toBe("open")
  })
  test("resetting one widget restores its default place without touching the others", () => {
    const moved = move(move(DEFAULT_PREFS.widgets, "allowance", -1), "allowance", -1).map(w => (w.id === "allowance" ? { ...w, on: false, side: "start" as const } : w))
    const reset = resetWidget(moved, "allowance")
    expect(reset.map(w => w.id)).toEqual(DEFAULT_PREFS.widgets.map(w => w.id))
    // Its place and side; whether it is in the bar stays as it was.
    expect(reset.find(w => w.id === "allowance")).toEqual({ id: "allowance", on: false, side: "end" })
    expect(resetWidget(DEFAULT_PREFS.widgets, "acme.build").at(-1)).toEqual({ id: "acme.build", on: true, side: "end" })
  })
  test("sides and moves", () => {
    // Server and branch on the left; allowances, then the context window last on the right. Model, tokens and activity
    // are off, in place: the model after the branch, tokens beside the context window.
    expect(side(DEFAULT_PREFS, "start")).toEqual(["server", "branch"])
    // The divider earlier versions drew before the context window is a placed one.
    expect(side(DEFAULT_PREFS, "end")).toEqual(["allowance", "divider:1", "context"])
    for (const id of ["model", "tokens", "sessions"]) expect(DEFAULT_PREFS.widgets.find(w => w.id === id)?.on).toBe(false)
    expect(DEFAULT_PREFS.widgets.map(w => w.id).slice(0, 7)).toEqual(["server", "branch", "model", "allowance", "tokens", "divider:1", "context"])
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
  for (const state of ["expired", "stale", "exhausted", "warning", "unknown", "ok"]) expect(en[`allowance.state.${state}`]).toBeDefined()
  for (const source of ["response-headers", "socket-frame", "opencode-usage", "acp-cooldown"]) expect(en[`allowance.source.${source}`]).toBeDefined()
})

describe("OpenCode's context ring", () => {
  test("gives way only while the preference, the bar and the context widget are all on", () => {
    expect(hideHostContext(normalise(undefined))).toBe(true)
    expect(hideHostContext(normalise({ hideHostContext: false } as never))).toBe(false)
    expect(hideHostContext(DEFAULT_PREFS)).toBe(true)
    expect(hideHostContext({ ...DEFAULT_PREFS, widgetOptions: { context: { hideHost: false } } })).toBe(false)
    expect(hideHostContext({ ...DEFAULT_PREFS, visible: false })).toBe(false)
    expect(hideHostContext({ ...DEFAULT_PREFS, widgets: DEFAULT_PREFS.widgets.map(w => (w.id === "context" ? { ...w, on: false } : w)) })).toBe(false)
  })
})

describe("gauge and 0.1.x migration", () => {
  test("defaults are rings, automatic OpenCode meters and no unreadable providers; bad values are repaired", () => {
    expect(normalise(undefined)).toMatchObject({ usageRefresh: "auto", hideUnavailable: true })
    expect([optionOf(normalise(undefined), "allowance", "gauge"), optionOf(normalise(undefined), "context", "gauge")]).toEqual(["ring", "ring"])
    expect(optionsOf(normalise(undefined), "context")).toMatchObject({ icon: false, percent: true })
    expect(optionsOf(normalise({ contextIcon: true, contextPercent: false } as never), "context")).toMatchObject({ icon: true, percent: false })
    expect(normalise({ gauge: "donut" } as never).widgetOptions).toEqual({})
    const p = normalise({ gauge: "bar", hideUnavailable: false } as never)
    expect(p.hideUnavailable).toBe(false)
    expect(optionOf(p, "allowance", "gauge")).toBe("bar")
  })
  test("global monitoring becomes the all-providers scope, and manual meters become automatic", () => {
    expect(normalise({ allowanceScope: "active", globalUsage: true } as never).allowanceScope).toBe("all")
    expect(normalise({ allowanceScope: "active" }).allowanceScope).toBe("active")
    expect(normalise({ usageRefresh: "manual" as never }).usageRefresh).toBe("auto")
    expect("globalUsage" in normalise({ globalUsage: true } as never)).toBe(false)
    expect(scopeOf({ ...DEFAULT_PREFS, allowanceScope: "active" })).toBe("active")
  })
})

describe("look and extra widgets", () => {
  test("defaults match the host, and unknown choices fall back", () => {
    expect(normalise(undefined)).toMatchObject({ gap: 4, developer: false, widgetOptions: {}, widgetDefaults: {}, widgetEnforced: [] })
    const large = normalise({ size: "large", ringCenter: "icon", typeface: "mono" } as never)
    expect(large.widgetDefaults).toMatchObject({ scale: 110, font: "mono" })
    // The ring's centre is the allowances' option now; the context window's ring held no icon, and holds none.
    expect(optionOf(large, "allowance", "centre")).toBe("icon")
    expect(optionOf(large, "context", "centre")).toBe("none")
    // The Dividers setting became placed dividers (layout.test.ts).
    expect("separators" in normalise({ separators: true } as never)).toBe(false)
    expect(normalise({ size: "huge", ringCenter: "emoji", spacing: "3", developer: "yes" } as never)).toMatchObject({ gap: 4, developer: false, widgetOptions: {}, widgetDefaults: {} })
  })
  test("the extra widgets are added to an older saved bar switched off, after what was saved", () => {
    const saved = [{ id: "server", on: true, side: "start" as const }]
    const widgets = normalise({ widgets: saved }).widgets
    expect(widgets[0]).toEqual(saved[0])
    for (const id of ["cost", "directory", "title", "duration", "clock", "mcp", "requests"]) expect(widgets.find(w => w.id === id)).toMatchObject({ on: false })
    expect(widgets.find(w => w.id === "allowance")).toMatchObject({ on: true })
  })
})

describe("compact mode and provider marks", () => {
  test("defaults, and unknown values fall back", () => {
    expect(normalise(undefined)).toMatchObject({ widgetDefaults: {}, providerNames: {}, providerIcons: {} })
    expect(optionOf(normalise(undefined), "allowance", "mark")).toBe("icon")
    const compact = normalise({ compact: true, providerStyle: "both" } as never)
    expect(compact.widgetDefaults.padding).toBe(50)
    expect(optionsOf(compact, "allowance")).toMatchObject({ presentation: "compact", mark: "both" })
    const bad = normalise({ compact: "yes", providerStyle: "logo" } as never)
    expect(bad.widgetDefaults.padding).toBeUndefined()
    expect(optionsOf(bad, "allowance")).toMatchObject({ presentation: "standard", mark: "icon" })
  })
  test("custom names are cleaned and bounded; icons must be from the host list", () => {
    const prefs = normalise({
      providerNames: { openai: "  My   GPT\n", empty: "   ", number: 4 as never, long: "x".repeat(80) },
      providerIcons: { openai: "brain", other: "not-an-icon" as never, claude: "key" },
    })
    expect(prefs.providerNames.openai).toBe("My GPT")
    expect(prefs.providerNames.empty).toBeUndefined()
    expect(prefs.providerNames.number).toBeUndefined()
    expect(prefs.providerNames.long).toHaveLength(24)
    expect(prefs.providerIcons).toEqual({ openai: "brain", claude: "key" })
    expect(normalise({ providerNames: "x" as never, providerIcons: [] as never })).toMatchObject({ providerNames: {}, providerIcons: {} })
  })
})

describe("0.1.x default layout", () => {
  const OLD = ["server", "branch", "sessions", "model", "context", "tokens", "allowance"].map((id, i) => ({ id, on: true, side: i < 3 ? "start" : "end" }) as const)
  const OFF = [["directory", "start"], ["title", "start"], ["mcp", "start"], ["requests", "start"], ["duration", "end"], ["cost", "end"], ["clock", "end"]].map(([id, side]) => ({ id, on: false, side }) as never)
  test("an untouched 0.1.x layout moves to the current default; contributed widgets stay", () => {
    const moved = normalise({ widgets: [...OLD, ...OFF, { id: "acme.build", on: true, side: "end" }] as never })
    expect(side(moved, "start")).toEqual(["server", "branch"])
    expect(side(moved, "end")).toEqual(["allowance", "divider:1", "context", "acme.build"])
  })
  test("a layout the user arranged is kept", () => {
    const mine = [OLD[1], OLD[0], ...OLD.slice(2), ...OFF] as never
    expect(side(normalise({ widgets: mine }), "start")).toEqual(["branch", "server", "sessions"])
  })
})
