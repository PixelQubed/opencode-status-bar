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
 * The rules are the widgets' (option-space.ts). The definitions are built on first use: prefs.ts reads this module
 * while it loads.
 */
import { bool, choice, createOptionSpace, familyOfList, font, range, type Family, type OptionDef, type OptionValue } from "./option-space"
import type { Prefs } from "./prefs"

type Read = (key: string) => OptionValue | undefined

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
/** The ones drawn as a graph across the window's period, with an axis of time (a sparkline is drawn in the card's head). */
export const OVER_TIME_STYLES: readonly string[] = ["area", "line", "columns"]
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
    font("font", "show"),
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

/** Each family's definitions, built once: definitions never change while the plugin runs. */
const built = new Map<string, Family>()
function familyFor(id: string): Family {
  // A view without options of its own (a contribution's) shares one entry, so ids never grow the cache.
  const name = detailFamilies()[familyOf(id)] ? familyOf(id) : ""
  let family = built.get(name)
  if (!family) {
    // The shared ones first (type and size, room, width), then what the view shows, its colour and motion last.
    const shared = sharedDetailDefinitions()
    family = familyOfList([...shared.filter(d => d.group !== "gauge"), ...(detailFamilies()[name] ?? []), ...shared.filter(d => d.group === "gauge")])
    built.set(name, family)
  }
  return family
}

/** The detail views' option space: their choices, the defaults for every view and the options locked for every view. */
export const DETAILS_SPACE = createOptionSpace({
  stored: { options: "detailOptions", defaults: "detailDefaults", enforced: "detailEnforced" },
  familyOf,
  definitions: familyFor,
  globals: sharedDetailDefinitions,
})

/** A detail view's options: the shared ones, then its own. */
export const detailDefinitionsFor = DETAILS_SPACE.definitionsFor
export const isDetailEnforced = DETAILS_SPACE.isEnforced
/** The value the defaults for every view give an option, when they give one. */
export const detailGlobalOf = DETAILS_SPACE.globalOf
/** The value every view is given for a shared option unless it has its own. */
export const detailGlobalValue = DETAILS_SPACE.globalValue
/**
 * One option of one detail view: the value locked for every view, else the view's own choice, else (one provider's
 * allowance) every allowance's, else the default for every view, else the option's own default.
 */
export const detailOptionOf = DETAILS_SPACE.optionOf
/** Where a view's option comes from, as for widgets. */
export const detailSourceOf = DETAILS_SPACE.sourceOf
/** Whether an option applies to a view as its other options stand. */
export const detailApplies = DETAILS_SPACE.applies

/** Whether a view has any choice of its own; whether any has. */
export const hasDetailChoices = DETAILS_SPACE.hasChoices
export const anyDetailChoices = (prefs: Prefs) =>
  Object.values(prefs.detailOptions ?? {}).some(o => Object.keys(o).length > 0) || Object.keys(prefs.detailDefaults ?? {}).length > 0 || (prefs.detailEnforced ?? []).length > 0

/** Stored choices, repaired: known views (a built-in widget, an allowance, one provider's, a contribution), known options, valid values. */
export const normaliseDetailOptions = DETAILS_SPACE.normaliseOptions
/** The defaults for every view, repaired. */
export const normaliseDetailDefaults = DETAILS_SPACE.normaliseDefaults
/** The locked options, repaired: shared ones, each once. */
export const normaliseDetailEnforced = DETAILS_SPACE.normaliseEnforced
