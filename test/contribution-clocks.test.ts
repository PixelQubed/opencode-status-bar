import { describe, expect, test } from "bun:test"
import { CONTRIBUTION_LIMITS, opaque, type Contribution } from "../src/core/public"
import { RETENTION_MS } from "../src/core/store"
import { TelemetryService } from "../src/telemetry/service"
import { fakeClock } from "./clock"

const start = Date.UTC(2026, 11, 10, 12)
const providerID = "claude-test"
const accountKey = "contrib:fixture-claude:default"
const snapshot = {
  contract: 1,
  contributor: "fixture-claude",
  providerID,
  account: { key: "default", label: "Fixture profile" },
  windows: [
    { id: "primary", kind: "five-hour", basis: "reported", usedPercent: 37, resetsAt: start + 7_200_000 },
    { id: "secondary", kind: "weekly", basis: "reported", usedPercent: 13, resetsAt: start + 86_400_000 },
  ],
  balances: [{ id: "credits", currency: "credits", basis: "reported", amount: 52 }],
  throttle: { retryAfterMs: 12_000 },
  ttlMs: 60_000,
} as const satisfies Contribution

async function setup(location?: string) {
  const clock = fakeClock(start)
  const service = new TelemetryService({
    location,
    load: async () => undefined,
    save: async () => {},
    providers: async () => [],
    integrations: async () => [],
    active: async () => undefined,
    secret: async () => undefined,
    fetch: async () => { throw new Error("unexpected provider fetch") },
    binary: () => undefined,
    stamp: () => undefined,
    run: async () => { throw new Error("unexpected CLI launch") },
    hash: opaque,
    bridge: { read: async () => undefined, prepare: async () => "" },
    version: "fixture",
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    random: () => 0.5,
    emit: () => {},
  }, true)
  await service.start()
  const entry = (key = accountKey) => service.state().providers.find(p => p.providerID === providerID && p.account.key === key)
  const source = () => service.telemetry().sources.find(s => s.id === "contrib:fixture-claude")
  return { service, clock, entry, source }
}

test("retained public account scopes are stable within a location and absent for anonymous readings", async () => {
  const first = await setup("fixture/first")
  const other = await setup("fixture/other")
  for (const { service } of [first, other]) {
    service.publish(snapshot)
    service.publish({ ...snapshot, account: undefined })
  }
  const verified = (service: TelemetryService) => service.telemetry().providers.find(p => !p.account.unverified)!.account
  const a = verified(first.service)
  expect(a.scopeID).toMatch(/^[0-9a-f]{64}$/)
  expect(verified(first.service).scopeID).toBe(a.scopeID)
  expect(verified(other.service).id).toBe(a.id)
  expect(verified(other.service).scopeID).not.toBe(a.scopeID)
  expect(first.service.telemetry().providers.find(p => p.account.unverified)?.account.scopeID).toBeUndefined()
  await Promise.all([first.service.dispose(), other.service.dispose()])
})

describe("contribution receipts and evidence", () => {
  test("equal undated snapshots extend lifetime but leave every evidence clock and history alone", async () => {
    const { service, clock, entry, source } = await setup()
    expect(service.publish(snapshot).accepted).toBe(true)
    const original = entry()
    const originalHistory = service.history(providerID, accountKey)
    expect(originalHistory["fixture-claude:primary"]?.samples).toEqual([{ at: start, used: 37 }])

    await clock.advance(58_000)
    expect(service.publish({ ...snapshot, windows: [...snapshot.windows].reverse() }).accepted).toBe(true)
    expect(source()).toMatchObject({ at: clock.now(), okAt: clock.now() })
    await clock.advance(4_000)
    expect(entry()).toEqual(original)
    expect(service.history(providerID, accountKey)).toEqual(originalHistory)
    await clock.advance(57_000)
    expect(entry()).toBeUndefined()
    await service.dispose()
  })

  test("undated changes date each normalised figure independently and can retire a contributed throttle", async () => {
    const { service, clock, entry } = await setup()
    expect(service.publish(snapshot).accepted).toBe(true)
    service.observeResponse(providerID, [["retry-after", "5"]], 429, "fixture-model")
    expect(service.state().providers.find(row => row.account.key.startsWith("unbound:"))?.throttle).toMatchObject({ at: start, retryAfterMs: 5000 })

    await clock.advance(4_000)
    const changedWindow = { ...snapshot.windows[1], usedPercent: 27 }
    expect(service.publish({ ...snapshot, windows: [snapshot.windows[0], changedWindow] }).accepted).toBe(true)
    expect(entry()).toMatchObject({
      updatedAt: clock.now(),
      windows: [{ usedPercent: 37, observedAt: start, retrievedAt: start }, { usedPercent: 27, observedAt: clock.now(), retrievedAt: clock.now() }],
      balances: [{ amount: 52, observedAt: start, retrievedAt: start }],
      throttle: { at: start, retryAfterMs: 12_000 },
    })
    expect(service.history(providerID, accountKey)["fixture-claude:primary"]?.samples).toEqual([{ at: start, used: 37 }])

    await clock.advance(4_000)
    expect(service.publish({ ...snapshot, windows: [snapshot.windows[0], changedWindow], balances: [{ ...snapshot.balances[0], amount: 32 }], throttle: { retryAfterMs: 18_000 } }).accepted).toBe(true)
    expect(entry()).toMatchObject({ balances: [{ amount: 32, observedAt: clock.now() }], throttle: { at: clock.now(), retryAfterMs: 18_000 } })

    await clock.advance(4_000)
    expect(service.publish({ ...snapshot, windows: [snapshot.windows[0], changedWindow], balances: [{ ...snapshot.balances[0], amount: 32 }], throttle: undefined }).accepted).toBe(true)
    expect(entry()?.throttle).toBeUndefined()
    expect(service.state().providers.find(row => row.account.key.startsWith("unbound:"))?.throttle).toMatchObject({ at: start, retryAfterMs: 5000 })
    await service.dispose()
  })

  test("a fresh explicit time advances equal figures; delayed or replayed data cannot replace them or renew TTL", async () => {
    const { service, clock, entry, source } = await setup()
    expect(service.publish({ ...snapshot, observedAt: start }).accepted).toBe(true)
    await clock.advance(4_000)
    const observedAt = start + 3000
    expect(service.publish({ ...snapshot, observedAt }).accepted).toBe(true)
    const latest = entry()
    expect(latest).toMatchObject({ updatedAt: observedAt, throttle: { at: observedAt }, windows: [{ observedAt, retrievedAt: clock.now() }, { observedAt, retrievedAt: clock.now() }], balances: [{ observedAt, retrievedAt: clock.now() }] })
    expect(service.history(providerID, accountKey)["fixture-claude:primary"]?.samples).toEqual([{ at: start, used: 37 }, { at: observedAt, used: 37 }])
    await clock.advance(55_000)
    expect(service.publish({ ...snapshot, observedAt, ttlMs: 120_000 })).toEqual({ accepted: false, reason: "observed-at" })
    expect(service.publish({ ...snapshot, observedAt: start + 1000, windows: [{ ...snapshot.windows[0], usedPercent: 80 }], ttlMs: 120_000 })).toEqual({ accepted: false, reason: "observed-at" })
    expect(entry()).toEqual(latest)
    expect(source()).toMatchObject({ state: "error", reason: "rejected", okAt: start + 4000 })
    await clock.advance(6_000)
    expect(entry()).toBeUndefined()
    expect(service.publish({ ...snapshot, observedAt })).toEqual({ accepted: false, reason: "observed-at" })
    expect(entry()).toBeUndefined()
    await service.dispose()
  })

  test("a future-skewed caller timestamp cannot create evidence again as the local clock catches up", async () => {
    const { service, clock, entry } = await setup()
    const observedAt = start + 20_000
    expect(service.publish({ ...snapshot, observedAt }).accepted).toBe(true)
    expect(entry()).toMatchObject({ updatedAt: start, windows: [{ observedAt: start }, { observedAt: start }] })
    await clock.advance(5000)
    expect(service.publish(snapshot).accepted).toBe(true)
    await clock.advance(20_000)
    expect(service.publish({ ...snapshot, observedAt })).toEqual({ accepted: false, reason: "observed-at" })
    expect(entry()?.updatedAt).toBe(start)
    await service.dispose()
  })

  test("an unexpired scope with pruned figures needs new explicit evidence", async () => {
    const { service, clock, entry } = await setup()
    const ttlMs = CONTRIBUTION_LIMITS.maxTtlMs
    const unexpired = { ...snapshot, ttlMs }
    expect(service.publish(unexpired).accepted).toBe(true)
    for (let elapsed = ttlMs / 2; elapsed < RETENTION_MS; elapsed += ttlMs / 2) {
      clock.set(start + elapsed)
      expect(service.publish(unexpired).accepted).toBe(true)
    }
    clock.set(start + RETENTION_MS - 4000)
    const latest = { ...unexpired, balances: [{ ...snapshot.balances[0], amount: 15 }] }
    expect(service.publish(latest).accepted).toBe(true)
    clock.set(start + RETENTION_MS + 1)
    expect(entry()).toMatchObject({ windows: [], balances: [{ amount: 15 }], throttle: undefined })
    expect(service.publish(latest)).toEqual({ accepted: false, reason: "observed-at" })
    expect(service.publish({ ...latest, observedAt: clock.now() - 5000 })).toEqual({ accepted: false, reason: "observed-at" })
    expect(service.publish({ ...latest, observedAt: clock.now() }).accepted).toBe(true)
    expect(entry()?.windows.map(window => window.observedAt)).toEqual([clock.now(), clock.now()])
    await service.dispose()
  })

  test("live publisher scopes are bounded and lapsed ones release the capacity", async () => {
    const { service, clock } = await setup()
    for (let n = 0; n < CONTRIBUTION_LIMITS.scopes; n++) {
      expect(service.publish({ ...snapshot, account: { key: `profile-${n}` } }).accepted).toBe(true)
    }
    expect(service.publish(snapshot)).toEqual({ accepted: false, reason: "too-many" })
    clock.set(start + snapshot.ttlMs + 1)
    expect(service.publish(snapshot).accepted).toBe(true)
    expect(service.telemetry().providers).toHaveLength(1)
    await service.dispose()
  })

  test("unattested submissions remain source-local and cannot add history to an attested account", async () => {
    const { service, entry } = await setup()
    expect(service.publish(snapshot).accepted).toBe(true)
    expect(service.publish({ ...snapshot, account: undefined }).accepted).toBe(true)
    expect(service.publish({ ...snapshot, account: { ...snapshot.account, unverified: true } }).accepted).toBe(true)
    expect(entry()?.account.unverified).toBeUndefined()
    for (const key of ["contrib:fixture-claude:!", "contrib:fixture-claude:!default"]) {
      expect(entry(key)).toMatchObject({ current: true, account: { unverified: true } })
      expect(service.history(providerID, key)).toEqual({})
    }
    expect(service.history(providerID, accountKey)["fixture-claude:primary"]?.samples).toHaveLength(1)
    const accounts = service.telemetry().providers.map(p => p.account)
    expect(new Set(accounts.map(a => a.id)).size).toBe(3)
    expect(accounts.filter(a => a.unverified)).toHaveLength(2)
    expect(accounts.find(a => !a.unverified)).toMatchObject({ current: true, label: "Fixture profile" })
    await service.dispose()
  })
})
