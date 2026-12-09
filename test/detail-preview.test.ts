import { describe, expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { createRoot } from "solid-js"
import { DEMO_PROVIDERS, demoHistory, withDemo } from "../src/gui/detail-preview"
import type { Status } from "../src/gui/status"

const HOUR = 3_600_000
const now = Date.UTC(2026, 11, 9, 12)

/** A status with nothing live: every read the overlay makes answers undefined or empty, and history reads are counted. */
function emptyStatus(over: Record<string, unknown> = {}) {
  const calls = { history: 0, refresh: 0 }
  const status = new Proxy(
    {
      now: () => now,
      providers: () => [],
      history: async () => ((calls.history += 1), {}),
      refresh: async () => void (calls.refresh += 1),
      ...over,
    } as Record<string, unknown>,
    { get: (target, key: string) => (key in target ? target[key] : () => undefined) },
  ) as unknown as Status
  return { status, calls }
}

describe("demonstration figures", () => {
  test("only the Detail View settings preview reads them: no other module imports the overlay", () => {
    const src = join(import.meta.dir, "..", "src")
    const files = (readdirSync(src, { recursive: true }) as string[]).filter(f => /\.(ts|tsx)$/.test(f))
    const importers = files.filter(f => /from "\.{1,2}\/(?:[\w./-]*\/)?detail-preview"/.test(readFileSync(join(src, f), "utf8")))
    expect(importers.map(f => relative(src, join(src, f)).replace(/\\/g, "/"))).toEqual(["gui/detail-settings.tsx"])
  })

  test("are replaced by live providers as soon as there are any", () =>
    createRoot(dispose => {
      const live = [{ providerID: "anthropic", name: "Anthropic", windows: [{ id: "5h" }], balances: [] }] as never
      const { status } = emptyStatus({ providers: () => live })
      const demo = withDemo(status)
      expect(demo.providers()).toBe(live)
      expect(demo.isDemo("allowance:anthropic")).toBe(false)
      expect(demo.providers().some(p => DEMO_PROVIDERS.includes(p.providerID))).toBe(false)
      dispose()
    }))

  test("label every view that reads one, and leave live views live", () =>
    createRoot(dispose => {
      const { status } = emptyStatus()
      const demo = withDemo(status)
      for (const id of ["allowance:demo-plan", "allowance:demo-single", "context", "tokens", "cost", "branch", "directory", "model", "sessions", "title", "requests"]) expect([id, demo.isDemo(id)]).toEqual([id, true])
      for (const id of ["server", "mcp", "duration", "clock"]) expect([id, demo.isDemo(id)]).toEqual([id, false])
      // Nothing about them claims an observation: a demonstration tree has no read time.
      expect(demo.tree()).toBeDefined()
      expect(demo.treeAt()).toBeUndefined()
      dispose()
    }))

  test("a view that reads both a live and a demonstration figure is labelled demonstration", () =>
    createRoot(dispose => {
      // A live folder without Git: the preview shows a demonstration branch, so the folder view is demonstration.
      const { status } = emptyStatus({ directory: () => "C:/work" })
      const demo = withDemo(status)
      expect(demo.directory()).toBe("C:/work")
      expect(demo.isDemo("directory")).toBe(true)
      // Live session counts with no activity: the activity view draws a demonstration agent.
      const s = withDemo(emptyStatus({ sessions: () => ({ sessions: 1, subagents: 0, items: [], background: [] }) }).status)
      expect(s.isDemo("sessions")).toBe(true)
      dispose()
    }))

  test("history is generated in memory: the plugin's history is never read for them, nor anything refreshed", async () => {
    const { status, calls } = emptyStatus()
    const { demo, dispose } = createRoot(dispose => ({ demo: withDemo(status), dispose }))
    const periods = await demo.history("demo-plan")
    expect(Object.keys(periods).sort()).toEqual(["5h", "7d", "7d_large"])
    await demo.refresh()
    expect(calls).toEqual({ history: 0, refresh: 0 })
    dispose()
  })

  test("a live provider's history comes from the plugin, untouched", async () => {
    const { status, calls } = emptyStatus({ providers: () => [{ providerID: "anthropic", windows: [{ id: "5h" }], balances: [] }] })
    const { demo, dispose } = createRoot(dispose => ({ demo: withDemo(status), dispose }))
    await demo.history("anthropic")
    expect(calls.history).toBe(1)
    dispose()
  })

  test("a demonstration history is deterministic, inside its period and ends at the window's figure", () => {
    const w = { id: "5h", kind: "five-hour", usedPercent: 34, resetsAt: now + 2 * HOUR, observedAt: now - 60_000 } as never
    const a = demoHistory([w])
    expect(demoHistory([w])).toEqual(a)
    const p = a["5h"]!
    expect(p.startsAt).toBe(now + 2 * HOUR - 5 * HOUR)
    expect(p.samples.every(s => s.at > p.startsAt! && s.at <= now - 60_000)).toBe(true)
    expect(p.samples.at(-1)).toEqual({ at: now - 60_000, used: 34 })
    expect(p.samples.every((s, i) => i === 0 || s.used >= p.samples[i - 1]!.used)).toBe(true)
  })
})
