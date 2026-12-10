import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { PREVIOUS_STORE_KEY, SETTINGS_KEY, STORE_KEY, TelemetryService, type Connection, type ServiceDeps } from "../src/telemetry/service"
import { nativeConnectionKey } from "../src/telemetry/native-usage-coordinator"
import { fakeClock, settle } from "./clock"

const start = Date.UTC(2026, 11, 10, 12)
const a = { type: "credential", id: "A", label: "Same label", method: "key" } as const
const b = { type: "credential", id: "B", label: "Same label", method: "key" } as const

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(done => { resolve = done })
  return { promise, resolve }
}

function fixture(overrides: Partial<ServiceDeps> = {}, storage: Record<string, unknown> = {}) {
  const clock = fakeClock(start)
  const deps: ServiceDeps = {
    load: async key => storage[key] ?? (key === SETTINGS_KEY ? { endpoints: false, cli: false } : undefined),
    save: async (key, value) => { storage[key] = value },
    providers: async () => [],
    integrations: async () => [],
    active: async () => undefined,
    secret: async () => { throw new Error("unconfigured credential fixture") },
    fetch: async () => { throw new Error("fixture is offline") },
    binary: () => undefined,
    stamp: () => undefined,
    run: async () => { throw new Error("fixture cannot spawn") },
    hash: value => createHash("sha256").update(value).digest("hex"),
    bridge: { read: async () => undefined, prepare: async () => { throw new Error("fixture cannot write a bridge") } },
    version: "1.1.1",
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    random: () => 0.5,
    emit: () => undefined,
    ...overrides,
  }
  return { clock, storage, service: new TelemetryService(deps, true) }
}

const router = { id: "openrouter", integrationID: "openrouter" }
const routerReply = (remaining: number) => Response.json({ data: { limit: 100, limit_remaining: remaining, limit_reset: "monthly" } })
const limits = (percent: number) => ({ workspace: { id: "team", name: "Team" }, go: { rolling: { percent, resetsAt: start + 3_600_000 } } })
const goWindow = "opencode-go:rolling"

test("pausing endpoint retrieval hides the current reading and preserves its account history across restart", async () => {
  const storage: Record<string, unknown> = { [SETTINGS_KEY]: { endpoints: true, cli: false } }
  const deps: Partial<ServiceDeps> = {
    providers: async () => [router], active: async id => id === router.id ? a : undefined,
    secret: async () => ({ type: "key", secret: "fictional" }), fetch: async () => routerReply(42),
  }
  const { service } = fixture(deps, storage)
  await service.start()
  await service.refresh()
  const key = service.state().providers.find(p => p.providerID === router.id)!.account.key
  const original = service.history(router.id, key)
  expect(Object.keys(original)).toContain("openrouter:key-limit")
  await service.setSources({ endpoints: false })
  expect(service.history(router.id)).toEqual({})
  expect(service.history(router.id, key)).toEqual(original)
  await service.dispose()
  const reopened = fixture(deps, storage).service
  await reopened.start()
  expect(reopened.state().providers.some(p => p.providerID === router.id)).toBe(false)
  expect(reopened.history(router.id, key)).toEqual(original)
  await reopened.setSources({ endpoints: true })
  expect(reopened.history(router.id, key)).toEqual(original)
  await reopened.dispose()
})

test("a failed host read or an unfamiliar history format preserves the stored bytes through disposal", async () => {
  const future = { version: 4, history: ["recoverable fixture"] }
  for (const fails of [true, false]) {
    const storage = { [STORE_KEY]: future }
    const { service, clock } = fixture({ load: async key => {
      if (key !== STORE_KEY) return undefined
      if (fails) throw new Error("storage temporarily unavailable")
      return future
    } }, storage)
    await service.start()
    service.observeResponse("example", new Headers({ "x-ratelimit-limit-requests": "8", "x-ratelimit-remaining-requests": "4" }), 200, undefined)
    await clock.advance(8_000)
    await service.dispose()
    expect(storage[STORE_KEY]).toBe(future)
  }
})

async function native(service: TelemetryService, observedAt: number, value: ReturnType<typeof limits> | null, freshness = "refreshed", generation = service.state().nativeGeneration, origin: Connection = a) {
  const input = { kind: "opencode-usage", freshness, observedAt, limits: value, generation, nativeKey: nativeConnectionKey(origin) }
  return freshness === "cached" ? service.report(input) : service.reportBoundNative(input)
}

test("captured connection survives A→B→A without a superseded read resolving or writing", async () => {
  let selected: Connection = a
  const firstResolution = deferred<void>()
  const captures: Connection[] = []
  const dispatched: string[] = []
  const { service } = fixture({
    load: async key => key === SETTINGS_KEY ? { endpoints: true, cli: false } : undefined,
    providers: async () => [router],
    active: async id => id === router.id ? selected : undefined,
    secret: async (_id, captured) => {
      captures.push(captured)
      if (captures.length === 1) await firstResolution.promise
      return { type: "key", secret: captured.type === "credential" ? captured.id : "unexpected" }
    },
    fetch: async (_url, init) => {
      dispatched.push(new Headers(init.headers).get("authorization") ?? "")
      return routerReply(90)
    },
  })
  await service.start()
  const reading = service.refresh()
  await settle()
  expect(captures[0]).toBe(a)
  selected = b
  await service.accountsChanged(router.id)
  selected = a
  await service.accountsChanged(router.id)
  firstResolution.resolve()
  await reading
  await settle()
  expect(captures).toEqual([a, a])
  expect(dispatched).toEqual(["Bearer A"])
  expect(service.state().providers.filter(p => p.providerID === router.id).map(p => [p.account.key, p.current])).toEqual([["credential:A", true]])
  await service.dispose()
})

test("an old account's delayed response body cannot become current under a same-label successor", async () => {
  let selected: Connection = a
  const body = deferred<string>()
  const first = routerReply(20)
  first.text = () => body.promise
  let fetches = 0
  const { service } = fixture({
    load: async key => key === SETTINGS_KEY ? { endpoints: true, cli: false } : undefined,
    providers: async () => [router],
    active: async id => id === router.id ? selected : undefined,
    secret: async (_id, captured) => ({ type: "key", secret: captured.type === "credential" ? captured.id : "unexpected" }),
    fetch: async () => ++fetches === 1 ? first : routerReply(70),
  })
  await service.start()
  const reading = service.refresh()
  await settle()
  expect(fetches).toBe(1)
  selected = b
  await service.accountsChanged(router.id)
  body.resolve(JSON.stringify({ data: { limit: 100, limit_remaining: 20 } }))
  await reading
  await settle()
  const entries = service.state().providers.filter(p => p.providerID === router.id)
  expect(entries.map(p => [p.account.key, p.current, p.windows[0]?.usedPercent])).toEqual([["credential:B", true, 30]])
  await service.dispose()
})

test("a superseded concurrent active-cache fill cannot replace the newer selection", async () => {
  const oldSelection = deferred<Connection>()
  let count = 0
  const { service } = fixture({
    load: async key => key === SETTINGS_KEY ? { endpoints: true, cli: false } : undefined,
    providers: async () => [router],
    active: async id => id !== router.id ? undefined : ++count === 1 ? oldSelection.promise : b,
    secret: async (_id, captured) => {
      expect(captured).toBe(b)
      return { type: "key", secret: "key-fixture-for-B" }
    },
    fetch: async () => routerReply(50),
  })
  const starting = service.start()
  await settle()
  expect(count).toBe(1)
  await service.accountsChanged(router.id)
  oldSelection.resolve(a)
  await starting
  await service.refresh()
  expect(service.state().providers.filter(p => p.providerID === router.id).map(p => [p.account.key, p.current])).toEqual([["credential:B", true]])
  await service.dispose()
})

test("native cache receipt cannot age a reading, fresh equal values can, and null invalidates only its own generation", async () => {
  const { clock, service } = fixture({ active: async id => id === "opencode" ? a : undefined })
  await service.start()
  const initial = service.state().nativeGeneration
  expect(await native(service, start, limits(10))).toBe(true)
  clock.set(start + 1_000)
  expect(await native(service, clock.now(), limits(20), "cached")).toBe(true)
  expect(await native(service, start, limits(30))).toBe(false)
  expect(service.state().providers[0]?.windows[0]).toMatchObject({ observedAt: start, usedPercent: 10 })
  expect(await native(service, clock.now(), limits(10))).toBe(true)
  expect(service.state().providers[0]?.windows[0]).toMatchObject({ observedAt: clock.now(), usedPercent: 10 })
  expect(await native(service, start, null)).toBe(false)
  await service.accountsChanged("opencode")
  clock.set(start + 2_000)
  expect(await native(service, clock.now(), limits(30), "refreshed", initial)).toBe(false)
  expect(service.state().providers[0]?.current).toBe(false)
  expect(await native(service, clock.now(), limits(20))).toBe(true)
  clock.set(start + 3_000)
  expect(await native(service, clock.now(), null)).toBe(true)
  expect(service.state().providers[0]?.current).toBe(false)
  expect(await native(service, start + 2_000, limits(50))).toBe(false)
  expect(service.state().sources.find(source => source.id === "opencode-usage")?.reason).toBe("not-signed-in")
  await service.dispose()
})

test("Go native and direct key observations do not suppress another authority or collapse distinct histories", async () => {
  const { service } = fixture({
    load: async key => key === SETTINGS_KEY ? { endpoints: true, cli: false } : undefined,
    providers: async () => [{ id: "opencode-go", integrationID: "opencode-go" }],
    active: async id => id === "opencode" ? a : id === "opencode-go" ? b : undefined,
    secret: async (_id, captured) => {
      expect(captured).toBe(b)
      return { type: "key", secret: "fixture-go-key" }
    },
    fetch: async () => Response.json({ usage: { rolling: { percent: 70, resetsAt: start + 3_600_000 } } }),
  })
  await service.start()
  expect(await native(service, start, limits(20))).toBe(true)
  await service.refresh()
  const entries = service.state().providers.filter(p => p.providerID === "opencode")
  expect(entries.map(p => [p.account.key, p.current]).sort()).toEqual([["credential:B", true], ["workspace:team:credential:A", true]])
  expect(service.history("opencode")).toEqual({})
  expect(service.history("opencode", "workspace:team:credential:A")[goWindow]?.samples.at(-1)?.used).toBe(20)
  expect(service.history("opencode", "credential:B")[goWindow]?.samples.at(-1)?.used).toBe(70)
  await service.dispose()
})

test("native report verifies the initiating host handle even when the service cache still points at another account", async () => {
  let selected: Connection | undefined = a
  let pending: Promise<Connection | undefined> | undefined
  const { clock, service } = fixture({
    active: async id => {
      if (id !== "opencode") return undefined
      const next = pending
      pending = undefined
      return next ?? selected
    },
  })
  await service.start()
  await settle()
  const generation = service.state().nativeGeneration
  selected = b
  expect(await native(service, start, limits(80), "refreshed", generation, a)).toBe(false)
  expect(await native(service, start, limits(80), "refreshed", generation, b)).toBe(true)
  expect(service.state().providers.filter(entry => entry.current).map(entry => entry.account.key)).toEqual(["workspace:team:credential:B"])
  clock.set(start + 1)
  expect(await service.reportBoundNative({ kind: "opencode-usage", freshness: "refreshed", generation, observedAt: clock.now(), limits: limits(0) })).toBe(false)
  selected = undefined
  expect(await native(service, clock.now(), limits(0), "refreshed", generation, b)).toBe(false)

  selected = b
  const waiting = deferred<Connection | undefined>()
  pending = waiting.promise
  const delayed = native(service, clock.now(), limits(0), "refreshed", generation, b)
  await service.accountsChanged("opencode")
  waiting.resolve(b)
  expect(await delayed).toBe(false)
  const prior = service.state().providers.find(entry => entry.account.key === "workspace:team:credential:B")
  expect(prior?.windows.find(window => window.id === goWindow)?.usedPercent).toBe(80)
  await service.dispose()
})

test("workspace member history remains separate, and restored rows wait for verified current scope", async () => {
  let selected = a as Connection
  const first = fixture({ active: async id => id === "opencode" ? selected : undefined })
  await first.service.start()
  await native(first.service, first.clock.now(), limits(20))
  selected = b
  await first.service.accountsChanged("opencode")
  first.clock.set(start + 1)
  await native(first.service, first.clock.now(), limits(80), "refreshed", first.service.state().nativeGeneration, b)
  expect(first.service.history("opencode", "workspace:team:credential:A")[goWindow]?.samples.at(-1)?.used).toBe(20)
  await first.service.dispose()
  const restored = fixture({ active: async id => id === "opencode" ? selected : undefined }, first.storage)
  restored.clock.set(start + 2)
  await restored.service.start()
  expect(restored.service.state().providers.map(p => p.current)).toEqual([false, false])
  expect(restored.service.history("opencode")).toEqual({})
  await native(restored.service, restored.clock.now(), limits(85), "refreshed", restored.service.state().nativeGeneration, b)
  expect(restored.service.state().providers.filter(p => p.current).map(p => p.account.key)).toEqual(["workspace:team:credential:B"])
  await restored.service.dispose()
})

test("distinct location writers keep separate v3 histories and never replace the shared v2 archive", async () => {
  const archive = { version: 2, entries: [{ account: { key: "unverified" } }], history: { oldSeries: {} } }
  const storage: Record<string, unknown> = { [PREVIOUS_STORE_KEY]: archive }
  const one = fixture({ location: "C:\\work\\one", active: async id => id === "opencode" ? a : undefined }, storage)
  const two = fixture({ location: "C:\\work\\two", active: async id => id === "opencode" ? a : undefined }, storage)
  await Promise.all([one.service.start(), two.service.start()])
  expect(one.service.state().legacyHistory).toEqual({ source: PREVIOUS_STORE_KEY, entries: 1, series: 1 })
  await native(one.service, start, limits(25))
  await native(two.service, start, limits(75))
  await Promise.all([one.service.dispose(), two.service.dispose()])
  const writes = Object.entries(storage).filter(([key]) => key.startsWith(`${STORE_KEY}.`))
  expect(writes).toHaveLength(2)
  expect(writes.map(([, value]) => JSON.stringify(value).match(/"usedPercent":(\d+)/)?.[1]).sort()).toEqual(["25", "75"])
  expect(storage[PREVIOUS_STORE_KEY]).toBe(archive)
})

test("disposal waits for an older pending save before writing the final snapshot", async () => {
  const firstSave = deferred<void>()
  const contents: unknown[] = []
  const { clock, service } = fixture({
    active: async id => id === "opencode" ? a : undefined,
    save: async (_key, value) => {
      if (contents.length === 0) {
        contents.push("pending")
        await firstSave.promise
      }
      contents.push(value)
    },
  })
  await service.start()
  await native(service, start, limits(11))
  await clock.advance(2_000)
  await native(service, clock.now(), limits(22))
  const stopping = service.dispose()
  expect(service.dispose()).toBe(stopping)
  await settle()
  expect(contents).toEqual(["pending"])
  firstSave.resolve()
  await stopping
  expect(contents.slice(1).map(value => JSON.stringify(value).match(/"usedPercent":(\d+)/)?.[1])).toEqual(["11", "22"])
  expect(clock.pending()).toEqual([])
})
