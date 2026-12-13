import type { Plugin } from "@opencode/plugin/tui"
import { countdown, pct } from "../core/format"
import { parsePeriods, periodFits } from "../core/history"
import { SIDES, STALE_CHOICES, type Side } from "../core/prefs"
import { KEEPS, optionOf, resetOptions, setOption, type OptionValue } from "../core/widget-options"
import { arrange, layout, sideName, widgetPrefs, type Change, type Layout } from "./layout"
import { currentProviders, details, fitText, providerName, sparkline, titles, windowTitle, type View, type WidgetID } from "./widgets"

interface Menu {
  ctx: Plugin.Context
  view: () => View
  prefs: () => Layout
  save: (mutation: (draft: Layout) => void) => Promise<void>
  history: (providerID: string, accountKey: string) => Promise<unknown>
  active: () => boolean
  retry: () => void
}

const flag = (value: boolean) => value ? "On" : "Off"

// A native select row can leave an empty OpenTUI selection behind after
// a click. The next backdrop treats *any* selection as a copy gesture.
// Clear only the new, empty click selection, never selected text.
function selector({ ctx, active }: Menu) {
  return async <T>(options: Parameters<typeof ctx.ui.dialog.select<T>>[0]) => {
    const previous = ctx.renderer.getSelection()
    const result = await ctx.ui.dialog.select<T>(options)
    if (!active()) return
    const selection = ctx.renderer.getSelection()
    if (result !== undefined && selection && selection !== previous && !selection.getSelectedText())
      ctx.renderer.clearSelection()
    return result
  }
}

// The terminal owns only the choices it can display. Keep option values,
// validation and sparse overrides compatible with the Desktop widgets.
const label = (v: OptionValue) => typeof v === "boolean" ? flag(v) : String(v).replace(/^./, c => c.toUpperCase())

async function choose<T extends OptionValue>(menu: Menu, title: string, current: T, choices: readonly T[], names?: string[]) {
  const value = await selector(menu)({
    title, current, options: choices.map((value, i) => ({ value, title: names?.[i] ?? label(value) })),
  })
  if (menu.active()) return value
}

async function configure(menu: Menu, widget: WidgetID) {
  const id = widget === "activity" ? "sessions" : widget
  const value = menu.prefs()
  const prefs = widgetPrefs(value)
  const controls: { key: string; title: string; choices: readonly OptionValue[] }[] = [
    { key: "keep", title: "Narrow Terminal Priority", choices: KEEPS },
  ]
  if (widget !== "server") controls.push({
    key: "presentation", title: "Presentation",
    choices: widget === "allowance" ? ["compact", "standard", "detailed"] : ["compact", "standard"],
  })
  const compact = optionOf(prefs, id, "presentation") === "compact"
  if (widget === "allowance" || widget === "context") {
    if (!compact) controls.push({ key: "gauge", title: "Show Gauge", choices: [true, false] })
    controls.push({ key: "warnAt", title: "Warn at Usage (%)", choices: [50, 60, 70, 75, 80, 85, 90] })
  }
  if (widget === "allowance") {
    controls.push({ key: "display", title: "Allowance Figure", choices: ["used", "left"] })
    if (!compact) controls.push({ key: "reset", title: "Reset Countdown", choices: [true, false] })
  }
  if (!compact && widget === "model") controls.push({ key: "variant", title: "Reasoning Variant", choices: [true, false] })
  if (!compact && widget === "activity") controls.push({ key: "agent", title: "Agent Name", choices: [true, false] })
  const read = (key: string) => key === "gauge" ? optionOf(prefs, id, key) !== "none" : optionOf(prefs, id, key)!
  const key = await selector(menu)({
    title: titles[widget],
    options: [
      ...controls.map(c => ({ title: c.title, value: c.key, footer: label(read(c.key)) })),
      ...(widget === "allowance" ? [
        { title: "Providers in Row", value: "scope", footer: label(value.allowanceScope) },
        { title: "Mark Stale After", value: "stale", footer: value.staleMinutes + " min" },
      ] : []),
      { title: "Restore Widget Defaults", value: "defaults" },
    ],
  })
  if (!key || !menu.active()) return
  if (key === "defaults") return menu.save(draft => {
    draft.widgetOptions = resetOptions(draft.widgetOptions, id)
    if (widget === "allowance") {
      draft.staleMinutes = layout().staleMinutes
      draft.allowanceScope = layout().allowanceScope
    }
  })
  if (key === "scope") {
    const scope = await choose(menu, "Providers in Row", value.allowanceScope, ["active", "all"] as const,
      ["Selected model provider only", "Prefer selected, then other providers"])
    if (scope) await menu.save(draft => { draft.allowanceScope = scope })
    return
  }
  if (key === "stale") {
    const minutes = await choose(menu, "Mark Stale After (minutes)", value.staleMinutes, STALE_CHOICES)
    if (minutes) await menu.save(draft => { draft.staleMinutes = minutes })
    return
  }
  const control = controls.find(c => c.key === key)!
  const choice = await choose(menu, control.title, read(key), control.choices)
  if (choice === undefined) return
  await menu.save(draft => {
    draft.widgetOptions = setOption(draft.widgetOptions, id, key, key === "gauge" ? (choice ? "bar" : "none") : choice)
  })
}

async function appearance(menu: Menu) {
  const value = menu.prefs()
  const placement = { app: "All routes", chat: "Home and sessions", session: "Sessions only" }
  const key = await selector(menu)({
    title: "Appearance",
    options: [
      { title: "Edge Padding", value: "padding", footer: label(value.padding) },
      { title: "Widget Spacing", value: "spacing", footer: label(value.spacing) },
      { title: "Separator", value: "separator", footer: label(value.separator) },
      { title: "Gauge Width", value: "gauge", footer: value.gaugeCells + " cells" },
      { title: "Bottom Row", value: "placement", footer: placement[value.placement] },
    ],
  })
  if (!menu.active()) return
  if (key === "placement") {
    const next = await choose(menu, "Bottom Row", value.placement, ["app", "chat", "session"] as const, Object.values(placement))
    if (next) await menu.save(draft => { draft.placement = next })
  } else if (key === "padding") {
    const next = await choose(menu, "Edge Padding (cells)", value.padding, ["auto", 0, 1, 2, 3, 4] as const)
    if (next !== undefined) await menu.save(draft => { draft.padding = next })
  } else if (key === "spacing") {
    const next = await choose(menu, "Widget Spacing", value.spacing, ["tight", "normal", "relaxed"] as const)
    if (next) await menu.save(draft => { draft.spacing = next })
  } else if (key === "separator") {
    const next = await choose(menu, "Separator", value.separator, ["dot", "line", "space"] as const)
    if (next) await menu.save(draft => { draft.separator = next })
  } else if (key === "gauge") {
    const next = await choose(menu, "Gauge Width (cells)", value.gaugeCells, [4, 6, 8, 10])
    if (next) await menu.save(draft => { draft.gaugeCells = next })
  }
}

async function editLayout(menu: Menu) {
  const { prefs, save, active } = menu
  const { widgets } = prefs()
  const key = await selector(menu)<WidgetID | "reset">({
    title: "Widget Layout",
    options: [
      ...SIDES.flatMap(side => widgets.filter(w => w.side === side).map(({ id, on }, index) => ({
        title: titles[id], value: id, category: sideName[side], footer: on ? String(index + 1) : "Hidden",
      }))),
      { title: "Restore Default Layout", value: "reset", category: "Layout" },
    ],
  })
  if (!key || !active()) return
  if (key === "reset") return save(draft => { draft.widgets = layout().widgets })
  const item = widgets.find(w => w.id === key)!
  const group = widgets.filter(w => w.side === item.side)
  const index = group.indexOf(item)
  const change = await selector(menu)<Change | "configure" | "anchor">({
    title: titles[key],
    options: [
      { title: item.on ? "Hide Widget" : "Show Widget", value: "toggle" },
      { title: "Anchor Group", value: "anchor", footer: sideName[item.side] },
      { title: "Move Earlier", value: "earlier", disabled: index === 0,
        footer: index > 0 ? "Before " + titles[group[index - 1]!.id] : undefined },
      { title: "Move Later", value: "later", disabled: index === group.length - 1,
        footer: index < group.length - 1 ? "After " + titles[group[index + 1]!.id] : undefined },
      { title: "Configure Widget", value: "configure" },
    ],
  })
  if (!change || !active()) return
  if (change === "configure") return configure(menu, key)
  const action = change === "anchor" ? await selector(menu)<Side>({
    title: "Anchor Group", current: item.side,
    options: SIDES.map(side => ({ title: sideName[side], value: side })),
  }) : change
  if (action && active()) await save(draft => { draft.widgets = arrange(draft, key, action).widgets })
}

async function historyView(menu: Menu) {
  const { ctx, view, active, history } = menu
  const { dialog } = ctx.ui
  const snapshot = view()
  const choices = currentProviders(snapshot).flatMap(p => p.windows
    .filter(w => w.resetsAt && w.resetsAt > snapshot.now && w.usedPercent !== undefined)
    .map(w => ({ p, w })))
  if (!choices.length) return dialog.alert({ title: "Usage History", message: "No active allowance has a known reset time." })
  const index = await selector(menu)({
    title: "Usage History",
    options: choices.map(({ p, w }, value) => ({
      title: fitText([providerName(snapshot, p.providerID), windowTitle(w), w.scope, p.account.label].filter(Boolean).join(" / "), 48, snapshot.ascii),
      value, footer: pct(w.usedPercent!),
    })),
  })
  if (index === undefined || !active()) return
  const { p, w } = choices[index]!
  const result = await history(p.providerID, p.account.key)
  if (!active()) return
  const current = currentProviders(view()).find(item => item.providerID === p.providerID && item.account.key === p.account.key)
  const window = current?.windows.find(item => item.id === w.id)
  const series = parsePeriods(result)
  const period = Object.hasOwn(series, w.id) ? series[w.id] : undefined
  const width = Math.max(3, Math.min(44, ctx.renderer.terminalWidth - 12))
  const samples = period && window && periodFits(period, window, Date.now()) ? period.samples : []
  const message = period && samples.length >= 2 ? [
    providerName(snapshot, p.providerID) + " / " + windowTitle(w),
    sparkline(period, width, snapshot.ascii, true),
    pct(samples[0]!.used) + " to " + pct(samples.at(-1)!.used) + " used (" + samples.length + " samples)",
    "Oldest to newest. Resets in " + countdown(period.resetsAt - Date.now()),
  ].join("\n") : "Waiting for two readings in the current reset period."
  await dialog.alert({ title: "Usage History", message })
}

export async function openMenu(menu: Menu) {
  const { ctx, prefs, view, active, save } = menu
  const { dialog } = ctx.ui
  const snapshot = view()
  const options = prefs()
  type Action = WidgetID | "layout" | "history" | "ascii" | "developer" | "retry" | "diagnostics" | "appearance" | "providers" | "defaults"
  const key = await selector(menu)<Action>({
    title: "Status Bar",
    placeholder: "Find a widget or setting",
    options: [
      ...options.widgets.map(({ id }) => ({ title: titles[id], value: id, category: "Details" })),
      { title: "Usage History", value: "history", category: "Details" },
      ...(snapshot.unavailable ? [{ title: "Reconnect to Telemetry", value: "retry" as const, category: "Details" }] : []),
      { title: "Widget Layout", value: "layout", category: "Terminal" },
      { title: "Allowance Settings", value: "providers", category: "Terminal" },
      { title: "Appearance", value: "appearance", category: "Terminal" },
      { title: "ASCII Mode", value: "ascii", footer: flag(options.ascii), category: "Terminal" },
      { title: "Developer Mode", value: "developer", footer: flag(options.developer), category: "Terminal" },
      ...(options.developer ? [{ title: "Diagnostics", value: "diagnostics" as const, category: "Terminal" }] : []),
      { title: "Reset Terminal Settings", value: "defaults", category: "Terminal" },
    ],
  })
  if (!key || !active()) return
  switch (key) {
    case "layout": return editLayout(menu)
    case "appearance": return appearance(menu)
    case "providers": return configure(menu, "allowance")
    case "defaults":
      if (await dialog.confirm({ title: "Reset Terminal Settings", message: "Restore all terminal widgets, appearance and allowance settings?" }) && active())
        await save(draft => { Object.assign(draft, layout()) })
      return
    case "history": return historyView(menu)
    case "allowance": {
      const current = view()
      const providers = currentProviders(current)
      if (!current.state || providers.length < 2)
        return dialog.alert({ title: titles[key], message: details(current, key).join("\n") })
      const selected = await selector(menu)({
        title: titles[key],
        options: providers.map((p, value) => ({
          title: providerName(current, p.providerID),
          description: fitText(p.account.label || "Account " + (value + 1), 32, current.ascii),
          value,
        })),
      })
      if (selected === undefined || !active()) return
      const subject = providers[selected]!
      const latest = view()
      const matches = currentProviders(latest).filter(p => p.providerID === subject.providerID && p.account.key === subject.account.key)
      const state = latest.state && { ...latest.state, providers: matches }
      return dialog.alert({ title: titles[key], message: details({ ...latest, state }, key).join("\n") })
    }
    case "retry": return menu.retry()
    case "developer":
    case "ascii":
      await save(draft => { draft[key] = !layout(draft)[key] })
      return
    case "diagnostics": {
      const state = view().state
      return dialog.alert({
        title: "Diagnostics",
        message: ["OpenCode " + ctx.app.version, state
          ? "Schema " + state.version + " / Revision " + state.revision + "\n" +
            state.sources.filter(s => s.state === "ok").length + " of " + state.sources.length + " sources reporting"
          : "Telemetry unavailable"].join("\n"),
      })
    }
    default: return dialog.alert({ title: titles[key], message: details(view(), key).join("\n") })
  }
}
