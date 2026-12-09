/**
 * Each widget's own options: everything about what one widget shows, how much it says, its font and size, how its gauge
 * is drawn and how it judges its figures lives here; the bar itself keeps only the gap between items. Choices are stored sparsely (`Prefs.widgetOptions`: widget id → option → value), so a widget
 * without any has its defaults, and resetting an option, a widget or every widget removes the stored choice rather
 * than storing the default. An option is listed only where it applies as the widget's other options stand (`when`):
 * a gauge's shape only for the styles that use it, a detail only where the widget's presentation shows it.
 *
 * Allowances have one set of options for every provider and a set per provider (`allowance:<provider id>`) over it.
 *
 * Over every widget's own choices sit the defaults for every widget (`Prefs.widgetDefaults`, shown as Overrides), for
 * the options widgets share (font, size, padding, presentation, label style, gauge style and shape...): a widget without
 * a choice of its own takes them. An
 * option can also be enforced (`Prefs.widgetEnforced`): every widget it applies to then takes the default, its own
 * choice set aside but kept, so it returns when the option is no longer enforced.
 *
 * Placed dividers and spacers have options too (`divider:<n>`, `spacer:<n>`): a divider's line, a spacer's behaviour
 * when the bar is short of room.
 * Widgets contributed by other plugins have the layout options only. Options describe what a widget can show from
 * telemetry the bar already has; nothing here makes a widget fetch anything more, except where an option says so
 * (the branch's commits ahead and behind, off by default).
 */
import { COLOURS, GAUGE_STYLES, SINGLE_STYLES } from "./gauge"
import type { Keep, Yield } from "./layout"
import { MAX_FONT, PROVIDER_STYLES, cleanFont, shownIds, type Prefs } from "./prefs"

export type OptionValue = string | number | boolean
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v)
}
export type WidgetOptions = Readonly<Record<string, OptionValue>>

/**
 * How much a widget says. Standard: icons and values. Detailed: text labels and secondary figures as well. Compact:
 * less than standard (an allowance's extra gauges and countdowns go). Before revision 4 there was also "inherit", which
 * followed the bar's density; that setting is gone, and a widget that followed it has the presentation it showed.
 */
export const PRESENTATIONS = ["compact", "standard", "detailed"] as const
export type Presentation = (typeof PRESENTATIONS)[number]
export const YIELDS = ["normal", "early", "late", "never"] as const satisfies readonly Yield[]
export const KEEPS = ["auto", "pinned", "high", "medium", "low"] as const satisfies readonly Keep[]

export interface OptionDef {
  readonly key: string
  /** A switch, one of a few choices, a percentage on a slider, or a font (`host`, `mono` or font names). */
  readonly kind: "bool" | "choice" | "range" | "font"
  readonly choices?: readonly OptionValue[]
  /** For a slider: its range and step. */
  readonly range?: { readonly min: number; readonly max: number; readonly step: number }
  /** What a slider's figure counts: a percentage (the default), pixels, or a number of things. */
  readonly unit?: "%" | "px" | "count"
  /** Whether the option applies, given the widget's other options (a gauge's shape, say); settings list only those. */
  readonly when?: (option: (key: string) => OptionValue | undefined) => boolean
  /** The value while the user has not chosen one: usually read from the global settings. */
  default(prefs: Prefs): OptionValue
  /** Whether that default is one of the bar's own settings (else a fixed value). */
  readonly follows: boolean
  /** The settings group it is listed under. */
  readonly group: "show" | "gauge" | "layout" | "judge"
}

const bool = (key: string, group: OptionDef["group"], d: boolean | ((p: Prefs) => boolean), when?: OptionDef["when"]): OptionDef => ({
  key,
  kind: "bool",
  when,
  group,
  default: typeof d === "function" ? d : () => d,
  follows: typeof d === "function",
})
/** `choices` may be a function, read when used: prefs.ts imports this module, so its lists are not there yet at load. */
const choice = <T extends OptionValue>(key: string, group: OptionDef["group"], choices: readonly T[] | (() => readonly T[]), d: T | ((p: Prefs) => T), when?: OptionDef["when"]): OptionDef => ({
  key,
  kind: "choice",
  when,
  get choices() {
    return typeof choices === "function" ? choices() : choices
  },
  group,
  default: typeof d === "function" ? (d as (p: Prefs) => T) : () => d,
  follows: typeof d === "function",
})

/** Every widget, built-in or contributed, has a presentation, listed first: it decides which details there are. */
export const PRESENTATION_OPTION: OptionDef = choice("presentation", "show", PRESENTATIONS, "standard")
/** How a widget's small text labels read; they show only in the detailed presentation. */
export const LABEL_CASE_OPTION: OptionDef = choice("labelCase", "show", ["sentence", "upper"] as const, "sentence", o => o("presentation") === "detailed")
/** A widget's type: the app's own (`host`), its code font (`mono`), or fonts installed on the computer, by name. */
export const FONT_OPTION: OptionDef = { key: "font", kind: "font", group: "show", default: () => "host", follows: false }
/** A widget's size: its type and gauges, in percent of the medium size (90 % and 110 % were Small and Large). */
export const SCALE_OPTION: OptionDef = { key: "scale", kind: "range", range: { min: 80, max: 130, step: 1 }, unit: "%", group: "show", default: () => 100, follows: false }
/** Every widget, built-in or contributed, has these. */
export const LAYOUT_OPTIONS: readonly OptionDef[] = [
  // The room inside the widget, around and between its parts, in percent of the normal room.
  { key: "padding", kind: "range", range: { min: 0, max: 200, step: 5 }, unit: "%", group: "layout", default: () => 100, follows: false },
  // When the window is too narrow: when its details give way, and when the whole widget moves to the "…" menu.
  choice("yield", "layout", YIELDS, "normal"),
  choice("keep", "layout", KEEPS, "auto"),
]

/** A figure on a slider, with a fixed default: a percentage unless `unit` says otherwise. */
const range = (key: string, group: OptionDef["group"], min: number, max: number, step: number, d: number, unit?: OptionDef["unit"], when?: OptionDef["when"]): OptionDef => ({
  key,
  kind: "range",
  range: { min, max, step },
  unit,
  when,
  group,
  default: () => d,
  follows: false,
})

/** The gauge styles an option applies to. */
const drawnAs =
  (...styles: string[]) =>
  (o: (key: string) => OptionValue | undefined) =>
    styles.includes(String(o("gauge")))
type Read = (key: string) => OptionValue | undefined
const drawn = (o: Read) => o("gauge") !== "none"
/** Details only the detailed presentation shows. */
const detailed = (o: Read) => o("presentation") === "detailed"
/** A ring holding the widget's icon: the icon is then inside the ring, not beside it. */
const iconInside = (o: Read) => o("gauge") === "ring" && o("centre") === "icon"
/** What a ring holds, and a needle pointing at the share on a ring or semicircle. */
const RING_CENTRE = choice("centre", "gauge", ["none", "percent", "icon"] as const, "none", drawnAs("ring"))
const NEEDLE = bool("needle", "gauge", false, drawnAs("ring", "arc"))

/**
 * A gauge's shape, listed only for the styles it applies to. Every default draws what the bar drew before there was a
 * choice: a 22 px bar 4 px high with round ends, a ring of the bar's ring size and line.
 */
const GAUGE_LOOK: readonly OptionDef[] = [
  range("gaugeLength", "gauge", 8, 64, 1, 22, "px", drawnAs("bar", "segments", "stack")),
  range("gaugeSize", "gauge", 50, 100, 5, 100, "%", drawnAs("ring", "arc", "vertical", "stack", "concentric")),
  range("thickness", "gauge", 50, 200, 5, 100, "%", drawn),
  range("segments", "gauge", 3, 24, 1, 10, "count", drawnAs("segments", "dots")),
  range("segmentGap", "gauge", 0, 4, 1, 1, "px", drawnAs("segments", "dots")),
  range("rows", "gauge", 1, 3, 1, 2, "count", drawnAs("dots")),
  range("rowGap", "gauge", 0, 4, 1, 1, "px", drawnAs("stack", "concentric", "dots")),
  range("rounding", "gauge", 0, 100, 25, 100, "%", drawn),
  choice("colour", "gauge", COLOURS, "text", drawn),
  choice("motion", "gauge", ["auto", "off"] as const, "auto", drawn),
]

/** A placed divider's line: its strength, weight, height and the room on each side of it (beside the bar's gap). */
const DIVIDER_OPTIONS: readonly OptionDef[] = [
  range("lineOpacity", "show", 10, 100, 5, 100, "%"),
  range("lineWeight", "show", 1, 4, 1, 1, "px"),
  range("lineHeight", "show", 4, 24, 1, 12, "px"),
  range("lineMargin", "layout", 0, 16, 1, 0, "px"),
]
/** A placed spacer: whether a fixed one keeps its width or gives it up before widgets give way, when room runs out. */
const SPACER_OPTIONS: readonly OptionDef[] = [choice("whenTight", "layout", ["keep", "shrink"] as const, "keep")]

/** The token breakdown: shown without the total, or beside it when detailed. */
const breakdown = (o: Read) => o("total") !== true || detailed(o)

/** The options of each built-in widget, beyond the layout ones. Order is the order in settings. */
export const WIDGET_OPTIONS: Readonly<Record<string, readonly OptionDef[]>> = {
  server: [bool("dot", "show", true), bool("name", "show", true), bool("kind", "show", false), bool("mcp", "show", true, detailed)],
  branch: [
    bool("icon", "show", true),
    bool("name", "show", true),
    bool("status", "show", true),
    // The counts of changed files and lines are details of the working-tree status.
    bool("files", "show", true, o => o("status") === true && detailed(o)),
    bool("lines", "show", true, o => o("status") === true && detailed(o)),
    // Commits ahead of and behind the upstream: one extra local Git read, paced with the working tree. Off by default.
    bool("sync", "show", false),
    bool("separators", "show", false),
  ],
  sessions: [bool("agent", "show", true), bool("state", "show", true), bool("elapsed", "show", false), bool("subagents", "show", true), bool("running", "show", true, detailed)],
  model: [choice("provider", "show", ["none", "name", "logo", "both"] as const, "name"), bool("name", "show", true), bool("variant", "show", true), choice("source", "show", ["auto", "selected", "observed"] as const, "auto")],
  context: [
    // Beside the gauge; a ring can hold it instead.
    bool("icon", "show", false, o => !iconInside(o)),
    // One figure: the styles that draw one share.
    choice("gauge", "gauge", SINGLE_STYLES, "ring"),
    RING_CENTRE,
    NEEDLE,
    ...GAUGE_LOOK,
    // Without a gauge the percentage is the figure, so it is always shown.
    bool("percent", "show", true, drawn),
    bool("used", "show", true, detailed),
    bool("limit", "show", true, detailed),
    // OpenCode's own context ring in the session header, which says the same, gives way while this widget is in the bar.
    bool("hideHost", "show", true),
    // The alert colour is from 95 %, so the warning starts below it.
    range("warnAt", "judge", 50, 94, 1, 80),
    range("alertAt", "judge", 60, 100, 1, 95),
  ],
  tokens: [
    bool("total", "show", true),
    // The breakdown shows instead of the total, or beside it in the detailed presentation.
    bool("input", "show", true, breakdown),
    bool("output", "show", true, breakdown),
    bool("reasoning", "show", false, breakdown),
    bool("cacheRead", "show", false, breakdown),
    bool("cacheWrite", "show", false, breakdown),
    bool("cost", "show", true, detailed),
    choice("scope", "show", ["tree", "session"] as const, "tree"),
  ],
  allowance: [
    choice("mark", "show", () => PROVIDER_STYLES, "icon"),
    // Where the provider's icon sits: before the gauge or after everything; a ring can hold it instead.
    choice("iconAt", "show", ["start", "end"] as const, "start", o => o("mark") !== "name" && !iconInside(o)),
    choice("windows", "show", ["auto", "headline", "two", "all"] as const, "auto"),
    choice("gauge", "gauge", GAUGE_STYLES, "ring"),
    RING_CENTRE,
    NEEDLE,
    ...GAUGE_LOOK,
    // Without a gauge the percentage is the figure, so it is always shown.
    bool("percent", "show", true, drawn),
    // Window names ("5h", "wk") before each share, where the detailed presentation lists several windows' figures.
    bool("labels", "show", true, o => o("windows") !== "headline" && detailed(o) && (o("percent") === true || o("gauge") === "none")),
    // The countdown is one of the details the compact presentation drops.
    bool("reset", "show", true, o => o("presentation") !== "compact"),
    bool("balance", "show", true),
    choice("display", "judge", ["used", "left"] as const, "used"),
    range("warnAt", "judge", 50, 99, 1, 80),
    // The alert colour from this share; at 100 % only an exhausted window takes it, as before.
    range("alertAt", "judge", 50, 100, 1, 100),
  ],
  directory: [bool("icon", "show", true), choice("path", "show", ["leaf", "parent"] as const, "leaf")],
  title: [bool("icon", "show", true), choice("length", "show", [20, 32, 48] as const, 32)],
  duration: [bool("icon", "show", true), choice("mode", "show", ["auto", "turn", "session"] as const, "auto")],
  clock: [bool("icon", "show", true), choice("hours", "show", ["locale", "24", "12"] as const, "locale"), bool("date", "show", false)],
  cost: [bool("icon", "show", true)],
  mcp: [bool("icon", "show", true), bool("issuesOnly", "show", false)],
  requests: [bool("icon", "show", true)],
}

/**
 * The option set an id uses: `allowance:<provider>` uses the allowance set, `divider:<n>` and `spacer:<n>` theirs;
 * unknown ids (contributions) only the options every widget has.
 */
export const familyOf = (id: string) => (id.startsWith("allowance:") ? "allowance" : id.startsWith("divider:") ? "divider" : id.startsWith("spacer:") ? "spacer" : id)
/** Each family's definitions, in order and by key, built once: definitions never change while the plugin runs. */
type Family = { readonly list: readonly OptionDef[]; readonly byKey: ReadonlyMap<string, OptionDef> }
const built = new Map<string, Family>()
function familyFor(id: string): Family {
  const family = familyOf(id)
  // A widget without options of its own (a contribution) shares one entry, so ids never grow the cache.
  const name = family === "divider" || family === "spacer" || WIDGET_OPTIONS[family] ? family : ""
  let out = built.get(name)
  if (!out) {
    const list =
      name === "divider" ? DIVIDER_OPTIONS
      : name === "spacer" ? SPACER_OPTIONS
      : [PRESENTATION_OPTION, LABEL_CASE_OPTION, FONT_OPTION, SCALE_OPTION, ...(WIDGET_OPTIONS[name] ?? []), ...LAYOUT_OPTIONS]
    out = { list, byKey: new Map(list.map(d => [d.key, d])) }
    built.set(name, out)
  }
  return out
}
export const definitionsFor = (id: string): readonly OptionDef[] => familyFor(id).list

/**
 * The options every widget can take from the defaults for every widget, and that can be enforced: those widgets share,
 * with the same default everywhere. Each is listed with the definition the defaults use; a widget whose own option
 * does not accept the value (the context window and a stacked gauge, say) keeps its own default.
 */
export const GLOBAL_KEYS = ["font", "scale", "padding", "presentation", "labelCase", "gauge", "centre", "needle", "thickness", "rounding", "colour", "motion", "yield"] as const
export type GlobalKey = (typeof GLOBAL_KEYS)[number]
export const isGlobalKey = (key: string): key is GlobalKey => (GLOBAL_KEYS as readonly string[]).includes(key)
/** The definitions the defaults for every widget list, in order: the allowances' for the gauge (every style). */
let globals: readonly OptionDef[] | undefined
let globalByKey: ReadonlyMap<string, OptionDef> | undefined
export function globalDefinitions(): readonly OptionDef[] {
  const pool = [PRESENTATION_OPTION, LABEL_CASE_OPTION, FONT_OPTION, SCALE_OPTION, ...(WIDGET_OPTIONS.allowance ?? []), ...LAYOUT_OPTIONS]
  return (globals ??= GLOBAL_KEYS.map(key => pool.find(d => d.key === key)!).filter(Boolean))
}
const globalDefinition = (key: string) => (globalByKey ??= new Map(globalDefinitions().map(d => [d.key, d]))).get(key)
/** The value the defaults for every widget give an option, when they give one. */
export function globalOf(prefs: Prefs, key: string): OptionValue | undefined {
  const def = globalDefinition(key)
  const value = prefs.widgetDefaults?.[key]
  return def && value !== undefined && valid(def, value) ? value : undefined
}
/** The value every widget is given for a shared option, unless it has its own: the default set in Overrides, else the option's own. */
export function globalValue(prefs: Prefs, key: string): OptionValue | undefined {
  return globalOf(prefs, key) ?? globalDefinition(key)?.default(prefs)
}
/** Whether a font option's value is one the bar can use: the app's type, its code font, or cleaned font names. */
export const isFontValue = (value: unknown): value is string =>
  value === "host" || value === "mono" || (typeof value === "string" && value.length > 0 && value.length <= MAX_FONT && cleanFont(value) === value)
/** Whether an option is enforced for every widget (and has a default to enforce). */
export const isEnforced = (prefs: Prefs, key: string) => isGlobalKey(key) && (prefs.widgetEnforced ?? []).includes(key)
const definition = (id: string, key: string) => familyFor(id).byKey.get(key)

const valid = (def: OptionDef, value: unknown): value is OptionValue => {
  if (def.kind === "bool") return typeof value === "boolean"
  if (def.kind === "font") return isFontValue(value)
  if (def.kind === "range") {
    const r = def.range!
    return typeof value === "number" && Number.isInteger(value) && value >= r.min && value <= r.max && (value - r.min) % r.step === 0
  }
  return (def.choices ?? []).includes(value as OptionValue)
}

/** The value every widget is given for an option, where it applies to this one: an enforced or a default one. */
function shared(prefs: Prefs, id: string, def: OptionDef): OptionValue | undefined {
  if (familyOf(id) === "divider" || familyOf(id) === "spacer" || !isGlobalKey(def.key)) return undefined
  const value = globalOf(prefs, def.key) ?? (isEnforced(prefs, def.key) ? globalDefinition(def.key)!.default(prefs) : undefined)
  return value !== undefined && valid(def, value) ? value : undefined
}

/**
 * The value of one option for one widget: the value enforced for every widget, else the widget's own choice, else
 * (for one provider's allowance) the choice for every allowance, else the default for every widget, else the option's
 * own default.
 */
export function optionOf(prefs: Prefs, id: string, key: string): OptionValue | undefined {
  let values = resolved.get(prefs)
  if (!values) resolved.set(prefs, (values = new Map()))
  const at = `${id}\n${key}`
  if (values.has(at)) return values.get(at)
  const value = resolve(prefs, id, key)
  values.set(at, value)
  return value
}

/**
 * Resolved options by the preferences they were resolved from. Preferences are never changed in place (prefs.ts), so a
 * value holds for as long as its Prefs object is current; a change makes a new Prefs, which starts afresh.
 */
const resolved = new WeakMap<Prefs, Map<string, OptionValue | undefined>>()

function resolve(prefs: Prefs, id: string, key: string): OptionValue | undefined {
  const def = definition(id, key)
  if (!def) return undefined
  const every = shared(prefs, id, def)
  if (every !== undefined && isEnforced(prefs, key)) return every
  const all = prefs.widgetOptions ?? {}
  const own = all[id]?.[key]
  if (own !== undefined && valid(def, own)) return own
  if (id !== familyOf(id)) {
    const family = all[familyOf(id)]?.[key]
    if (family !== undefined && valid(def, family)) return family
  }
  return every ?? def.default(prefs)
}

/** Whether an option applies to a widget as its other options stand (settings list only those). */
export function applies(prefs: Prefs, id: string, def: OptionDef): boolean {
  return !def.when || def.when(key => optionOf(prefs, id, key))
}

/**
 * Whether a default for every widget is worth listing: some widget in the bar takes it and, as its options stand, uses
 * it (a label style only matters to a widget that shows labels, a ring's centre only to one drawing a ring). One set
 * or enforced is listed whatever the bar holds, so it can be changed back.
 */
export function everyApplies(prefs: Prefs, def: OptionDef): boolean {
  if (prefs.widgetDefaults?.[def.key] !== undefined || isEnforced(prefs, def.key)) return true
  return shownIds(prefs).some(id => {
    const own = definition(id, def.key)
    return own !== undefined && applies(prefs, id, own)
  })
}

/** Every option of a widget, resolved. */
export function optionsOf(prefs: Prefs, id: string): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {}
  for (const def of definitionsFor(id)) out[def.key] = optionOf(prefs, id, def.key)!
  return out
}

/**
 * Where an option's value comes from: enforced for every widget, the widget's own choice, all allowances' choice, the
 * defaults for every widget, or the option's own default.
 */
export function sourceOf(prefs: Prefs, id: string, key: string): "enforced" | "own" | "family" | "every" | "default" {
  const def = definition(id, key)
  if (!def) return "default"
  const every = shared(prefs, id, def)
  if (every !== undefined && isEnforced(prefs, key)) return "enforced"
  const all = prefs.widgetOptions ?? {}
  if (valid(def, all[id]?.[key])) return "own"
  if (id !== familyOf(id) && valid(def, all[familyOf(id)]?.[key])) return "family"
  return every !== undefined ? "every" : "default"
}

/** The defaults for every widget, repaired: known shared options with a value their definition accepts. */
export function normaliseDefaults(saved: unknown): WidgetOptions {
  const out: Record<string, OptionValue> = {}
  if (!isRecord(saved)) return out
  for (const [key, value] of Object.entries(saved)) {
    const def = globalDefinition(key)
    if (def && valid(def, value)) out[key] = value
  }
  return out
}
/** The enforced options, repaired: known shared options, each once. */
export const normaliseEnforced = (saved: unknown): string[] => (Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === "string" && isGlobalKey(k)))] : [])

/** Whether a widget has any choice of its own. */
export const hasOverrides = (prefs: Prefs, id: string) => Object.keys(prefs.widgetOptions?.[id] ?? {}).length > 0
/** Whether any widget has a choice of its own. */
export const anyOverrides = (prefs: Prefs) => Object.values(prefs.widgetOptions ?? {}).some(o => Object.keys(o).length > 0)

/** Sets one option for one widget, or removes the choice (`undefined`), returning the new record. */
export function setOption(all: Prefs["widgetOptions"], id: string, key: string, value: OptionValue | undefined): Record<string, WidgetOptions> {
  const next: Record<string, WidgetOptions> = { ...(all ?? {}) }
  const own = { ...(next[id] ?? {}) }
  if (value === undefined) delete own[key]
  else own[key] = value
  if (Object.keys(own).length > 0) next[id] = own
  else delete next[id]
  return next
}

/** Removes every choice of one widget (`id`), or of every widget (no id). */
export function resetOptions(all: Prefs["widgetOptions"], id?: string): Record<string, WidgetOptions> {
  if (id === undefined) return {}
  const next: Record<string, WidgetOptions> = { ...(all ?? {}) }
  delete next[id]
  return next
}

const OPTION_ID = /^[a-z0-9][a-z0-9._:-]{0,120}$/i

/**
 * Stored choices, repaired: known ids only (a built-in widget, an allowance or one provider's, or a contribution's
 * id), known options for that widget with a valid value, bounded in size. Anything else is dropped, so a newer or
 * hand-edited store never breaks the bar.
 */
export function normaliseOptions(saved: unknown): Record<string, WidgetOptions> {
  const out: Record<string, WidgetOptions> = {}
  if (!isRecord(saved)) return out
  for (const [id, raw] of Object.entries(saved).slice(0, 128)) {
    if (!OPTION_ID.test(id) || !isRecord(raw)) continue
    const own: Record<string, OptionValue> = {}
    for (const [key, value] of Object.entries(raw)) {
      const def = definition(id, key)
      if (def && valid(def, value)) own[key] = value
    }
    if (Object.keys(own).length > 0) out[id] = own
  }
  return out
}
