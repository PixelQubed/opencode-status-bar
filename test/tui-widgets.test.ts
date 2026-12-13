import { describe, expect, test } from "bun:test"
import { layout, widgetPrefs, type Layout } from "../src/tui/layout"
import type { AllowanceWindow } from "../src/core/allowance"
import type { Period } from "../src/core/history"
import type { ProviderTelemetry, TelemetryState } from "../src/core/telemetry"
import { cellWidth, cleanText, currentProviders, details, fitText, ids, groups, sparkline, type View, type WidgetID } from "../src/tui/widgets"

const now = 2_000_000_000
const window: AllowanceWindow = {
  id: "5h", kind: "five-hour", usedPercent: 37, observedAt: now - 60_000, resetsAt: now + 3_600_000,
  source: "response-headers", fields: [],
}
const fixture: ProviderTelemetry = { providerID: "terminal-fixture", account: { key: "default" }, current: true, updatedAt: now, windows: [window], balances: [] }
const base: View = { now, ascii: false, unavailable: false }
const telemetry = (providers: readonly ProviderTelemetry[]): TelemetryState => ({
  version: 2, revision: 1, capture: true, providers, sources: [], seen: [], settings: { endpoints: false, cli: false, cliOff: [] },
})
const row = (view: View, order: readonly WidgetID[], width: number, style?: Pick<Layout, "spacing" | "separator">) =>
  groups(view, [...new Set(order)].map(id => ({ id, on: true, side: "start" })), width, style).flatMap(g => g.parts)
const render = (view: View, width: number, order: readonly WidgetID[] = ids) => row(view, order, width).map(segment => segment.text).join("")

describe("Terminal Widgets", () => {
  test("shares allowance settings and separates row preferences from recorded detail", () => {
    const prefs = widgetPrefs(layout({ widgetOptions: { allowance: { display: "left", reset: false, gauge: "none" } } }))
    const view = { ...base, prefs, state: telemetry([fixture]) }
    expect(render(view, 100)).toBe("Terminal fixt… 63% Left")
    expect(details(view, "allowance").join(" ")).toContain("37% Used")
    expect(render({ ...view, prefs: { ...prefs, allowanceScope: "active" }, providerID: "other" }, 80, ["allowance"])).toBe("")
    expect(layout({ gaugeCells: -8, staleMinutes: -4, widgetOptions: { allowance: { warnAt: -1 } } })).toEqual(layout())
  })

  test("keeps a pinned branch on narrow screens without changing display order at full width", () => {
    const prefs = widgetPrefs(layout({ widgetOptions: { branch: { keep: "pinned" } } }))
    const view = { ...base, branch: "main", activity: "idle", prefs }
    expect(render(view, 8, ["activity", "branch"])).toBe("Git main")
    const line = row(view, ["activity", "branch"], 40, { spacing: "relaxed", separator: "line" })
    expect(line.map(s => s.text).join("")).toBe("Idle  │  Git main")
  })

  test("shows a current allowance outside the selected model's provider and filters inactive and unrelated accounts", () => {
    const state = telemetry([
      { ...fixture, providerID: "selected", windows: [] },
      { ...fixture, providerID: "inactive-provider", current: false },
      { ...fixture, providerID: "other-session", account: { key: "session:other" } },
      { ...fixture, providerID: "bad-session", account: { key: "session:undefined" } },
      fixture,
    ])
    const view = { ...base, state, providerID: "selected", model: "Selected Model" }
    expect(currentProviders(view)).toEqual([fixture])
    expect(render(view, 9)).toBe("Usage 37%")
    expect(render(view, 80)).toStartWith("Terminal")
    expect(render(view, 80)).toContain("37%")
    expect(details(view, "allowance").join("\n")).toContain("37% Used")
    expect(details(view, "allowance").join("\n")).toContain("Response Headers")
    expect(currentProviders({ ...view, sessionID: "other" }).map(p => p.providerID)).toEqual(["other-session", "terminal-fixture"])
  })

  test("prefers the most severe live window and distinguishes stale and reset figures", () => {
    const warned = { ...window, kind: "daily", id: "daily", usedPercent: 84 } as const
    const stale = { ...window, observedAt: now - 31 * 60_000 }
    const reset = { ...window, resetsAt: now - 100 }
    const read = (windows: AllowanceWindow[]) => ({ ...base, state: telemetry([{ ...fixture, windows }]) })
    expect(row(read([window, warned]), ["allowance"], 80)[0]).toMatchObject({ text: expect.stringContaining("84%"), tone: "warning" })
    expect(row(read([{ ...warned, usedPercent: 100 }]), ["allowance"], 80)[0]).toMatchObject({ text: expect.stringContaining("100%"), tone: "error" })
    expect(render(read([{ ...window, limited: true }]), 80)).toContain("37% Exhausted")
    expect(render(read([stale]), 80)).toContain("37% Stale")
    const resetOnly = read([reset])
    expect(render(resetOnly, 80)).toContain("Reset")
    expect(render(resetOnly, 80)).not.toContain("37%")
    expect(details(resetOnly, "allowance").join(" ")).toContain("Awaiting Post-Reset Reading")
    const newerProvider = { ...fixture, providerID: "other", windows: [warned] }
    const selectedReset = { ...base, providerID: fixture.providerID, state: telemetry([{ ...fixture, windows: [reset] }, newerProvider]) }
    expect(render(selectedReset, 80)).toStartWith("Other")
  })

  test("keeps amount-only reports and balances distinct from percentages and preserves zero", () => {
    const amount = { ...window, usedPercent: undefined, remaining: 137, unit: "requests" } as const
    const amountView = { ...base, state: telemetry([{ ...fixture, windows: [amount] }]) }
    expect(render(amountView, 80)).toContain("137 Left")
    expect(render(amountView, 80)).not.toContain("%")
    expect(details(amountView, "allowance").join(" ")).toContain("137 Requests Left")
    expect(details(amountView, "allowance").join(" ")).not.toContain("Unavailable")
    const balanceView = { ...base, ascii: true, state: telemetry([{ ...fixture, windows: [], balances: [
      { id: "eur", amount: 0, currency: "EUR", observedAt: now, basis: "reported", fields: [], source: "provider-endpoint" },
    ] }]) }
    expect(render(balanceView, 80)).toContain("0.00 EUR Exhausted")
    const session = { ...base, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, cost: 0 }
    expect(render(session, 100, ["tokens", "cost"])).toBe("0 Tokens · Cost $0.00")
    expect(render(base, 100, ["tokens", "cost"])).toBe("")
  })

  test("keeps estimated and unverified figures marked and skips unavailable session data", () => {
    const state = telemetry([{ ...fixture, account: { key: "tool:opaque-account-key", unverified: true }, windows: [{ ...window, basis: "estimated" }] }])
    const view = { ...base, state, ascii: true }
    expect(render(view, 80)).toContain("~37% Unverified")
    expect(details(view, "allowance").join(" ")).toContain("Unverified Account")
    expect(details(view, "allowance").join(" ")).not.toContain("opaque-account-key")
    expect(details(view, "context")).toEqual(["No Context Reading Yet"])
    expect(render({ ...view, unavailable: true }, 80)).toBe("Telemetry Unavailable")
    expect(details({ ...view, unavailable: true }, "allowance")).toEqual(["Telemetry Unavailable"])
  })

  test("honours order and omission while fitting whole terminal cells", () => {
    const view = { ...base, state: telemetry([fixture]), model: "モデル 👩‍💻 Plus", activity: "running", agent: "Build", branch: "feature/猫猫猫猫猫猫猫猫", context: { used: 95_000, limit: 100_000, percent: 95 } }
    expect(render(view, 130, ["activity", "context", "activity"]).split("Running")).toHaveLength(2)
    expect(render(view, 130, ["activity", "context"])).toStartWith("Running")
    expect(row(view, ["context"], 80)[0]).toMatchObject({ tone: "error" })
    expect(row(view, ["activity"], 80)[0]).toMatchObject({ tone: "success" })
    expect(render(view, 80, [])).toBe("")
    expect(render(view, 0)).toBe("")
    for (let width = 1; width <= 130; width++) {
      expect(cellWidth(render(view, width))).toBeLessThanOrEqual(width)
      const ascii = render({ ...view, ascii: true }, width)
      expect(ascii.length).toBeLessThanOrEqual(width)
      expect(ascii).toMatch(/^[\x20-\x7e]*$/)
    }
  })

  test("strips styling, line breaks and bidi controls from terminal text", () => {
    const raw = "\u001b]52;c;dGhlc2U=\u0007\u001b[38;5;82mModèle\u001b[0m\n👩‍💻\u202e猫\u0085"
    expect(cleanText(raw, false)).toBe("Modèle 👩‍💻猫")
    expect(cleanText(raw, true)).toBe("Modele ??")
    expect(fitText("👩‍💻猫", 2, false)).toBe("…")
    expect(fitText("👩‍💻猫", 3, false)).toBe("👩‍💻…")
    expect(fitText("a\u0301👩‍💻猫", 2, false)).toBe("a\u0301…")
    expect(fitText("abcdef", 2, true)).toBe("..")
    expect(details({ ...base, model: raw, providerID: "__proto__" }, "model")).toEqual(["Model · Modèle 👩‍💻猫", "Provider · __proto__"])
    expect(render({ ...base, branch: raw }, 80, ["branch"])).toBe("Git Modèle 👩‍💻猫")
  })

  test("plots only observed history at absolute levels with ASCII and Unicode output", () => {
    const period: Period = { resetsAt: 101, startsAt: 0, samples: [{ at: 10, used: 0 }, { at: 11, used: 50 }, { at: 12, used: 90 }, { at: 100, used: 100 }] }
    expect(sparkline(period, 3, false)).toBe("▁▇█")
    expect(sparkline(period, 3, true)).toBe(".*#")
    expect(sparkline(period, 1, false)).toBe("█")
    expect(sparkline({ ...period, samples: [{ at: 50, used: 37 }] }, 12, false)).toBe("▄")
    expect(sparkline({ ...period, samples: [] }, 12, true)).toBe("")
    expect(sparkline(period, 0, true)).toBe("")
  })
})

test("anchors each populated group to the application even when either edge is empty", () => {
  const { widgets } = layout()
  for (const branch of [undefined, "短", "very-long-branch-name"]) {
    for (const used of [0, 9900, 10000]) {
      const view = { ...base, state: telemetry([]), activity: "idle", branch,
        context: used ? { used, limit: 10000, percent: used / 100 } : undefined }
      const placed = groups(view, widgets, 119)
      expect(placed.find(g => g.side === "centre")).toMatchObject({ start: 57, width: 4 })
      expect(placed.find(g => g.side === "start")?.start).toBe(branch ? 0 : undefined)
      const end = placed.find(g => g.side === "end")
      expect(end && end.start + end.width).toBe(used ? 119 : undefined)
    }
  }
  expect(groups(base, widgets.map(w => ({ ...w, on: false })), 60)).toEqual([])
})

test("never overlaps groups, leaks a separator or splits a wide character during a resize", () => {
  const settings = layout({ spacing: "relaxed", separator: "line", widgetOptions: { sessions: { keep: "pinned" } } })
  const view = { ...base, prefs: widgetPrefs(settings), state: telemetry([fixture]), activity: "idle",
    agent: "部署", branch: "測試👨‍💻é", context: { used: 9000, limit: 10000, percent: 90 },
    tokens: { input: 900, output: 10, reasoning: 5, cache: { read: 0, write: 0 } } }
  const at = (width: number) => groups(view, settings.widgets, width, settings)
  const wide = at(250)
  expect(wide.map(g => g.side)).toEqual(["start", "centre", "end"])
  for (let width = 250; width >= 1; width--) {
    let edge = 0
    for (const group of at(width)) {
      const text = group.parts.map(p => p.text).join("")
      expect(text.trim()).not.toMatch(/^│|│$/u)
      expect(cellWidth(text)).toBe(group.width)
      expect(group.start).toBeGreaterThanOrEqual(edge)
      edge = group.start + group.width
      expect(edge).toBeLessThanOrEqual(width)
      if (group.side === "end") expect(edge).toBe(width)
      if (group.side === "centre") expect(group.start).toBe(Math.floor((width - group.width) / 2))
    }
  }
  expect(at(250)).toEqual(wide)
})
