/**
 * How a share is drawn: the gauge styles and their geometry. Every measurement is worked out here, in pixels, from the
 * bar's own sizes (its ring diameter and line), so a gauge always fits the cell's height and its neighbours never
 * move; the components in gui/gauges.tsx only draw what this module measures.
 *
 * Two styles draw several windows in one gauge: stacked bars (a row each) and concentric rings (a ring each). Every
 * other style draws one share, and a provider showing several windows gets one gauge per window. A group draws as many
 * windows as its size leaves room for, the most important first; the rest are counted ("+1") and named in the tooltip.
 * Shares are never added up or averaged across windows.
 *
 * The defaults draw exactly what the bar drew before these styles: a 22 × 4 px bar with 2 px corners, and a ring of the
 * bar's ring size with its line.
 */

export const GAUGE_STYLES = ["ring", "arc", "bar", "segments", "vertical", "stack", "concentric", "dots", "none"] as const
export type GaugeStyle = (typeof GAUGE_STYLES)[number]
/** Styles that draw several windows in one gauge. */
export const GROUP_STYLES = ["stack", "concentric"] as const satisfies readonly GaugeStyle[]
/** Styles that draw one share (and "none"): what a single figure, such as the context window, can use. */
export const SINGLE_STYLES = GAUGE_STYLES.filter(s => !(GROUP_STYLES as readonly string[]).includes(s))
export const isGroup = (s: string) => (GROUP_STYLES as readonly string[]).includes(s)
/** A group drawing one share is its single counterpart: one row of a stack is a bar, one of the rings a ring. */
export const singleOf = (s: GaugeStyle): GaugeStyle => (s === "stack" ? "bar" : s === "concentric" ? "ring" : s)
export const COLOURS = ["text", "accent", "success"] as const
export type GaugeColour = (typeof COLOURS)[number]

/** The choices that shape a gauge, as its widget's options give them. */
export interface GaugeLook {
  readonly style: GaugeStyle
  /** Horizontal styles' length, px. */
  readonly length: number
  /** Round and vertical styles' size, % of the bar's ring size. */
  readonly size: number
  /** Line, row, bar or dot thickness, % of the normal one. */
  readonly thickness: number
  /** Segments of a segmented bar, columns of a dot matrix. */
  readonly segments: number
  /** Px between segments, or dots in a row. */
  readonly segmentGap: number
  /** Rows of a dot matrix. */
  readonly rows: number
  /** Px between stacked rows, rings, or rows of dots. */
  readonly rowGap: number
  /** Corner rounding, % of what the thickness allows; a ring's line ends are round from 50 %. */
  readonly rounding: number
  readonly colour: GaugeColour
  readonly animate: boolean
  /** A needle pointing at the share, on a ring or semicircle. */
  readonly needle: boolean
}

/** The bar's sizes the gauges are measured against (from barMetrics). */
export interface GaugeBase {
  /** The ring's diameter, px. */
  readonly ring: number
  /** The ring's line, px. */
  readonly line: number
}

export const DEFAULT_LOOK: GaugeLook = {
  style: "ring",
  length: 22,
  size: 100,
  thickness: 100,
  segments: 10,
  segmentGap: 1,
  rows: 2,
  rowGap: 1,
  rounding: 100,
  colour: "text",
  animate: true,
  needle: false,
}

const BAR_HEIGHT = 4
const DOT = 3
/** The thinnest a stacked row is drawn; below it a window is counted instead. */
const MIN_ROW = 1.5
/** The smallest radius an inner concentric ring keeps. */
const MIN_RADIUS = 1
const r2 = (n: number) => Math.round(n * 100) / 100
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

/** A ring: its diameter and line, px; the line ends are round from 50 % rounding. */
export function ringGeometry(look: GaugeLook, base: GaugeBase) {
  const d = r2((base.ring * look.size) / 100)
  return { d, line: r2(clamp((base.line * look.thickness) / 100, 0.5, d / 3)), round: look.rounding >= 50 }
}

/** A horizontal bar: its length and height, and its corner radius, px. */
export function barGeometry(look: GaugeLook, base: GaugeBase) {
  const h = r2(clamp((BAR_HEIGHT * look.thickness) / 100, 1, base.ring))
  return { w: look.length, h, radius: r2(((h / 2) * look.rounding) / 100) }
}

/** A semicircle: its width and height, radius and line, px. As wide as 1.25 rings, so it reads at the same weight. */
export function arcGeometry(look: GaugeLook, base: GaugeBase) {
  const { d, line, round } = ringGeometry(look, base)
  const w = r2(d * 1.25)
  const r = r2(w / 2 - line / 2)
  // The arc's centre sits on its baseline; round ends reach half a line below it.
  return { w, h: r2(w / 2 + line / 2), r, line, round }
}

/** A vertical meter: its width and height, and corner radius, px. */
export function verticalGeometry(look: GaugeLook, base: GaugeBase) {
  const w = r2(clamp((BAR_HEIGHT * look.thickness) / 100, 1, base.ring / 2))
  const h = r2((base.ring * look.size) / 100)
  return { w, h, radius: r2(((w / 2) * look.rounding) / 100) }
}

/** A segmented bar: its segments (fewer when they would be under a pixel wide), each one's width, and the gaps. */
export function segmentGeometry(look: GaugeLook, base: GaugeBase) {
  const { w, h, radius } = barGeometry(look, base)
  const gap = look.segmentGap
  const n = clamp(Math.min(look.segments, Math.floor((w + gap) / (1 + gap))), 1, look.segments)
  return { w, h, n, gap, seg: r2((w - (n - 1) * gap) / n), radius: Math.min(radius, r2((w - (n - 1) * gap) / n / 2)) }
}

/** A dot matrix: columns and rows (fewer rows when they would not fit the bar's height), the dot and the gaps. */
export function dotGeometry(look: GaugeLook, base: GaugeBase) {
  const dot = r2(clamp((DOT * look.thickness) / 100, 1, base.ring))
  const rows = clamp(Math.min(look.rows, Math.floor((base.ring + look.rowGap) / (dot + look.rowGap))), 1, look.rows)
  const cols = look.segments
  return {
    dot,
    rows,
    cols,
    w: r2(cols * dot + (cols - 1) * look.segmentGap),
    h: r2(rows * dot + (rows - 1) * look.rowGap),
    radius: r2(((dot / 2) * look.rounding) / 100),
  }
}

/** How many windows a group style has room for at this size (at least one). */
export function capacity(look: GaugeLook, base: GaugeBase): number {
  if (look.style === "stack") {
    const h = (base.ring * look.size) / 100
    return Math.max(1, Math.floor((h + look.rowGap) / (MIN_ROW + look.rowGap)))
  }
  if (look.style === "concentric") {
    const { d, line } = ringGeometry(look, base)
    return Math.max(1, Math.floor((d / 2 - line / 2 - MIN_RADIUS) / (line + look.rowGap)) + 1)
  }
  return 1
}

/** Stacked bars for `n` windows: each row's height and top, px; rows share the height, never thicker than a bar. */
export function stackGeometry(look: GaugeLook, base: GaugeBase, n: number) {
  const h = r2((base.ring * look.size) / 100)
  const rows = Math.max(1, n)
  const row = r2(Math.min((BAR_HEIGHT * look.thickness) / 100, (h - (rows - 1) * look.rowGap) / rows))
  const used = rows * row + (rows - 1) * look.rowGap
  const top = (h - used) / 2
  return { w: look.length, h, row, radius: r2(((row / 2) * look.rounding) / 100), tops: Array.from({ length: rows }, (_, i) => r2(top + i * (row + look.rowGap))) }
}

/** Concentric rings for `n` windows: each ring's radius, outermost first, px. */
export function concentricGeometry(look: GaugeLook, base: GaugeBase, n: number) {
  const { d, line, round } = ringGeometry(look, base)
  const outer = d / 2 - line / 2
  return { d, line, round, radii: Array.from({ length: Math.max(1, n) }, (_, i) => r2(outer - i * (line + look.rowGap))) }
}

/**
 * A needle on a ring or semicircle of radius `r` (to the middle of its line): it runs from the centre (or, when the
 * ring holds something, from part-way out, so it never covers it) to the line, with a hub at the centre when bare.
 * Drawn pointing up and turned to the share, so a changing share turns it.
 */
export function needleGeometry(r: number, line: number, holds: boolean) {
  const width = r2(clamp(line * 0.75, 0.75, 1.5))
  return { tail: holds ? r2(r * 0.72) : 0, tip: r2(r), width, hub: holds ? 0 : r2(Math.max(1, width)) }
}
/** The needle's turn from pointing up, degrees: a ring's share from the top clockwise, a semicircle's from the left. */
export const needleTurn = (value: number, arc: boolean) => r2(arc ? -90 + (clamp(value, 0, 100) * 180) / 100 : (clamp(value, 0, 100) * 360) / 100)

/** How much of each of `n` cells a share lights, in order: whole cells, then the part of the next one. */
export function lit(value: number, n: number): number[] {
  const v = (clamp(value, 0, 100) / 100) * n
  return Array.from({ length: n }, (_, i) => r2(clamp(v - i, 0, 1)))
}

/**
 * How strongly a segment of a segmented bar is drawn from the part of it a share lights: a part-lit segment fades in
 * across its whole width rather than being cut off, from a fifth for a sliver to full strength when it is whole. An
 * unlit segment shows only the track.
 */
export const partOpacity = (f: number) => (f <= 0 ? 0 : f >= 1 ? 1 : r2(0.2 + 0.8 * f))
