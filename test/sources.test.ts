import { describe, expect, test } from "bun:test"
import { family, fromAcpState, fromUsageLimits, parseSnapshot, readUsageLimits } from "../src/core/sources"
import { contextUsage, observedModel, running, treeTotals, ZERO } from "../src/core/session-stats"

const now = Date.UTC(2026, 11, 5, 12, 0, 0)

describe("OpenCode usage limits", () => {
  test("Go meters and budgets keep the server's figures", () => {
    const windows = fromUsageLimits(
      {
        go: {
          rolling: { percent: 12, limited: false, resetsAt: Math.floor(now / 1000) + 600 },
          weekly: { percent: 100, limited: true, resetsAt: now + 86_400_000 },
        },
        budgets: [{ id: "b1", limit: 20, spent: 5, resetsAt: now + 1000 }],
      },
      now,
    )
    expect(windows.map(w => [w.id, w.kind, w.usedPercent, w.limited, w.resetsAt])).toEqual([
      ["opencode-go:rolling", "rolling", 12, undefined, now + 600_000],
      ["opencode-go:weekly", "weekly", 100, true, now + 86_400_000],
      ["opencode-budget:b1", "budget", 25, undefined, now + 1000],
    ])
  })
  test("null and undefined read as nothing", () => {
    expect(fromUsageLimits(null, now)).toEqual([])
    expect(fromUsageLimits(undefined, now)).toEqual([])
  })

  test("accepts optional Go windows, validates supplied windows and strips unrelated fields", () => {
    const raw = {
      workspace: { id: "workspace", name: "Workspace", usageURL: "https://private.invalid" },
      go: { weekly: { percent: 30, resetsAt: now, providerPayload: "discard" } },
      budgets: [],
      credential: "discard",
    }
    expect(readUsageLimits(raw)).toEqual({ workspace: { id: "workspace", name: "Workspace" }, go: { weekly: { percent: 30, resetsAt: now } }, budgets: [] })
    expect(readUsageLimits({ ...raw, go: { ...raw.go, rolling: { percent: 101, resetsAt: now } } })).toBeUndefined()
    expect(readUsageLimits({ ...raw, go: { monthly: null } })).toBeUndefined()
    expect(readUsageLimits(null)).toBeNull()
  })

  test("keeps a budget across readings but separates model, dividing policy and rule changes", () => {
    const budget = {
      id: "rule-one", limit: 20, spent: 5, resetsAt: now + 1_000, scope: "each", per: "model",
      coverage: "models", shared: false, picked: true, vendors: ["Vendor A", "Vendor B"],
      models: [{ providerID: "source", modelID: "small", name: "Small model", raw: "discard" }],
    }
    const read = (input: unknown) => fromUsageLimits(readUsageLimits({ workspace: { id: "work" }, budgets: [input] }), now)[0]!
    const original = read(budget)
    expect(original.scope).toBe("budget_Small model (rule-one)")
    expect(read({ ...budget, spent: 10, vendors: budget.vendors.toReversed() }).id).toBe(original.id)
    expect(read({ ...budget, models: [{ ...budget.models[0], modelID: "other" }] }).id).not.toBe(original.id)
    expect(read({ ...budget, scope: "combined", shared: true }).id).not.toBe(original.id)
    expect(read({ ...budget, per: "set", coverage: "all" }).id).not.toBe(original.id)
    expect(read({ ...budget, id: "rule-two" }).scope).not.toBe(original.scope)
    expect(JSON.stringify(readUsageLimits({ workspace: { id: "work" }, budgets: [budget] }))).not.toContain("discard")
  })
})

describe("Antigravity cooldown", () => {
  test("an active cooldown is an exhausted window ending at the cooldown", () => {
    const [w] = fromAcpState({ cooldownUntil: now + 30_000, lastError: "RESOURCE_EXHAUSTED" }, now)
    expect(w).toMatchObject({ kind: "cooldown", limited: true, resetsAt: now + 30_000, source: "acp-cooldown", status: "RESOURCE_EXHAUSTED" })
    expect(w!.usedPercent).toBeUndefined()
  })
  test("no cooldown, an expired one or no state invents nothing", () => {
    expect(fromAcpState({ cooldownUntil: null }, now)).toEqual([])
    expect(fromAcpState({ cooldownUntil: now - 1 }, now)).toEqual([])
    expect(fromAcpState(undefined, now)).toEqual([])
  })
})

describe("snapshot validation", () => {
  test("keeps well-formed windows and drops the rest", () => {
    const parsed = parseSnapshot({
      version: 1,
      revision: 4,
      capture: true,
      providers: [
        { providerID: "anthropic", updatedAt: now, windows: [{ id: "a", kind: "five-hour", observedAt: now, source: "response-headers", usedPercent: 140, fields: ["x", 3] }, { id: 7 }] },
        { providerID: 5, windows: [] },
      ],
    })!
    expect(parsed.providers).toHaveLength(1)
    expect(parsed.providers[0]!.windows).toEqual([
      expect.objectContaining({ id: "a", usedPercent: 100, fields: ["x"] }),
    ])
  })
  test("rejects other versions", () => {
    expect(parseSnapshot({ version: 2, providers: [] })).toBeUndefined()
    expect(parseSnapshot(null)).toBeUndefined()
  })
})

test("provider families", () => {
  expect(family("openai")).toBe("openai")
  expect(family("anthropic")).toBe("anthropic")
  expect(family("antigravity-acp")).toBe("antigravity")
  expect(family("opencode-go")).toBe("opencode")
  expect(family("openrouter")).toBe("openrouter")
})

describe("session statistics", () => {
  const tokens = { input: 1000, output: 200, reasoning: 50, cache: { read: 4000, write: 250 } }
  test("context follows the host: five token classes over the limit, rounded", () => {
    expect(contextUsage({ tokens }, 200_000)).toEqual({ used: 5500, limit: 200_000, percent: 3 })
    expect(contextUsage({ tokens }, undefined)).toEqual({ used: 5500, limit: undefined, percent: undefined })
    expect(contextUsage(undefined, 1000)).toBeUndefined()
  })
  test("tree totals add sessions and subagents, skipping missing ones", () => {
    const totals = treeTotals([{ id: "a", tokens, cost: 0.5 }, undefined, { id: "b", parentID: "a", tokens, cost: 0.25 }])
    expect(totals.count).toBe(2)
    expect(totals.cost).toBe(0.75)
    expect(totals.tokens.cache.read).toBe(8000)
    expect(treeTotals([]).tokens).toEqual(ZERO)
  })
  test("running splits sessions and subagents", () => {
    const info: Record<string, { id: string; parentID?: string; title?: string }> = { a: { id: "a", title: "Main" }, b: { id: "b", parentID: "a" }, c: { id: "c", parentID: "a" } }
    const r = running(["a", "b", "c", "gone"], id => info[id])
    expect([r.sessions, r.subagents]).toEqual([2, 2])
    expect(r.items[0]).toEqual({ id: "a", title: "Main", parentID: undefined })
  })
  test("observed model is the latest assistant step's", () => {
    const messages = [
      { type: "assistant", model: { id: "m1", providerID: "p", variant: "low" }, tokens },
      { type: "user" },
      { type: "assistant", model: { id: "m2", providerID: "p", variant: "high" }, tokens: { ...tokens, reasoning: 9 } },
      { type: "compaction" },
    ]
    expect(observedModel(messages)).toEqual({ id: "m2", providerID: "p", variant: "high", reasoning: 9 })
    expect(observedModel([{ type: "user" }])).toBeUndefined()
  })
})
