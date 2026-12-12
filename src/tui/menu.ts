import type { Plugin } from "@opencode/plugin/tui"
import { pct } from "../core/format"
import { parsePeriods, periodFits } from "../core/history"
import { arrange, layout, type Change, type Layout } from "./layout"
import { currentProviders, details, fitText, ids, providerName, sparkline, titles, windowTitle, type View, type WidgetID } from "./widgets"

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

async function editLayout({ ctx, prefs, save, active }: Menu) {
  const { dialog } = ctx.ui
  const { order, hidden } = prefs()
  const key = await dialog.select<WidgetID | "reset">({
    title: "Widget Layout",
    options: [
      ...order.map((id, index) => ({ title: titles[id], value: id, footer: hidden.includes(id) ? "Hidden" : String(index + 1) })),
      { title: "Restore Default Layout", value: "reset" },
    ],
  })
  if (!key || !active()) return
  if (key === "reset") return save(draft => { draft.order = [...ids]; draft.hidden = [] })
  const index = order.indexOf(key)
  const change = await dialog.select<Change>({
    title: titles[key],
    options: [
      { title: hidden.includes(key) ? "Show Widget" : "Hide Widget", value: "toggle" },
      { title: "Move Earlier", value: "earlier", disabled: index === 0 },
      { title: "Move Later", value: "later", disabled: index === order.length - 1 },
    ],
  })
  if (change && active()) await save(draft => {
    const next = arrange(layout(draft), key, change)
    draft.order = next.order
    draft.hidden = next.hidden
  })
}

async function historyView({ ctx, view, active, history }: Menu) {
  const { dialog } = ctx.ui
  const snapshot = view()
  const choices = currentProviders(snapshot).flatMap(p => p.windows
    .filter(w => w.resetsAt && w.resetsAt > snapshot.now && w.usedPercent !== undefined)
    .map(w => ({ p, w })))
  if (!choices.length) return dialog.alert({ title: "Usage History", message: "No active allowance has a known reset time." })
  const index = await dialog.select({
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
  const width = Math.max(3, Math.min(40, ctx.renderer.terminalWidth - 12))
  const samples = period && window && periodFits(period, window, Date.now()) ? period.samples : []
  const message = period && samples.length >= 2 ? [
    providerName(snapshot, p.providerID) + " / " + windowTitle(w),
    sparkline(period, width, snapshot.ascii),
    pct(samples[0]!.used) + " to " + pct(samples.at(-1)!.used) + " used (" + samples.length + " samples)",
    "Oldest to newest in this reset period.",
  ].join("\n") : "Waiting for two readings in the current reset period."
  await dialog.alert({ title: "Usage History", message })
}

export async function openMenu(menu: Menu) {
  const { ctx, prefs, view, active, save } = menu
  const { dialog } = ctx.ui
  const snapshot = view()
  const options = prefs()
  type Action = WidgetID | "layout" | "history" | "ascii" | "developer" | "retry" | "diagnostics"
  const key = await dialog.select<Action>({
    title: "Status Bar",
    placeholder: "Find a widget or setting",
    options: [
      ...ids.map(id => ({ title: titles[id], value: id, category: "Details" })),
      { title: "Usage History", value: "history", category: "Details" },
      ...(snapshot.unavailable ? [{ title: "Reconnect to Telemetry", value: "retry" as const, category: "Details" }] : []),
      { title: "Widget Layout", value: "layout", category: "Terminal" },
      { title: "ASCII Mode", value: "ascii", footer: flag(options.ascii), category: "Terminal" },
      { title: "Developer Mode", value: "developer", footer: flag(options.developer), category: "Terminal" },
      ...(options.developer ? [{ title: "Diagnostics", value: "diagnostics" as const, category: "Terminal" }] : []),
    ],
  })
  if (!key || !active()) return
  switch (key) {
    case "layout": return editLayout(menu)
    case "history": return historyView(menu)
    case "allowance": {
      const current = view()
      const providers = currentProviders(current)
      if (!current.state || providers.length < 2)
        return dialog.alert({ title: titles[key], message: details(current, key).join("\n") })
      const selected = await dialog.select({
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
