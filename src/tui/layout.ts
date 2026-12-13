import { DEFAULT_PREFS, STALE_CHOICES } from "../core/prefs"
import { normaliseOptions, type WidgetOptions } from "../core/widget-options"
import { ids, type WidgetID } from "./widgets"

export interface Layout {
  order: WidgetID[]
  hidden: WidgetID[]
  ascii: boolean
  developer: boolean
  placement: "app" | "chat" | "session"
  spacing: "tight" | "normal" | "relaxed"
  separator: "dot" | "line" | "space"
  gaugeCells: number
  staleMinutes: number
  allowanceScope: "active" | "all"
  widgetOptions: Record<string, WidgetOptions>
}

export function layout(value: Partial<Layout> = {}): Layout {
  const known = (list: unknown) => Array.isArray(list)
    ? [...new Set(list.filter((id): id is WidgetID => ids.includes(id)))]
    : []
  const order = known(value.order)
  return {
    order: [...order, ...ids.filter(id => !order.includes(id))],
    // Preserve explicit lists from earlier installations. OpenCode already
    // displays the selected model and session cost beside its prompt.
    hidden: value.hidden === undefined ? ["model", "cost"] : known(value.hidden),
    ascii: value.ascii === true,
    developer: value.developer === true,
    placement: value.placement === "session" || value.placement === "chat" ? value.placement : "app",
    spacing: value.spacing === "tight" || value.spacing === "relaxed" ? value.spacing : "normal",
    separator: value.separator === "line" || value.separator === "space" ? value.separator : "dot",
    gaugeCells: [4, 6, 8, 10].find(n => n === value.gaugeCells) ?? 6,
    staleMinutes: STALE_CHOICES.find(n => n === value.staleMinutes) ?? DEFAULT_PREFS.staleMinutes,
    allowanceScope: value.allowanceScope === "active" ? "active" : DEFAULT_PREFS.allowanceScope,
    widgetOptions: normaliseOptions(value.widgetOptions),
  }
}

export const widgetPrefs = (value: Layout) => ({
  ...DEFAULT_PREFS, widgetOptions: value.widgetOptions, staleMinutes: value.staleMinutes, allowanceScope: value.allowanceScope,
})

export type Change = "earlier" | "later" | "toggle"

export function arrange(value: Layout, id: WidgetID, action: Change) {
  const next = layout(value)
  if (action === "toggle") {
    next.hidden = next.hidden.includes(id) ? next.hidden.filter(key => key !== id) : [...next.hidden, id]
  } else {
    const index = next.order.indexOf(id)
    next.order.splice(index, 1)
    next.order.splice(Math.max(0, index + (action === "earlier" ? -1 : 1)), 0, id)
  }
  return next
}
