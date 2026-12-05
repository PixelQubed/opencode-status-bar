/**
 * The bar's preferences: which widgets show, on which side, in what order, and how allowances are judged. Stored by
 * the host as the plugin's global window store; `normalise` repairs anything saved by an older or newer version.
 */

export const WIDGETS = ["server", "branch", "sessions", "model", "context", "tokens", "allowance"] as const
export type WidgetId = (typeof WIDGETS)[number]
export type Side = "start" | "end"

export interface WidgetPref {
  readonly id: string
  readonly on: boolean
  readonly side: Side
}

export interface Prefs {
  readonly visible: boolean
  readonly widgets: readonly WidgetPref[]
  /** Percentage used at which an allowance turns to the warning tone. */
  readonly warnAt: number
  /** Minutes after which an observed allowance is shown as stale. */
  readonly staleMinutes: number
  /** Whether allowance chips show the share used or the share left. */
  readonly allowanceDisplay: "used" | "left"
  /** Allowances of the routed session's provider only, or of every provider with telemetry. */
  readonly allowanceScope: "active" | "all"
  /** Text labels beside the values; off keeps icons and values only. */
  readonly labels: boolean
}

export const DEFAULT_WIDGETS: readonly WidgetPref[] = [
  { id: "server", on: true, side: "start" },
  { id: "branch", on: true, side: "start" },
  { id: "sessions", on: true, side: "start" },
  { id: "model", on: true, side: "end" },
  { id: "context", on: true, side: "end" },
  { id: "tokens", on: true, side: "end" },
  { id: "allowance", on: true, side: "end" },
]

export const DEFAULT_PREFS: Prefs = {
  visible: true,
  widgets: DEFAULT_WIDGETS,
  warnAt: 80,
  staleMinutes: 30,
  allowanceDisplay: "used",
  allowanceScope: "active",
  labels: false,
}

export const WARN_CHOICES = [50, 70, 80, 90, 95] as const
export const STALE_CHOICES = [5, 15, 30, 60, 180, 720] as const

const isWidget = (id: string): id is WidgetId => (WIDGETS as readonly string[]).includes(id)

/** Known widgets in the saved order, each once, with any widget added since appended with its default. */
export function normaliseWidgets(saved: readonly WidgetPref[] | undefined): WidgetPref[] {
  const seen = new Set<string>()
  const out: WidgetPref[] = []
  for (const item of saved ?? []) {
    if (!item || typeof item.id !== "string" || !isWidget(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    out.push({ id: item.id, on: item.on !== false, side: item.side === "start" ? "start" : "end" })
  }
  for (const item of DEFAULT_WIDGETS) if (!seen.has(item.id)) out.push({ ...item })
  return out
}

export function normalise(saved: Partial<Prefs> | undefined): Prefs {
  const s = saved ?? {}
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    visible: s.visible !== false,
    widgets: normaliseWidgets(s.widgets),
    warnAt: pick(s.warnAt, WARN_CHOICES, DEFAULT_PREFS.warnAt),
    staleMinutes: pick(s.staleMinutes, STALE_CHOICES, DEFAULT_PREFS.staleMinutes),
    allowanceDisplay: pick(s.allowanceDisplay, ["used", "left"] as const, "used"),
    allowanceScope: pick(s.allowanceScope, ["active", "all"] as const, "active"),
    labels: s.labels === true,
  }
}

/** The enabled widgets of one side, in order. */
export function side(prefs: Prefs, which: Side): WidgetId[] {
  return prefs.widgets.filter(w => w.on && w.side === which).map(w => w.id as WidgetId)
}

/** Moves a widget one place within the whole list; returns the list unchanged at either end. */
export function move(widgets: readonly WidgetPref[], id: string, by: -1 | 1): WidgetPref[] {
  const list = [...widgets]
  const from = list.findIndex(w => w.id === id)
  const to = from + by
  if (from < 0 || to < 0 || to >= list.length) return list
  const [item] = list.splice(from, 1)
  list.splice(to, 0, item!)
  return list
}
