import { describe, expect, test } from "bun:test"
import { classify, classifyBalance, type AllowanceWindow, type Balance } from "../src/core/allowance"
import { UsageHistory } from "../src/core/history"
import { RETENTION_MS, TelemetryStore } from "../src/core/store"

const hour = 3_600_000
const start = Date.UTC(2026, 11, 10, 12)
const account = { key: "credential:first" }
const other = { key: "credential:second" }
const reset = start + 5 * hour
const complete = { replace: "provider-endpoint" } as const
const window = (id: string, observedAt: number, usedPercent = 25, extra: Partial<AllowanceWindow> = {}): AllowanceWindow => ({
  id, observedAt, usedPercent, resetsAt: reset, kind: "five-hour", source: "provider-endpoint", basis: "reported", fields: [], ...extra,
})
const balance = (id: string, observedAt: number, extra: Partial<Balance> = {}): Balance => ({
  id, observedAt, amount: 42, currency: "USD", source: "provider-endpoint", basis: "reported", fields: [], ...extra,
})

describe("source snapshot ordering", () => {
  test("an older complete snapshot cannot remove or rewrite newer siblings, as in the release replay", () => {
    const store = new TelemetryStore()
    const windows = [window("one", start, 25), window("two", start, 40)]
    const balances = [balance("credit", start)]
    store.observe("example", account, { windows, balances }, start, complete)

    expect(store.observe("example", account, { windows: [window("one", start - 1_000, 2)] }, start + 1, complete)).toBe(false)
    expect(store.find("example", account.key)?.windows).toEqual(windows)
    expect(store.find("example", account.key)?.balances).toEqual(balances)
    expect(store.revision).toBe(1)
  })

  test("an authoritative empty snapshot prevents delayed full and delta resurrection across restart", () => {
    const first = new TelemetryStore()
    const newAt = start + 60_000
    first.observe("example", account, { windows: [window("quota", start)], balances: [balance("credit", start)] }, start, complete)
    expect(first.observe("example", account, {}, newAt + 100, { ...complete, replaceObservedAt: newAt })).toBe(true)
    expect(first.find("example", account.key)).toBeUndefined()
    expect(first.list(newAt)).toEqual([])
    expect(first.historyOf("example", account.key, newAt)).toEqual({})

    const store = new TelemetryStore(JSON.parse(JSON.stringify(first.serialize(newAt + 100))))
    const late = { windows: [window("quota", newAt - 1)], balances: [balance("credit", newAt - 1)] }
    expect(store.observe("example", account, late, newAt + 110, complete)).toBe(false)
    expect(store.observe("example", account, late, newAt + 110)).toBe(false)
    expect(store.observe("example", account, { windows: [window("quota", newAt)] }, newAt + 110)).toBe(false)
    expect(store.find("example", account.key)).toBeUndefined()
    expect(store.observe("example", account, { windows: [window("quota", newAt + 1)] }, newAt + 110)).toBe(true)
    expect(store.historyOf("example", account.key, newAt + 110).quota?.samples).toEqual([{ at: newAt + 1, used: 25 }])
  })

  test("an empty first read records its watermark without exposing a row and retires after retention", () => {
    const store = new TelemetryStore()
    expect(store.observe("example", account, {}, start, complete)).toBe(true)
    expect(store.list(start)).toEqual([])
    expect(store.observe("example", account, { balances: [balance("credit", start - 1)] }, start + 1)).toBe(false)
    expect(store.serialize(start + RETENTION_MS).entries).toHaveLength(1)
    expect(store.serialize(start + RETENTION_MS + 1).entries).toEqual([])
  })

  test("a delta can advance its source without clearing siblings, and cannot block other accounts or sources", () => {
    const store = new TelemetryStore()
    const newer = start + 5_000
    const current = start + 7_000
    const balances = [balance("credit", newer)]
    store.observe("example", account, { windows: [window("one", start), window("two", start)], balances }, newer, complete)
    store.observe("example", account, { windows: [window("two", current, 71)] }, current)
    expect(store.observe("example", account, { balances, windows: [window("one", newer, 99)] }, current + 1, complete)).toBe(false)
    expect(store.find("example", account.key)?.windows.map(w => [w.id, w.usedPercent])).toEqual([["one", 25], ["two", 71]])

    const passive = window("session", start - 1, 5, { source: "session-event" })
    expect(store.observe("example", account, { windows: [passive] }, current + 1, { replace: "session-event" })).toBe(true)
    expect(store.observe("example", other, { windows: [window("one", start - 1, 99)] }, current + 1, complete)).toBe(true)
    expect(store.find("example", account.key)?.windows.at(-1)).toEqual(passive)
    expect(store.find("example", other.key)?.windows[0]?.usedPercent).toBe(99)
    expect(store.historyOf("example", account.key, current + 1).one?.samples[0]?.used).toBe(25)
    expect(store.historyOf("example", other.key, current + 1).one?.samples[0]?.used).toBe(99)
  })

  test("a withdrawn account can reject its in-flight data while another account remains eligible", async () => {
    const store = new TelemetryStore()
    const switchedAt = start + 2_000
    store.observe("example", account, { windows: [window("quota", start)] }, start, complete)
    let finish!: () => void
    const delayed = new Promise<void>(resolve => { finish = resolve }).then(() =>
      store.observe("example", account, { windows: [window("quota", switchedAt - 1, 65)] }, switchedAt + 1, complete),
    )
    expect(store.remove(e => e.account.key === account.key, switchedAt)).toBe(true)
    store.observe("example", other, { windows: [window("quota", switchedAt, 10)] }, switchedAt, complete)
    finish()
    expect(await delayed).toBe(false)
    expect(store.find("example", account.key)).toBeUndefined()
    expect(store.find("example", other.key)?.windows[0]?.usedPercent).toBe(10)
  })

  test("transient source clocks and figures remain in memory", () => {
    const store = new TelemetryStore()
    const address = { key: "unbound:one" }
    store.observe("example", address, { windows: [window("quota", start)] }, start, { ...complete, persist: false })
    store.observe("example", address, {}, start + 1, { ...complete, persist: false })
    expect(store.observe("example", address, { windows: [window("quota", start)] }, start + 2, complete)).toBe(false)
    expect(store.serialize(start + 2).entries).toEqual([])
    expect(store.serialize(start + 2).history).toEqual({})
  })
})

describe("evidence-time history and freshness", () => {
  test("a cache redelivery and conflicting same-time reading leave the first evidence in place", () => {
    const store = new TelemetryStore()
    const later = start + 5 * 60_000
    const usage = window("quota", start, 25, { providerObservedAt: start, retrievedAt: start })
    const money = balance("credit", start, { providerObservedAt: start, retrievedAt: start })
    store.observe("example", account, { windows: [usage], balances: [money] }, start, complete)
    expect(store.observe("example", account, {
      windows: [{ ...usage, observedAt: later, retrievedAt: later }], balances: [{ ...money, observedAt: later, retrievedAt: later }],
    }, later, complete)).toBe(false)
    expect(store.observe("example", account, {
      windows: [{ ...usage, usedPercent: 80 }], balances: [{ ...money, amount: 1 }],
    }, later)).toBe(false)
    const row = store.find("example", account.key)!
    const opts = { now: later, staleAfterMs: 60_000, warnAt: 80 }
    expect(row.updatedAt).toBe(start)
    expect(row.windows).toEqual([usage])
    expect(row.balances).toEqual([money])
    expect(classify(row.windows[0], opts)).toBe("stale")
    expect(classifyBalance(row.balances[0], opts)).toBe("stale")
    expect(store.historyOf("example", account.key, later).quota?.samples).toEqual([{ at: start, used: 25 }])

    expect(store.observe("example", account, { windows: [window("quota", later)], balances: [balance("credit", later)] }, later, complete)).toBe(true)
    const fresh = store.find("example", account.key)!
    expect(classify(fresh.windows[0], opts)).toBe("ok")
    expect(classifyBalance(fresh.balances[0], opts)).toBe("ok")
    expect(store.historyOf("example", account.key, later).quota?.samples).toEqual([{ at: start, used: 25 }, { at: later, used: 25 }])
  })

  test("rollover expires a window, and an overdue old reset cannot replace the new period", () => {
    const store = new TelemetryStore()
    store.observe("example", account, { windows: [window("quota", start, 80)] }, start, complete)
    expect(classify(store.find("example", account.key)?.windows[0], { now: reset, staleAfterMs: hour, warnAt: 80 })).toBe("expired")
    expect(store.historyOf("example", account.key, reset)).toEqual({})
    const renewed = window("quota", reset + 1, 5, { resetsAt: reset + 5 * hour })
    store.observe("example", account, { windows: [renewed] }, reset + 1)
    expect(store.observe("example", account, { windows: [window("quota", reset + 2, 80)] }, reset + 2)).toBe(false)
    expect(store.find("example", account.key)?.windows).toEqual([renewed])
    expect(store.historyOf("example", account.key, reset + 2).quota?.samples).toEqual([{ at: reset + 1, used: 5 }])
  })

  test("a change of source or scope starts a separate history even when the window id is reused", () => {
    const store = new TelemetryStore()
    store.observe("example", account, { windows: [window("quota", start, 30, { scope: "all" })] }, start)
    store.observe("example", account, { windows: [window("quota", start + 1_000, 20, { scope: "model" })] }, start + 1_000)
    expect(store.historyOf("example", account.key, start + 1_000).quota?.samples).toEqual([{ at: start + 1_000, used: 20 }])
    store.observe("example", account, { windows: [window("quota", start + 2_000, 21, { scope: "model", source: "session-event" })] }, start + 2_000)
    expect(store.historyOf("example", account.key, start + 2_000).quota?.samples).toEqual([{ at: start + 2_000, used: 21 }])
  })

  test("unverified principals never produce history, and their flag survives a store round trip", () => {
    const store = new TelemetryStore()
    const unverified = { key: "unbound:one", unverified: true }
    const later = start + 1_000
    expect(store.observe("example", unverified, { windows: [window("quota", start, 30)] }, start)).toBe(true)
    expect(store.observe("example", unverified, { windows: [window("quota", later, 75)] }, later)).toBe(true)
    expect(store.find("example", unverified.key)?.windows[0]?.usedPercent).toBe(75)
    expect(store.historyOf("example", unverified.key, later)).toEqual({})
    const restored = new TelemetryStore(JSON.parse(JSON.stringify(store.serialize(later))))
    expect(restored.find("example", unverified.key)?.account.unverified).toBe(true)
    expect(restored.historyOf("example", unverified.key, later)).toEqual({})
  })

  test("a delayed history point does not alter the period's reset or begin a new one", () => {
    const history = new UsageHistory()
    history.record("quota", window("quota", start + 10_000, 65))
    expect(history.record("quota", window("quota", start, 12, { resetsAt: reset + hour }))).toBe(false)
    expect(history.get("quota", start + 10_000)).toEqual({
      resetsAt: reset, startsAt: start, samples: [{ at: start + 10_000, used: 65 }],
    })
  })

  test("legacy history remains untouched for recovery but is never part of a new graph", () => {
    const legacy = {
      version: 2,
      entries: [{ providerID: "example", account, windows: [window("quota", start, 55)], balances: [], updatedAt: start }],
      history: { [`example\u0001${account.key}\u0001quota`]: { resetsAt: reset, samples: [{ at: start, used: 55 }] } },
    }
    const original = JSON.stringify(legacy)
    const store = new TelemetryStore(legacy)
    expect(store.historyOf("example", account.key, start)).toEqual({})
    expect(store.observe("example", account, { windows: [window("quota", start + 1, 56)] }, start + 1, complete)).toBe(true)
    const saved = store.serialize(start + 1)
    expect(saved.version).toBe(3)
    expect(new TelemetryStore(saved).historyOf("example", account.key, start + 1).quota?.samples).toEqual([{ at: start + 1, used: 56 }])
    expect(JSON.stringify(legacy)).toBe(original)
  })
})
