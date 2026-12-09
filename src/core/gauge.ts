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
  /**
   * Device pixels per CSS pixel (the display's scale and the app's zoom). Segmented bars and dot matrices are measured
   * in whole device pixels so every segment, dot and gap is drawn the same; 1 when not given.
   */
  readonly dpr?: number
}

/** Device pixels per CSS pixel, from a base: a positive finite number, else 1. */
const dprOf = (base: GaugeBase) => (typeof base.dpr === "number" && Number.isFinite(base.dpr) && base.dpr > 0 ? base.dpr : 1)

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

/**
 * A segmented bar, measured in whole device pixels: its segments (fewer when they would be under a device pixel wide),
 * each one's width and left edge, the gap and the height. Every segment has the same width and every gap the same
 * width, so none is drawn wider than another however the display is scaled or zoomed; the bar's length is the nearest
 * to the chosen length that divides evenly. Nothing here depends on the share: a changing figure only changes how
 * much of each segment is lit.
 *
 * Sizes in CSS pixels that are not whole device pixels (a 1.3 px segment, or 1 px at 125 %) are what made segments
 * uneven before: the browser snaps each edge to the nearest device pixel, so equal segments came out one or two
 * pixels wide.
 */
export function segmentGeometry(look: GaugeLook, base: GaugeBase) {
  const d = dprOf(base)
  const bar = barGeometry(look, base)
  const hD = Math.max(1, Math.min(Math.round(bar.h * d), Math.floor(base.ring * d)))
  const gapD = look.segmentGap > 0 ? Math.max(1, Math.round(look.segmentGap * d)) : 0
  const lengthD = Math.max(1, Math.round(bar.w * d))
  const n = clamp(Math.min(look.segments, Math.floor((lengthD + gapD) / (1 + gapD))), 1, look.segments)
  const segD = Math.max(1, Math.round((lengthD - (n - 1) * gapD) / n))
  const seg = segD / d
  const gap = gapD / d
  const h = hD / d
  return {
    w: (n * segD + (n - 1) * gapD) / d,
    h,
    n,
    gap,
    seg,
    xs: Array.from({ length: n }, (_, i) => (i * (segD + gapD)) / d),
    radius: Math.min(((h / 2) * look.rounding) / 100, seg / 2),
  }
}

/**
 * A dot matrix, measured in whole device pixels like a segmented bar: columns and rows (fewer rows when they would not
 * fit the bar's height), the dot, the gaps and each dot's offset.
 */
export function dotGeometry(look: GaugeLook, base: GaugeBase) {
  const d = dprOf(base)
  const dotD = Math.max(1, Math.round(clamp((DOT * look.thickness) / 100, 1, base.ring) * d))
  const colGapD = look.segmentGap > 0 ? Math.max(1, Math.round(look.segmentGap * d)) : 0
  const rowGapD = look.rowGap > 0 ? Math.max(1, Math.round(look.rowGap * d)) : 0
  const ringD = Math.floor(base.ring * d)
  const rows = clamp(Math.min(look.rows, Math.floor((ringD + rowGapD) / (dotD + rowGapD))), 1, look.rows)
  const cols = look.segments
  const dot = dotD / d
  return {
    dot,
    rows,
    cols,
    gap: colGapD / d,
    rowGap: rowGapD / d,
    xs: Array.from({ length: cols }, (_, i) => (i * (dotD + colGapD)) / d),
    ys: Array.from({ length: rows }, (_, i) => (i * (dotD + rowGapD)) / d),
    w: (cols * dotD + (cols - 1) * colGapD) / d,
    h: (rows * dotD + (rows - 1) * rowGapD) / d,
    radius: ((dot / 2) * look.rounding) / 100,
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
