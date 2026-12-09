/**
 * The bar's preferences: which widgets are in the bar, on which side (start, centre or end), in what order, how the
 * whole bar looks, and how allowances are listed and refreshed. What one widget shows and how it judges its figures
 * are that widget's own options (widget-options.ts). Stored by the host as the plugin's global window store;
 * `normalise` repairs anything saved by an older or newer version, including widgets contributed by other plugins
 * (kept by id so their place survives a restart in which the contributor loads late), and `stored` writes it back.
 *
 * Revision 2 (1.1.0) moved the widget-specific settings (the context window's icon, percentage, warning level and
 * OpenCode's own ring; the branch's working-tree status; the allowances' provider mark, used-or-left and warning level;
 * compact mode) into the widgets' own options, and made size, spacing and ring weight percentages. A store without the
 * revision is migrated once, to exactly the look it had; `stored` still writes the earlier fields, from the current
 * choices, so an earlier version reading the store keeps the nearest look.
 *
 * Revision 4 (1.1.0) moved the last widget-specific settings out of the bar-wide ones: the density, the gauge style, the
 * ring's centre and the ring's weight are each widget's presentation, gauge, centre and thickness. A store from before
 * gives each widget the choice that drew it (only where it differs from the widget's default), so the bar looks the
 * same; `stored` still writes the bar-wide fields, from the allowances' choices, for earlier versions.
 *
 * Revision 5 (1.1.0) replaced Spacing with Density, which sets the room inside widgets and the bar's height, and made
 * the gap between widgets the layout's own (`gap`, px), so spacers and dividers are the only other room between them;
 * a store from before keeps both exactly. The label style became an option of every widget, with the defaults for
 * every widget (`widgetDefaults`) holding the bar's earlier choice; options can be enforced for every widget
 * (`widgetEnforced`).
 *
 * Revision 6 (1.1.0) made the bar's font, size and padding options like the others: Overrides holds their defaults for
 * every widget (with a lock each), and a widget can have its own. Density is gone: a store from before gets its density
 * as the default padding (which also sets the bar's height, as density did), its size as the default size and its type
 * as the default font, so the bar looks exactly as it did. Developer mode (`developer`) shows technical detail in the
 * settings and changes nothing else.
 */

import { cleanFont, MAX_FONT } from "./font-name"
import { GAUGE_STYLES, singleOf, type GaugeStyle } from "./gauge"
import { normaliseDetailDefaults, normaliseDetailEnforced, normaliseDetailOptions } from "./detail-options"
import { definitionsFor, globalValue, normaliseDefaults, normaliseEnforced, normaliseOptions, optionOf, setOption, type WidgetOptions } from "./widget-options"

/** A custom font list (font-name.ts): names only, comma-separated, bounded; exported here for the modules that use it. */
export { cleanFont, MAX_FONT }

export const WIDGETS = ["server", "branch", "sessions", "model", "context", "tokens", "allowance", "cost", "directory", "title", "duration", "clock", "mcp", "requests"] as const
export type WidgetId = (typeof WIDGETS)[number]
export type Side = "start" | "centre" | "end"
export const SIDES = ["start", "centre", "end"] as const satisfies readonly Side[]
export type Density = "compact" | "detailed"

/**
 * An item's place in the bar: a widget, or (revision 3) a divider or spacer the user placed among them. `on: false` is
 * a widget not in the bar (offered in the Add menus); it keeps its place. Dividers and spacers are always on: removing
 * one deletes it.
 */
export interface WidgetPref {
  readonly id: string
  readonly on: boolean
  readonly side: Side
  /** A fixed spacer's width, in pixels at 100 % size. */
  readonly width?: number
  /** A flexible spacer: it takes the room its side has left over. */
  readonly flex?: boolean
}

export type ItemKind = "widget" | "divider" | "spacer"
/** Ids of placed dividers and spacers: the prefix and a short number, unique in the layout. */
const ITEM_ID = /^(divider|spacer):[0-9]{1,6}$/
export const kindOf = (id: string): ItemKind => (id.startsWith("divider:") ? "divider" : id.startsWith("spacer:") ? "spacer" : "widget")
export const isLayoutItem = (id: string) => kindOf(id) !== "widget"
export const SPACER_RANGE = { min: 2, max: 64, step: 1 } as const
export const SPACER_WIDTH = 12

export const GIT_REFRESH = ["activity", "1m", "5m"] as const
export const ACP_REFRESH = ["off", "30s", "1m", "5m"] as const
/** OpenCode's own usage route: every five minutes while a window is open (one window for all), or only when its detail opens. */
export const USAGE_REFRESH = ["auto", "open"] as const
/** The gauge styles (see core/gauge.ts): each widget with a gauge has its own; before revision 4 the bar had one. */
export const GAUGES = GAUGE_STYLES
export type Gauge = GaugeStyle
/**
 * The bar's type. `host` matches the surrounding app (its sans-serif type), `mono` is the app's code font, and `custom`
 * is a font the user names (installed on the computer), with the app's own type after it for anything it lacks.
 */
export const TYPEFACES = ["host", "mono", "custom"] as const
/** Before 1.1.0 size, spacing and ring weight were a few fixed steps; they are now percentages (see `barMetrics`). */
export const SIZES = ["small", "medium", "large"] as const
export const SPACINGS = ["tight", "normal", "loose"] as const
export const RING_WEIGHTS = ["thin", "normal", "bold"] as const
export interface Range {
  readonly min: number
  readonly max: number
  readonly step: number
}
/** The sliders' ranges, in percent: 100 % is the medium size, the normal padding and the normal ring weight. */
export const SIZE_RANGE: Range = { min: 80, max: 130, step: 1 }
/** Padding: the room inside widgets (and the bar's height below 100 %), where Density and Spacing were. */
export const PADDING_RANGE: Range = { min: 0, max: 200, step: 5 }
/** The gap between items in the bar, px: what Spacing's 0, 50, 100 and 200 % drew are 1, 2, 4 and 10 px. */
export const GAP_RANGE: Range = { min: 0, max: 12, step: 0.5 }
export const GAP = 4
export const RING_WEIGHT_RANGE: Range = { min: 50, max: 200, step: 5 }
/** Where the earlier fixed steps sit on the sliders. */
const SIZE_STEP: Record<(typeof SIZES)[number], number> = { small: 90, medium: 100, large: 110 }
const SPACING_STEP: Record<(typeof SPACINGS)[number], number> = { tight: 0, normal: 100, loose: 200 }
/** Compact mode's spacing (it also hid each allowance's extra gauges and countdowns; that is now the allowance's own option). */
const COMPACT_SPACING = 50
const RING_WEIGHT_STEP: Record<(typeof RING_WEIGHTS)[number], number> = { thin: 65, normal: 100, bold: 150 }
export const LABEL_CASES = ["sentence", "upper"] as const
export const RING_CENTERS = ["none", "percent", "icon"] as const
export const PROVIDER_STYLES = ["name", "icon", "both"] as const
export type ProviderStyle = (typeof PROVIDER_STYLES)[number]
/** Host icons a provider can be given; any other value is ignored. An unset provider shows its own logo, else its initial. */
export const PROVIDER_ICONS = ["providers", "models", "brain", "cube", "key", "globe", "cloud-upload", "server", "monitor", "code", "flask", "puzzle", "speed-test", "waveform", "shield", "graduation-cap", "glasses", "fork", "terminal", "status"] as const
/** A stored choice: a host icon, "initial", or `logo:<id>` (a bundled provider logo; an unknown id shows the initial). */
export type ProviderIcon = (typeof PROVIDER_ICONS)[number] | "initial" | `logo:${string}`
const LOGO_CHOICE = /^logo:[a-z0-9-]{1,40}$/
export const MAX_PROVIDER_NAME = 24
export type Typeface = (typeof TYPEFACES)[number]
export type LabelCase = (typeof LABEL_CASES)[number]
export type RingCenter = (typeof RING_CENTERS)[number]
export type GitRefresh = (typeof GIT_REFRESH)[number]
export type AcpRefresh = (typeof ACP_REFRESH)[number]
export type UsageRefresh = (typeof USAGE_REFRESH)[number]

/** The store's revision this version writes; see the module comment. */
/**
 * 2 (1.1.0): widget options and percentage scales. 3 (1.1.0): dividers and spacers are placed items, stored under
 * `layout`; `widgets` still holds the widgets alone for earlier versions. 4 (1.1.0): the density, gauge, ring centre
 * and ring weight are widget options; the bar's type can be a custom font. 5 (1.1.0): Density and the gap replace
 * Spacing; the label style and the defaults for every widget.
 */
export const REVISION = 6

export interface Prefs {
  readonly visible: boolean
  readonly widgets: readonly WidgetPref[]
  /** Minutes after which an observed allowance is shown as stale. */
  readonly staleMinutes: number
  /** Allowances of the routed session's provider only, or of every provider with telemetry. */
  readonly allowanceScope: "active" | "all"
  /** Providers the user switched off, whatever the scope. */
  readonly providerHidden: readonly string[]
  /** Leave out allowances with nothing reported, instead of showing them as unknown. */
  readonly hideUnavailable: boolean
  /** When the working tree is read again: after session activity only, or also on a bounded timer. */
  readonly gitRefresh: GitRefresh
  /** How often the Antigravity plugin's local state is read while one of its models is routed. */
  readonly acpRefresh: AcpRefresh
  /** When OpenCode's own usage route is read: automatically (every 5 minutes, one window for all) or on opening its detail. */
  readonly usageRefresh: UsageRefresh
  /** Developer mode: the settings show technical detail (sources, scheduling, resources). It changes nothing else. */
  readonly developer: boolean
  /** The gap between items in the bar, px. Spacers and dividers add their own room. */
  readonly gap: number
  /** The options every widget takes unless it has its own choice (widget-options.ts). */
  readonly widgetDefaults: WidgetOptions
  /** Options every widget they apply to takes from the defaults, whatever its own choice. */
  readonly widgetEnforced: readonly string[]
  /** Names the user gave providers, by provider id. */
  readonly providerNames: Readonly<Record<string, string>>
  /** Icons the user gave providers, by provider id. */
  readonly providerIcons: Readonly<Record<string, ProviderIcon>>
  /** Each widget's own options where the user chose them, by widget id (see widget-options.ts); empty for most installs. */
  readonly widgetOptions: Readonly<Record<string, WidgetOptions>>
  /** Each detail view's own options where the user chose them, by widget id (see detail-options.ts). */
  readonly detailOptions: Readonly<Record<string, WidgetOptions>>
  /** The options every detail view takes unless it has its own choice. */
  readonly detailDefaults: WidgetOptions
  /** Options every detail view takes from those defaults, whatever its own choice. */
  readonly detailEnforced: readonly string[]
}

/** The widgets' default places, without dividers: what versions before revision 3 stored. */
const BASE_WIDGETS: readonly WidgetPref[] = [
  { id: "server", on: true, side: "start" },
  { id: "branch", on: true, side: "start" },
  // Model and tokens are not in the bar by default, but have their place: added, the model follows the branch and
  // tokens sit beside the context window.
  { id: "model", on: false, side: "start" },
  { id: "allowance", on: true, side: "end" },
  { id: "tokens", on: false, side: "end" },
  { id: "context", on: true, side: "end" },
  // Extra OpenCode information, not in the bar until the user adds it.
  { id: "sessions", on: false, side: "start" },
  { id: "directory", on: false, side: "start" },
  { id: "title", on: false, side: "start" },
  { id: "mcp", on: false, side: "start" },
  { id: "requests", on: false, side: "start" },
  { id: "duration", on: false, side: "end" },
  { id: "cost", on: false, side: "end" },
  { id: "clock", on: false, side: "end" },
]

/**
 * The divider earlier versions drew on their own, before the session's figures (tokens and the context window) when
 * something precedes them on their side (none between tokens and the context window), as placed dividers; or, with
 * the Dividers setting on, one before every widget after the first on each side. A layout that already has dividers
 * (a 1.1.0 candidate placed them) gains none. Each divider hides itself in the bar when it has no shown widget on one
 * of its sides, as the drawn ones did.
 */
export function withDividers(widgets: readonly WidgetPref[], everywhere: boolean): WidgetPref[] {
  if (widgets.some(w => kindOf(w.id) === "divider")) return [...widgets]
  const out: WidgetPref[] = []
  const previous: Partial<Record<Side, string>> = {}
  let n = 0
  for (const w of widgets) {
    if (w.on && kindOf(w.id) === "widget") {
      const before = previous[w.side]
      const session = w.id === "tokens" || (w.id === "context" && before !== "tokens")
      if (before !== undefined && (everywhere || session)) out.push({ id: `divider:${++n}`, on: true, side: w.side })
      previous[w.side] = w.id
    }
    out.push(w)
  }
  return out
}

/** The default layout: the widgets' places and the divider before the context window. */
export const DEFAULT_WIDGETS: readonly WidgetPref[] = withDividers(BASE_WIDGETS, false)

export const DEFAULT_PREFS: Prefs = {
  visible: true,
  widgets: DEFAULT_WIDGETS,
  staleMinutes: 30,
  allowanceScope: "all",
  providerHidden: [],
  hideUnavailable: true,
  gitRefresh: "activity",
  acpRefresh: "30s",
  usageRefresh: "auto",
  developer: false,
  gap: GAP,
  widgetDefaults: {},
  widgetEnforced: [],
  providerNames: {},
  providerIcons: {},
  widgetOptions: {},
  detailOptions: {},
  detailDefaults: {},
  detailEnforced: [],
}

/** The levels the warning choices offered before 1.1.0; an earlier version reading the store accepts only these. */
export const WARN_CHOICES = [50, 70, 80, 90, 95] as const
export const CONTEXT_WARN_CHOICES = [60, 70, 80, 90] as const
export const STALE_CHOICES = [5, 15, 30, 60, 180, 720] as const

export const ACP_SECONDS: Record<AcpRefresh, number> = { off: 0, "30s": 30, "1m": 60, "5m": 300 }
export const GIT_SECONDS: Record<GitRefresh, number> = { activity: 0, "1m": 60, "5m": 300 }

const isBuiltin = (id: string): id is WidgetId => (WIDGETS as readonly string[]).includes(id)

/** The list without one item (a contribution that is gone). */
export const removeWidget = (widgets: readonly WidgetPref[], id: string): WidgetPref[] => widgets.filter(w => w.id !== id)

/** Ids other plugins may contribute: lower case, namespaced with a dot, colon, dash or underscore. */
export const CONTRIBUTED_ID = /^[a-z0-9][a-z0-9._:-]{0,47}$/
/** A built-in widget, a placed divider or spacer, or a contributed widget (which may not use the items' prefixes). */
const isKnownId = (id: string) => isBuiltin(id) || ITEM_ID.test(id) || (CONTRIBUTED_ID.test(id) && !isLayoutItem(id))

/**
 * The built-in layout 0.1.x shipped as its default, as `id:side:on` in order. A saved layout that is still exactly this
 * was never arranged by the user (it is what Restore defaults or the first run stored), so it moves to the current
 * default; any change the user made keeps their layout as it is.
 */
const PREVIOUS_DEFAULT_LAYOUT = [
  "server:start:1", "branch:start:1", "sessions:start:1", "model:end:1", "context:end:1", "tokens:end:1", "allowance:end:1",
  "directory:start:0", "title:start:0", "mcp:start:0", "requests:start:0", "duration:end:0", "cost:end:0", "clock:end:0",
].join(",")
const layoutOf = (widgets: readonly WidgetPref[]) => widgets.filter(w => isBuiltin(w.id)).map(w => `${w.id}:${w.side}:${w.on ? 1 : 0}`).join(",")

/** A saved place: `side` as written, or (revision 2) the end side with `centre: true`, which earlier versions read as the end. */
type SavedWidget = { id?: unknown; on?: unknown; side?: unknown; centre?: unknown; width?: unknown; flex?: unknown }

/**
 * A layout as a store from before revision 3 holds it (widgets only, unless a 1.1.0 candidate placed dividers), in the
 * saved order, each once, with any built-in widget added since appended with its default place. One still exactly
 * 0.1.x's default moves to the current default.
 */
export function normaliseWidgets(saved: readonly SavedWidget[] | readonly WidgetPref[] | undefined): WidgetPref[] {
  const out = normaliseItems(saved as readonly SavedWidget[] | undefined)
  if (layoutOf(out) !== PREVIOUS_DEFAULT_LAYOUT) return out
  return [...BASE_WIDGETS.map(w => ({ ...w })), ...out.filter(w => !isBuiltin(w.id))]
}

const sideOf = (item: SavedWidget): Side => (item.centre === true || item.side === "centre" ? "centre" : item.side === "start" ? "start" : "end")

/** Items in the saved order, each once; dividers and spacers always on; any built-in widget missing appended. */
export function normaliseItems(saved: readonly SavedWidget[] | undefined): WidgetPref[] {
  const seen = new Set<string>()
  const out: WidgetPref[] = []
  for (const item of (saved ?? []).slice(0, 200)) {
    if (!item || typeof item.id !== "string" || !isKnownId(item.id) || seen.has(item.id)) continue
    seen.add(item.id)
    const kind = kindOf(item.id)
    if (kind === "widget") out.push({ id: item.id, on: item.on !== false, side: sideOf(item) })
    else if (kind === "divider") out.push({ id: item.id, on: true, side: sideOf(item) })
    else if (item.flex === true) out.push({ id: item.id, on: true, side: sideOf(item), flex: true })
    else out.push({ id: item.id, on: true, side: sideOf(item), width: inRange(item.width, SPACER_RANGE, SPACER_WIDTH) })
  }
  for (const item of BASE_WIDGETS) if (!seen.has(item.id)) out.push({ ...item })
  return out
}

/** Fields of earlier versions that are migrated: `labels` (0.1.0-rc.1), `globalUsage` (0.1.x), and those revision 2 moved. */
type Legacy = {
  labels?: boolean
  globalUsage?: boolean
  revision?: number
  warnAt?: unknown
  contextWarnAt?: unknown
  allowanceDisplay?: unknown
  hideHostContext?: unknown
  contextIcon?: unknown
  contextPercent?: unknown
  gitStatus?: unknown
  providerStyle?: unknown
  compact?: unknown
  size?: unknown
  spacing?: unknown
  ringWeight?: unknown
  /** Before revision 4: bar-wide settings that are now widget options. */
  density?: unknown
  gauge?: unknown
  ringCenter?: unknown
  /** Revision 4: the typeface chosen, where `typeface` holds the nearest one earlier versions know. */
  face?: unknown
  /** Before revision 5: the bar's label style, now the defaults' for every widget. */
  labelCase?: unknown
  /** Revision 5: density and gap under their own keys (`density` is an earlier version's presentation). */
  densityPct?: unknown
  gapPx?: unknown
  /** Before revision 6: the bar's font, size and density, now the defaults' font, size and padding. */
  typeface?: unknown
  font?: unknown
  widgets?: readonly SavedWidget[]
  /** Before revision 3: a divider between every two widgets, instead of placed ones. */
  separators?: unknown
  /** Revision 3: every item in order, dividers and spacers included. */
  layout?: readonly SavedWidget[]
}
type Saved = Omit<Partial<Prefs>, "widgets"> & Legacy

/**
 * The settings revision 2 moved into widget options: the earlier field, the widget and option it became, and the value
 * the option has by default. A store from before migrates a value only where it differs from that default, so the
 * widget keeps its look and most installs gain no options at all.
 */
const MOVED: readonly { field: keyof Legacy; widget: string; key: string; valid(v: unknown): boolean; fallback: unknown }[] = [
  { field: "contextIcon", widget: "context", key: "icon", valid: v => typeof v === "boolean", fallback: false },
  { field: "contextPercent", widget: "context", key: "percent", valid: v => typeof v === "boolean", fallback: true },
  { field: "contextWarnAt", widget: "context", key: "warnAt", valid: v => (CONTEXT_WARN_CHOICES as readonly unknown[]).includes(v), fallback: 80 },
  { field: "hideHostContext", widget: "context", key: "hideHost", valid: v => typeof v === "boolean", fallback: true },
  { field: "gitStatus", widget: "branch", key: "status", valid: v => typeof v === "boolean", fallback: true },
  { field: "providerStyle", widget: "allowance", key: "mark", valid: v => (PROVIDER_STYLES as readonly unknown[]).includes(v), fallback: "icon" },
  { field: "allowanceDisplay", widget: "allowance", key: "display", valid: v => v === "used" || v === "left", fallback: "used" },
  { field: "warnAt", widget: "allowance", key: "warnAt", valid: v => (WARN_CHOICES as readonly unknown[]).includes(v), fallback: 80 },
]

/** A widget's options with the earlier global settings folded in, where the widget has no choice of its own already. */
function migrateOptions(s: Saved, options: Record<string, WidgetOptions>): Record<string, WidgetOptions> {
  const out: Record<string, Record<string, unknown>> = Object.fromEntries(Object.entries(options).map(([id, o]) => [id, { ...o }]))
  const put = (widget: string, key: string, value: unknown) => {
    const own = (out[widget] ??= {})
    if (own[key] === undefined) own[key] = value
  }
  for (const m of MOVED) {
    const value = s[m.field]
    if (m.valid(value) && value !== m.fallback) put(m.widget, m.key, value)
  }
  // Compact mode showed one gauge per provider and no countdowns: the allowance's compact presentation.
  if (s.compact === true) put("allowance", "presentation", "compact")
  return normaliseOptions(out)
}

/** The bar-wide settings revision 4 moved into widget options, as a store from before held them. */
interface BarWide {
  readonly density: Density
  readonly gauge: Gauge
  readonly ringCenter: RingCenter
  readonly ringWeight: number
}

/**
 * Revision 4: each widget gets the presentation, gauge, centre and thickness the bar-wide settings gave it, where that
 * differs from what it would have now, so the bar looks the same. `raw` is the store's own options, which may hold the
 * values revision 4 dropped ("inherit" presentations, the mark "inside" a ring).
 */
function migrateBarWide(g: BarWide, options: Record<string, WidgetOptions>, raw: unknown, widgets: readonly WidgetPref[]): Record<string, WidgetOptions> {
  let out = options
  const view = (): Prefs => ({ ...DEFAULT_PREFS, widgetOptions: out })
  const own = (id: string, key: string) => out[id]?.[key]
  /** Gives the widget the value unless it has a choice of its own or would show the value anyway. */
  const put = (id: string, key: string, value: string | number) => {
    if (own(id, key) === undefined && optionOf(view(), id, key) !== value) out = setOption(out, id, key, value)
  }
  const rawOf = isRecord(raw) ? (raw as Record<string, unknown>) : {}
  const detailed = g.density === "detailed"
  // A widget that followed the density: an "inherit" stored (one provider's, say), or no choice at all.
  for (const [id, o] of Object.entries(rawOf)) {
    if (isRecord(o) && o.presentation === "inherit" && definitionsFor(id).length > 0) out = setOption(out, id, "presentation", detailed ? "detailed" : "standard")
  }
  if (detailed) for (const w of widgets) if (kindOf(w.id) === "widget") put(w.id, "presentation", "detailed")
  // The gauge: the allowances drew the bar's style, the context window its single counterpart.
  put("allowance", "gauge", g.gauge)
  put("context", "gauge", singleOf(g.gauge))
  // The centre and weight applied to every ring (and the weight to every semicircle and set of rings), so each widget
  // drawn that way, and each provider with a style of its own, keeps them.
  const providers = Object.keys(out).filter(id => id.startsWith("allowance:") && own(id, "gauge") !== undefined)
  for (const id of ["allowance", "context", ...providers]) {
    const style = String(optionOf(view(), id, "gauge"))
    if (g.ringCenter !== "none" && style === "ring") {
      // The context window's ring never held its icon; it does now when the icon is in the cell.
      if (id !== "context" || g.ringCenter === "percent" || optionOf(view(), "context", "icon") === true) put(id, "centre", g.ringCenter)
    }
    // A provider drawn another way had the normal thickness, whatever its allowances' rings now have.
    if (g.ringWeight !== 100) put(id, "thickness", style === "ring" || style === "arc" || style === "concentric" ? g.ringWeight : 100)
  }
  // A 1.1.0 candidate's mark "inside" the ring is the ring's icon centre.
  for (const [id, o] of Object.entries(rawOf)) {
    if (isRecord(o) && o.iconAt === "inside" && (id === "allowance" || id.startsWith("allowance:"))) out = setOption(out, id, "centre", "icon")
  }
  return normaliseOptions(out)
}

const GENERIC_FONTS = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace", "ui-rounded", "math", "emoji"])
/** The CSS font list for a custom font: each name quoted (generic families as they are), then the app's own type. */
export function fontStack(font: string): string | undefined {
  const names = cleanFont(font)
    .split(",")
    .map(n => n.trim())
    .filter(Boolean)
  if (names.length === 0) return undefined
  return [...names.map(n => (GENERIC_FONTS.has(n.toLowerCase()) ? n.toLowerCase() : `"${n}"`)), "var(--v2-font-family-sans, system-ui, sans-serif)"].join(", ")
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const validID = (id: string) => id.length > 0 && id.length <= 80
/** Custom provider names: trimmed, control characters flattened, bounded in length and count; empty ones dropped. */
function cleanNames(value: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!isRecord(value)) return out
  for (const [id, raw] of Object.entries(value).slice(0, 64)) {
    if (!validID(id) || typeof raw !== "string") continue
    const name = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_PROVIDER_NAME)
    if (name) out[id] = name
  }
  return out
}
function cleanIcons(value: unknown): Record<string, ProviderIcon> {
  const out: Record<string, ProviderIcon> = {}
  if (!isRecord(value)) return out
  for (const [id, raw] of Object.entries(value).slice(0, 64)) if (validID(id) && (raw === "initial" || (typeof raw === "string" && LOGO_CHOICE.test(raw)) || (PROVIDER_ICONS as readonly unknown[]).includes(raw))) out[id] = raw as ProviderIcon
  return out
}

/** A percentage within a slider's range, on its steps; anything else is the fallback. */
export function inRange(value: unknown, range: Range, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback
  const stepped = range.min + Math.round((value - range.min) / range.step) * range.step
  return Math.min(range.max, Math.max(range.min, stepped))
}

/** Revision 2 stores the percentages under their own keys; an earlier store has only the steps. */
type StoredScales = { sizePct?: unknown; spacingPct?: unknown; ringWeightPct?: unknown }

/**
 * Normalised preferences by what they were made from, and each result by itself, so reading the same value again costs
 * a lookup and every reader shares one object, which the option caches key on (core/option-space.ts). Only for values
 * never changed in place: the plugin's own (every change makes a new object). The host's store changes its value in
 * place, so that value is read with `readStored`, never through this cache.
 */
const normalised = new WeakMap<object, Prefs>()

export function normalise(saved: (Saved & StoredScales) | Prefs | undefined): Prefs {
  if (saved && typeof saved === "object") {
    const hit = normalised.get(saved)
    if (hit) return hit
  }
  const out = repair(saved)
  if (saved && typeof saved === "object") normalised.set(saved, out)
  normalised.set(out, out)
  return out
}

/**
 * The preferences in a value the host's store holds. The host applies each write in place (Solid's `reconcile` on the
 * same object), so the value is never a new object, and `normalise`, which caches by object, would go on returning the
 * first reading: this reads it afresh every time. Call it in a memo, which reruns only when the stored value changes
 * (gui/prefs-store.ts). The result is cached by itself, so `normalise` of it is a lookup.
 */
export function readStored(saved: (Saved & StoredScales) | undefined): Prefs {
  const out = repair(saved)
  normalised.set(out, out)
  return out
}

function repair(saved: (Saved & StoredScales) | Prefs | undefined): Prefs {
  const s = (saved ?? {}) as Saved & StoredScales
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  // Preferences in memory (a Prefs) have the gap as a number; a store has it under `gapPx` (revision 5), or not at all.
  // Widget options are revision 2's: a store from revision 2 on has them already.
  const inMemory = typeof s.gap === "number"
  const current = (typeof s.revision === "number" && s.revision >= 2) || inMemory
  const step = <K extends string>(value: unknown, steps: Record<K, number>, fallback: number) => (typeof value === "string" && value in steps ? steps[value as K] : fallback)
  const size = typeof s.size === "number" ? s.size : s.sizePct !== undefined ? s.sizePct : step(s.size, SIZE_STEP, 100)
  // In a store, `densityPct` (revision 5), else the spacing it replaced.
  const spacing =
    s.densityPct !== undefined
        ? s.densityPct
        : typeof s.spacing === "number"
          ? s.spacing
          : s.spacingPct !== undefined
            ? s.spacingPct
            : s.compact === true && (s.spacing === undefined || s.spacing === "normal")
              ? COMPACT_SPACING
              : step(s.spacing, SPACING_STEP, 100)
  const density = inRange(spacing, PADDING_RANGE, 100)
  // The gap: revision 5's own, else what the spacing drew between widgets.
  const before5 = !inMemory && !(typeof s.revision === "number" && s.revision >= 5)
  const before6 = !inMemory && !(typeof s.revision === "number" && s.revision >= 6)
  const gap = gapIn(inMemory ? s.gap : before5 ? gapOf(density) : s.gapPx)
  const ringWeight = typeof s.ringWeight === "number" ? s.ringWeight : s.ringWeightPct !== undefined ? s.ringWeightPct : step(s.ringWeight, RING_WEIGHT_STEP, 100)
  const options = normaliseOptions(s.widgetOptions)
  // Preferences in memory are the current revision; a store before revision 4 has bar-wide settings to move.
  const before4 = !inMemory && !(typeof s.revision === "number" && s.revision >= 4)
  // The layout: revision 3's own list; preferences in memory as they are; an earlier store's widgets once, with the
  // dividers it drew placed where they were.
  const widgets = Array.isArray(s.layout)
    ? normaliseItems(s.layout)
    : inMemory
      ? normaliseItems(s.widgets)
      : withDividers(normaliseWidgets(s.widgets), s.separators === true)
  return {
    visible: s.visible !== false,
    widgets,
    staleMinutes: pick(s.staleMinutes, STALE_CHOICES, DEFAULT_PREFS.staleMinutes),
    // 0.1.x "global usage monitoring" listed every provider; the server part now keeps every figure, so it is the "all" scope.
    allowanceScope: s.globalUsage === true ? "all" : pick(s.allowanceScope, ["active", "all"] as const, DEFAULT_PREFS.allowanceScope),
    providerHidden: Array.isArray(s.providerHidden) ? [...new Set(s.providerHidden.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 80))].slice(0, 64) : [],
    // Version 0.1.0-rc.1 stored `labels`; true means the detailed presentation.
    hideUnavailable: s.hideUnavailable !== false,
    gitRefresh: pick(s.gitRefresh, GIT_REFRESH, DEFAULT_PREFS.gitRefresh),
    acpRefresh: pick(s.acpRefresh, ACP_REFRESH, DEFAULT_PREFS.acpRefresh),
    // 0.1.x "manual" (its default) becomes automatic: reading OpenCode's own usage route costs nothing.
    usageRefresh: pick(s.usageRefresh, USAGE_REFRESH, DEFAULT_PREFS.usageRefresh),
    developer: s.developer === true,
    gap,
    widgetDefaults: inMemory || !before6
      ? normaliseDefaults(s.widgetDefaults)
      : migrateLook(normaliseDefaults(s.widgetDefaults), {
          // Before revision 5 the label style was the bar's.
          labelCase: before5 && s.labelCase === "upper" ? "upper" : undefined,
          size: inRange(size, SIZE_RANGE, 100),
          density,
          typeface: pick(s.face ?? s.typeface, TYPEFACES, "host"),
          font: cleanFont(s.font),
        }),
    widgetEnforced: normaliseEnforced(s.widgetEnforced),
    // The detail views' own options (1.1.0): new, so there is nothing to move from an earlier store.
    detailOptions: normaliseDetailOptions(s.detailOptions),
    detailDefaults: normaliseDetailDefaults(s.detailDefaults),
    detailEnforced: normaliseDetailEnforced(s.detailEnforced),
    providerNames: cleanNames(s.providerNames),
    providerIcons: cleanIcons(s.providerIcons),
    widgetOptions: before4
      ? migrateBarWide(
          {
            // Version 0.1.0-rc.1 stored `labels`; true means the detailed presentation.
            density: s.density === "detailed" || (s.density === undefined && s.labels === true) ? "detailed" : "compact",
            gauge: pick(s.gauge, GAUGES, "ring"),
            ringCenter: pick(s.ringCenter, RING_CENTERS, "none"),
            ringWeight: inRange(ringWeight, RING_WEIGHT_RANGE, 100),
          },
          current ? options : migrateOptions(s, options),
          s.widgetOptions,
          widgets,
        )
      : current
        ? options
        : migrateOptions(s, options),
  }
}

/** Every widget in the bar after the first on its side has a divider before it: what `separators` drew before revision 3. */
function dividedEverywhere(items: readonly WidgetPref[]): boolean {
  const last: Partial<Record<Side, ItemKind>> = {}
  let gaps = 0
  for (const w of items) {
    const kind = kindOf(w.id)
    if (kind === "spacer" || (kind === "widget" && !w.on)) continue
    if (kind === "widget" && last[w.side] !== undefined) {
      gaps++
      if (last[w.side] !== "divider") return false
    }
    last[w.side] = kind
  }
  return gaps > 0
}

const nearest = <K extends string>(value: number, steps: Record<K, number>): K =>
  (Object.entries(steps) as [K, number][]).reduce((best, entry) => (Math.abs(entry[1] - value) < Math.abs(steps[best] - value) ? entry[0] : best), Object.keys(steps)[0] as K)
const nearestOf = (value: number, choices: readonly number[]) => choices.reduce((best, c) => (Math.abs(c - value) < Math.abs(best - value) ? c : best), choices[0]!)

/**
 * The record written to the store: revision 2's own fields, with a centred widget written as the end side plus
 * `centre: true`, and the earlier fields filled from the current choices, so a version before 1.1.0 reading it keeps
 * the nearest look instead of failing to read the store.
 */
export function stored(prefs: Prefs) {
  const opt = (id: string, key: string) => optionOf(prefs, id, key)
  const { gap, ...rest } = prefs
  // The bar-wide look earlier versions read: the defaults for every widget.
  const size = Number(globalValue(prefs, "scale"))
  const density = Number(globalValue(prefs, "padding"))
  const font = String(globalValue(prefs, "font"))
  const typeface: Typeface = font === "host" || font === "mono" ? font : "custom"
  // The bar-wide fields earlier versions read, from the allowances' choices (their gauge was the bar's).
  const gauge = String(opt("allowance", "gauge"))
  const ringLike = gauge === "ring" || gauge === "arc" || gauge === "concentric"
  const ringWeight = ringLike ? Number(opt("allowance", "thickness")) : 100
  const centre = gauge === "ring" ? String(opt("allowance", "centre")) : "none"
  const shown = prefs.widgets.filter(w => w.on && kindOf(w.id) === "widget")
  const earlier = (w: WidgetPref) => (w.side === "centre" ? { id: w.id, on: w.on, side: "end" as const, centre: true } : { id: w.id, on: w.on, side: w.side as "start" | "end" })
  return {
    ...rest,
    revision: REVISION,
    layout: prefs.widgets.map(w => (kindOf(w.id) === "spacer" ? { id: w.id, on: true, side: w.side, ...(w.flex ? { flex: true } : { width: w.width ?? SPACER_WIDTH }) } : { id: w.id, on: w.on, side: w.side })),
    // Earlier versions read only widgets, and draw a divider between every two when `separators` is on.
    widgets: prefs.widgets.filter(w => kindOf(w.id) === "widget").map(earlier),
    separators: dividedEverywhere(prefs.widgets),
    sizePct: size,
    densityPct: density,
    gapPx: gap,
    // Earlier versions read the spacing (which also set the gap) and the bar's label style.
    spacingPct: density,
    labelCase: (prefs.widgetDefaults.labelCase === "upper" ? "upper" : "sentence") as LabelCase,
    ringWeightPct: ringWeight,
    size: nearest(size, SIZE_STEP),
    spacing: nearest(density, SPACING_STEP),
    ringWeight: nearest(ringWeight, RING_WEIGHT_STEP),
    // Earlier versions know a bar or a ring; every other style is nearest one of them.
    gauge: (["bar", "segments", "stack", "dots"].includes(gauge) ? "bar" : "ring") as "bar" | "ring",
    ringCenter: (RING_CENTERS as readonly string[]).includes(centre) ? (centre as RingCenter) : "none",
    density: (shown.length > 0 && shown.every(w => opt(w.id, "presentation") === "detailed") ? "detailed" : "compact") as Density,
    typeface: typeface === "mono" ? ("mono" as const) : ("host" as const),
    face: typeface,
    font: typeface === "custom" ? font : "",
    compact: false,
    warnAt: nearestOf(Number(opt("allowance", "warnAt")), WARN_CHOICES),
    contextWarnAt: nearestOf(Number(opt("context", "warnAt")), CONTEXT_WARN_CHOICES),
    allowanceDisplay: opt("allowance", "display") === "left" ? ("left" as const) : ("used" as const),
    providerStyle: opt("allowance", "mark") as ProviderStyle,
    hideHostContext: opt("context", "hideHost") === true,
    contextIcon: opt("context", "icon") === true,
    contextPercent: opt("context", "percent") === true,
    gitStatus: opt("branch", "status") === true,
  }
}

/** Whether OpenCode's own context ring in the session header gives way to the bar's context widget: the context widget
 * is in the bar, the bar shows, and the widget's option says so. */
export function hideHostContext(prefs: Prefs): boolean {
  return prefs.visible && prefs.widgets.some(w => w.id === "context" && w.on) && optionOf(prefs, "context", "hideHost") === true
}

/** The widgets in the bar on one side, in order. */
export function side(prefs: Prefs, which: Side): string[] {
  return prefs.widgets.filter(w => w.on && w.side === which).map(w => w.id)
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

/**
 * Moves a widget one place among the widgets in the bar (those not in it keep their places in between): the list the
 * Widgets tab shows. Unchanged at either end.
 */
export function moveShown(widgets: readonly WidgetPref[], id: string, by: -1 | 1): WidgetPref[] {
  const shown = widgets.filter(w => w.on)
  const at = shown.findIndex(w => w.id === id)
  const target = shown[at + by]
  if (at < 0 || !target) return [...widgets]
  return moveTo(widgets, id, target.id, by === 1)
}

/** Moves a widget to just before or after another (a drop); returns the list unchanged for an unknown id or itself. */
export function moveTo(widgets: readonly WidgetPref[], id: string, target: string, after: boolean): WidgetPref[] {
  const list = [...widgets]
  const from = list.findIndex(w => w.id === id)
  if (from < 0 || id === target || !list.some(w => w.id === target)) return list
  const [item] = list.splice(from, 1)
  const at = list.findIndex(w => w.id === target) + (after ? 1 : 0)
  list.splice(at, 0, item!)
  return list
}

/** The items in the bar on one side, in order: what one container of the layout editor lists. */
export const itemsOn = (widgets: readonly WidgetPref[], which: Side): WidgetPref[] => widgets.filter(w => w.on && w.side === which)

/**
 * Puts an item on a side at a position among the items shown there (0 is first; past the end is last). Widgets not
 * in the bar keep their places in between. Unchanged for an unknown id.
 */
export function placeAt(widgets: readonly WidgetPref[], id: string, which: Side, index: number): WidgetPref[] {
  const item = widgets.find(w => w.id === id)
  if (!item) return [...widgets]
  const without = widgets.filter(w => w.id !== id)
  const shown = itemsOn(without, which)
  const moved = { ...item, side: which }
  const before = shown[Math.max(0, index)]
  if (before) {
    const at = without.indexOf(before)
    return [...without.slice(0, at), moved, ...without.slice(at)]
  }
  const last = shown.at(-1)
  const at = last ? without.indexOf(last) + 1 : without.length
  return [...without.slice(0, at), moved, ...without.slice(at)]
}

/**
 * Moves an item one place, as the keyboard does: within its side, and from the first or last place on to the end of
 * the side before or the start of the side after. Unchanged at either end of the bar.
 */
export function step(widgets: readonly WidgetPref[], id: string, by: -1 | 1): WidgetPref[] {
  const item = widgets.find(w => w.id === id)
  if (!item) return [...widgets]
  const shown = itemsOn(widgets, item.side)
  const at = shown.findIndex(w => w.id === id)
  const to = at + by
  // Among the side's other items, the place it moves to is `to` either way.
  if (to >= 0 && to < shown.length) return placeAt(widgets, id, item.side, to)
  const next = SIDES[SIDES.indexOf(item.side) + by]
  if (!next) return [...widgets]
  return placeAt(widgets, id, next, by === 1 ? 0 : Number.MAX_SAFE_INTEGER)
}

/** Moves an item to another side, at its end. */
export const moveToSide = (widgets: readonly WidgetPref[], id: string, which: Side): WidgetPref[] => placeAt(widgets, id, which, Number.MAX_SAFE_INTEGER)

/** A new divider or spacer at the end of a side; returns the list and the new item's id. */
export function addItem(widgets: readonly WidgetPref[], kind: "divider" | "spacer" | "flex", which: Side): { widgets: WidgetPref[]; id: string } {
  const prefix = kind === "divider" ? "divider" : "spacer"
  const used = widgets.filter(w => w.id.startsWith(`${prefix}:`)).map(w => Number(w.id.slice(prefix.length + 1)) || 0)
  const id = `${prefix}:${Math.max(0, ...used) + 1}`
  const item: WidgetPref = kind === "divider" ? { id, on: true, side: which } : kind === "flex" ? { id, on: true, side: which, flex: true } : { id, on: true, side: which, width: SPACER_WIDTH }
  return { widgets: placeAt([...widgets, item], id, which, Number.MAX_SAFE_INTEGER), id }
}

/** Takes an item out of the bar: a widget stays in the Add menus with its place and options; a divider or spacer is deleted. */
export function removeItem(widgets: readonly WidgetPref[], id: string): WidgetPref[] {
  if (isLayoutItem(id)) return widgets.filter(w => w.id !== id)
  return widgets.map(w => (w.id === id ? { ...w, on: false } : w))
}

/** A spacer made fixed (with its width) or flexible. */
export function setSpacer(widgets: readonly WidgetPref[], id: string, change: { flex: boolean; width?: number }): WidgetPref[] {
  return widgets.map(w => {
    if (w.id !== id || kindOf(id) !== "spacer") return w
    if (change.flex) return { id: w.id, on: true, side: w.side, flex: true }
    return { id: w.id, on: true, side: w.side, width: inRange(change.width ?? w.width, SPACER_RANGE, SPACER_WIDTH) }
  })
}

/** Puts a widget in the bar at the end of a side (an Add menu of the layout editor). */
export const showWidget = (widgets: readonly WidgetPref[], id: string, which: Side): WidgetPref[] =>
  placeAt(
    widgets.map(w => (w.id === id ? { ...w, on: true } : w)),
    id,
    which,
    Number.MAX_SAFE_INTEGER,
  )

/** Puts a widget in the bar: at the end of its side, after every widget shown there. */
export function addWidget(widgets: readonly WidgetPref[], id: string): WidgetPref[] {
  const item = widgets.find(w => w.id === id)
  if (!item) return [...widgets]
  const without = widgets.filter(w => w.id !== id)
  const lastOnSide = without.map(w => w.on && w.side === item.side).lastIndexOf(true)
  const at = lastOnSide < 0 ? without.length : lastOnSide + 1
  return [...without.slice(0, at), { ...item, on: true }, ...without.slice(at)]
}

/** One widget back to its default place and state; a contributed widget returns to the end of the bar. */
export function resetWidget(widgets: readonly WidgetPref[], id: string): WidgetPref[] {
  const defaults = DEFAULT_WIDGETS.findIndex(w => w.id === id)
  const without = widgets.filter(w => w.id !== id)
  const current = widgets.find(w => w.id === id)
  if (defaults < 0) return [...without, { id, on: current?.on ?? true, side: "end" }]
  // Put it after the widget that precedes it in the defaults, if that one is still present. It stays in the bar (or
  // out of it): resetting a place does not add or remove a widget.
  const item = DEFAULT_WIDGETS[defaults]!
  const before = DEFAULT_WIDGETS.slice(0, defaults).reverse().find(d => without.some(w => w.id === d.id))
  const at = before ? without.findIndex(w => w.id === before.id) + 1 : 0
  return [...without.slice(0, at), { ...item, on: current?.on ?? item.on }, ...without.slice(at)]
}

/** Which providers' allowances are listed. */
export const scopeOf = (prefs: Prefs): Prefs["allowanceScope"] => prefs.allowanceScope
export const providerShown = (prefs: Prefs, providerID: string) => !prefs.providerHidden.includes(providerID)

// ---- The bar's measurements, from the size and spacing percentages.

type Anchor = readonly [at: number, value: number]
/** A value read off a line through the anchors, continued past the ends at the slope of the end segment. */
function along(x: number, anchors: readonly Anchor[]): number {
  let i = 0
  while (i < anchors.length - 2 && x > anchors[i + 1]![0]) i++
  const [x0, y0] = anchors[i]!
  const [x1, y1] = anchors[i + 1]!
  return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)
}
const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * The bar's CSS measurements. The earlier steps are anchors on each line, so a store migrated from them looks exactly
 * as it did: size 90/100/110 % are small/medium/large; spacing 0/50/100/200 % are the tightest, compact mode's,
 * normal and loose spacing (the tightest keeps 1 px between cells and room inside them, so each hover area reads as
 * its own). A ring's line is 1.5 px, which each widget's thickness scales; `centred` draws rings larger, for a ring
 * that holds something.
 */
export function barMetrics(prefs: Prefs, centred = false): Record<string, string> {
  return metricsOf({ scale: barScale(prefs), padding: Number(globalValue(prefs, "padding")), gap: prefs.gap }, centred)
}

/** The bar's measurements for a size, a padding (the defaults' for every widget) and a gap. */
export function metricsOf(look: { scale: number; padding: number; gap: number }, centred = false): Record<string, string> {
  const sp = look.padding
  const px = (n: number) => `${r2(Math.max(0, n))}px`
  return {
    ...scaleOf(look.scale, centred),
    "--osb-gap": px(look.gap),
    ...paddingOf(sp),
    // Below the normal padding the bar is also shorter, as compact mode's (and density's) was.
    "--osb-trim": px(Math.min(4, Math.max(0, along(sp, [[50, 4], [100, 0]])))),
    "--osb-ring-px": "1.5",
  }
}

/**
 * A gap, within its range. The slider moves in half pixels, but a gap migrated from the spacing can fall between them
 * (the spacing drew it in tenths): it is kept to the tenth, so the bar looks as it did, until the slider is moved.
 */
export function gapIn(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return GAP
  return Math.min(GAP_RANGE.max, Math.max(GAP_RANGE.min, Math.round(value * 10) / 10))
}

/**
 * A widget's type, height and gauge measurements at a size: what a cell sets for itself when its size is not the bar's.
 * The bar is as tall as its largest widget needs; every other widget keeps its own size within it.
 */
export function scaleOf(scale: number, centred = false): Record<"--osb-fs" | "--osb-size-cell" | "--osb-ring-n" | "--osb-ring" | "--osb-ring-font" | "--osb-ring-glyph", string> {
  const px = (n: number) => `${r2(Math.max(0, n))}px`
  const ring = r2(centred ? along(scale, [[90, 16], [100, 18], [110, 24]]) : along(scale, [[90, 12], [100, 14], [110, 18]]))
  return {
    "--osb-fs": px(along(scale, [[90, 10], [100, 11], [110, 12]])),
    "--osb-size-cell": px(along(scale, [[90, 16], [100, 18], [110, 22]])),
    "--osb-ring-n": String(ring),
    "--osb-ring": `${ring}px`,
    "--osb-ring-font": px(along(scale, [[90, 5.5], [100, 6.5], [110, 8]])),
    "--osb-ring-glyph": px(along(scale, [[90, 7], [100, 8], [110, 10]])),
  }
}

/** The widgets in the bar, by option id: each shown widget, and each provider's allowance with options of its own. */
export function shownIds(prefs: Prefs): string[] {
  const ids = prefs.widgets.filter(w => w.on && kindOf(w.id) === "widget").map(w => w.id)
  if (ids.includes("allowance")) ids.push(...Object.keys(prefs.widgetOptions).filter(id => id.startsWith("allowance:")))
  return ids
}
/** The bar's size: its largest widget's, so every cell fits its height; at least the defaults' size. */
export function barScale(prefs: Prefs): number {
  return Math.max(Number(globalValue(prefs, "scale")), ...shownIds(prefs).map(id => Number(optionOf(prefs, id, "scale")) || 0))
}

/** The CSS font list for a font option's value: the app's sans-serif type (`host`, the bar's own), its code font, or named fonts. */
export function fontOf(value: unknown): string | undefined {
  if (value === "mono") return "var(--v2-font-family-code, ui-monospace, monospace)"
  if (value === "host" || typeof value !== "string") return undefined
  return fontStack(value)
}

/** Revision 6: the bar's size, density and type (and, before revision 5, its label style) as the defaults for every widget. */
function migrateLook(defaults: WidgetOptions, was: { labelCase?: "upper"; size: number; density: number; typeface: Typeface; font: string }): WidgetOptions {
  const out: Record<string, string | number | boolean> = { ...defaults }
  const put = (key: string, value: string | number | boolean | undefined) => {
    if (value !== undefined && out[key] === undefined) out[key] = value
  }
  put("labelCase", was.labelCase)
  if (was.size !== 100) put("scale", was.size)
  if (was.density !== 100) put("padding", was.density)
  if (was.typeface === "mono") put("font", "mono")
  else if (was.typeface === "custom" && was.font) put("font", was.font)
  return normaliseDefaults(out)
}

/** The gap the spacing drew between widgets, px, before the gap was the layout's own (revision 5). */
export const gapOf = (spacing: number) => r2(along(spacing, [[0, 1], [50, 2], [100, 4], [200, 10]]))
/** The room inside a widget, for a density (the bar's, or the widget's own padding): its sides and between its parts. */
export function paddingOf(density: number): Record<"--osb-padx" | "--osb-inner", string> {
  const px = (n: number) => `${r2(Math.max(0, n))}px`
  return { "--osb-padx": px(along(density, [[0, 3], [50, 5], [100, 8], [200, 12]])), "--osb-inner": px(along(density, [[0, 3], [50, 4], [100, 5], [200, 8]])) }
}

/** Whether a widget draws a ring that holds something (its percentage or icon): such a ring is drawn larger. */
export const centredRing = (prefs: Prefs, id: string) => optionOf(prefs, id, "gauge") === "ring" && optionOf(prefs, id, "centre") !== "none"
/** Whether any widget in the bar draws a ring that holds something: the bar's cells are then as tall as that ring. */
export function anyCentred(prefs: Prefs): boolean {
  const on = (id: string) => prefs.widgets.some(w => w.id === id && w.on)
  if (on("context") && centredRing(prefs, "context")) return true
  if (!on("allowance")) return false
  return centredRing(prefs, "allowance") || Object.keys(prefs.widgetOptions).some(id => id.startsWith("allowance:") && centredRing(prefs, id))
}
