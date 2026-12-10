import { expect, test } from "bun:test"
import { accountGroups, parseState, type ProviderTelemetry } from "../src/core/telemetry"
import { toPublic } from "../src/core/public"

const row = (key: string, used: number, current = true): ProviderTelemetry => ({
  providerID: "example", account: { key, label: "Same name" }, current, balances: [], updatedAt: 20,
  windows: [{ id: "weekly", kind: "weekly", usedPercent: used, source: "provider-endpoint",
    fields: [], observedAt: 10, providerObservedAt: 10, retrievedAt: 20, resetsAt: 100 }],
})

test("one provider can display two identically named accounts without combining an allowance", () => {
  const a = row("credential:a", 12), b = row("credential:b", 82)
  const group = accountGroups([b, a, row("credential:retired", 67, false)]).get("example")!
  expect(group.current.map(p => [p.account.key, p.windows[0]?.usedPercent])).toEqual([["credential:a", 12], ["credential:b", 82]])
  expect(group.others).toBe(1)
  expect(accountGroups([row("session:elsewhere", 41)], "here").size).toBe(0)
})

test("source time, retrieval and reset survive both RPC projections independently", () => {
  const state = parseState({ version: 2, providers: [row("credential:a", 12)], nativeGeneration: "test:1" })!
  const snapshot = toPublic(state)
  expect(snapshot.providers[0]?.windows[0]).toMatchObject({ observedAt: 10, providerObservedAt: 10, retrievedAt: 20, resetsAt: 100 })
  expect(snapshot.providers[0]?.account.id).not.toContain("credential")
  expect(state.nativeGeneration).toBe("test:1")
})
