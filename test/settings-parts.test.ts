import { describe, expect, test } from "bun:test"
import { explainProvider } from "../src/core/explain"
import { DEFAULT_WIDGETS, moveTo } from "../src/core/prefs"
import type { SourceHealth } from "../src/core/telemetry"
import { i18n } from "../src/i18n"
import { TABS } from "../src/gui/settings"
import { withPreview } from "../src/gui/preview"
import type { Status } from "../src/gui/status"

const source = (s: Partial<SourceHealth> & { id: string }): SourceHealth => ({ tier: "endpoint", state: "idle", reason: "pending", ...s }) as SourceHealth

describe("provider explanations", () => {
  test("a provider with figures is reporting, from the source that read it last", () => {
    const e = explainProvider({ providerID: "openrouter", windows: [], balances: [{}] }, [
      source({ id: "a", providerID: "openrouter", state: "ok", reason: "ok", okAt: 10 }),
      source({ id: "b", providerID: "openrouter", state: "ok", reason: "ok", okAt: 20 }),
      source({ id: "c", providerID: "other", state: "ok", reason: "ok", okAt: 30 }),
    ])
    expect(e).toMatchObject({ state: "reporting", source: { id: "b" }, okAt: 20 })
  })
  test("without figures a failure speaks first, then a switch, then not applicable, then waiting", () => {
    const view = { providerID: "zai", windows: [], balances: [] }
    const all = [
      source({ id: "idle", providerID: "zai" }),
      source({ id: "none", providerID: "zai", state: "none", reason: "not-connected" }),
      source({ id: "off", providerID: "zai", state: "off", reason: "switched-off" }),
      source({ id: "err", providerID: "zai", state: "error", reason: "denied", detail: "HTTP 401" }),
    ]
    expect(explainProvider(view, all)).toMatchObject({ state: "error", reason: "denied", detail: "HTTP 401" })
    expect(explainProvider(view, all.slice(0, 3))).toMatchObject({ state: "off", reason: "switched-off" })
    expect(explainProvider(view, all.slice(0, 2))).toMatchObject({ state: "unavailable", reason: "not-connected" })
    expect(explainProvider(view, all.slice(0, 1))).toMatchObject({ state: "waiting", reason: "pending" })
  })
  test("a provider no source covers is waiting for passive figures, with no source named", () => {
    expect(explainProvider({ providerID: "x", windows: [], balances: [] }, [])).toEqual({ state: "waiting" })
  })
  test("never carries anything but the scrubbed detail", () => {
    const e = explainProvider({ providerID: "x", windows: [], balances: [] }, [source({ id: "s", providerID: "x", state: "error", reason: "http", detail: "HTTP 500" })])
    expect(Object.keys(e).sort()).toEqual(["detail", "reason", "source", "state"])
  })
})

describe("drag to reorder", () => {
  const ids = (list: readonly { id: string }[]) => list.map(w => w.id)
  test("drops before or after the target", () => {
    expect(ids(moveTo(DEFAULT_WIDGETS, "clock", "server", false)).slice(0, 2)).toEqual(["clock", "server"])
    expect(ids(moveTo(DEFAULT_WIDGETS, "server", "branch", true)).slice(0, 2)).toEqual(["branch", "server"])
    expect(ids(moveTo(DEFAULT_WIDGETS, "model", "clock", true)).at(-1)).toBe("model")
  })
  test("leaves the list alone for itself or an unknown id, and never loses a widget", () => {
    expect(ids(moveTo(DEFAULT_WIDGETS, "model", "model", true))).toEqual(ids(DEFAULT_WIDGETS))
    expect(ids(moveTo(DEFAULT_WIDGETS, "nope", "model", true))).toEqual(ids(DEFAULT_WIDGETS))
    expect(ids(moveTo(DEFAULT_WIDGETS, "model", "nope", true))).toEqual(ids(DEFAULT_WIDGETS))
    expect(moveTo(DEFAULT_WIDGETS, "tokens", "server", false)).toHaveLength(DEFAULT_WIDGETS.length)
  })
})

describe("settings page", () => {
  test("every tab and provider state has copy", () => {
    const en = i18n.en as Record<string, string>
    for (const tab of TABS) expect(en[`settings.tab.${tab}`]).toBeDefined()
    for (const state of ["reporting", "waiting", "unavailable", "error", "off"]) expect(en[`settings.provider.state.${state}`]).toBeDefined()
    for (const key of ["settings.tabs", "layout.grip", "layout.keys", "settings.provider.uncovered", "settings.provider.via"]) expect(en[key]).toBeDefined()
  })
})

describe("the bar as its own preview", () => {
  const live = {
    now: () => 1_000_000,
    session: () => undefined,
    vcs: () => undefined,
    tree: () => undefined,
    directory: () => undefined,
    model: () => undefined,
    context: () => undefined,
    tokens: () => undefined,
    facts: () => undefined,
    activity: () => undefined,
    providers: () => [],
  } as unknown as Status
  test("sample figures only while the settings page is open, labelled as a preview", () => {
    let on = false
    const s = withPreview(live, () => on)
    expect(s.previewing()).toBe(false)
    expect(s.session()).toBeUndefined()
    expect(s.providers()).toEqual([])
    on = true
    expect(s.previewing()).toBe(true)
    expect(s.session()).toBeDefined()
    expect(s.context()?.percent).toBe(42)
    expect(s.model()?.name).toBe("Claude Sonnet")
    expect(s.providers().map(p => p.providerID)).toEqual(["anthropic", "openrouter", "zai-coding-plan"])
    expect(i18n.en["preview.tag" as keyof typeof i18n.en]).toBeDefined()
  })
  test("live figures win, and a routed session ends the preview", () => {
    const real = { providerID: "openai", windows: [{}], balances: [] }
    const s = withPreview({ ...live, providers: () => [real] } as unknown as Status, () => true)
    expect(s.providers()).toEqual([real] as never)
    const routed = withPreview({ ...live, session: () => ({ id: "s" }) } as unknown as Status, () => true)
    expect(routed.previewing()).toBe(false)
    expect(routed.context()).toBeUndefined()
  })
})
