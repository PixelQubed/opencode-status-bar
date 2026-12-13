import { describe, expect, test } from "bun:test"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import type { Plugin } from "@opencode/plugin/tui"
import { observe } from "../src/tui/feed"
import { arrange, layout, updateLayout, type StoredLayout } from "../src/tui/layout"
import { openMenu } from "../src/tui/menu"
import { sessionView, usageStep } from "../src/tui/session"
import { ids, type View } from "../src/tui/widgets"
import { parseState } from "../src/core/telemetry"

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const snapshot = (revision: number) => ({ version: 2, revision, providers: [] })

describe("location-scoped telemetry", () => {
  test("serialises burst reads, discards obsolete responses, skips repeated revisions and stops on disposal", async () => {
    const values: unknown[] = []
    const pending: ((value: unknown) => void)[] = []
    const signals: AbortSignal[] = []
    let changed!: (revision?: number) => void
    let stops = 0
    const feed = observe(signal => new Promise(resolve => {
      signals.push(signal)
      pending.push(resolve)
    }), fn => { changed = fn; return () => { stops++ } }, state => values.push(state?.revision))
    changed(2)
    changed(3)
    expect(pending.length).toBe(1)
    pending[0]!(snapshot(1))
    await tick()
    expect(values).toEqual([])
    pending[1]!(snapshot(3))
    await tick()
    expect(values).toEqual([3])
    changed(3)
    expect(pending.length).toBe(2)
    changed()
    feed.dispose()
    pending[2]!(snapshot(4))
    await tick()
    changed(5)
    expect(signals[2]!.aborted).toBe(true)
    expect(pending.length).toBe(3)
    expect(stops).toBe(1)
    expect(values).toEqual([3])
  })

  test("recovers from absent and incompatible services and marks legacy attribution", async () => {
    let attempts = 0
    const values: unknown[] = []
    const feed = observe(async () => {
      if (++attempts === 1) throw new Error("unavailable")
      if (attempts === 2) return { version: 99 }
      return { ...snapshot(1), providers: [{ providerID: "fixture" }] }
    }, () => () => {}, state => values.push(state?.providers[0]?.account.unverified))
    await tick()
    feed.retry()
    await tick()
    feed.retry()
    await tick()
    expect(values).toEqual([undefined, undefined, true])
    feed.dispose()
  })
})

test("cache-only session adapter follows the Desktop usage selector across compaction and revert", () => {
  const model = { id: "tiny", providerID: "fixture" }
  const tokens = { input: 10, output: 20, reasoning: 5, cache: { read: 6, write: 9 } }
  const messages = [
    { type: "assistant", id: "first", model, tokens },
    { type: "compaction", status: "completed", id: "compact" },
    { type: "assistant", id: "later", model, tokens: { ...tokens, input: 30 } },
    { type: "assistant", id: "partial", model },
  ] as Parameters<typeof usageStep>[0]
  for (const boundary of [undefined, "missing", "first", "compact", "later", "partial"]) {
    expect(usageStep(messages, boundary)?.tokens).toEqual(lastAssistantWithUsage(messages, boundary)?.tokens)
  }
  const ctx = {
    location: { directory: "/project" },
    ui: { model: { current: () => undefined } },
    data: {
      session: {
        get: () => ({ tokens, cost: 0.45, agent: "Build" }),
        message: { list: () => messages }, status: () => "running",
      },
      location: {
        model: { list: () => [{ ...model, name: "Tiny", limit: { context: 100 } }] },
        vcs: { info: () => ({ branch: { current: "refactor" } }) },
      },
    },
  } as unknown as Plugin.Context
  expect(sessionView(ctx, "s")).toMatchObject({
    model: "Tiny", providerID: "fixture", agent: "Build", activity: "Running", branch: "refactor",
    context: { used: 70, limit: 100, percent: 70 }, tokens, cost: 0.45,
  })
  expect(sessionView(ctx).context).toBeUndefined()
})

test("terminal settings repair unknown keys, retain order, hide independently and clamp moves", () => {
  const stored = layout({ order: ["cost", "cost", "bogus" as never], ascii: 1 as never, hidden: ["tokens", "tokens"] })
  expect(stored.widgets.map(w => w.id)).toEqual(["cost", ...ids.filter(id => id !== "cost")])
  expect(stored.ascii).toBe(false)
  expect(stored.widgets.filter(w => !w.on).map(w => w.id)).toEqual(["tokens"])
  expect(arrange(stored, "cost", "earlier")).toEqual(stored)
  expect(arrange(stored, "cost", "later").widgets[1]?.id).toBe("cost")
  expect(arrange(stored, "tokens", "toggle").widgets.filter(w => !w.on)).toEqual([])
  expect(stored.widgets.filter(w => !w.on).map(w => w.id)).toEqual(["tokens"])
})

test("history is lazy, account-specific, and ignores a late response after navigation", async () => {
  const now = Date.now()
  const resetsAt = now + 60000
  const state = parseState({ ...snapshot(2), providers: [{
    providerID: "test", account: { key: "credential:one" },
    windows: [{ id: "w", kind: "weekly", usedPercent: 37, source: "contributed", observedAt: now, resetsAt }],
  }] })
  const view: View = { now, state, ascii: true, unavailable: false }
  const replies: unknown[] = [undefined, "history", 0, "history", 0]
  const alerts: string[] = []
  const requests: string[][] = []
  const ctx = { renderer: { terminalWidth: 70, getSelection: () => null }, ui: { dialog: {
    select: async () => replies.shift(),
    alert: async ({ message }: { message: string }) => alerts.push(message),
  } } } as unknown as Plugin.Context
  const menu = {
    ctx, view: () => view, active: () => requests.length < 2, prefs: layout,
    save: async () => {}, retry: () => {},
    history: async (provider: string, account: string) => {
      requests.push([provider, account])
      return { w: { resetsAt, samples: [{ at: now - 1000, used: 13 }, { at: now, used: 37 }] } }
    },
  }
  await openMenu(menu)
  expect(requests).toEqual([])
  await openMenu(menu)
  expect(requests).toEqual([["test", "credential:one"]])
  expect(alerts[0]).toContain("13% to 37%")
  await openMenu(menu)
  expect(alerts).toHaveLength(1)
})

test("upgrades a flat layout on first edit, preserving local order, visibility and other settings", () => {
  const draft: StoredLayout = { order: ["branch", "model", "activity"], hidden: ["model"], gaugeCells: 8 }
  const legacy = layout(draft)
  expect(legacy.widgets.every(w => w.side === "start")).toBe(true)
  expect(draft.widgets).toBeUndefined()
  const moved = arrange(arrange(legacy, "model", "end"), "activity", "end")
  const earlier = arrange(moved, "activity", "earlier")
  expect(earlier.widgets.slice(-2)).toEqual([
    { id: "activity", on: true, side: "end" }, { id: "model", on: false, side: "end" },
  ])
  expect(arrange(earlier, "activity", "earlier")).toEqual(earlier)
  expect(arrange(earlier, "activity", "later")).toEqual(moved)
  expect(earlier.widgets.slice(0, -2)).toEqual(legacy.widgets.filter(w => !["activity", "model"].includes(w.id)))
  updateLayout(draft, next => Object.assign(next, arrange(earlier, "branch", "centre")))
  expect(draft.order).toBeUndefined()
  expect(draft.hidden).toBeUndefined()
  expect(layout(JSON.parse(JSON.stringify(draft)))).toEqual(arrange(earlier, "branch", "centre"))
  expect(draft.gaugeCells).toBe(8)
  expect(layout({ widgets: [...draft.widgets!, ...legacy.widgets] }).widgets).toEqual(draft.widgets!)
})
