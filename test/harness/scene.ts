/**
 * A scripted Status for the harness: every accessor the bar, its detail views and the settings page read, backed by
 * one store the measuring script changes through `window.osb.set`. Shapes follow src/gui/status.ts; values default to
 * a busy session with three reporting providers.
 */
import { createSignal } from "solid-js"
import type { AllowanceWindow, Balance } from "../../src/core/allowance"
import type { TreeSummary } from "../../src/core/workspace"
import type { SourceHealth, SourceSettings } from "../../src/core/telemetry"
import type { ProviderView } from "../../src/gui/status"
import { lengthOf, type Period } from "../../src/core/history"

/**
 * Illustrative history for the harness only: a period from its start to now, rising in uneven steps to the window's
 * current share, sampled every 20 minutes. Not telemetry.
 */
function sampleHistory(windows: readonly AllowanceWindow[], now: number): Record<string, Period> {
  const out: Record<string, Period> = {}
  for (const w of windows) {
    const length = lengthOf(w)
    if (w.usedPercent === undefined || w.resetsAt === undefined || length === undefined) continue
    const startsAt = w.resetsAt - length
    const samples = []
    const step = 20 * MIN
    let high = 0
    for (let at = startsAt + step, i = 1; at <= w.observedAt; at += step, i++) {
      // Bursts of work and quiet stretches; a share within a period only rises.
      const share = (at - startsAt) / (w.observedAt - startsAt)
      high = Math.max(high, Math.round(w.usedPercent * Math.min(1, share * (0.8 + 0.25 * Math.sin(i / 5)))))
      samples.push({ at, used: high })
    }
    samples.push({ at: w.observedAt, used: w.usedPercent })
    out[w.id] = { resetsAt: w.resetsAt, startsAt, samples: samples.filter((s, i, all) => i === 0 || s.at > all[i - 1]!.at) }
  }
  void now
  return out
}

/** How often the views asked for history: pointing at a graph must not ask again. `without`: window ids the server part
 *  has recorded nothing for, as for a window not seen since history began. */
interface HistoryRequest {
  readonly id: number
  readonly providerID: string
  readonly accountKey: string
  completedAt?: number
}
export const historyCalls = { n: 0, delay: 0, without: new Set<string>(), requests: [] as HistoryRequest[] }

const MIN = 60_000
const HOUR = 60 * MIN
const START = Date.UTC(2026, 11, 8, 10, 0, 0)

export interface Scene {
  session: boolean
  branch: string | undefined
  defaultBranch: string | undefined
  tree: TreeSummary | undefined
  sync: { ahead: number; behind: number; upstream?: string } | undefined
  model: { name: string; provider: string; variant?: string; selectedVariant?: string; observed: boolean } | undefined
  context: { used: number; limit?: number; percent?: number } | undefined
  tokens: { input: number; output: number; reasoning: number; read: number; write: number; cost: number; count: number } | undefined
  activity: { state: "idle" | "running" | "waiting"; agent?: string; waiting: number; queued: number } | undefined
  sessions: { sessions: number; subagents: number; items: { id: string; title?: string; parentID?: string }[] } | undefined
  connection: { name: string; connected: boolean; compatible: boolean; local: boolean; builtin: boolean; url: string } | undefined
  mcp: { total: number; connected: number; failed: string[]; needsAuth: string[] } | undefined
  title: string | undefined
  directory: string | undefined
  providers: ProviderView[]
  /** The server part's sources and switches, as the Providers tab reads them. */
  sources: SourceHealth[]
  sourceSettings: SourceSettings | undefined
}

/** The coding-agent CLIs as found on a machine with Codex and Antigravity signed in and Claude Code installed. */
export const cliSources = (now: number): SourceHealth[] => [
  { id: "cli:codex", tier: "tool", providerID: "cli-codex", state: "ok", reason: "ok", detail: "v0.174.0", at: now - 2 * MIN, okAt: now - 2 * MIN, nextAt: now + 3 * MIN },
  { id: "cli:antigravity", tier: "tool", providerID: "antigravity-acp", state: "ok", reason: "ok", detail: "v1.5.27", at: now - 2 * MIN, okAt: now - 2 * MIN, nextAt: now + 3 * MIN },
  { id: "cli:claude-code", tier: "tool", providerID: "cli-claude-code", state: "none", reason: "bridge-off", at: now - MIN, nextAt: now + MIN },
]
/** The command the server part prepares for the Claude Code bridge: a long, real-looking path. */
export const BRIDGE_COMMAND = 'node "C:/Users/someone-with-a-long-name/.local/state/opencode-status-bar/claude-statusline-bridge.mjs"'
export const sourceCalls: { setSources: unknown[]; prepareBridge: number } = { setSources: [], prepareBridge: 0 }

export const window5h = (id: string, kind: AllowanceWindow["kind"], usedPercent: number | undefined, resetsIn: number, extra: Partial<AllowanceWindow> = {}) =>
  ({ id, kind, usedPercent, resetsAt: START + resetsIn, basis: "reported", source: "header", observedAt: START - MIN, fields: [], ...extra }) as unknown as AllowanceWindow

export const provider = (providerID: string, name: string, windows: AllowanceWindow[], balances: Balance[] = []): ProviderView => ({
  providerID,
  name,
  defaultName: name,
  windows,
  balances,
  others: 0, accountKey: "",
  active: true,
  installed: true,
  observedAt: START - MIN,
})

export const SAMPLE_PROVIDERS = (): ProviderView[] => [
  provider("anthropic", "Anthropic", [
    window5h("5h", "five-hour", 34, 2.2 * HOUR),
    window5h("7d", "weekly", 81, 84 * HOUR),
    window5h("7d_fable", "weekly", 22, 84 * HOUR, { scope: "7d_fable" }),
  ]),
  provider("openai", "OpenAI", [window5h("5h", "five-hour", 9, 4.6 * HOUR), window5h("7d", "weekly", 47, 50 * HOUR)]),
  provider("openrouter", "OpenRouter", [], [{ id: "credit", amount: 12.48, currency: "USD", basis: "reported", source: "endpoint", observedAt: START - MIN, fields: [] } as unknown as Balance]),
]

const initial = (): Scene => ({
  session: true,
  branch: "feat/widget-configuration",
  defaultBranch: "main",
  tree: { files: 12, added: 2, modified: 9, deleted: 1, additions: 248, deletions: 32, top: [] },
  sync: { ahead: 2, behind: 1, upstream: "origin/feat/widget-configuration" },
  model: { name: "Claude Sonnet 4.5", provider: "Anthropic", variant: "high", observed: true },
  context: { used: 84_000, limit: 200_000, percent: 42 },
  tokens: { input: 96_000, output: 28_400, reasoning: 3_600, read: 410_000, write: 12_000, cost: 1.84, count: 3 },
  activity: { state: "running", agent: "build", waiting: 0, queued: 0 },
  sessions: { sessions: 2, subagents: 1, items: [{ id: "ses_1", title: "Refit the status bar" }, { id: "ses_2", title: "Audit usage sources" }, { id: "ses_3", title: "Explore widgets", parentID: "ses_1" }] },
  connection: { name: "Local", connected: true, compatible: true, local: true, builtin: true, url: "http://127.0.0.1:4096" },
  mcp: { total: 3, connected: 3, failed: [], needsAuth: [] },
  title: "Fix the login form",
  directory: "C:/projects/app",
  providers: SAMPLE_PROVIDERS(),
  sources: cliSources(START),
  sourceSettings: { endpoints: true, cli: true, cliOff: [] },
})

export function scene() {
  const [s, setS] = createSignal<Scene>(initial())
  const [now, setNow] = createSignal(START)
  const [fast, setFast] = createSignal(false)
  const status = {
    now,
    setFast,
    fast,
    session: () => (s().session ? { id: "ses_1", directory: s().directory, local: true, background: [] } : undefined),
    connection: () => s().connection,
    mcp: () => s().mcp,
    vcs: () => (s().branch === undefined && !s().session ? undefined : { branch: { current: s().branch, default: s().defaultBranch } }),
    tree: () => s().tree,
    treeAt: () => now() - 20_000,
    sync: () => s().sync,
    syncAt: () => now() - 20_000,
    syncProblem: () => (s().sync ? undefined : "no-upstream"),
    refreshGit: () => undefined,
    directory: () => s().directory,
    worktree: () => false,
    model: () => {
      const m = s().model
      return m
        ? {
            id: "model",
            providerID: "anthropic",
            name: m.name,
            provider: m.provider,
            observedVariant: m.observed ? m.variant : undefined,
            observed: m.observed,
            reasoning: 0,
            selected: { id: "model", providerID: "anthropic", variant: m.selectedVariant ?? m.variant, name: m.name, provider: m.provider },
            limit: { context: 200_000, output: 64_000 },
          }
        : undefined
    },
    context: () => {
      const c = s().context
      const k = s().tokens
      return c ? { ...c, tokens: k ? { input: k.input, output: k.output, reasoning: k.reasoning, cache: { read: k.read, write: k.write } } : undefined } : undefined
    },
    compaction: () => undefined,
    tokens: () => {
      const k = s().tokens
      const tokens = k ? { input: k.input, output: k.output, reasoning: k.reasoning, cache: { read: k.read, write: k.write } } : undefined
      // The routed session alone: about two thirds of the tree in this scene.
      const own = tokens ? { input: Math.round(tokens.input * 0.6), output: Math.round(tokens.output * 0.6), reasoning: Math.round(tokens.reasoning * 0.6), cache: { read: Math.round(tokens.cache.read * 0.6), write: Math.round(tokens.cache.write * 0.6) } } : undefined
      return k ? { tokens, cost: k.cost, count: k.count, own: { tokens: own!, cost: k.cost * 0.6, count: 1 }, last: undefined } : undefined
    },
    sessions: () => (s().sessions ? { ...s().sessions!, background: [] } : undefined),
    activity: () => s().activity,
    facts: () => (s().session ? { title: s().title, created: now() - 38 * MIN, updated: now(), busy: s().activity?.state === "running" ? now() - 95_000 : undefined } : undefined),
    providers: () => s().providers,
    seenOf: () => undefined,
    serverCurrent: () => true,
    routeEpoch: () => 1,
    legacyHistory: () => undefined,
    sources: () => s().sources,
    sourceSettings: () => s().sourceSettings,
    // As the server part does: the switches change, and a CLI switched off shows as off.
    setSources: async (patch: { endpoints?: boolean; cli?: boolean; cliOff?: string[] }) => {
      sourceCalls.setSources.push(patch)
      setS(prev => {
        const settings = { ...prev.sourceSettings!, ...patch }
        const on = (id: string) => settings.cli && !settings.cliOff.includes(id.slice(4))
        const sources = prev.sources.map(x => (!x.id.startsWith("cli:") ? x : on(x.id) ? (x.state === "off" ? { ...x, state: "ok" as const, reason: "ok" as const } : x) : { ...x, state: "off" as const, reason: "switched-off" as const }))
        return { ...prev, sourceSettings: settings, sources }
      })
    },
    prepareBridge: async () => {
      sourceCalls.prepareBridge += 1
      await new Promise(done => setTimeout(done, 50))
      setS(prev => ({ ...prev, sourceSettings: { ...prev.sourceSettings!, bridge: BRIDGE_COMMAND } }))
      return BRIDGE_COMMAND
    },
    refresh: async () => new Promise<void>(done => setTimeout(done, 300)),
    pollable: (id: string) => id === "openrouter",
    history: async (id: string, accountKey = "") => {
      const first = s().providers.find(p => p.providerID === id)
      const scope = first && [first, ...(first.otherScopes ?? [])].find(p => p.providerID === id && p.accountKey === accountKey)
      const periods = sampleHistory(scope?.windows ?? [], now())
      for (const w of historyCalls.without) delete periods[w]
      // Bind the answer when requested. Delivering it later must never pick up the newly selected account or data.
      const request: HistoryRequest = { id: ++historyCalls.n, providerID: id, accountKey }
      historyCalls.requests.push(request)
      if (historyCalls.requests.length > 32) historyCalls.requests.shift()
      const delay = historyCalls.delay
      if (delay > 0) await new Promise(done => setTimeout(done, delay))
      request.completedAt = performance.now()
      return periods
    },
    link: () => "ready",
    capture: () => true,
    snapshotAt: () => now() - 5_000,
    usageSynced: () => true,
    nativeUsageHint: () => undefined,
    nativeUsageUnavailable: () => undefined,
    reload: async () => undefined,
    refreshOpencode: () => undefined,
    refreshOpencodeOnOpen: () => undefined,
  }
  return {
    status,
    set: (patch: Partial<Scene>) => setS(prev => ({ ...prev, ...patch })),
    reset: () => setS(initial()),
    setNow,
  }
}
