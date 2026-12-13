import type { Plugin } from "@opencode/plugin/tui"
import { expect, test } from "bun:test"
import type { AllowanceWindow } from "../src/core/allowance"
import type { ProviderTelemetry, TelemetryState } from "../src/core/telemetry"
import { detailLines } from "../src/tui/detail"
import { sessionView } from "../src/tui/session"
import { cellWidth, ids, type View, type WidgetID } from "../src/tui/widgets"

const hour = 3_600_000
const now = Date.UTC(2026, 11, 13, 12)
const base: View = { now, ascii: false, unavailable: false }
const allowance: AllowanceWindow = {
  id: "five", kind: "five-hour", usedPercent: 37, observedAt: now - 60_000, resetsAt: now + 3 * hour,
  source: "response-headers", fields: [],
}
const provider: ProviderTelemetry = {
  providerID: "terminal-fixture", account: { key: "opaque-account", label: "Test Account" }, current: true,
  updatedAt: now, windows: [allowance], balances: [],
}
const state = (providers: readonly ProviderTelemetry[]): TelemetryState => ({
  version: 2, revision: 1, capture: true, providers, sources: [], seen: [], settings: { endpoints: false, cli: false, cliOff: [] },
})
const history = {
  five: { resetsAt: now + 3 * hour, startsAt: now - 2 * hour, samples: [{ at: now - hour, used: 18 }, { at: now - 60_000, used: 37 }] },
}

test("allowance details show remaining share, reset, observation basis, history and projected pace", () => {
  const lines = detailLines({ ...base, state: state([provider]) }, "allowance", 64, history)
  const rendered = lines.join("\n")
  expect(rendered).toContain("37% Used · 63% Left")
  expect(rendered).toMatch(/Reset · In 3h at \d{2}:\d{2}/)
  expect(rendered).toContain("Observed · From response headers")
  expect(rendered).toContain("Recorded Usage History")
  expect(rendered).toContain("18% to 37% Used (2 Readings)")
  expect(rendered).toContain("Projected 93% Used at Reset")
  expect(lines.some(line => /^[▁-█]+$/u.test(line))).toBe(true)
  expect(rendered).not.toContain("opaque-account")
})

test("only the exact verified account's current history can produce a projection", () => {
  const text = (view: View, lookup: unknown = history) => detailLines(view, "allowance", 80, lookup).join("\n")
  const fresh = { ...base, state: state([provider]) }
  const other = { ...provider, account: { key: "another-account" } }
  expect(text({ ...base, state: state([provider, other]) })).not.toContain("Recorded Usage History")
  expect(text({ ...base, state: state([{ ...provider, account: { ...provider.account, unverified: true } }]) })).toContain("History Unavailable for Unverified Account")
  expect(text({ ...fresh, now: now + hour })).toContain("Recorded Usage History")
  expect(text({ ...fresh, now: now + hour })).not.toContain("Projected")
  expect(text({ ...fresh, now: now + 4 * hour })).toContain("Reset Passed. Waiting for a New Reading.")
  expect(text({ ...fresh, now: now + 4 * hour })).not.toContain("63% Left")
  expect(text(fresh, { five: { ...history.five, resetsAt: now - 1 } })).not.toContain("Recorded Usage History")
  expect(text(fresh, { five: { ...history.five, samples: [{ at: now + 5, used: 10 }, { at: now + 10, used: 20 }] } })).not.toContain("Recorded Usage History")
  expect(detailLines(fresh, "allowance", 72)).toContain("History Unavailable")
  expect(detailLines(fresh, "allowance", 72, {})).toContain("History Needs Two Readings in This Period")
  const amountOnly = { ...allowance, usedPercent: undefined, remaining: 137, unit: "requests" } as const
  expect(text({ ...base, state: state([{ ...provider, windows: [amountOnly] }]) })).toContain("137 Requests Left")
  expect(text({ ...base, state: state([{ ...provider, windows: [amountOnly] }]) })).not.toContain("%")
})

const model = { providerID: "fixture", id: "tiny", variant: "high" }
const tokens = { input: 10, output: 20, reasoning: 5, cache: { read: 6, write: 9 } }
const root = { id: "root", title: "Parent", cost: 3, tokens }
const current = { id: "seen", parentID: "root", title: "Session \u001b[31m猫\u001b[0m\n One", cost: 0.45, tokens, agent: "Build", model }
const sibling = { id: "other", parentID: "root", title: "Sibling", cost: 2, tokens }
const child = { id: "child", parentID: "seen", title: "Child", cost: 0.1, tokens }

function context() {
  const list = [root, current, sibling, child]
  const messages = [
    { type: "compaction", status: "completed", id: "compact" },
    { type: "assistant", id: "later", model, tokens, cost: 0.0015 },
  ]
  let detailReads = 0
  const ctx = {
    location: { directory: "/checkout", workspaceID: "opaque-workspace" }, app: { version: "2.5.1" },
    ui: { model: { current: () => ({ providerID: "fixture", modelID: "choice", variant: "low" }) } },
    data: {
      job: { list: () => [{ status: "running", command: "sensitive-argument" }] },
      session: {
        list: () => { detailReads++; return list }, get: (id: string) => list.find(s => s.id === id),
        family: () => list.map(s => s.id), status: (id: string) => id === "child" || id === "root" ? "running" : "idle",
        message: { list: () => messages }, permission: { list: () => [{}] }, form: { list: () => [] }, pending: { list: () => [{}] },
      },
      location: {
        model: { list: () => [{ ...model, name: "Tiny", limit: { context: 100, output: 40 } }] },
        provider: { list: () => [{ id: "fixture", name: "Fixture Provider" }] },
        vcs: { info: () => ({ provider: "git", branch: { current: "refactor", default: "main" } }) },
        mcp: { server: { list: () => [{ name: "Okay", status: { status: "connected" } }, { name: "Protected", status: { status: "needs_auth" } }] } },
      },
    },
  } as unknown as Plugin.Context
  return { ctx, detailReads: () => detailReads }
}

test("expanded session figures are read on request and distinguish observed, selected and descendant usage", () => {
  const { ctx, detailReads } = context()
  expect(sessionView(ctx, "seen").expanded).toBeUndefined()
  expect(detailReads()).toBe(0)
  const session = sessionView(ctx, "seen", true)
  expect(detailReads()).toBe(1)
  const view = { ...base, ...session }
  const text = (id: WidgetID) => detailLines(view, id, 64).join("\n")
  expect(text("model")).toContain("Last Used Model · Tiny")
  expect(text("model")).toContain("Selected Model · Fixture Provider / choice / low")
  expect(text("model")).toContain("Reasoning Tokens in Last Step · 5")
  expect(text("context")).toContain("50% Used")
  expect(text("context")).toContain("Free Context · 50")
  expect(text("context")).toContain("Cache Write · 9")
  expect(text("context")).toContain("Compactions in Loaded Messages · 1")
  expect(text("tokens")).toContain("Combined Total · 100")
  expect(text("tokens")).toContain("Cache Read · 12")
  expect(text("cost")).toContain("Session and Loaded Subagents · $0.55")
  expect(text("cost")).toContain("Latest Context Step · $0.0015")
  expect(text("activity")).toContain("Waiting for You")
  expect(text("activity")).toContain("Queued Items · 1")
  expect(text("activity")).toContain("Running Sessions · 1")
  expect(text("activity")).toContain("Running Subagents · 1")
  expect(text("activity")).not.toContain("sensitive-argument")
  expect(text("branch")).toContain("Workspace Directory · /checkout")
  expect(text("branch")).toContain("Default Branch · main")
  expect(text("branch")).not.toContain("opaque-workspace")
  expect(text("server")).toContain("MCP Connected · 1 of 2")
  expect(text("server")).toContain("MCP Needs Authentication · 1")
})

test("every widget fits the requested terminal width and ASCII mode scrubs host strings", () => {
  const { ctx } = context()
  const view = { ...base, ...sessionView(ctx, "seen", true), state: state([provider]) }
  for (const id of ids) {
    for (const ascii of [false, true]) {
      const lines = detailLines({ ...view, ascii }, id, 18, history)
      expect(lines.length).toBeGreaterThan(0)
      for (const line of lines) {
        expect(cellWidth(line)).toBeLessThanOrEqual(18)
        expect(line).not.toMatch(/[\p{Cc}\p{Bidi_Control}]/u)
        if (ascii) expect(line).toMatch(/^[ -~]*$/)
      }
    }
  }
  expect(detailLines(view, "allowance", 18, history)).toContain("63% Left")
})

test("server details show the typed source failure without redisplaying raw errors", () => {
  const telemetry = { ...state([]), sources: [{ id: "read", tier: "endpoint", providerID: "fixture", state: "error", reason: "timeout", detail: "private debug argument" }] } as const
  const lines = detailLines({ ...base, state: telemetry }, "server", 64)
  expect(lines).toContain("Sources With Errors · 1")
  expect(lines.join(" ")).toContain("The provider did not answer in time")
  expect(lines.join(" ")).not.toContain("private debug argument")
})
