import { describe, expect, test } from "bun:test"
import { FIRST_DELAY_MS, IDLE_PAUSE_MS, MAX_BACKOFF_MS, NONE_RECHECK_MS, Scheduler, type TaskResult } from "../src/telemetry/scheduler"
import { fakeClock, settle } from "./clock"

const start = Date.UTC(2026, 11, 6, 12)
const MIN = 60_000

function setup() {
  const clock = fakeClock(start)
  let changes = 0
  const scheduler = new Scheduler({ now: clock.now, setTimeout: clock.setTimeout, clearTimeout: clock.clearTimeout, random: () => 0.5, changed: () => changes++ })
  return { clock, scheduler, changes: () => changes }
}

function task(id: string, minIntervalMs: number, results: TaskResult[], on = () => true) {
  const runs: number[] = []
  let active = 0
  let most = 0
  return {
    runs,
    most: () => most,
    task: {
      id,
      minIntervalMs,
      enabled: on,
      run: async () => {
        active++
        most = Math.max(most, active)
        runs.push(runs.length)
        await settle(2)
        active--
        return results[Math.min(runs.length - 1, results.length - 1)]!
      },
    },
  }
}

const ok: TaskResult = { state: "ok", reason: "ok" }

describe("scheduler", () => {
  test("runs each task after a short first delay, then on its own interval, one at a time", async () => {
    const { clock, scheduler } = setup()
    const a = task("a", 10 * MIN, [ok])
    const b = task("b", 15 * MIN, [ok])
    scheduler.add(a.task)
    scheduler.add(b.task)
    await clock.advance(FIRST_DELAY_MS + 2_000)
    expect(a.runs).toHaveLength(1)
    expect(b.runs).toHaveLength(1)
    expect(Math.max(a.most(), b.most())).toBe(1)
    expect(scheduler.health("a")).toMatchObject({ state: "ok", okAt: expect.any(Number) })
    // random() = 0.5 gives exactly the interval.
    await clock.advance(10 * MIN)
    expect(a.runs).toHaveLength(2)
    expect(b.runs).toHaveLength(1)
  })

  test("backs off exponentially after failures, honours retry-after and caps the wait", async () => {
    const { clock, scheduler } = setup()
    const a = task("a", 10 * MIN, [{ state: "error", reason: "http" }, { state: "error", reason: "http" }, { state: "error", reason: "throttled", retryAfterMs: 3 * 60 * MIN }])
    scheduler.add(a.task)
    await clock.advance(FIRST_DELAY_MS)
    expect(scheduler.health("a")!.nextAt! - clock.now()).toBe(10 * MIN)
    await clock.advance(10 * MIN)
    expect(scheduler.health("a")!.nextAt! - clock.now()).toBe(20 * MIN)
    // A window keeps asking, so the scheduler does not pause.
    scheduler.touch()
    await clock.advance(10 * MIN)
    scheduler.touch()
    await clock.advance(10 * MIN)
    // The provider asked for three hours, which is longer than the backoff cap.
    expect(scheduler.health("a")!.nextAt! - clock.now()).toBe(3 * 60 * MIN)
    expect(MAX_BACKOFF_MS).toBeLessThan(3 * 60 * MIN)
    // A manual refresh cannot override a provider's retry-after.
    await scheduler.poke(["a"], true)
    expect(a.runs).toHaveLength(3)
  })

  test("a source that does not apply is rechecked slowly", async () => {
    const { clock, scheduler } = setup()
    const a = task("a", 5 * MIN, [{ state: "none", reason: "not-connected" }])
    scheduler.add(a.task)
    await clock.advance(FIRST_DELAY_MS)
    expect(scheduler.health("a")).toMatchObject({ state: "none", reason: "not-connected" })
    expect(scheduler.health("a")!.nextAt! - clock.now()).toBe(NONE_RECHECK_MS)
  })

  test("pauses while nothing asks for figures and resumes at once when something does", async () => {
    const { clock, scheduler } = setup()
    const a = task("a", 5 * MIN, [ok])
    scheduler.add(a.task)
    await clock.advance(IDLE_PAUSE_MS + 10 * MIN)
    const before = a.runs.length
    await clock.advance(60 * MIN)
    expect(a.runs.length).toBe(before)
    expect(clock.pending()).toEqual([])
    scheduler.touch()
    await clock.advance(1)
    expect(a.runs.length).toBe(before + 1)
  })

  test("a manual refresh is honoured at most once a minute unless forced", async () => {
    const { clock, scheduler } = setup()
    const a = task("a", 10 * MIN, [ok])
    scheduler.add(a.task)
    await clock.advance(FIRST_DELAY_MS)
    await scheduler.poke()
    expect(a.runs).toHaveLength(1)
    await clock.advance(MIN)
    await scheduler.poke()
    expect(a.runs).toHaveLength(2)
    await scheduler.poke(["a"], true)
    expect(a.runs).toHaveLength(3)
  })

  test("a switched-off task never runs and says so; switching it on tries it soon", async () => {
    const { clock, scheduler, changes } = setup()
    let on = false
    const a = task("a", 10 * MIN, [ok], () => on)
    scheduler.add(a.task)
    await clock.advance(30 * MIN)
    expect(a.runs).toHaveLength(0)
    expect(scheduler.health("a")).toMatchObject({ state: "off" })
    on = true
    scheduler.update()
    expect(changes()).toBeGreaterThan(0)
    await clock.advance(FIRST_DELAY_MS)
    expect(a.runs).toHaveLength(1)
  })

  test("a throwing task is an error, and disposal stops everything", async () => {
    const { clock, scheduler } = setup()
    scheduler.add({ id: "x", minIntervalMs: MIN, enabled: () => true, run: async () => Promise.reject(new Error("boom")) })
    await clock.advance(FIRST_DELAY_MS)
    expect(scheduler.health("x")).toMatchObject({ state: "error", reason: "failed" })
    scheduler.dispose()
    expect(clock.pending()).toEqual([])
  })

  test("an off and on transition keeps the newest scheduled read when the old one completes", async () => {
    const { clock, scheduler } = setup()
    const pending = Promise.withResolvers<TaskResult>()
    let enabled = true
    let runs = 0
    scheduler.add({
      id: "fixture",
      minIntervalMs: MIN,
      enabled: () => enabled,
      run: async () => ++runs === 1 ? pending.promise : ok,
    })
    await clock.advance(FIRST_DELAY_MS)
    expect(runs).toBe(1)

    enabled = false
    scheduler.update()
    expect(scheduler.health("fixture")).toEqual({ state: "off", reason: "switched-off" })
    enabled = true
    scheduler.update()
    const resumed = scheduler.poke(["fixture"], true)
    expect(scheduler.health("fixture")).toMatchObject({ state: "idle", reason: "pending" })
    expect(runs).toBe(1)
    pending.resolve({ state: "error", reason: "throttled", retryAfterMs: 30 * MIN })
    await resumed

    expect(runs).toBe(2)
    expect(scheduler.health("fixture")).toMatchObject({ state: "ok", reason: "ok", okAt: clock.now(), nextAt: clock.now() + MIN })
    scheduler.dispose()
  })
})
