import { DEFAULT_PREFS, placeAt, SIDES, STALE_CHOICES, type Side, type WidgetPref } from "../core/prefs"
import { normaliseOptions, type WidgetOptions } from "../core/widget-options"
import { ids, type WidgetID } from "./widgets"

export const sideName: Record<Side, string> = { start: "Left", centre: "Centre", end: "Right" }
export type Place = WidgetPref & { readonly id: WidgetID }
export interface Layout {
  widgets: Place[]
  padding: number | "auto"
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

export type StoredLayout = Partial<Layout> & { order?: WidgetID[]; hidden?: WidgetID[] }

const defaults: Record<WidgetID, Side> = {
  allowance: "start", branch: "start", server: "start", model: "start",
  activity: "centre", context: "end", tokens: "end", cost: "end",
}

function placements(value: StoredLayout): Place[] {
  const items = new Map<WidgetID, Place>()
  const legacy = !Array.isArray(value.widgets) && (Array.isArray(value.order) || Array.isArray(value.hidden))
  const hidden = Array.isArray(value.hidden) ? value.hidden : ["model", "cost"]
  const add = (id: WidgetID, side: Side, on: boolean) => {
    if (ids.includes(id) && !items.has(id)) items.set(id, { id, side, on })
  }
  if (Array.isArray(value.widgets)) {
    for (const item of value.widgets) {
      if (item) add(item.id, SIDES.includes(item.side) ? item.side : defaults[item.id], item.on !== false)
    }
  } else if (Array.isArray(value.order)) {
    for (const id of value.order) add(id, "start", !hidden.includes(id))
  }
  for (const id of ids) add(id, legacy ? "start" : defaults[id], !hidden.includes(id))
  return SIDES.flatMap(side => [...items.values()].filter(item => item.side === side))
}

export function layout(value: StoredLayout = {}): Layout {
  return {
    widgets: placements(value),
    padding: [0, 1, 2, 3, 4].find(n => n === value.padding) ?? "auto",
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

export type Change = "earlier" | "later" | "toggle" | Side

export function arrange(value: Layout, id: WidgetID, action: Change) {
  const next = layout(value)
  const item = next.widgets.find(w => w.id === id)!
  if (action === "toggle") {
    next.widgets = next.widgets.map(w => w === item ? { ...w, on: !w.on } : w)
    return next
  }
  if (action === item.side) return next
  const index = next.widgets.filter(w => w.side === item.side).indexOf(item)
  const side = action === "earlier" || action === "later" ? item.side : action
  const at = action === "earlier" ? index - 1 : action === "later" ? index + 1 : Number.MAX_SAFE_INTEGER
  // The terminal editor includes hidden widgets. Count their places during
  // a move and preserve their visibility when writing the new order.
  const all = next.widgets.map(w => ({ ...w, on: true }))
  const moved = placeAt(all, id, side, at)
  next.widgets = placements({ widgets: moved.map(w => ({
    ...next.widgets.find(p => p.id === w.id)!, side: w.side,
  })) })
  return next
}

export function updateLayout(draft: StoredLayout, change: (next: Layout) => void) {
  const next = layout(draft)
  change(next)
  Object.assign(draft, next)
  delete draft.order
  delete draft.hidden
}
