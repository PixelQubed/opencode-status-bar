/**
 * Session figures from data OpenCode already synced to the window. The context figure follows the Desktop app's own
 * session header exactly: the step `lastAssistantWithUsage` selects, all five token classes summed, divided by the
 * catalogue model's context limit and rounded. Nothing here requests anything.
 */

export interface Tokens {
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cache: { readonly read: number; readonly write: number }
}

export const ZERO: Tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

export const total = (t: Tokens) => t.input + t.output + t.reasoning + t.cache.read + t.cache.write

export function add(a: Tokens, b: Tokens): Tokens {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    reasoning: a.reasoning + b.reasoning,
    cache: { read: a.cache.read + b.cache.read, write: a.cache.write + b.cache.write },
  }
}

export interface ContextUsage {
  /** Tokens in the context window now. */
  readonly used: number
  /** The model's context limit, when the catalogue knows it. */
  readonly limit?: number
  /** Rounded percentage, as the Desktop header shows it; undefined without a limit. */
  readonly percent?: number
}

export function contextUsage(step: { readonly tokens: Tokens } | undefined, limit: number | undefined): ContextUsage | undefined {
  if (!step) return undefined
  const used = total(step.tokens)
  return { used, limit: limit && limit > 0 ? limit : undefined, percent: limit && limit > 0 ? Math.round((used / limit) * 100) : undefined }
}

export interface SessionLike {
  readonly id: string
  readonly parentID?: string
  readonly title?: string
  readonly tokens?: Tokens
  readonly cost?: number
}

/** Tokens and cost of a session and its descendants (subagents), from their recorded totals. */
export function treeTotals(sessions: readonly (SessionLike | undefined)[]): { tokens: Tokens; cost: number; count: number } {
  let tokens = ZERO
  let cost = 0
  let count = 0
  for (const s of sessions) {
    if (!s) continue
    count++
    if (s.tokens) tokens = add(tokens, s.tokens)
    if (typeof s.cost === "number" && Number.isFinite(s.cost)) cost += s.cost
  }
  return { tokens, cost, count }
}

export interface RunningSummary {
  /** Running sessions without a parent. */
  readonly sessions: number
  /** Running sessions with a parent: subagents. */
  readonly subagents: number
  readonly items: readonly { id: string; title?: string; parentID?: string }[]
}

/** Splits the server's running sessions into top-level sessions and subagents. */
export function running(active: readonly string[], get: (id: string) => SessionLike | undefined): RunningSummary {
  const items = active.map(id => {
    const info = get(id)
    return { id, title: info?.title, parentID: info?.parentID }
  })
  return { sessions: items.filter(i => !i.parentID).length, subagents: items.filter(i => i.parentID).length, items }
}

interface AssistantLike {
  readonly type: string
  readonly model?: { readonly id: string; readonly providerID: string; readonly variant?: string }
  readonly tokens?: Tokens
}

/** The model and reasoning variant of the latest assistant step that ran: what was observed, not what is selected. */
export function observedModel(messages: readonly AssistantLike[]): { id: string; providerID: string; variant?: string; reasoning: number } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.type === "assistant" && m.model) return { ...m.model, reasoning: m.tokens?.reasoning ?? 0 }
  }
  return undefined
}
