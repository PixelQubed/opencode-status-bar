/**
 * The real bar as the preview of its own settings. While the Status bar settings page is open there is no routed
 * session (the page replaces it), so the session widgets would vanish just when the user is choosing how they look.
 * For that time only, the bar reads sample figures for what it cannot show: a session with a branch, a model, a context
 * window and token use, and sample allowances when no provider has reported any. Real figures always win where they
 * exist. The bar labels itself "Preview" and opens no detail view meanwhile, so a sample is never taken for a reading.
 *
 * Pure overlay: no timers, listeners or requests; leaving the page returns every accessor to the live one.
 */
import type { AllowanceWindow, Balance } from "../core/allowance"
import type { Status, ProviderView } from "./status"

const MINUTE = 60_000
const HOUR = 60 * MINUTE

type Model = NonNullable<ReturnType<Status["model"]>>
type Context = NonNullable<ReturnType<Status["context"]>>
type TokenUse = NonNullable<ReturnType<Status["tokens"]>>

const TOKENS = { input: 96_000, output: 28_400, reasoning: 3_600, cache: { read: 410_000, write: 12_000 } }

function sampleProviders(now: number): ProviderView[] {
  const window = (id: string, kind: AllowanceWindow["kind"], usedPercent: number, resetsIn: number) =>
    ({ id, kind, usedPercent, resetsAt: now + resetsIn, basis: "reported", source: "contributed", observedAt: now - MINUTE, fields: [] }) as unknown as AllowanceWindow
  const balance = { id: "credit", amount: 12.48, currency: "USD", basis: "reported", source: "contributed", observedAt: now - MINUTE, fields: [] } as unknown as Balance
  const view = (providerID: string, name: string, windows: AllowanceWindow[], balances: Balance[]): ProviderView => ({
    providerID,
    name,
    defaultName: name,
    windows,
    balances,
    others: 0, accountKey: "",
    active: true,
    installed: true,
    observedAt: now - MINUTE,
  })
  return [
    view("anthropic", "Anthropic", [window("5h", "five-hour", 34, 2.2 * HOUR), window("7d", "weekly", 81, 84 * HOUR)], []),
    view("openrouter", "OpenRouter", [], [balance]),
    view("zai-coding-plan", "Z.AI Coding Plan", [window("5h", "five-hour", 12, 3.1 * HOUR)], []),
  ]
}

export type PreviewStatus = Status & {
  /** True while the bar shows sample figures. */
  readonly previewing: () => boolean
}

/** The status the bar reads: the live one, with sample figures filling in while `on()` and no session is routed. */
export function withPreview(status: Status, on: () => boolean): PreviewStatus {
  const previewing = () => on() && !status.session()
  const sample = <T>(live: () => T, value: () => NonNullable<T>) => () => (previewing() ? (live() ?? value()) : live())
  const model: Model = {
    id: "claude-sonnet",
    providerID: "anthropic",
    name: "Claude Sonnet",
    provider: "Anthropic",
    observedVariant: "high",
    observed: true,
    reasoning: 0,
    selected: undefined,
    limit: { context: 200_000, output: 64_000 } as Model["limit"],
  }
  const context = { used: 84_000, limit: 200_000, percent: 42, tokens: TOKENS } as unknown as Context
  const tokens = { tokens: TOKENS, cost: 1.84, count: 1, last: undefined } as unknown as TokenUse
  return {
    ...status,
    previewing,
    // Truthy for the widgets' "is there a session" checks; nothing reads its fields while previewing.
    session: () => (previewing() ? ({} as NonNullable<ReturnType<Status["session"]>>) : status.session()),
    vcs: () => (previewing() ? ({ branch: { current: "feat/login-form" } } as unknown as ReturnType<Status["vcs"]>) : status.vcs()),
    tree: () => (previewing() ? { files: 3, added: 1, modified: 2, deleted: 0, additions: 42, deletions: 7, top: [] } : status.tree()),
    directory: () => (previewing() ? "~/projects/app" : status.directory()),
    model: sample(status.model, () => model),
    context: () => (previewing() ? context : status.context()),
    tokens: () => (previewing() ? tokens : status.tokens()),
    facts: () => (previewing() ? { title: "Fix the login form", created: status.now() - 38 * MINUTE, updated: status.now(), busy: undefined } : status.facts()) as ReturnType<Status["facts"]>,
    activity: () => (previewing() ? ({ state: "running", waiting: 0, queued: 0, agent: "build" } as unknown as ReturnType<Status["activity"]>) : status.activity()),
    providers: () => {
      const live = status.providers()
      if (!previewing() || live.some(p => p.windows.length > 0 || p.balances.length > 0)) return live
      return sampleProviders(status.now())
    },
  }
}
