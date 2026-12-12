import { ids, type WidgetID } from "./widgets"

export interface Layout {
  order: WidgetID[]
  hidden: WidgetID[]
  ascii: boolean
  developer: boolean
}

export function layout(value: Partial<Layout> = {}): Layout {
  const known = (list: unknown) => Array.isArray(list)
    ? [...new Set(list.filter((id): id is WidgetID => ids.includes(id)))]
    : []
  const order = known(value.order)
  return {
    order: [...order, ...ids.filter(id => !order.includes(id))],
    hidden: known(value.hidden),
    ascii: value.ascii === true,
    developer: value.developer === true,
  }
}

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
