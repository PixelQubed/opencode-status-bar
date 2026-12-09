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
import { bool, choice, createOptionSpace, familyOfList, font, range, type Family, type OptionDef, type OptionValue } from "./option-space"
import { PROVIDER_STYLES, shownIds, type Prefs } from "./prefs"

// The rules both option spaces share live in option-space.ts; these names are kept for the modules that use them.
export { isFontValue, resetOptions, setOption, type OptionDef, type OptionValue, type WidgetOptions } from "./option-space"

/**
 * How much a widget says. Standard: icons and values. Detailed: text labels and secondary figures as well. Compact:
 * less than standard (an allowance's extra gauges and countdowns go). Before revision 4 there was also "inherit", which
 * followed the bar's density; that setting is gone, and a widget that followed it has the presentation it showed.
 */
export const PRESENTATIONS = ["compact", "standard", "detailed"] as const
export type Presentation = (typeof PRESENTATIONS)[number]
export const YIELDS = ["normal", "early", "late", "never"] as const satisfies readonly Yield[]
export const KEEPS = ["auto", "pinned", "high", "medium", "low"] as const satisfies readonly Keep[]

/** Every widget, built-in or contributed, has a presentation, listed first: it decides which details there are. */
export const PRESENTATION_OPTION: OptionDef = choice("presentation", "show", PRESENTATIONS, "standard")
/** How a widget's small text labels read; they show only in the detailed presentation. */
export const LABEL_CASE_OPTION: OptionDef = choice("labelCase", "show", ["sentence", "upper"] as const, "sentence", o => o("presentation") === "detailed")
/** A widget's type: the app's own (`host`), its code font (`mono`), or fonts installed on the computer, by name. */
export const FONT_OPTION: OptionDef = font("font", "show")
/** A widget's size: its type and gauges, in percent of the medium size (90 % and 110 % were Small and Large). */
export const SCALE_OPTION: OptionDef = range("scale", "show", 80, 130, 1, 100, "%")
/** Every widget, built-in or contributed, has these. */
export const LAYOUT_OPTIONS: readonly OptionDef[] = [
  // The room inside the widget, around and between its parts, in percent of the normal room.
  range("padding", "layout", 0, 200, 5, 100, "%"),
  // When the window is too narrow: when its details give way, and when the whole widget moves to the "…" menu.
  choice("yield", "layout", YIELDS, "normal"),
  choice("keep", "layout", KEEPS, "auto"),
]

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

/** Each family's definitions, built once: definitions never change while the plugin runs. */
const built = new Map<string, Family>()
function familyFor(id: string): Family {
  const family = familyOf(id)
  // A widget without options of its own (a contribution) shares one entry, so ids never grow the cache.
  const name = family === "divider" || family === "spacer" || WIDGET_OPTIONS[family] ? family : ""
  let out = built.get(name)
  if (!out) {
    out = familyOfList(
      name === "divider" ? DIVIDER_OPTIONS
      : name === "spacer" ? SPACER_OPTIONS
      : [PRESENTATION_OPTION, LABEL_CASE_OPTION, FONT_OPTION, SCALE_OPTION, ...(WIDGET_OPTIONS[name] ?? []), ...LAYOUT_OPTIONS],
    )
    built.set(name, out)
  }
  return out
}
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
export function globalDefinitions(): readonly OptionDef[] {
  const pool = [PRESENTATION_OPTION, LABEL_CASE_OPTION, FONT_OPTION, SCALE_OPTION, ...(WIDGET_OPTIONS.allowance ?? []), ...LAYOUT_OPTIONS]
  return (globals ??= GLOBAL_KEYS.map(key => pool.find(d => d.key === key)!).filter(Boolean))
}

/** The widgets' option space: their choices, the defaults for every widget and the options enforced for every widget. */
export const WIDGETS_SPACE = createOptionSpace({
  stored: { options: "widgetOptions", defaults: "widgetDefaults", enforced: "widgetEnforced" },
  familyOf,
  definitions: familyFor,
  globals: globalDefinitions,
  // Placed dividers and spacers have their own options only.
  takesGlobals: id => familyOf(id) !== "divider" && familyOf(id) !== "spacer",
})

export const definitionsFor = WIDGETS_SPACE.definitionsFor
/** The value the defaults for every widget give an option, when they give one. */
export const globalOf = WIDGETS_SPACE.globalOf
/** The value every widget is given for a shared option, unless it has its own: the default set in Overrides, else the option's own. */
export const globalValue = WIDGETS_SPACE.globalValue
/** Whether an option is enforced for every widget (and has a default to enforce). */
export const isEnforced = WIDGETS_SPACE.isEnforced
/**
 * The value of one option for one widget: the value enforced for every widget, else the widget's own choice, else
 * (for one provider's allowance) the choice for every allowance, else the default for every widget, else the option's
 * own default.
 */
export const optionOf = WIDGETS_SPACE.optionOf
/** Where an option's value comes from: enforced, the widget's own choice, all allowances' choice, the defaults for every widget, or the option's own default. */
export const sourceOf = WIDGETS_SPACE.sourceOf
/** Whether an option applies to a widget as its other options stand (settings list only those). */
export const applies = WIDGETS_SPACE.applies

/**
 * Whether a default for every widget is worth listing: some widget in the bar takes it and, as its options stand, uses
 * it (a label style only matters to a widget that shows labels, a ring's centre only to one drawing a ring). One set
 * or enforced is listed whatever the bar holds, so it can be changed back.
 */
export function everyApplies(prefs: Prefs, def: OptionDef): boolean {
  if (prefs.widgetDefaults?.[def.key] !== undefined || isEnforced(prefs, def.key)) return true
  return shownIds(prefs).some(id => {
    const own = WIDGETS_SPACE.definition(id, def.key)
    return own !== undefined && applies(prefs, id, own)
  })
}

/** Every option of a widget, resolved. */
export function optionsOf(prefs: Prefs, id: string): Record<string, OptionValue> {
  const out: Record<string, OptionValue> = {}
  for (const def of definitionsFor(id)) out[def.key] = optionOf(prefs, id, def.key)!
  return out
}

/** The defaults for every widget, repaired: known shared options with a value their definition accepts. */
export const normaliseDefaults = WIDGETS_SPACE.normaliseDefaults
/** The enforced options, repaired: known shared options, each once. */
export const normaliseEnforced = WIDGETS_SPACE.normaliseEnforced

/** Whether a widget has any choice of its own. */
export const hasOverrides = WIDGETS_SPACE.hasChoices
/** Whether any widget has a choice of its own. */
export const anyOverrides = (prefs: Prefs) => Object.values(prefs.widgetOptions ?? {}).some(o => Object.keys(o).length > 0)

/**
 * Stored choices, repaired: known ids only (a built-in widget, an allowance or one provider's, or a contribution's
 * id), known options for that widget with a valid value, bounded in size. Anything else is dropped, so a newer or
 * hand-edited store never breaks the bar.
 */
export const normaliseOptions = WIDGETS_SPACE.normaliseOptions
