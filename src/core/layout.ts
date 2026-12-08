/**
 * How the bar gives way when the window is too narrow, as pure functions the bar applies to its measured cells.
 *
 * Every optional part of a cell (a label, a secondary figure, a countdown, a second gauge) belongs to a stage; every
 * cell has an overflow rank in the same scale. When the cells do not fit, the bar takes one step at a time in rank
 * order, measuring after each: countdowns and tertiary figures go, then every label at once, then secondary figures and
 * extra gauges; then low-priority cells move into the "…" menu; then the last details go (a provider's name in favour
 * of its mark, a percentage beside its gauge); then medium-priority cells move, then high ones. Within a step, cells
 * nearer the end of the bar give way before those nearer the start. A widget's own choices (see widget-options.ts)
 * shift its parts a stage earlier or later, or keep its cell in the bar longer.
 *
 * Figures reserve the width of their widest likely value (`ghostOf`), so a value that ticks from 9 % to 10 % or a
 * countdown from 9m to 10m does not push its neighbours.
 */

export type Priority = "high" | "medium" | "low"
/** When a widget's details give way: a stage earlier than others, as usual, a stage later, or only with the cell. */
export type Yield = "early" | "normal" | "late" | "never"
/** When a widget's whole cell moves to the overflow menu: by its priority, at another priority, or last of all. */
export type Keep = "auto" | "pinned" | Priority

/**
 * The stages in which parts give way: 0 countdowns and tertiary figures, 1 labels, 2 secondary figures and extra
 * gauges, 3 the last details (a provider's name in favour of its mark, a percentage beside its gauge).
 */
export type Stage = 0 | 1 | 2 | 3

const PRIORITY_WEIGHT: Record<Priority, number> = { low: 0, medium: 1, high: 2 }
const YIELD_SHIFT: Record<Exclude<Yield, "never">, number> = { early: -1, normal: 0, late: 1 }

/** The rank of a part that never gives way on its own: it leaves only with its cell. */
export const NEVER = Number.MAX_SAFE_INTEGER

/** The rank of one optional part; lower gives way first. */
export function shedRank(widget: { priority: Priority; yield?: Yield }, stage: Stage): number {
  const y = widget.yield ?? "normal"
  if (y === "never") return NEVER
  const band = stage + 1 + YIELD_SHIFT[y]
  return band * 10_000 + PRIORITY_WEIGHT[widget.priority] * 1_000
}

/**
 * The rank at which a whole cell moves to the overflow menu, in the same scale as `shedRank`: low-priority cells after
 * the secondary figures (stage 2) and before the last details (stage 3); medium and high ones after every detail;
 * pinned ones last of all.
 */
export const CELL_RANK: Record<Priority | "pinned", number> = { low: 35_000, medium: 60_000, high: 70_000, pinned: 90_000 }
export function overflowRank(priority: Priority, keep: Keep = "auto"): number {
  return CELL_RANK[keep === "auto" ? priority : keep]
}

export interface Rankable {
  readonly rank: number
  /** Position in the bar, left to right; ties give way from the end of the bar inwards. */
  readonly order: number
}

/** Parts or cells in the order they give way: ascending rank, then from the end of the bar. */
export function yieldOrder<T extends Rankable>(items: readonly T[]): T[] {
  return [...items].filter(i => i.rank < NEVER).sort((a, b) => a.rank - b.rank || b.order - a.order)
}

/**
 * Runs the fit against a measured layout. `overflow()` returns how many pixels the content exceeds the room by;
 * `shed`/`out` hide a part or move a cell, one step at a time, re-measuring after each. Returns what it did.
 */
export function fit<P extends Rankable, C extends Rankable>(io: {
  parts: readonly P[]
  cells: readonly C[]
  overflow(): number
  shed(part: P): void
  out(cell: C): void
}): { shed: P[]; out: C[]; overflow: number } {
  const shed: P[] = []
  const out: C[] = []
  if (io.overflow() <= 0) return { shed, out, overflow: 0 }
  const steps = [...io.parts.map(item => ({ item, cell: false })), ...io.cells.map(item => ({ item, cell: true }))]
    .filter(s => s.item.rank < NEVER)
    // Same rank: a part before a cell (hide a detail before removing a whole widget), then from the end of the bar.
    .sort((a, b) => a.item.rank - b.item.rank || Number(a.cell) - Number(b.cell) || b.item.order - a.item.order)
  for (const s of steps) {
    if (s.cell) {
      io.out(s.item as C)
      out.push(s.item as C)
    } else {
      io.shed(s.item as P)
      shed.push(s.item as P)
    }
    if (io.overflow() <= 0) return { shed, out, overflow: 0 }
  }
  return { shed, out, overflow: io.overflow() }
}

/**
 * A stand-in for the widest likely value, drawn invisibly under a figure so its width does not jump: every run of
 * digits becomes zeros, at least two, so 9 % reserves the room of 10 % and 9m that of 10m.
 */
export function ghostOf(text: string): string {
  return text.replace(/\d+/g, run => "0".repeat(Math.max(run.length, 2)))
}
