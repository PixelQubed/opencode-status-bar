/**
 * The latest figures per provider and account. An observation replaces the window or balance with the same id only if
 * it is at least as new; a reading that reports nothing changes nothing. A source that reports a complete set (OpenCode's
 * usage route, a documented endpoint) can replace its own earlier figures, so a removed budget disappears. Figures older
 * than the retention limit are dropped, so a provider that stopped reporting ends as unknown rather than as a figure
 * from weeks ago. Contributed figures are kept in memory only.
 *
 * Each window's share over its current period is kept beside it (core/history.ts), for the detail view's graph.
 *
 * Stored as `{ version: 2, entries, history }` (`history` is optional: a store without it loads with none). Figures stored by 0.1.x (an array of providers, no account) load as
 * `unattributed`, which the service shows only for a provider with at most one connection.
 */
import type { AllowanceWindow, Balance, SourceKind, Throttle } from "./allowance"
import { UsageHistory, type Period } from "./history"
import { UNATTRIBUTED, type AccountRef } from "./telemetry"

export const RETENTION_MS = 14 * 86_400_000
const MAX_ENTRIES = 200
const MAX_PER_ENTRY = 64

export interface StoreEntry {
  readonly providerID: string
  readonly account: AccountRef
  readonly windows: readonly AllowanceWindow[]
  readonly balances: readonly Balance[]
  readonly throttle?: Throttle
  readonly updatedAt: number
  readonly contributor?: string
}

export interface Reading {
  readonly windows?: readonly AllowanceWindow[]
  readonly balances?: readonly Balance[]
  readonly throttle?: Throttle
}

export interface ObserveOptions {
  /** Drop this source's earlier figures for the entry that the reading does not repeat. */
  readonly replace?: SourceKind
  readonly contributor?: string
  /** False keeps the entry out of storage (contributed figures). */
  readonly persist?: boolean
}

interface Entry {
  providerID: string
  account: AccountRef
  windows: Map<string, AllowanceWindow>
  balances: Map<string, Balance>
  throttle?: Throttle
  updatedAt: number
  contributor?: string
  persist: boolean
}

const keyOf = (providerID: string, account: string) => `${providerID}\u0001${account}`
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export class TelemetryStore {
  private readonly entries = new Map<string, Entry>()
  private readonly listeners = new Set<() => void>()
  private readonly history: UsageHistory
  revision = 0

  constructor(saved?: unknown) {
    this.restore(saved)
    this.history = new UsageHistory(isObj(saved) && saved.version === 2 ? saved.history : undefined)
  }

  /** Records a reading; true when anything changed. */
  observe(providerID: string, account: AccountRef, reading: Reading, now: number, options: ObserveOptions = {}): boolean {
    const windows = reading.windows ?? []
    const balances = reading.balances ?? []
    const key = keyOf(providerID, account.key)
    let entry = this.entries.get(key)
    if (!entry && windows.length === 0 && balances.length === 0 && !reading.throttle) return false
    if (!entry) {
      if (this.entries.size >= MAX_ENTRIES) this.evictOldest()
      entry = { providerID, account, windows: new Map(), balances: new Map(), updatedAt: now, contributor: options.contributor, persist: options.persist !== false }
      this.entries.set(key, entry)
    }
    let changed = false
    if (account.label !== undefined && account.label !== entry.account.label) {
      entry.account = { ...entry.account, label: account.label }
      changed = true
    }
    if (options.replace) {
      const keepW = new Set(windows.map(w => w.id))
      for (const [id, w] of entry.windows) if (w.source === options.replace && !keepW.has(id)) changed = entry.windows.delete(id) || changed
      const keepB = new Set(balances.map(b => b.id))
      for (const [id, b] of entry.balances) if (b.source === options.replace && !keepB.has(id)) changed = entry.balances.delete(id) || changed
    }
    for (const w of windows) {
      const known = entry.windows.get(w.id)
      if (known && known.observedAt > w.observedAt) continue
      if (!known && entry.windows.size >= MAX_PER_ENTRY) continue
      entry.windows.set(w.id, w)
      this.history.record(`${key}\u0001${w.id}`, w)
      changed = true
    }
    for (const b of balances) {
      const known = entry.balances.get(b.id)
      if (known && known.observedAt > b.observedAt) continue
      if (!known && entry.balances.size >= MAX_PER_ENTRY) continue
      entry.balances.set(b.id, b)
      changed = true
    }
    if (reading.throttle && (!entry.throttle || reading.throttle.at >= entry.throttle.at)) {
      entry.throttle = reading.throttle
      changed = true
    }
    if (entry.windows.size === 0 && entry.balances.size === 0 && !entry.throttle) {
      this.entries.delete(key)
      if (changed) this.bump()
      return changed
    }
    if (!changed) return false
    entry.updatedAt = Math.max(entry.updatedAt, now)
    this.bump()
    return true
  }

  /** Removes every entry the predicate selects; true when anything was removed. */
  remove(select: (entry: StoreEntry) => boolean): boolean {
    let removed = false
    for (const [key, entry] of this.entries) if (select(this.view(entry))) removed = this.entries.delete(key) || removed
    if (removed) this.bump()
    return removed
  }

  find(providerID: string, accountKey: string): StoreEntry | undefined {
    const entry = this.entries.get(keyOf(providerID, accountKey))
    return entry ? this.view(entry) : undefined
  }

  list(now: number): StoreEntry[] {
    this.prune(now)
    return [...this.entries.values()].map(e => this.view(e))
  }

  onChange(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** The current period of each window of one provider's account that has one, by window id. */
  historyOf(providerID: string, accountKey: string, now: number): Record<string, Period> {
    this.prune(now)
    return this.history.under(`${keyOf(providerID, accountKey)}\u0001`, now)
  }

  /** The stored form: persisted entries only. */
  serialize(now: number) {
    const entries = this.list(now).filter(e => this.entries.get(keyOf(e.providerID, e.account.key))?.persist !== false)
    const kept = new Set(entries.flatMap(e => e.windows.map(w => `${keyOf(e.providerID, e.account.key)}\u0001${w.id}`)))
    return { version: 2 as const, entries, history: this.history.serialize(now, key => kept.has(key)) }
  }

  private view(entry: Entry): StoreEntry {
    return {
      providerID: entry.providerID,
      account: entry.account,
      windows: [...entry.windows.values()],
      balances: [...entry.balances.values()],
      throttle: entry.throttle,
      updatedAt: entry.updatedAt,
      contributor: entry.contributor,
    }
  }

  private bump() {
    this.revision++
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // A listener's failure must not stop the others.
      }
    }
  }

  private evictOldest() {
    let oldest: [string, Entry] | undefined
    for (const item of this.entries) if (!oldest || item[1].updatedAt < oldest[1].updatedAt) oldest = item
    if (oldest) this.entries.delete(oldest[0])
  }

  private prune(now: number) {
    for (const [key, entry] of this.entries) {
      for (const [id, w] of entry.windows) if (now - w.observedAt > RETENTION_MS) entry.windows.delete(id)
      for (const [id, b] of entry.balances) if (now - b.observedAt > RETENTION_MS) entry.balances.delete(id)
      if (entry.throttle && now - entry.throttle.at > RETENTION_MS) entry.throttle = undefined
      if (entry.windows.size === 0 && entry.balances.size === 0 && !entry.throttle) this.entries.delete(key)
    }
    // History goes with its window.
    this.history?.prune(now, key => {
      const at = key.lastIndexOf("\u0001")
      return this.entries.get(key.slice(0, at))?.windows.has(key.slice(at + 1)) === true
    })
  }

  private restore(saved: unknown) {
    // 0.1.x: an array of `{ providerID, windows, throttle, updatedAt }` with no account.
    const legacy = Array.isArray(saved)
    const items: unknown[] = legacy ? (saved as unknown[]) : isObj(saved) && saved.version === 2 && Array.isArray(saved.entries) ? saved.entries : []
    for (const item of items.slice(0, MAX_ENTRIES)) {
      if (!isObj(item) || typeof item.providerID !== "string") continue
      const account: AccountRef =
        !legacy && isObj(item.account) && typeof item.account.key === "string"
          ? { key: item.account.key, integrationID: typeof item.account.integrationID === "string" ? item.account.integrationID : undefined, label: typeof item.account.label === "string" ? item.account.label : undefined }
          : { key: UNATTRIBUTED }
      const windows = new Map<string, AllowanceWindow>()
      for (const w of Array.isArray(item.windows) ? item.windows : []) {
        if (isObj(w) && typeof w.id === "string" && typeof w.observedAt === "number" && typeof w.kind === "string" && typeof w.source === "string") windows.set(w.id, w as unknown as AllowanceWindow)
      }
      const balances = new Map<string, Balance>()
      for (const b of Array.isArray(item.balances) ? item.balances : []) {
        if (isObj(b) && typeof b.id === "string" && typeof b.amount === "number" && typeof b.observedAt === "number" && typeof b.currency === "string") balances.set(b.id, b as unknown as Balance)
      }
      const throttle = isObj(item.throttle) && typeof item.throttle.at === "number" ? (item.throttle as unknown as Throttle) : undefined
      if (windows.size === 0 && balances.size === 0 && !throttle) continue
      this.entries.set(keyOf(item.providerID, account.key), { providerID: item.providerID, account, windows, balances, throttle, updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0, persist: true })
    }
  }
}
