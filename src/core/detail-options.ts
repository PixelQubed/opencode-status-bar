/**
 * The detail views' own options: how the view a widget opens is laid out and drawn, separately from how the widget
 * looks in the bar (widget-options.ts). A user may draw an allowance as a segmented bar in the bar and as a filled
 * graph in its detail view.
 *
 * The same rules as the widgets' options, in their own space: choices stored sparsely by detail view id
 * (`Prefs.detailOptions`, the widget's id; one provider's allowance `allowance:<provider>` over every allowance's), the
 * defaults every detail view takes (`Prefs.detailDefaults`, shown as Overrides under the views) and the options locked
 * for every view (`Prefs.detailEnforced`), the views' own choices kept for when they are unlocked. An option is listed
 * only where it applies as the view's other options stand: a graph's line only for the styles that draw one.
 *
 * Every default draws the detail view as it was: a card per window with a filled graph of the period where there is
 * history (else a meter), the pace and projection lines, and the view's own width.
 *
 * Nothing here changes what is read or recorded: the views draw the figures and the local history the plugin already
 * keeps. Warning levels stay the widget's (Widgets tab), so a window is judged the same in the bar and its view.
 *
 * The definitions are built on first use: prefs.ts reads this module, and this module reads widget-options.ts, which
 * reads prefs.ts.
 */
import { isFontValue, type OptionDef, type OptionValue, type WidgetOptions } from "./widget-options"
import type { Prefs } from "./prefs"

type Read = (key: string) => OptionValue | undefined

const def = (d: Omit<OptionDef, "follows" | "default"> & { value: OptionValue }): OptionDef => ({ ...d, default: () => d.value, follows: false })
const bool = (key: string, group: OptionDef["group"], value: boolean, when?: OptionDef["when"]) => def({ key, kind: "bool", group, value, when })
const choice = (key: string, group: OptionDef["group"], choices: readonly OptionValue[], value: OptionValue, when?: OptionDef["when"]) => def({ key, kind: "choice", group, choices, value, when })
const range = (key: string, group: OptionDef["group"], min: number, max: number, step: number, value: number, unit?: OptionDef["unit"], when?: OptionDef["when"]) =>
  def({ key, kind: "range", group, range: { min, max, step }, unit, value, when })

/** How an allowance's windows are laid out: a card each, one graph for all, or bars compared side by side. */
export const DETAIL_LAYOUTS = ["cards", "combined", "stacked"] as const
/**
 * How a window's card draws it. Over time: a filled graph, a line, columns, or a sparkline beside the figure. Now only:
 * a bar or a segmented bar of the current share (the bar's gauges, full width).
 */
export const GRAPH_STYLES = ["area", "line", "columns", "sparkline", "meter", "segments"] as const
export type GraphStyle = (typeof GRAPH_STYLES)[number]
/** The styles that draw the period over time, from the local history. */
export const TIME_STYLES: readonly string[] = ["area", "line", "columns", "sparkline"]
/** The width of a detail view: its content's (between 240 and 380 px), or fixed. */
export const DETAIL_WIDTHS = ["auto", 280, 320, 360, 420, 480] as const
/** The detail view's colour: the window's state (as it was), the text colour, or the accent. */
export const DETAIL_COLOURS = ["status", "text", "accent"] as const

const layout = (o: Read) => String(o("layout") ?? "cards")
const graph = (o: Read) => String(o("graph") ?? "area")
/** Drawn over time: the combined graph, or a card whose style draws the period. */
const overTime = (o: Read) => layout(o) === "combined" || (layout(o) === "cards" && TIME_STYLES.includes(graph(o)))
/** A line is drawn: the combined graph, or a card's filled graph, line or sparkline. */
const lined = (o: Read) => layout(o) === "combined" || (layout(o) === "cards" && ["area", "line", "sparkline"].includes(graph(o)))
/** A chart with room for lines and markers (not a sparkline). */
const charted = (o: Read) => overTime(o) && !(layout(o) === "cards" && graph(o) === "sparkline")
/** Bars of the current share, or columns: they have corners. */
const cornered = (o: Read) => layout(o) === "stacked" || (layout(o) === "cards" && ["columns", "meter", "segments"].includes(graph(o)))
/** Pointing at a graph reads it: every chart but a sparkline. */
const hover = charted
/** The pace lines: over time, or as marks on the compared bars. */
const paced = (o: Read) => overTime(o) || layout(o) === "stacked"
const tooltip = (o: Read) => hover(o) && o("tooltip") === true

let shared: readonly OptionDef[] | undefined
let families: Readonly<Record<string, readonly OptionDef[]>> | undefined

/**
 * Options every detail view has, and that can be set for every view and locked (Overrides): its type and size, the
 * room inside and between its cards, its width, colour and motion.
 */
export function sharedDetailDefinitions(): readonly OptionDef[] {
  return (shared ??= [
    { key: "font", kind: "font", group: "show", default: () => "host", follows: false },
    range("scale", "show", 80, 130, 1, 100, "%"),
    range("padding", "layout", 50, 200, 5, 100, "%"),
    range("spacing", "layout", 0, 16, 1, 5, "px"),
    choice("width", "layout", DETAIL_WIDTHS, "auto"),
    choice("colour", "gauge", DETAIL_COLOURS, "status"),
    choice("motion", "gauge", ["auto", "off"] as const, "auto"),
  ])
}

/** Each detail view's own options, beyond the shared ones. Order is the order in settings. */
export function detailFamilies(): Readonly<Record<string, readonly OptionDef[]>> {
  return (families ??= {
    allowance: [
      choice("layout", "show", DETAIL_LAYOUTS, "cards"),
      choice("graph", "gauge", GRAPH_STYLES, "area", o => layout(o) === "cards"),
      range("chartHeight", "gauge", 24, 120, 4, 36, "px", charted),
      range("lineWidth", "gauge", 50, 300, 25, 100, "%", lined),
      range("segments", "gauge", 3, 24, 1, 10, "count", o => layout(o) === "cards" && graph(o) === "segments"),
      range("segmentGap", "gauge", 0, 4, 1, 1, "px", o => layout(o) === "cards" && graph(o) === "segments"),
      range("rounding", "gauge", 0, 100, 25, 100, "%", cornered),
      bool("projection", "gauge", true, paced),
      bool("even", "gauge", true, paced),
      bool("markers", "gauge", false, charted),
      bool("legend", "gauge", true, charted),
      // Interaction with a graph over time.
      bool("crosshair", "judge", true, hover),
      bool("points", "judge", true, hover),
      choice("tracking", "judge", ["continuous", "snap"] as const, "continuous", hover),
      bool("tooltip", "judge", true, hover),
      choice("tooltipValues", "judge", ["full", "usage"] as const, "full", tooltip),
      bool("sync", "judge", false, o => hover(o) && layout(o) === "cards"),
      // What each window says.
      bool("icon", "show", true),
      choice("display", "show", ["widget", "used", "left"] as const, "widget"),
      bool("summary", "show", true),
      choice("reset", "show", ["both", "countdown", "time", "off"] as const, "both"),
    ],
    context: [
      choice("graph", "gauge", ["meter", "segments", "none"] as const, "meter"),
      range("segments", "gauge", 3, 24, 1, 10, "count", o => o("graph") === "segments"),
      range("segmentGap", "gauge", 0, 4, 1, 1, "px", o => o("graph") === "segments"),
      range("rounding", "gauge", 0, 100, 25, 100, "%", o => o("graph") !== "none"),
      bool("tokens", "show", true),
      bool("compactions", "show", true),
    ],
    tokens: [bool("share", "gauge", false), bool("reasoning", "show", true), bool("cache", "show", true), bool("cost", "show", true)],
    branch: [bool("files", "show", true), choice("fileCount", "show", [3, 5, 8] as const, 8, o => o("files") === true), bool("lines", "show", true), bool("sync", "show", true)],
  })
}

/** The keys Overrides lists: the shared options. */
export const detailGlobalKeys = () => sharedDetailDefinitions().map(d => d.key)
const familyOf = (id: string) => (id.startsWith("allowance:") ? "allowance" : id)

/** Each family's definitions, in order and by key, built once: definitions never change while the plugin runs. */
type Family = { readonly list: readonly OptionDef[]; readonly byKey: ReadonlyMap<string, OptionDef> }
const built = new Map<string, Family>()
let sharedByKey: ReadonlyMap<string, OptionDef> | undefined
function familyFor(id: string): Family {
  // A view without options of its own (a contribution's) shares one entry, so ids never grow the cache.
  const name = detailFamilies()[familyOf(id)] ? familyOf(id) : ""
  let family = built.get(name)
  if (!family) {
    const own = detailFamilies()[name] ?? []
    // The shared ones first (type and size, room, width), then what the view shows, its colour and motion last.
    const list = [...sharedDetailDefinitions().filter(d => d.group !== "gauge"), ...own, ...sharedDetailDefinitions().filter(d => d.group === "gauge")]
    family = { list, byKey: new Map(list.map(d => [d.key, d])) }
    built.set(name, family)
  }
  return family
}
/** A detail view's options: the shared ones, then its own. */
export const detailDefinitionsFor = (id: string): readonly OptionDef[] => familyFor(id).list
const definition = (id: string, key: string) => familyFor(id).byKey.get(key)
const sharedDefinition = (key: string) => (sharedByKey ??= new Map(sharedDetailDefinitions().map(d => [d.key, d]))).get(key)

/**
 * Resolved options by the preferences they were resolved from. Preferences are never changed in place (prefs.ts), so a
 * value holds for as long as its Prefs object is current; a change makes a new Prefs, which starts afresh.
 */
const resolved = new WeakMap<Prefs, Map<string, OptionValue | undefined>>()

function valid(d: OptionDef, value: unknown): value is OptionValue {
  if (d.kind === "bool") return typeof value === "boolean"
  if (d.kind === "font") return isFontValue(value)
  if (d.kind === "range") {
    const r = d.range!
    return typeof value === "number" && Number.isInteger(value) && value >= r.min && value <= r.max && (value - r.min) % r.step === 0
  }
  return (d.choices ?? []).includes(value as OptionValue)
}

const store = (prefs: Prefs) => prefs.detailOptions ?? {}
export const isDetailEnforced = (prefs: Prefs, key: string) => sharedDefinition(key) !== undefined && (prefs.detailEnforced ?? []).includes(key)
/** The value the defaults for every view give an option, when they give one. */
export function detailGlobalOf(prefs: Prefs, key: string): OptionValue | undefined {
  const d = sharedDefinition(key)
  const value = prefs.detailDefaults?.[key]
  return d && valid(d, value) ? value : undefined
}
/** The value every view is given for a shared option unless it has its own. */
export const detailGlobalValue = (prefs: Prefs, key: string) => detailGlobalOf(prefs, key) ?? sharedDefinition(key)?.default(prefs)

/**
 * One option of one detail view: the value locked for every view, else the view's own choice, else (one provider's
 * allowance) every allowance's, else the default for every view, else the option's own default.
 */
export function detailOptionOf(prefs: Prefs, id: string, key: string): OptionValue | undefined {
  let values = resolved.get(prefs)
  if (!values) resolved.set(prefs, (values = new Map()))
  const at = `${id}\n${key}`
  if (values.has(at)) return values.get(at)
  const value = resolveDetail(prefs, id, key)
  values.set(at, value)
  return value
}

function resolveDetail(prefs: Prefs, id: string, key: string): OptionValue | undefined {
  const d = definition(id, key)
  if (!d) return undefined
  const every = sharedDefinition(key) ? detailGlobalValue(prefs, key) : undefined
  if (isDetailEnforced(prefs, key)) return every
  const own = store(prefs)[id]?.[key]
  if (valid(d, own)) return own
  if (id !== familyOf(id)) {
    const family = store(prefs)[familyOf(id)]?.[key]
    if (valid(d, family)) return family
  }
  return detailGlobalOf(prefs, key) ?? d.default(prefs)
}

/** Where a view's option comes from, as widget-options.ts sourceOf says for widgets. */
export function detailSourceOf(prefs: Prefs, id: string, key: string): "enforced" | "own" | "family" | "every" | "default" {
  const d = definition(id, key)
  if (!d) return "default"
  if (isDetailEnforced(prefs, key)) return "enforced"
  if (valid(d, store(prefs)[id]?.[key])) return "own"
  if (id !== familyOf(id) && valid(d, store(prefs)[familyOf(id)]?.[key])) return "family"
  return detailGlobalOf(prefs, key) !== undefined ? "every" : "default"
}

/** Whether an option applies to a view as its other options stand. */
export const detailApplies = (prefs: Prefs, id: string, d: OptionDef) => !d.when || d.when(key => detailOptionOf(prefs, id, key))

/** Whether a view has any choice of its own; whether any has. */
export const hasDetailChoices = (prefs: Prefs, id: string) => Object.keys(store(prefs)[id] ?? {}).length > 0
export const anyDetailChoices = (prefs: Prefs) =>
  Object.values(store(prefs)).some(o => Object.keys(o).length > 0) || Object.keys(prefs.detailDefaults ?? {}).length > 0 || (prefs.detailEnforced ?? []).length > 0

const OPTION_ID = /^[a-z0-9][a-z0-9._:-]{0,120}$/i
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

/** Stored choices, repaired: known views (a built-in widget, an allowance, one provider's, a contribution), known options, valid values. */
export function normaliseDetailOptions(saved: unknown): Record<string, WidgetOptions> {
  const out: Record<string, WidgetOptions> = {}
  if (!isRecord(saved)) return out
  for (const [id, raw] of Object.entries(saved).slice(0, 128)) {
    if (!OPTION_ID.test(id) || !isRecord(raw)) continue
    const own: Record<string, OptionValue> = {}
    for (const [key, value] of Object.entries(raw)) {
      const d = definition(id, key)
      if (d && valid(d, value)) own[key] = value
    }
    if (Object.keys(own).length > 0) out[id] = own
  }
  return out
}
/** The defaults for every view, repaired. */
export function normaliseDetailDefaults(saved: unknown): WidgetOptions {
  const out: Record<string, OptionValue> = {}
  if (!isRecord(saved)) return out
  for (const [key, value] of Object.entries(saved)) {
    const d = sharedDefinition(key)
    if (d && valid(d, value)) out[key] = value
  }
  return out
}
/** The locked options, repaired: shared ones, each once. */
export const normaliseDetailEnforced = (saved: unknown): string[] =>
  Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === "string" && sharedDefinition(k) !== undefined))] : []
