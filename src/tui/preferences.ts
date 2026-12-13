import { SIDES, STALE_CHOICES } from "../core/prefs"
import { KEEPS, optionOf, resetOptions, setOption, type OptionValue } from "../core/widget-options"
import { arrange, layout, sideName, widgetPrefs, type Layout } from "./layout"
import type { Field, Section, SettingsPage, Value } from "./settings"
import { titles, type WidgetID } from "./widgets"

type Save = (change: (draft: Layout) => void) => Promise<void>
const label = (v: Value) => typeof v === "boolean" ? v ? "On" : "Off" : String(v).replace(/^./, c => c.toUpperCase())
function choice(id: string, title: string, help: string, values: readonly Value[], value: Value,
  fallback: Value, write: (next: Value) => Promise<void>, names?: string[]): Field {
  return {
    id, title, help, kind: typeof value === "boolean" ? "boolean" : "choice", value, default: fallback,
    options: values.map((v, i) => ({ value: v, label: names?.[i] ?? label(v) })),
    set: next => { if (!values.includes(next)) throw new Error("Unknown option"); return write(next) },
    reset: () => write(fallback),
  }
}

export function widgetSection(prefsOf: () => Layout, save: Save, widget: WidgetID): Section {
  const id = widget === "activity" ? "sessions" : widget
  const value = prefsOf()
  const prefs = widgetPrefs(value)
  const controls: { key: string; title: string; choices: readonly OptionValue[] }[] = [
    { key: "keep", title: "Narrow Terminal Priority", choices: KEEPS },
  ]
  if (widget !== "server") controls.push({
    key: "presentation", title: "Presentation",
    choices: widget === "allowance" ? ["compact", "standard", "detailed"] : ["compact", "standard"],
  })
  const compact = optionOf(prefs, id, "presentation") === "compact"
  if (widget === "allowance" || widget === "context") {
    if (!compact) controls.push({ key: "gauge", title: "Show Gauge", choices: [true, false] })
    controls.push({ key: "warnAt", title: "Warn at Usage (%)", choices: [50, 60, 70, 75, 80, 85, 90] })
  }
  if (widget === "allowance") {
    controls.push({ key: "display", title: "Allowance Figure", choices: ["used", "left"] })
    if (!compact) controls.push({ key: "reset", title: "Reset Countdown", choices: [true, false] })
  }
  if (!compact && widget === "model") controls.push({ key: "variant", title: "Reasoning Variant", choices: [true, false] })
  if (!compact && widget === "activity") controls.push({ key: "agent", title: "Agent Name", choices: [true, false] })
  const read = (key: string, source = prefs) => key === "gauge" ? optionOf(source, id, key) !== "none" : optionOf(source, id, key)!

  const def = layout()
  const placed = value.widgets.find(w => w.id === widget)!
  const original = def.widgets.find(w => w.id === widget)!
  const group = value.widgets.filter(w => w.side === placed.side)
  const index = group.indexOf(placed)
  const fields: Field[] = [
    choice("visible", "Show Widget", "Keep this widget in the row when it has data and space.", [true, false], placed.on, original.on,
      next => save(d => { d.widgets = d.widgets.map(w => w.id === widget ? { ...w, on: !!next } : w) })),
    choice("side", "Anchor Group", "Move this widget to the end of another group.", SIDES, placed.side, original.side,
      next => save(d => { d.widgets = arrange(d, widget, next as typeof placed.side).widgets }), SIDES.map(side => sideName[side])),
  ]
  for (const action of ["earlier", "later"] as const) {
    const other = group[index + (action === "earlier" ? -1 : 1)]
    if (other) fields.push({ id: action, title: action === "earlier" ? "Move Earlier" : "Move Later", kind: "action",
      help: (action === "earlier" ? "Move before " : "Move after ") + titles[other.id] + ".",
      run: () => save(d => { d.widgets = arrange(d, widget, action).widgets }) })
  }
  const hints: Record<string, string> = {
    keep: "Choose which widgets give up space first on narrow terminals.",
    presentation: "Compact mode omits secondary details and meters.",
    gauge: "Show a graphical meter alongside the percentage.",
    warnAt: "Highlight usage at or above this percentage.",
    display: "Show the used or remaining share of the allowance.",
    reset: "Show the time remaining before the next reset.",
    variant: "Include the model's reasoning variant when available.",
    agent: "Include the current agent beside session activity.",
  }
  for (const c of controls) fields.push(choice(c.key, c.title, hints[c.key]!, c.choices as Value[], read(c.key) as Value,
    read(c.key, widgetPrefs(def)) as Value, next => save(d => {
      d.widgetOptions = setOption(d.widgetOptions, id, c.key, c.key === "gauge" ? next ? "bar" : "none" : next)
    })))
  if (widget === "allowance") fields.push(
    choice("scope", "Providers in Row", "Use only the selected model provider or allow another provider with a current reading.",
      ["active", "all"], value.allowanceScope, def.allowanceScope, next => save(d => { d.allowanceScope = next as Layout["allowanceScope"] }),
      ["Selected Only", "Prefer Selected"]),
    choice("stale", "Mark Stale After", "Mark a reading as stale after this many minutes.", STALE_CHOICES, value.staleMinutes,
      def.staleMinutes, next => save(d => { d.staleMinutes = Number(next) }), STALE_CHOICES.map(v => v + " min")),
  )
  return { id: widget, title: titles[widget], preview: sideName[placed.side] + "  ·  Position " + (index + 1) + " of " + group.length +
    (placed.on ? "  ·  Enabled" : "  ·  Hidden"), fields,
    reset: () => save(d => {
      d.widgetOptions = resetOptions(d.widgetOptions, id)
      if (widget === "allowance") { d.staleMinutes = def.staleMinutes; d.allowanceScope = def.allowanceScope }
    }), description: "Reset restores display options and keeps position and visibility." }
}

export function statusPage(read: () => Layout, save: Save, diagnostics?: () => string, retry?: () => (() => void) | undefined): SettingsPage {
  return { id: "status-bar", title: "Status Bar", sections() {
    const prefs = read(), defaults = layout()
    const reconnect = retry?.()
    function field<K extends Exclude<keyof Layout, "widgets" | "widgetOptions">>(key: K, title: string,
      help: string, options: Layout[K][], labels?: string[]) {
      return choice(key, title, help, options, prefs[key], defaults[key],
        v => save(d => { d[key] = v as Layout[K] }), labels)
    }
    return [{ id: "appearance", title: "Appearance", preview: "Changes save immediately. The application footer shows your layout.",
      fields: [
        field("padding", "Edge Padding", "Space on each edge in terminal cells.", ["auto", 0, 1, 2, 3, 4]),
        field("spacing", "Widget Spacing", "Space around separators within each group.", ["tight", "normal", "relaxed"]),
        field("separator", "Separator", "Mark the boundary between neighbouring widgets.", ["dot", "line", "space"]),
        field("gaugeCells", "Gauge Width", "Number of cells in an allowance or context meter.", [4, 6, 8, 10]),
        field("placement", "Bottom Row", "Choose where the footer appears.", ["app", "chat", "session"], ["All Routes", "Home and Sessions", "Sessions Only"]),
        field("ascii", "ASCII Mode", "Use plain characters for labels and gauges.", [true, false]),
        field("developer", "Developer Mode", "Show terminal and telemetry diagnostics.", [true, false]),
        ...(prefs.developer && diagnostics ? [{ id: "diagnostics", kind: "info" as const, title: "Diagnostics", help: diagnostics() }] : []),
        ...(reconnect ? [{ id: "retry", kind: "action" as const, title: "Reconnect to Telemetry",
          help: "Retry the existing telemetry connection.", run: reconnect }] : []),
        { id: "layout", confirm: true, kind: "action" as const, title: "Restore Default Layout", help: "Reset positions and visibility for all three groups.",
          run: () => save(d => { d.widgets = defaults.widgets }) },
        { id: "all", confirm: true, kind: "action" as const, title: "Reset Terminal Settings", help: "Reset all Status Bar terminal preferences.",
          run: () => save(d => { Object.assign(d, layout()) }) },
      ], reset: () => save(d => {
        const { padding, spacing, separator, gaugeCells, placement, ascii, developer } = defaults
        Object.assign(d, { padding, spacing, separator, gaugeCells, placement, ascii, developer })
      }) }, ...prefs.widgets.map(w => widgetSection(read, save, w.id))]
  } }
}
