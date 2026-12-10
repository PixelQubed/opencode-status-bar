/**
 * What every bar part needs: translation, locale, the allowance judging options, and the shared wording helpers.
 */
import { createSignal, onCleanup } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { classify, type AllowanceState, type AllowanceWindow } from "../core/allowance"
import { pct } from "../core/format"
import { shedRank, type Priority, type Stage, type Yield } from "../core/layout"
import { optionOf } from "../core/widget-options"
import { centredRing, scaleOf, type Prefs } from "../core/prefs"
import { DEFAULT_LOOK, type GaugeBase, type GaugeColour, type GaugeLook, type GaugeStyle } from "../core/gauge"
import { basisOf } from "../core/provenance"
import type { Status } from "./status"

export type Tone = "success" | "warning" | "danger" | "muted" | undefined
export type { Priority }

export function createEnv(ctx: Context, status: Status, prefs: () => Prefs) {
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  /** A message with a plural form: `key.one` for 1, `key.other` otherwise, with `count` filled in. */
  const tn = (key: string, count: number, params: Record<string, string | number> = {}) => t(`${key}.${count === 1 ? "one" : "other"}`, { ...params, count })
  const locale = () => ctx.locale.locale()
  /** One option of one widget: its own choice, else the global setting it defaults to (core/widget-options.ts). */
  const opt = (id: string, key: string) => optionOf(prefs(), id, key)
  /** How an allowance is judged: its warning level is the allowance's option (one provider's, else every provider's). */
  const opts = (id = "allowance") => ({ now: status.now(), staleAfterMs: prefs().staleMinutes * 60_000, warnAt: Number(opt(id, "warnAt")) })
  const flag = (id: string, key: string) => opt(id, key) === true
  const dpr = devicePixels()
  /** Whether a widget says more (labels, secondary figures): its presentation. */
  const detailedFor = (id: string) => opt(id, "presentation") === "detailed"
  /** Whether a widget is compact (one gauge, no countdowns): its own presentation. */
  const compactFor = (id: string) => opt(id, "presentation") === "compact"
  // ---- Fitting the window (see core/layout.ts). Cells register the parts that can give way; the bar measures and
  // decides which parts are hidden and which cells move to the overflow menu.
  const [shedKeys, setShedKeys] = createSignal<ReadonlySet<string>>(new Set(), { equals: sameSet })
  const [outCells, setOutCells] = createSignal<ReadonlySet<string>>(new Set(), { equals: sameSet })
  const registry = new Map<symbol, { cell: string; name: string; stage: Stage; priority: Priority; group?: string }>()
  /** A widget's yield option: when its details give way (core/layout.ts). */
  const yieldOf = (cell: string) => opt(cell, "yield") as Yield
  /**
   * A part's key: shared by its group (every label at once) unless the widget yields differently from the rest, in which
   * case its label goes with its own details. Read at fit time, so a changed option needs no re-render.
   */
  const keyOf = (e: { cell: string; name: string; group?: string }) => (e.group && yieldOf(e.cell) === "normal" ? e.group : `${e.cell}:${e.name}`)
  /**
   * Registers one optional part of a cell and returns whether it is hidden now. Call it while the cell renders; it is
   * unregistered with the cell. Parts sharing a `group` give way together (every label at once, so the bar never shows
   * labels on some cells and not on others). `compact` parts are hidden in compact mode from the start.
   */
  const sheddable = (cell: string, name: string, o: { stage: Stage; priority: Priority; group?: string; compact?: boolean }) => {
    const entry = { cell, name, stage: o.stage, priority: o.priority, group: o.group }
    const token = Symbol(name)
    registry.set(token, entry)
    onCleanup(() => registry.delete(token))
    return () => (o.compact === true && compactFor(cell)) || shedKeys().has(keyOf(entry))
  }
  /** Every registered part with its key and rank as the options stand now. */
  const parts = (): Sheddable[] =>
    [...registry.values()].map(e => {
      const key = keyOf(e)
      const shared = key !== `${e.cell}:${e.name}`
      return { key, cell: e.cell, rank: shedRank({ priority: shared ? "low" : e.priority, yield: shared ? "normal" : yieldOf(e.cell) }, e.stage) }
    })
  const isOut = (cell: string) => outCells().has(cell)
  /** Used or left: an allowance's own choice (`allowance:<provider>`, then every allowance), else used. */
  const leftFor = (id?: string) => opt(id ?? "allowance", "display") === "left"
  const shown = (p: number, id?: string) => (leftFor(id) ? 100 - p : p)
  const shownText = (p: number, id?: string) => t(leftFor(id) ? "allowance.left" : "allowance.used", { value: pct(shown(p, id), locale()) })
  const stateOf = (w: AllowanceWindow | undefined, id?: string): AllowanceState => classify(w, opts(id))
  const windowName = (w: AllowanceWindow) => {
    const base = t(`kind.${w.kind}`)
    if (w.source === "local-tool" && w.id.startsWith("codex:")) {
      const [, pool, slot] = w.id.split(":")
      const name = (slot ?? pool) === "individual-budget" ? t("allowance.individualBudget") : base
      return slot ? `${name} · ${pool}` : name
    }
    // The provider's wording after the length (`7d_fable` → "Fable", `7d_sonnet_4` → "Sonnet 4"), as a name.
    const extra = w.scope && /_(.+)$/.exec(w.scope)?.[1]
    if (extra) return `${base} · ${extra.replace(/[_-]+/g, " ").replace(/(^|\s)(\p{Ll})/gu, (_, gap: string, c: string) => gap + c.toLocaleUpperCase(locale()))}`
    if (w.kind === "minute" && w.unit) return `${base} · ${t(`unit.${w.unit}`)}`
    return base
  }
  /**
   * A window's tone: its state's, and the alert colour from the widget's alert level (on the share used, whichever of
   * used or left the gauge shows), so the colour always tells the same thing.
   */
  const windowTone = (w: AllowanceWindow | undefined, id = "allowance"): Tone => {
    const state = stateOf(w, id)
    if ((state === "ok" || state === "warning") && w?.usedPercent !== undefined && w.usedPercent >= Number(opt(id, "alertAt"))) return "danger"
    return toneOf(state)
  }
  /** A widget's gauge, as its options shape it (core/gauge.ts). */
  const look = (id: string): GaugeLook => {
    const n = (key: string, d: number) => {
      const v = opt(id, key)
      return typeof v === "number" ? v : d
    }
    return {
      style: (opt(id, "gauge") ?? DEFAULT_LOOK.style) as GaugeStyle,
      length: n("gaugeLength", DEFAULT_LOOK.length),
      size: n("gaugeSize", DEFAULT_LOOK.size),
      thickness: n("thickness", DEFAULT_LOOK.thickness),
      segments: n("segments", DEFAULT_LOOK.segments),
      segmentGap: n("segmentGap", DEFAULT_LOOK.segmentGap),
      rows: n("rows", DEFAULT_LOOK.rows),
      rowGap: n("rowGap", DEFAULT_LOOK.rowGap),
      rounding: n("rounding", DEFAULT_LOOK.rounding),
      colour: (opt(id, "colour") ?? DEFAULT_LOOK.colour) as GaugeColour,
      animate: opt(id, "motion") !== "off",
      needle: opt(id, "needle") === true,
    }
  }
  /** The bar's ring size and line, which a widget's gauge is measured against; a ring holding something is larger. */
  const gaugeBase = (id: string): GaugeBase => {
    const m = scaleOf(Number(opt(id, "scale")) || 100, centredRing(prefs(), id))
    return { ring: Number(m["--osb-ring-n"]), line: 1.5, dpr: dpr() }
  }
  return { ctx, status, prefs, t, tn, locale, opts, detailedFor, compactFor, opt, flag, sheddable, parts, shedKeys, setShedKeys, outCells, setOutCells, isOut, shown, shownText, stateOf, windowTone, look, gaugeBase, windowName, basisOf, dpr }
}

/**
 * Device pixels per CSS pixel, kept current: the display's scale times the app's zoom. One media query listener, moved
 * to the new ratio each time it changes, released with the owner (the bar or the settings page).
 */
export function devicePixels(): () => number {
  const read = () => (typeof window !== "undefined" && window.devicePixelRatio > 0 ? window.devicePixelRatio : 1)
  const [dpr, setDpr] = createSignal(read())
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return dpr
  let query: MediaQueryList | undefined
  const changed = () => {
    setDpr(read())
    watch()
  }
  const watch = () => {
    query?.removeEventListener("change", changed)
    query = window.matchMedia(`(resolution: ${read()}dppx)`)
    query.addEventListener("change", changed)
  }
  watch()
  onCleanup(() => query?.removeEventListener("change", changed))
  return dpr
}

export interface Sheddable {
  readonly key: string
  readonly cell: string
  readonly rank: number
}

const sameSet = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every(v => b.has(v))

export type Env = ReturnType<typeof createEnv>

export const toneOf = (state: AllowanceState): Tone =>
  state === "exhausted" ? "danger" : state === "warning" ? "warning" : state === "stale" || state === "expired" || state === "unknown" ? "muted" : undefined
