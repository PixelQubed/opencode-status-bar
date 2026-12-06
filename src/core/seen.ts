/**
 * Counts what the server part observes per provider, so the bar can say why a provider shows no allowance: no response
 * seen yet, responses seen without a figure this plugin understands (with the names of rate-limit-looking headers,
 * never their values), or figures captured. In memory only; nothing here is sent anywhere.
 */
import type { Seen } from "./allowance"

const HINT = /rate|limit|quota|remaining|usage|reset|credit|retry/i
const MAX_HINTS = 20

interface Entry {
  responses: number
  frames: number
  matched: number
  lastAt: number
  hints: Set<string>
}

export class SeenCounter {
  private readonly entries = new Map<string, Entry>()

  private entry(providerID: string): Entry {
    let e = this.entries.get(providerID)
    if (!e) {
      e = { responses: 0, frames: 0, matched: 0, lastAt: 0, hints: new Set() }
      this.entries.set(providerID, e)
    }
    return e
  }

  /** A response arrived; `names` are its header names, `matched` whether a figure was read from it. */
  response(providerID: string, names: Iterable<string>, matched: boolean, now: number) {
    const e = this.entry(providerID)
    e.responses++
    e.lastAt = now
    if (matched) e.matched++
    else for (const name of names) if (HINT.test(name) && e.hints.size < MAX_HINTS) e.hints.add(name.toLowerCase().slice(0, 60))
  }

  frame(providerID: string, matched: boolean, now: number) {
    const e = this.entry(providerID)
    e.frames++
    e.lastAt = now
    if (matched) e.matched++
  }

  list(): Seen[] {
    return [...this.entries].map(([providerID, e]) => ({ providerID, responses: e.responses, frames: e.frames, matched: e.matched, lastAt: e.lastAt, hints: [...e.hints] }))
  }
}
