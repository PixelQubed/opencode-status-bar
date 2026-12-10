/**
 * One scheduler for every source that has to ask for its figures. One request at a time, each source no more often
 * than its own interval (with a little jitter so sources do not line up), exponential backoff after a failure that
 * honours a provider's `retry-after`, a slow recheck for a source that does not apply, and a pause while nothing has
 * asked for figures for 15 minutes. A manual refresh is honoured at most once a minute per source. One timer in all.
 * Clock and timers are injected so it is tested without waiting.
 */
import type { SourceReason, SourceState } from "../core/telemetry"

export interface TaskResult {
  readonly state: "ok" | "none" | "error"
  readonly reason: SourceReason
  readonly detail?: string
  /** The provider asked for this long before the next attempt. */
  readonly retryAfterMs?: number
}

export interface Task {
  readonly id: string
  readonly minIntervalMs: number
  /** How soon a source that does not apply is looked at again (default NONE_RECHECK_MS). */
  readonly noneRecheckMs?: number
  enabled(): boolean
  run(): Promise<TaskResult>
}

export interface TaskHealth {
  readonly state: SourceState
  readonly reason: SourceReason
  readonly detail?: string
  readonly at?: number
  readonly okAt?: number
  readonly nextAt?: number
}

export interface SchedulerDeps {
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  random(): number
  /** Called when any task's health changed. */
  changed(): void
}

export const IDLE_PAUSE_MS = 15 * 60_000
export const MANUAL_GAP_MS = 60_000
export const MAX_BACKOFF_MS = 60 * 60_000
export const NONE_RECHECK_MS = 30 * 60_000
export const FIRST_DELAY_MS = 3_000
const STAGGER_MS = 1_500

interface Slot {
  task: Task
  nextAt: number
  lastRunAt?: number
  failures: number
  /** No attempt before this, whatever is asked: a provider's retry-after. */
  notBefore?: number
  health: TaskHealth
  on: boolean
  generation: number
}

export class Scheduler {
  private readonly slots = new Map<string, Slot>()
  private timer: unknown
  private running: Promise<void> | undefined
  private lastContact: number
  private disposed = false

  constructor(private readonly deps: SchedulerDeps) {
    this.lastContact = deps.now()
  }

  add(task: Task) {
    const now = this.deps.now()
    const on = task.enabled()
    this.slots.set(task.id, { task, nextAt: now + FIRST_DELAY_MS + this.slots.size * STAGGER_MS, failures: 0, on, generation: 0, health: on ? { state: "idle", reason: "pending" } : { state: "off", reason: "switched-off" } })
    this.arm()
  }

  health(id: string): TaskHealth | undefined {
    return this.slots.get(id)?.health
  }

  /** Something asked for figures: keep reading, and resume at once after a pause. */
  touch() {
    const paused = this.paused()
    this.lastContact = this.deps.now()
    if (paused) this.arm()
  }

  /** Re-reads every task's switch (a user's change, so it also counts as contact); a task switched on is tried soon. */
  update() {
    const now = this.deps.now()
    this.lastContact = now
    let changed = false
    for (const slot of this.slots.values()) {
      const on = slot.task.enabled()
      if (on === slot.on) continue
      slot.on = on
      slot.generation++
      changed = true
      if (on) {
        slot.nextAt = now + FIRST_DELAY_MS
        slot.failures = 0
        slot.health = { state: "idle", reason: "pending", nextAt: slot.nextAt }
      } else {
        slot.health = { state: "off", reason: "switched-off" }
      }
    }
    if (changed) this.deps.changed()
    this.arm()
  }

  /**
   * Runs the given tasks (all by default) now, unless one ran within the last minute or a provider asked to wait;
   * `force` skips the minute (a changed setting or account must be tried at once). Resolves once they have run.
   */
  async poke(ids?: readonly string[], force = false): Promise<void> {
    if (this.disposed) return
    const now = this.deps.now()
    this.lastContact = now
    for (const slot of this.slots.values()) {
      if (!slot.on || (ids && !ids.includes(slot.task.id))) continue
      if (slot.notBefore !== undefined && slot.notBefore > now) continue
      if (!force && slot.lastRunAt !== undefined && now - slot.lastRunAt < MANUAL_GAP_MS) continue
      slot.nextAt = now
    }
    if (this.running) await this.running
    await this.tick()
  }

  dispose() {
    this.disposed = true
    this.clear()
  }

  private paused() {
    return this.deps.now() - this.lastContact > IDLE_PAUSE_MS
  }

  private clear() {
    if (this.timer !== undefined) this.deps.clearTimeout(this.timer)
    this.timer = undefined
  }

  private arm() {
    this.clear()
    if (this.disposed || this.running || this.paused()) return
    let next: number | undefined
    for (const slot of this.slots.values()) if (slot.on && (next === undefined || slot.nextAt < next)) next = slot.nextAt
    if (next === undefined) return
    this.timer = this.deps.setTimeout(() => {
      this.timer = undefined
      void this.tick()
    }, Math.max(0, next - this.deps.now()))
  }

  private tick(): Promise<void> {
    if (this.running) return this.running
    this.clear()
    this.running = (async () => {
      // One at a time, earliest first, until nothing is due.
      for (;;) {
        if (this.disposed || this.paused()) break
        const now = this.deps.now()
        const due = [...this.slots.values()].filter(s => s.on && s.nextAt <= now).sort((a, b) => a.nextAt - b.nextAt)[0]
        if (!due) break
        await this.runOne(due)
      }
    })().finally(() => {
      this.running = undefined
      this.arm()
    })
    return this.running
  }

  private async runOne(slot: Slot) {
    const generation = slot.generation
    const at = this.deps.now()
    slot.lastRunAt = at
    let result: TaskResult
    try {
      result = await slot.task.run()
    } catch {
      result = { state: "error", reason: "failed" }
    }
    if (this.disposed || generation !== slot.generation) return
    const now = this.deps.now()
    const interval = slot.task.minIntervalMs
    slot.notBefore = undefined
    if (result.state === "ok") {
      slot.failures = 0
      slot.nextAt = now + Math.round(interval * (0.9 + 0.2 * this.deps.random()))
      slot.health = { state: "ok", reason: "ok", detail: result.detail, at, okAt: at, nextAt: slot.nextAt }
    } else if (result.state === "none") {
      slot.failures = 0
      slot.nextAt = now + Math.max(interval, slot.task.noneRecheckMs ?? NONE_RECHECK_MS)
      slot.health = { state: "none", reason: result.reason, detail: result.detail, at, okAt: slot.health.okAt, nextAt: slot.nextAt }
    } else {
      slot.failures++
      const backoff = Math.min(MAX_BACKOFF_MS, interval * 2 ** (slot.failures - 1))
      const wait = Math.max(backoff, result.retryAfterMs ?? 0)
      if (result.retryAfterMs !== undefined) slot.notBefore = now + result.retryAfterMs
      slot.nextAt = now + wait
      slot.health = { state: "error", reason: result.reason, detail: result.detail, at, okAt: slot.health.okAt, nextAt: slot.nextAt }
    }
    this.deps.changed()
  }
}
