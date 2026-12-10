/**
 * How much of each allowance window has been used over its current period, from the figures this plugin already
 * records (no extra request of any kind), and where that pace leads by the reset.
 *
 * A period is the stretch up to one reset time. A sample is recorded when a window with a share and a reset time is
 * observed; a run of equal values keeps only its first and last sample, and a long period is thinned from its oldest
 * half, so a period never holds more than `MAX_SAMPLES`. A new period starts when the previous one has reset (an
 * observation at or after its reset time, or a later reset time with a lower share). Only the current period is kept.
 *
 * The projection assumes what a fixed window means: the share was 0 when the period began, so the pace so far is the
 * share used divided by the time elapsed. It is a straight line to the reset, capped at 100 %. Where the period's start
 * is not known (no window length), the pace is taken from the samples themselves, once they span long enough.
 */
import { evidenceTime, type AllowanceWindow, type WindowKind } from "./allowance"

export interface Sample {
  readonly at: number
  /** Share used, 0–100. */
  readonly used: number
}

export interface Period {
  readonly resetsAt: number
  /** When the period began, if the window's length is known. */
  readonly startsAt?: number
  readonly samples: readonly Sample[]
}

export const MAX_SAMPLES = 240
const MAX_PERIODS = 256
/** A reset time may move by this much between observations and still be the same period. */
const SAME_RESET_MS = 10 * 60_000
/** Nothing worth a graph: windows of a minute or less, and cooldowns. */
const NO_HISTORY: ReadonlySet<WindowKind> = new Set(["minute", "cooldown"])
const KIND_MS: Partial<Record<WindowKind, number>> = { "five-hour": 5 * 3_600_000, daily: 86_400_000, weekly: 7 * 86_400_000 }

/** The window's length, when reported or implied by its kind. */
export function lengthOf(w: Pick<AllowanceWindow, "kind" | "windowSeconds">): number | undefined {
  if (w.windowSeconds !== undefined && w.windowSeconds > 0) return w.windowSeconds * 1000
  return KIND_MS[w.kind]
}

/**
 * What a view draws after reading the history again: each window's period as just read, or, where the read brought
 * none for a window (it failed, or the window is new to the server part), the period the view already had, while that
 * is still the window's current period (not reset, its reset where the window's is). So a read never takes a graph
 * away for a moment, and a period that has reset is never drawn against the next one.
 */
export function carryPeriods(
  had: Readonly<Record<string, Period>> | undefined,
  read: Readonly<Record<string, Period>>,
  windows: readonly Observed[],
  now: number,
): Record<string, Period> {
  const out: Record<string, Period> = { ...read }
  if (!had) return out
  for (const w of windows) {
    const p = had[w.id]
    if (out[w.id] || !p || w.resetsAt === undefined) continue
    if (periodFits(p, w, now) && Math.abs(p.resetsAt - w.resetsAt) <= SAME_RESET_MS) out[w.id] = p
  }
  return out
}

/** What of a window decides whether a period is still its own. */
type Observed = Pick<AllowanceWindow, "id" | "resetsAt"> & Partial<Pick<AllowanceWindow, "observedAt" | "providerObservedAt" | "usedPercent">>

/**
 * Whether an observation of a window begins a new period after `p`: it was made at or after the period's reset, or the
 * window's reset moved on by more than a reading's drift while its share fell. The server part records history by this
 * rule (UsageHistory.record), and a view draws a period only while it holds (periodFits).
 */
export function startsNewPeriod(p: Pick<Period, "resetsAt" | "samples">, w: Omit<Observed, "id">): boolean {
  if (w.resetsAt === undefined) return false
  const at = evidenceTime(w)
  const last = p.samples.at(-1)
  const used = w.usedPercent === undefined ? undefined : Math.min(100, Math.max(0, w.usedPercent))
  return (at !== undefined && at >= p.resetsAt) || (w.resetsAt - p.resetsAt > SAME_RESET_MS && last !== undefined && used !== undefined && used < last.used)
}

/** Whether a period is still a window's current one: not over by `now`, and not ended by the window's latest figures. */
export const periodFits = (p: Pick<Period, "resetsAt" | "samples">, w: Omit<Observed, "id">, now: number): boolean => w.resetsAt !== undefined && w.resetsAt > now && p.resetsAt > now && !startsNewPeriod(p, w)

/** Whether a window can have history: a share, a reset time, and a period longer than a few minutes. */
export function charted(w: AllowanceWindow): boolean {
  return w.usedPercent !== undefined && w.resetsAt !== undefined && !NO_HISTORY.has(w.kind) && (lengthOf(w) ?? Infinity) > 10 * 60_000
}

interface Mutable {
  resetsAt: number
  startsAt?: number
  samples: Sample[]
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)

export class UsageHistory {
  private readonly periods = new Map<string, Mutable>()

  constructor(saved?: unknown) {
    this.restore(saved)
  }

  /** Records one observation of a window under a key (provider, account, window); true when anything changed. */
  record(key: string, w: AllowanceWindow): boolean {
    if (!charted(w)) return false
    const used = Math.min(100, Math.max(0, w.usedPercent!))
    const resetsAt = w.resetsAt!
    const at = evidenceTime(w)
    if (!finite(at) || !finite(resetsAt) || !finite(w.usedPercent) || resetsAt <= at) return false
    const length = lengthOf(w)
    let p = this.periods.get(key)
    const previous = p?.samples.at(-1)
    if (previous && at <= previous.at) return false
    const reset = p !== undefined && startsNewPeriod(p, w)
    if (!p || reset) {
      if (!p && this.periods.size >= MAX_PERIODS) this.evict()
      p = { resetsAt, startsAt: length !== undefined ? resetsAt - length : undefined, samples: [] }
      this.periods.set(key, p)
    } else if (resetsAt !== p.resetsAt) {
      // The same period, its reset time read again a little differently: the latest reading is the best.
      p.resetsAt = resetsAt
      if (length !== undefined) p.startsAt = resetsAt - length
    }
    const s = p.samples
    const prev = s.at(-1)
    // A run of equal values keeps its first and last sample: move the last one on.
    if (prev && prev.used === used && s.length >= 2 && s[s.length - 2]!.used === used) s[s.length - 1] = { at, used }
    else s.push({ at, used })
    if (s.length > MAX_SAMPLES) thin(s)
    return true
  }

  /** Discards the series when the current figure was withdrawn or its source or scope changed. */
  forget(key: string) {
    this.periods.delete(key)
  }

  /** The current period of a key, if it has not reset by `now`. */
  get(key: string, now: number): Period | undefined {
    const p = this.periods.get(key)
    return p && p.resetsAt > now ? { resetsAt: p.resetsAt, startsAt: p.startsAt, samples: [...p.samples] } : undefined
  }

  /** Every current period whose key starts with a prefix, by the rest of its key. */
  under(prefix: string, now: number): Record<string, Period> {
    const out: Record<string, Period> = {}
    for (const key of this.periods.keys()) {
      if (!key.startsWith(prefix)) continue
      const p = this.get(key, now)
      if (p) out[key.slice(prefix.length)] = p
    }
    return out
  }

  /** Drops periods that have reset, and those the predicate rejects. */
  prune(now: number, keep: (key: string) => boolean = () => true) {
    for (const [key, p] of this.periods) if (p.resetsAt <= now || !keep(key)) this.periods.delete(key)
  }

  serialize(now: number, keep: (key: string) => boolean = () => true) {
    this.prune(now)
    const out: Record<string, Period> = {}
    for (const [key, p] of this.periods) if (keep(key)) out[key] = p
    return out
  }

  private evict() {
    let oldest: [string, Mutable] | undefined
    for (const item of this.periods) if (!oldest || item[1].resetsAt < oldest[1].resetsAt) oldest = item
    if (oldest) this.periods.delete(oldest[0])
  }

  private restore(saved: unknown) {
    if (!isObj(saved)) return
    for (const [key, raw] of Object.entries(saved).slice(0, MAX_PERIODS)) {
      if (!isObj(raw) || !finite(raw.resetsAt) || !Array.isArray(raw.samples)) continue
      const samples: Sample[] = []
      for (const s of raw.samples.slice(-MAX_SAMPLES)) {
        if (!isObj(s) || !finite(s.at) || !finite(s.used)) continue
        if (samples.length && s.at <= samples.at(-1)!.at) continue
        samples.push({ at: s.at, used: Math.min(100, Math.max(0, s.used)) })
      }
      if (samples.length === 0) continue
      this.periods.set(key, { resetsAt: raw.resetsAt, startsAt: finite(raw.startsAt) && raw.startsAt < raw.resetsAt ? raw.startsAt : undefined, samples })
    }
  }
}

/** Removes every second sample from the older half, keeping the first. */
function thin(s: Sample[]) {
  const half = Math.floor(s.length / 2)
  const older = s.slice(0, half).filter((_, i) => i % 2 === 0)
  s.splice(0, half, ...older)
}

/** Parses a period sent by the server part; anything malformed is dropped. */
export function parsePeriods(value: unknown): Record<string, Period> {
  return new UsageHistory(value).serialize(-Infinity)
}

export interface Projection {
  /** The pace so far, share per millisecond. */
  readonly rate: number
  /** The share used by the reset at that pace, capped at 100. */
  readonly atReset: number
  /** When the share reaches 100 % at that pace, if before the reset. */
  readonly runsOutAt?: number
  /** The share an even pace would have used by now. */
  readonly even?: number
}

/** Where the pace so far leads by the reset; undefined while there is too little to go on. */
export function project(period: Period, used: number, now: number): Projection | undefined {
  if (now >= period.resetsAt) return undefined
  let rate: number | undefined
  if (period.startsAt !== undefined && now > period.startsAt) {
    const elapsed = now - period.startsAt
    // Too early in the period to say anything about its pace.
    if (elapsed < Math.min(15 * 60_000, (period.resetsAt - period.startsAt) * 0.02)) return undefined
    rate = used / elapsed
  } else {
    const first = period.samples[0]
    if (!first || now - first.at < 15 * 60_000) return undefined
    rate = Math.max(0, used - first.used) / (now - first.at)
  }
  const atReset = Math.min(100, used + rate * (period.resetsAt - now))
  const runsOutAt = rate > 0 && used < 100 && atReset >= 100 ? now + (100 - used) / rate : used >= 100 ? now : undefined
  const even = period.startsAt !== undefined ? Math.min(100, ((now - period.startsAt) / (period.resetsAt - period.startsAt)) * 100) : undefined
  return { rate, atReset, runsOutAt, even }
}
