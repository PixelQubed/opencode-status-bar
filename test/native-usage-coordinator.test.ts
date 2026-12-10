import { expect, test } from "bun:test"
import { NativeUsageCoordinator } from "../src/telemetry/native-usage-coordinator"

const sameCredential = "a".repeat(32)
const differentCredential = "b".repeat(32)

function fixture() {
  let now = 0
  let sequence = 0
  let timers = new Map<number, { at: number; fn: () => void }>()
  const clock = {
    now: () => now,
    setTimeout(fn: () => void, delay: number) {
      timers.set(++sequence, { at: now + delay, fn })
      return sequence
    },
    clearTimeout(key: unknown) { timers.delete(key as number) },
  }
  function tick(ms: number) {
    now += ms
    const due = [...timers].filter(([, entry]) => entry.at <= now)
    timers = new Map([...timers].filter(([, entry]) => entry.at > now))
    for (const [, entry] of due) entry.fn()
  }
  return { coordinator: new NativeUsageCoordinator(clock, () => `permit-${++sequence}`), tick }
}

test("one server-wide permit joins callers from different directories and preserves the original time", async () => {
  const { coordinator, tick } = fixture()
  const first = await coordinator.acquire(sameCredential, "due")
  expect(first.kind).toBe("granted")
  if (first.kind !== "granted") return
  const second = coordinator.acquire(sameCredential, "explicit")
  tick(1_500)
  const reading = coordinator.complete(sameCredential, first.permit, { kind: "refreshed", limits: { percent: 20 } })
  if (!reading) throw new Error("Expected a confirmed reading from the permit holder")
  expect(reading).toEqual({ observedAt: 1_500, limits: { percent: 20 } })
  expect(await second).toEqual({ kind: "shared", reading })
  tick(500)
  expect(await coordinator.acquire(sameCredential, "explicit")).toEqual({ kind: "shared", reading })
  expect(coordinator.complete(sameCredential, first.permit, { kind: "refreshed", limits: {} })).toBeUndefined()

  tick(60_000)
  const later = await coordinator.acquire(sameCredential, "explicit")
  if (later.kind !== "granted") throw new Error("Expected an unrelated fresh permit after the cooldown")
  tick(1)
  expect(coordinator.complete(sameCredential, later.permit, { kind: "refreshed", limits: reading.limits })).toEqual({
    observedAt: 62_001, limits: { percent: 20 },
  })
})

test("separate accounts and separately hosted coordinators grant independently", async () => {
  const first = fixture().coordinator
  const second = fixture().coordinator
  expect((await first.acquire(sameCredential, "due")).kind).toBe("granted")
  expect((await first.acquire(differentCredential, "due")).kind).toBe("granted")
  expect((await second.acquire(sameCredential, "due")).kind).toBe("granted")
  first.dispose()
  second.dispose()
})

test("expiry, lost follower and disposal release in-flight waiters; expired results do not publish", async () => {
  const { coordinator, tick } = fixture()
  const first = await coordinator.acquire(sameCredential, "due")
  if (first.kind !== "granted") throw new Error("Expected the first permit")
  const lost = new AbortController()
  const cancelled = coordinator.acquire(sameCredential, "explicit", lost.signal)
  const waiting = coordinator.acquire(sameCredential, "explicit")
  lost.abort()
  expect(await cancelled).toEqual({ kind: "unavailable" })
  tick(20_000)
  expect(await waiting).toEqual({ kind: "wait", retryAt: 60_000 })
  expect(coordinator.complete(sameCredential, first.permit, { kind: "refreshed", limits: {} })).toBeUndefined()
  tick(40_000)
  expect((await coordinator.acquire(sameCredential, "explicit")).kind).toBe("granted")
  const shutdown = coordinator.acquire(sameCredential, "explicit")
  coordinator.dispose()
  expect(await shutdown).toEqual({ kind: "unavailable" })
})

test("auth invalidation clears shared data and fences the outstanding permit", async () => {
  const { coordinator, tick } = fixture()
  const first = await coordinator.acquire(sameCredential, "explicit")
  if (first.kind !== "granted") throw new Error("Expected a permit")
  const follower = coordinator.acquire(sameCredential, "explicit")
  coordinator.invalidate()
  expect(await follower).toEqual({ kind: "unavailable" })
  expect(await coordinator.acquire(sameCredential, "due")).toEqual({ kind: "unavailable" })
  expect(coordinator.complete(sameCredential, first.permit, { kind: "refreshed", limits: {} })).toBeUndefined()
  expect((await coordinator.acquire(sameCredential, "explicit")).kind).toBe("wait")
  tick(60_000)
  expect((await coordinator.acquire(sameCredential, "explicit")).kind).toBe("granted")
  coordinator.dispose()
})
