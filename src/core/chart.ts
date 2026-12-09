/**
 * What a graph of one allowance window says at any moment of its period: the time axis the graph, its crosshair, its
 * highlighted points and its tooltip all share, so they can never disagree.
 *
 * A moment reads as one of:
 * - recorded: an observation was made then (within the snapping distance, in snap mode, or exactly);
 * - held: between observations, the last one still stands (the plugin records a figure when it sees one; nothing is
 *   interpolated, so the value between two observations is the earlier one, said with its time);
 * - projected: after now, where the pace so far leads (core/history.ts project), never shown as observed;
 * - none: before the first observation in the period, or after now when there is too little to project from.
 * Where the period's start is known, the even pace (used evenly from 0 at the start to 100 % at the reset) is given at
 * every moment as a reference.
 */
import { project, type Period, type Projection, type Sample } from "./history"

export type ReadingKind = "recorded" | "held" | "projected" | "none"

export interface Reading {
  /** The moment read. */
  readonly at: number
  readonly kind: ReadingKind
  /** Share used at that moment, when there is one (recorded, held or projected). */
  readonly used?: number
  /** For a recorded or held reading: when the observation was made. */
  readonly observedAt?: number
  /** The even pace's share used at that moment, when the period's start is known. */
  readonly even?: number
}

export interface Timeline {
  readonly start: number
  readonly end: number
  readonly now: number
  /** The observations in the period, the latest figure last. */
  readonly samples: readonly Sample[]
  readonly projection?: Projection
  /** Where the projection line ends: running out before the reset, or the share at the reset. */
  readonly projectionEnd?: Sample
  /** Whether the period's start is known (else the graph starts at the first observation). */
  readonly startKnown: boolean
  /** The figure is stale: the history is drawn as recorded, up to its last observation, with no pace read from it. */
  readonly stale?: boolean
}

/** A window's period as a graph reads it: its span, its observations with the latest figure, and the projection. */
export function timeline(period: Period, used: number, observedAt: number, now: number): Timeline {
  const end = period.resetsAt
  const start = period.startsAt ?? Math.min(period.samples[0]?.at ?? observedAt, observedAt)
  const clampedNow = Math.min(Math.max(now, start), end)
  const samples = period.samples.filter(s => s.at >= start && s.at <= end).slice()
  if (observedAt > (samples.at(-1)?.at ?? -Infinity) && observedAt <= end) samples.push({ at: observedAt, used })
  const projection = project(period, used, clampedNow)
  const projectionEnd = projection
    ? projection.runsOutAt !== undefined && projection.runsOutAt < end
      ? { at: projection.runsOutAt, used: 100 }
      : { at: end, used: projection.atReset }
    : undefined
  return { start, end, now: clampedNow, samples, projection, projectionEnd, startKnown: period.startsAt !== undefined }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r1 = (v: number) => Math.round(v * 10) / 10

/**
 * A stale window's period: what was recorded, ending at its last observation (`now` there, so nothing is drawn as held
 * since), and no projection, since a pace read from an old figure would say nothing about now.
 */
export function stillTimeline(t: Timeline): Timeline {
  const last = t.samples.at(-1)?.at ?? t.start
  return { ...t, now: Math.min(Math.max(last, t.start), t.end), projection: undefined, projectionEnd: undefined, stale: true }
}

/** A window's current period with nothing recorded in it, for a graph to draw empty: its span, from its length. */
export function emptyTimeline(resetsAt: number, length: number, now: number): Timeline {
  const start = resetsAt - length
  return { start, end: resetsAt, now: Math.min(Math.max(now, start), resetsAt), samples: [], startKnown: true }
}

/** The moment at a fraction (0 to 1) of the period, and back. */
export const timeAt = (t: Pick<Timeline, "start" | "end">, fraction: number) => t.start + clamp(fraction, 0, 1) * (t.end - t.start)
export const fractionOf = (t: Pick<Timeline, "start" | "end">, at: number) => (t.end > t.start ? clamp((at - t.start) / (t.end - t.start), 0, 1) : 0)

/**
 * Where a pointer is along a plotting area, as a fraction: from its position and the area's box on screen (both CSS
 * pixels from the same origin, so the display's scale, the app's zoom and the graph's own size cancel out).
 */
export function pointerFraction(clientX: number, box: { left: number; width: number }, rtl = false): number {
  if (!(box.width > 0)) return 0
  const f = clamp((clientX - box.left) / box.width, 0, 1)
  return rtl ? 1 - f : f
}

/** The even pace's share at a moment, when the start is known. */
export const evenAt = (t: Timeline, at: number) => (t.startKnown ? r1(clamp(((at - t.start) / Math.max(1, t.end - t.start)) * 100, 0, 100)) : undefined)

/**
 * The moment a pointer at `at` settles on: itself (continuous), or in snap mode the nearest observation or now, when
 * one is within `tolerance` milliseconds (else itself, so the empty stretches still read).
 */
export function settle(t: Timeline, at: number, snap: boolean, tolerance: number): number {
  if (!snap) return at
  let best: number | undefined
  for (const m of [...t.samples.map(s => s.at), t.now]) if (best === undefined || Math.abs(m - at) < Math.abs(best - at)) best = m
  return best !== undefined && Math.abs(best - at) <= tolerance ? best : at
}

/** What the window's graph says at a moment (see the module comment). */
export function readAt(t: Timeline, at: number): Reading {
  const even = evenAt(t, at)
  if (at <= t.now) {
    let last: Sample | undefined
    for (const s of t.samples) {
      if (s.at > at) break
      last = s
    }
    if (!last) return { at, kind: "none", even }
    return { at, kind: last.at === at ? "recorded" : "held", used: last.used, observedAt: last.at, even }
  }
  const endPoint = t.projectionEnd
  const latest = t.samples.at(-1)
  if (!endPoint || !latest) return { at, kind: "none", even }
  // Past the moment the pace runs out, it stays used up until the reset.
  if (at > endPoint.at) return endPoint.used >= 100 && at <= t.end ? { at, kind: "projected", used: 100, even } : { at, kind: "none", even }
  const f = (at - t.now) / Math.max(1, endPoint.at - t.now)
  return { at, kind: "projected", used: r1(clamp(latest.used + (endPoint.used - latest.used) * f, 0, 100)), even }
}

/** Why a window has no graph over time, when it has none. */
export type NoHistory = "sample" | "no-reset" | "no-period"

/**
 * Why a window has no history to draw: a demonstration figure has none; a window without a reset time has no period;
 * one the server part has no period for has not been recorded yet.
 */
export function noHistory(w: { resetsAt?: number; usedPercent?: number }, period: Period | undefined, sample: boolean): NoHistory | undefined {
  if (sample && !period) return "sample"
  if (w.resetsAt === undefined || w.usedPercent === undefined) return "no-reset"
  if (!period) return "no-period"
  return undefined
}
