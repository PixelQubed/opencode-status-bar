import { describe, expect, test } from "bun:test"
import { Diagnostics, Ledger } from "../src/core/ledger"
import { basisOf, lastObserved } from "../src/core/provenance"
import { activityState, compactions, mcpHealth, summariseTree, CLEAN } from "../src/core/workspace"
import type { AllowanceWindow } from "../src/core/allowance"

const window = (patch: Partial<AllowanceWindow>): AllowanceWindow => ({ id: "w", kind: "weekly", observedAt: 1000, source: "response-headers", fields: [], ...patch })

describe("provenance", () => {
  test("every source maps to one basis", () => {
    expect(basisOf(undefined)).toBe("unavailable")
    expect(basisOf(window({ source: "response-headers" }))).toBe("observed")
    expect(basisOf(window({ source: "socket-frame" }))).toBe("observed")
    expect(basisOf(window({ source: "acp-cooldown" }))).toBe("observed")
    expect(basisOf(window({ source: "opencode-usage", kind: "rolling" }))).toBe("reported")
    expect(basisOf(window({ source: "opencode-usage", kind: "budget" }))).toBe("configured")
  })
  test("last observed is the newest", () => {
    expect(lastObserved([])).toBeUndefined()
    expect(lastObserved([window({ observedAt: 5 }), window({ observedAt: 9 }), window({ observedAt: 7 })])).toBe(9)
  })
})

describe("working tree", () => {
  test("unknown stays unknown, clean is zero", () => {
    expect(summariseTree(undefined)).toBeUndefined()
    expect(summariseTree([])).toEqual(CLEAN)
  })
  test("counts by kind and totals lines, most changed first", () => {
    const s = summariseTree(
      [
        { file: "a.ts", additions: 3, deletions: 1, status: "modified" },
        { file: "b.ts", additions: 10, deletions: 0, status: "added" },
        { file: "c.ts", additions: 0, deletions: 7, status: "deleted" },
        { file: "d.ts", additions: 1, deletions: 1, status: "modified" },
      ],
      2,
    )!
    expect([s.files, s.added, s.modified, s.deleted, s.additions, s.deletions]).toEqual([4, 1, 2, 1, 14, 9])
    expect(s.top.map(f => f.file)).toEqual(["b.ts", "c.ts"])
  })
})

describe("activity and health", () => {
  test("a pending request outranks running, running outranks idle", () => {
    expect(activityState("idle", 0)).toBe("idle")
    expect(activityState(undefined, 0)).toBe("idle")
    expect(activityState("running", 0)).toBe("running")
    expect(activityState("running", 2)).toBe("waiting")
  })
  test("compactions are counted from loaded messages", () => {
    const c = compactions([
      { type: "user" },
      { type: "compaction", status: "completed", reason: "auto", time: { created: Date.UTC(2026, 11, 5) } },
      { type: "compaction", status: "running", reason: "manual", time: { created: "2026-12-06T10:00:00Z" } },
    ])
    expect(c.count).toBe(2)
    expect(c.running).toBe(true)
    expect(c.lastReason).toBe("manual")
    expect(c.lastAt).toBe(Date.UTC(2026, 11, 6, 10))
    expect(compactions([{ type: "user" }])).toEqual({ count: 0, running: false, lastAt: undefined, lastReason: undefined })
  })
  test("MCP servers are grouped, disabled ones ignored", () => {
    const h = mcpHealth([
      { name: "a", status: { status: "connected" } },
      { name: "b", title: "Bee", status: { status: "failed", error: "spawn" } },
      { name: "c", status: { status: "needs_auth", error: "login" } },
      { name: "d", status: { status: "disabled" } },
      { name: "e", status: { status: "pending" } },
    ])!
    expect([h.total, h.connected, h.pending, h.disabled]).toEqual([4, 1, 1, 1])
    expect(h.failed).toEqual([{ name: "Bee", error: "spawn" }])
    expect(h.needsAuth).toEqual(["c"])
    expect(mcpHealth(undefined)).toBeUndefined()
  })
})

describe("ledger", () => {
  test("counts what it holds and releases it once", () => {
    const target = new EventTarget()
    const ledger = new Ledger()
    let fired = 0
    const stop = ledger.listen(target, "x", () => fired++)
    ledger.interval(() => {}, 10_000)
    ledger.timeout(() => {}, 10_000)
    expect(ledger.counts()).toMatchObject({ listeners: 1, timers: 2 })
    target.dispatchEvent(new Event("x"))
    stop()
    stop()
    target.dispatchEvent(new Event("x"))
    expect(fired).toBe(1)
    ledger.dispose()
    expect(ledger.size).toBe(0)
  })
  test("a one-shot timer forgets itself after it runs", async () => {
    const ledger = new Ledger()
    let ran = false
    ledger.timeout(() => (ran = true), 1)
    await new Promise(resolve => setTimeout(resolve, 20))
    expect(ran).toBe(true)
    expect(ledger.size).toBe(0)
  })
  test("after dispose, new resources are released at once", () => {
    const ledger = new Ledger()
    ledger.dispose()
    let released = false
    ledger.add("observers", () => (released = true))
    expect(released).toBe(true)
    expect(ledger.size).toBe(0)
  })
  test("a failing release does not keep the others", () => {
    const ledger = new Ledger()
    let second = false
    ledger.add("observers", () => {
      throw new Error("x")
    })
    ledger.add("observers", () => (second = true))
    ledger.dispose()
    expect(second).toBe(true)
  })
  test("diagnostics reports per name and notifies", () => {
    const diag = new Diagnostics()
    let seen = 0
    diag.subscribe(() => seen++)
    const a = diag.ledger("status")
    a.interval(() => {}, 10_000)
    expect(diag.snapshot().status!.timers).toBe(1)
    a.dispose()
    expect(diag.snapshot().status!.timers).toBe(0)
    expect(seen).toBeGreaterThan(1)
  })
})
