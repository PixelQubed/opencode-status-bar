/**
 * The figures the Detail View settings preview draws: the live ones wherever there are any, and demonstration figures
 * for what there is nothing live to show (the settings page has no routed session, and a provider may not have
 * reported yet). The preview says which it is showing.
 *
 * A demonstration allowance comes with a demonstration history, so its graph styles can be seen; it is generated
 * here, from nothing, in the settings preview only, labelled as such, and never stored, sent or shown in the bar's
 * own views. Live providers are previewed with the history the plugin keeps.
 *
 * Pure overlay: no timers, listeners or requests of its own; a refresh pressed in the preview does nothing.
 */
import { createMemo } from "solid-js"
import type { AllowanceWindow } from "../core/allowance"
import { lengthOf, type Period } from "../core/history"
import type { ProviderView, Status } from "./status"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Context = NonNullable<ReturnType<Status["context"]>>
type TokenUse = NonNullable<ReturnType<Status["tokens"]>>
type Model = NonNullable<ReturnType<Status["model"]>>

const TOKENS = { input: 96_000, output: 28_400, reasoning: 3_600, cache: { read: 410_000, write: 12_000 } }

/** Demonstration providers: one with several windows, one with a single window. */
export const DEMO_PROVIDERS = ["demo-plan", "demo-single"]

function demoProviders(now: number): ProviderView[] {
  // Reset times on the quarter hour, so the demonstration does not creep with the clock.
  const at = (ms: number) => Math.ceil((now + ms) / (15 * MINUTE)) * 15 * MINUTE
  const window = (id: string, kind: AllowanceWindow["kind"], usedPercent: number, resetsIn: number, scope?: string) =>
    ({ id, kind, usedPercent, resetsAt: at(resetsIn), scope, basis: "reported", source: "contributed", observedAt: now - MINUTE, fields: [] }) as unknown as AllowanceWindow
  const view = (providerID: string, name: string, windows: AllowanceWindow[]): ProviderView => ({
    providerID,
    name,
    defaultName: name,
    windows,
    balances: [],
    others: 0, accountKey: "",
    active: true,
    installed: true,
    observedAt: now - MINUTE,
  })
  return [
    view("demo-plan", "Demonstration plan", [window("5h", "five-hour", 34, 2.2 * HOUR), window("7d", "weekly", 81, 84 * HOUR), window("7d_large", "weekly", 22, 84 * HOUR, "7d_large")]),
    view("demo-single", "Demonstration single window", [window("5h", "five-hour", 58, 1.4 * HOUR)]),
  ]
}

/**
 * A demonstration period for each window: from its start to now, rising in uneven steps to its current share (bursts
 * of work and quiet stretches), one observation every few minutes of the period's length. Deterministic.
 */
export function demoHistory(windows: readonly AllowanceWindow[]): Record<string, Period> {
  const out: Record<string, Period> = {}
  for (const w of windows) {
    const length = lengthOf(w)
    if (w.usedPercent === undefined || w.resetsAt === undefined || length === undefined) continue
    const startsAt = w.resetsAt - length
    const step = Math.max(10 * MINUTE, Math.round(length / 120))
    const samples: { at: number; used: number }[] = []
    let high = 0
    for (let at = startsAt + step, i = 1; at < w.observedAt; at += step, i++) {
      const share = (at - startsAt) / (w.observedAt - startsAt)
      // A share only rises within a period.
      high = Math.max(high, Math.round(w.usedPercent * Math.min(1, share * (0.8 + 0.25 * Math.sin(i / 5)))))
      if (samples.at(-1)?.used !== high || i % 6 === 0) samples.push({ at, used: high })
    }
    samples.push({ at: w.observedAt, used: w.usedPercent })
    out[w.id] = { resetsAt: w.resetsAt, startsAt, samples }
  }
  return out
}

export type DemoStatus = Status & {
  /** Whether a detail view (by widget id) is drawn from demonstration figures. */
  readonly isDemo: (id: string) => boolean
}

export function withDemo(status: Status): DemoStatus {
  const liveProviders = () => status.providers().filter(p => p.windows.length > 0 || p.balances.length > 0)
  // Built once per quarter hour, not on every read: the views key their cards by these objects' windows, and a new
  // set on every clock tick or setting would build them again.
  const quarter = createMemo(() => Math.floor(status.now() / (15 * MINUTE)) * 15 * MINUTE)
  const demo = createMemo(() => demoProviders(quarter()))
  const providers = () => (liveProviders().length > 0 ? status.providers() : demo())
  const demoProvider = (id: string) => DEMO_PROVIDERS.includes(id) && !liveProviders().some(p => p.providerID === id)
  const model: Model = {
    id: "demo-model",
    providerID: "demo-plan",
    name: "Demonstration model",
    provider: "Demonstration plan",
    observedVariant: "high",
    observed: true,
    reasoning: 0,
    selected: undefined,
    limit: { context: 200_000, output: 64_000 } as Model["limit"],
  }
  const context = { used: 84_000, limit: 200_000, percent: 42, tokens: TOKENS } as unknown as Context
  const tokens = { tokens: TOKENS, cost: 1.84, count: 2, last: undefined } as unknown as TokenUse
  const tree = { files: 5, added: 1, modified: 3, deleted: 1, additions: 142, deletions: 37, top: [
    { file: "src/gui/details.tsx", status: "modified", additions: 88, deletions: 21 },
    { file: "src/gui/usage-chart.tsx", status: "modified", additions: 31, deletions: 9 },
    { file: "src/core/chart.ts", status: "added", additions: 19, deletions: 0 },
    { file: "docs/guide.md", status: "modified", additions: 4, deletions: 2 },
    { file: "src/legacy.ts", status: "deleted", additions: 0, deletions: 5 },
  ] } as unknown as ReturnType<Status["tree"]>
  const live = <T>(read: () => T, demo: () => NonNullable<T>) => () => read() ?? demo()
  // A view is drawn from demonstration figures when anything it reads falls back to them below.
  const isDemo = (id: string): boolean => {
    if (id.startsWith("allowance:")) return demoProvider(id.slice("allowance:".length))
    switch (id) {
      case "context":
        return status.context() === undefined
      case "tokens":
      case "cost":
        return status.tokens() === undefined
      case "branch":
      case "directory":
        return status.vcs() === undefined || status.directory() === undefined
      case "model":
        return status.model() === undefined
      case "sessions":
        return status.sessions() === undefined || status.activity() === undefined
      case "title":
      case "requests":
        return status.activity() === undefined
      default:
        return false
    }
  }
  return {
    ...status,
    isDemo,
    providers,
    history: (id: string, accountKey?: string) => (demoProvider(id) ? Promise.resolve(demoHistory(providers().find(p => p.providerID === id)?.windows ?? [])) : status.history(id, accountKey)),
    context: live(status.context, () => context),
    tokens: live(status.tokens, () => tokens),
    model: live(status.model, () => model),
    vcs: live(status.vcs, () => ({ branch: { current: "feat/demonstration", default: "main" } }) as unknown as NonNullable<ReturnType<Status["vcs"]>>),
    tree: () => (status.vcs() ? status.tree() : tree),
    // A demonstration tree was never read: no read time.
    treeAt: () => (status.vcs() ? status.treeAt() : undefined),
    sync: () => (status.vcs() ? status.sync() : { ahead: 2, behind: 0, upstream: "origin/feat/demonstration" }),
    directory: () => status.directory() ?? "~/projects/demonstration",
    sessions: live(status.sessions, () => ({ sessions: 1, subagents: 1, items: [{ id: "a", title: "Demonstration session" }, { id: "b", title: "Explore", parentID: "a" }], background: [] }) as unknown as NonNullable<ReturnType<Status["sessions"]>>),
    activity: live(status.activity, () => ({ state: "running", waiting: 0, queued: 0, agent: "build" }) as unknown as NonNullable<ReturnType<Status["activity"]>>),
    // Inert: nothing in the preview reads again.
    refresh: async () => undefined,
    refreshGit: () => undefined,
  }
}
