/**
 * The bar's preferences: which widgets show, on which side, in what order, how much they say, and how allowances are
 * judged and refreshed. Stored by the host as the plugin's global window store; `normalise` repairs anything saved by
 * an older or newer version, including widgets contributed by other plugins (kept by id so their place survives a
 * restart in which the contributor loads late).
 */

import { normaliseOptions, type WidgetOptions } from "./widget-options"

export const WIDGETS = ["server", "branch", "sessions", "model", "context", "tokens", "allowance", "cost", "directory", "title", "duration", "clock", "mcp", "requests"] as const
export type WidgetId = (typeof WIDGETS)[number]
export type Side = "start" | "end"
export type Density = "compact" | "detailed"

export interface WidgetPref {
  readonly id: string
  readonly on: boolean
  readonly side: Side
}

export const GIT_REFRESH = ["activity", "1m", "5m"] as const
export const ACP_REFRESH = ["off", "30s", "1m", "5m"] as const
/** OpenCode's own usage route: every five minutes while a window is open (one window for all), or only when its detail opens. */
export const USAGE_REFRESH = ["auto", "open"] as const
export const GAUGES = ["bar", "ring"] as const
export type Gauge = (typeof GAUGES)[number]
/** How the bar looks. `host` matches the surrounding app (its sans-serif type and sentence-case labels). */
export const TYPEFACES = ["host", "mono"] as const
export const SIZES = ["small", "medium", "large"] as const
export const SPACINGS = ["tight", "normal", "loose"] as const
export const LABEL_CASES = ["sentence", "upper"] as const
export const RING_CENTERS = ["none", "percent", "icon"] as const
export const RING_WEIGHTS = ["thin", "normal", "bold"] as const
export const PROVIDER_STYLES = ["name", "icon", "both"] as const
export type ProviderStyle = (typeof PROVIDER_STYLES)[number]
/** Host icons a provider can be given; any other value is ignored. An unset provider shows its own logo, else its initial. */
export const PROVIDER_ICONS = ["providers", "models", "brain", "cube", "key", "globe", "cloud-upload", "server", "monitor", "code", "flask", "puzzle", "speed-test", "waveform", "shield", "graduation-cap", "glasses", "fork", "terminal", "status"] as const
/** A stored choice: a host icon, "initial", or `logo:<id>` (a bundled provider logo; an unknown id shows the initial). */
export type ProviderIcon = (typeof PROVIDER_ICONS)[number] | "initial" | `logo:${string}`
const LOGO_CHOICE = /^logo:[a-z0-9-]{1,40}$/
export const MAX_PROVIDER_NAME = 24
export type Typeface = (typeof TYPEFACES)[number]
export type Size = (typeof SIZES)[number]
export type Spacing = (typeof SPACINGS)[number]
export type LabelCase = (typeof LABEL_CASES)[number]
export type RingCenter = (typeof RING_CENTERS)[number]
export type RingWeight = (typeof RING_WEIGHTS)[number]
export type GitRefresh = (typeof GIT_REFRESH)[number]
export type AcpRefresh = (typeof ACP_REFRESH)[number]
export type UsageRefresh = (typeof USAGE_REFRESH)[number]

export interface Prefs {
  readonly visible: boolean
  readonly widgets: readonly WidgetPref[]
  /** Percentage used at which an allowance turns to the warning tone. */
  readonly warnAt: number
  /** Percentage of the context window at which the context widget turns to the warning tone. */
  readonly contextWarnAt: number
  /** Minutes after which an observed allowance is shown as stale. */
  readonly staleMinutes: number
  /** Whether allowance chips show the share used or the share left. */
  readonly allowanceDisplay: "used" | "left"
  /** Allowances of the routed session's provider only, or of every provider with telemetry. */
  readonly allowanceScope: "active" | "all"
  /** Providers the user switched off, whatever the scope. */
  readonly providerHidden: readonly string[]
  /** Compact: icons and values. Detailed: text labels and secondary figures as well. */
  readonly density: Density
  /** Leave out allowances with nothing reported, instead of showing them as unknown. */
  readonly hideUnavailable: boolean
  /** Hide OpenCode's own context ring in the session header while the bar's context widget is on. */
  readonly hideHostContext: boolean
  /** The context window's icon beside its gauge (off by default: the divider and its place at the end identify it). */
  readonly contextIcon: boolean
  /** The context window's percentage beside its gauge. */
  readonly contextPercent: boolean
  /** Working-tree changes beside the branch. */
  readonly gitStatus: boolean
  /** When the working tree is read again: after session activity only, or also on a bounded timer. */
  readonly gitRefresh: GitRefresh
  /** How often the Antigravity plugin's local state is read while one of its models is routed. */
  readonly acpRefresh: AcpRefresh
  /** How a share is drawn in the bar: a slim bar or a small ring. */
  readonly gauge: Gauge
  /** When OpenCode's own usage route is read: automatically (every 5 minutes, one window for all) or on opening its detail. */
  readonly usageRefresh: UsageRefresh
  readonly typeface: Typeface
  /** Type size, ring size and bar height together. */
  readonly size: Size
  /** Space between and inside the cells. */
  readonly spacing: Spacing
  /** A thin divider between widgets. */
  readonly separators: boolean
  readonly labelCase: LabelCase
  /** What a ring holds: nothing, its percentage, or a small icon for what it measures. */
  readonly ringCenter: RingCenter
  readonly ringWeight: RingWeight
  /** One gauge per provider, no countdowns, tighter spacing and a shorter bar. */
  readonly compact: boolean
  /** How a provider is identified in the bar: its name, an icon, or both. */
  readonly providerStyle: ProviderStyle
  /** Names the user gave providers, by provider id. */
  readonly providerNames: Readonly<Record<string, string>>
  /** Icons the user gave providers, by provider id. */
  readonly providerIcons: Readonly<Record<string, ProviderIcon>>
  /** Each widget's own options where the user chose them, by widget id (see widget-options.ts); empty for most installs. */
  readonly widgetOptions: Readonly<Record<string, WidgetOptions>>
}

export const DEFAULT_WIDGETS: readonly WidgetPref[] = [
  { id: "server", on: true, side: "start" },
  { id: "branch", on: true, side: "start" },
  // Model and tokens are off by default, in place: switched on, the model follows the branch and tokens sit beside the
  // context window.
  { id: "model", on: false, side: "start" },
  { id: "allowance", on: true, side: "end" },
  { id: "tokens", on: false, side: "end" },
  { id: "context", on: true, side: "end" },
  // Extra OpenCode information, off until the user asks for it.
  { id: "sessions", on: false, side: "start" },
  { id: "directory", on: false, side: "start" },
  { id: "title", on: false, side: "start" },
  { id: "mcp", on: false, side: "start" },
  { id: "requests", on: false, side: "start" },
  { id: "duration", on: false, side: "end" },
  { id: "cost", on: false, side: "end" },
  { id: "clock", on: false, side: "end" },
]

export const DEFAULT_PREFS: Prefs = {
  visible: true,
  widgets: DEFAULT_WIDGETS,
  warnAt: 80,
  contextWarnAt: 80,
  staleMinutes: 30,
  allowanceDisplay: "used",
  allowanceScope: "all",
  providerHidden: [],
  density: "compact",
  hideUnavailable: true,
  hideHostContext: true,
  contextIcon: false,
  contextPercent: true,
  gitStatus: true,
  gitRefresh: "activity",
  acpRefresh: "30s",
  usageRefresh: "auto",
  gauge: "ring",
  typeface: "host",
  size: "medium",
  spacing: "normal",
  separators: false,
  labelCase: "sentence",
  ringCenter: "none",
  ringWeight: "normal",
  compact: false,
  providerStyle: "icon",
  providerNames: {},
  providerIcons: {},
  widgetOptions: {},
}

export const WARN_CHOICES = [50, 70, 80, 90, 95] as const
export const CONTEXT_WARN_CHOICES = [60, 70, 80, 90] as const
export const STALE_CHOICES = [5, 15, 30, 60, 180, 720] as const

export const ACP_SECONDS: Record<AcpRefresh, number> = { off: 0, "30s": 30, "1m": 60, "5m": 300 }
export const GIT_SECONDS: Record<GitRefresh, number> = { activity: 0, "1m": 60, "5m": 300 }

const isBuiltin = (id: string): id is WidgetId => (WIDGETS as readonly string[]).includes(id)
/** A divider the user placed among the widgets: `divider:<n>`. It has a place and a side, and no options. */
export const DIVIDER_ID = /^divider:\d{1,3}$/
export const isDivider = (id: string) => DIVIDER_ID.test(id)
export const MAX_DIVIDERS = 12

/** A new divider at the end of the list, on the given side; the list unchanged when there are already as many as allowed. */
export function addDivider(widgets: readonly WidgetPref[], side: Side = "start"): WidgetPref[] {
  const taken = widgets.filter(w => isDivider(w.id)).map(w => Number(w.id.slice("divider:".length)))
  if (taken.length >= MAX_DIVIDERS) return [...widgets]
  let n = 1
  while (taken.includes(n)) n++
  return [...widgets, { id: `divider:${n}`, on: true, side }]
}
/** The list without one item (a divider, or a contribution that is gone). */
export const removeWidget = (widgets: readonly WidgetPref[], id: string): WidgetPref[] => widgets.filter(w => w.id !== id)

/** Ids other plugins may contribute: lower case, namespaced with a dot, colon, dash or underscore. */
export const CONTRIBUTED_ID = /^[a-z0-9][a-z0-9._:-]{0,47}$/
const isKnownId = (id: string) => isBuiltin(id) || CONTRIBUTED_ID.test(id)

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

/** Widgets in the saved order, each once, with any built-in widget added since appended with its default. */
export function normaliseWidgets(saved: readonly WidgetPref[] | undefined): WidgetPref[] {
  const out = normaliseSaved(saved)
  if (layoutOf(out) !== PREVIOUS_DEFAULT_LAYOUT) return out
  return [...DEFAULT_WIDGETS.map(w => ({ ...w })), ...out.filter(w => !isBuiltin(w.id))]
}

function normaliseSaved(saved: readonly WidgetPref[] | undefined): WidgetPref[] {
  const seen = new Set<string>()
  const out: WidgetPref[] = []
  for (const item of saved ?? []) {
    if (!item || typeof item.id !== "string" || !isKnownId(item.id) || seen.has(item.id)) continue
    if (isDivider(item.id) && out.filter(w => isDivider(w.id)).length >= MAX_DIVIDERS) continue
    seen.add(item.id)
    out.push({ id: item.id, on: item.on !== false, side: item.side === "start" ? "start" : "end" })
  }
  for (const item of DEFAULT_WIDGETS) if (!seen.has(item.id)) out.push({ ...item })
  return out
}

/** Saved values, including fields of earlier versions that are migrated: `labels` (0.1.0-rc.1), `globalUsage` (0.1.x). */
type Saved = Partial<Prefs> & { labels?: boolean; globalUsage?: boolean }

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

export function normalise(saved: Saved | undefined): Prefs {
  const s = saved ?? {}
  const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback)
  return {
    visible: s.visible !== false,
    widgets: normaliseWidgets(s.widgets),
    warnAt: pick(s.warnAt, WARN_CHOICES, DEFAULT_PREFS.warnAt),
    contextWarnAt: pick(s.contextWarnAt, CONTEXT_WARN_CHOICES, DEFAULT_PREFS.contextWarnAt),
    staleMinutes: pick(s.staleMinutes, STALE_CHOICES, DEFAULT_PREFS.staleMinutes),
    allowanceDisplay: pick(s.allowanceDisplay, ["used", "left"] as const, "used"),
    // 0.1.x "global usage monitoring" listed every provider; the server part now keeps every figure, so it is the "all" scope.
    allowanceScope: s.globalUsage === true ? "all" : pick(s.allowanceScope, ["active", "all"] as const, DEFAULT_PREFS.allowanceScope),
    providerHidden: Array.isArray(s.providerHidden) ? [...new Set(s.providerHidden.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 80))].slice(0, 64) : [],
    // Version 0.1.0-rc.1 stored `labels`; true means the detailed presentation.
    density: s.density === "detailed" || (s.density === undefined && s.labels === true) ? "detailed" : "compact",
    hideUnavailable: s.hideUnavailable !== false,
    hideHostContext: s.hideHostContext !== false,
    contextIcon: s.contextIcon === true,
    contextPercent: s.contextPercent !== false,
    gitStatus: s.gitStatus !== false,
    gitRefresh: pick(s.gitRefresh, GIT_REFRESH, DEFAULT_PREFS.gitRefresh),
    acpRefresh: pick(s.acpRefresh, ACP_REFRESH, DEFAULT_PREFS.acpRefresh),
    // 0.1.x "manual" (its default) becomes automatic: reading OpenCode's own usage route costs nothing.
    usageRefresh: pick(s.usageRefresh, USAGE_REFRESH, DEFAULT_PREFS.usageRefresh),
    gauge: pick(s.gauge, GAUGES, DEFAULT_PREFS.gauge),
    typeface: pick(s.typeface, TYPEFACES, DEFAULT_PREFS.typeface),
    size: pick(s.size, SIZES, DEFAULT_PREFS.size),
    spacing: pick(s.spacing, SPACINGS, DEFAULT_PREFS.spacing),
    separators: s.separators === true,
    labelCase: pick(s.labelCase, LABEL_CASES, DEFAULT_PREFS.labelCase),
    ringCenter: pick(s.ringCenter, RING_CENTERS, DEFAULT_PREFS.ringCenter),
    ringWeight: pick(s.ringWeight, RING_WEIGHTS, DEFAULT_PREFS.ringWeight),
    compact: s.compact === true,
    providerStyle: pick(s.providerStyle, PROVIDER_STYLES, DEFAULT_PREFS.providerStyle),
    providerNames: cleanNames(s.providerNames),
    providerIcons: cleanIcons(s.providerIcons),
    widgetOptions: normaliseOptions(s.widgetOptions),
  }
}

/** Whether OpenCode's own context ring in the session header gives way to the bar's context widget: the preference is on,
 * the bar shows, and the context widget is enabled. */
export function hideHostContext(prefs: Prefs): boolean {
  return prefs.hideHostContext && prefs.visible && prefs.widgets.some(w => w.id === "context" && w.on)
}

/** The enabled widgets of one side, in order. */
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

/** One widget back to its default place and state; a contributed widget returns to the end of the bar. */
export function resetWidget(widgets: readonly WidgetPref[], id: string): WidgetPref[] {
  const defaults = DEFAULT_WIDGETS.findIndex(w => w.id === id)
  const without = widgets.filter(w => w.id !== id)
  if (defaults < 0) return [...without, { id, on: true, side: "end" }]
  // Put it after the widget that precedes it in the defaults, if that one is still present.
  const item = DEFAULT_WIDGETS[defaults]!
  const before = DEFAULT_WIDGETS.slice(0, defaults).reverse().find(d => without.some(w => w.id === d.id))
  const at = before ? without.findIndex(w => w.id === before.id) + 1 : 0
  return [...without.slice(0, at), { ...item }, ...without.slice(at)]
}

/** Which providers' allowances are listed. */
export const scopeOf = (prefs: Prefs): Prefs["allowanceScope"] => prefs.allowanceScope
export const providerShown = (prefs: Prefs, providerID: string) => !prefs.providerHidden.includes(providerID)
