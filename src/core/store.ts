/**
 * The latest figures per provider and account, ordered by the time of their evidence. A complete source snapshot
 * can withdraw its earlier figures. Its clock survives an empty result so delayed readings cannot restore them.
 * Figures and clocks are retained for a bounded time. Contributed figures are kept in memory only.
 *
 * Each window's share over its current period is kept beside it (core/history.ts), for the detail view's graph.
 *
 * Storage version 3 records source clocks alongside entries. A legacy import can recover figures, while history
 * from before version 3 lacks verified timing and does not become live chart data.
 */
import { evidenceTime, type AllowanceWindow, type Balance, type SourceKind, type Throttle } from "./allowance"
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
  /** Time of a complete source snapshot, including an empty one, in epoch milliseconds. */
  readonly replaceObservedAt?: number
  readonly contributor?: string
  /** False keeps the entry out of storage (contributed figures). */
  readonly persist?: boolean
}

interface Entry {
  providerID: string
  account: AccountRef
  windows: Map<string, AllowanceWindow>
  balances: Map<string, Balance>
  clocks: Map<SourceKind, SourceClock>
  throttle?: Throttle
  updatedAt: number
  contributor?: string
  persist: boolean
}

interface SourceClock {
  readonly latest: number
  readonly complete?: number
}

type Figure = AllowanceWindow | Balance

const keyOf = (providerID: string, account: string) => `${providerID}\u0001${account}`
const figureKey = (key: string, id: string) => `${key}\u0001${id}`
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v)
const atOf = (value: Figure) => evidenceTime(value) ?? value.observedAt
const retained = (at: number, now: number) => finite(at) && at <= now && now - at <= RETENTION_MS
const hasFigures = (entry: Entry) => entry.windows.size > 0 || entry.balances.size > 0 || entry.throttle !== undefined

/** The stored clock for the last accepted delta and the last authoritative complete reading. */
function note(entry: Entry, source: SourceKind, at: number, complete = false) {
  const before = entry.clocks.get(source)
  entry.clocks.set(source, { latest: Math.max(before?.latest ?? -Infinity, at), complete: complete ? at : before?.complete })
  entry.updatedAt = Math.max(entry.updatedAt, at)
}

function put<T extends Figure>(entry: Entry, figures: Map<string, T>, value: T, replace: SourceKind | undefined): boolean {
  const at = atOf(value)
  const prior = figures.get(value.id)
  const floor = entry.clocks.get(value.source)?.complete
  if (value.source !== replace && floor !== undefined && at <= floor) return false
  if (prior ? at <= atOf(prior) : figures.size >= MAX_PER_ENTRY) return false
  figures.set(value.id, value.observedAt === at ? value : { ...value, observedAt: at })
  note(entry, value.source, at)
  return true
}

export class TelemetryStore {
  private readonly entries = new Map<string, Entry>()
  private readonly listeners = new Set<() => void>()
  private readonly history: UsageHistory
  revision = 0

  constructor(saved?: unknown) {
    this.restore(saved)
    this.history = new UsageHistory(isObj(saved) && saved.version === 3 ? saved.history : undefined)
  }

  /** Records a reading; true when anything changed. */
  observe(providerID: string, account: AccountRef, reading: Reading, now: number, options: ObserveOptions = {}): boolean {
    const key = keyOf(providerID, account.key)
    let entry = this.entries.get(key)
    const replace = options.replace
    let snapshotAt: number | undefined
    if (replace) {
      const times = [...(reading.windows ?? []), ...(reading.balances ?? [])].filter(f => f.source === replace).map(atOf)
      snapshotAt = options.replaceObservedAt ?? (times.length ? Math.max(...times) : now)
      const clock = entry?.clocks.get(replace)
      if (!retained(snapshotAt, now) || times.some(at => !retained(at, now) || at > snapshotAt!) ||
        (clock !== undefined && (snapshotAt < clock.latest || (clock.complete !== undefined && snapshotAt <= clock.complete)))) return false
    }
    const windows = (reading.windows ?? []).filter(w => retained(atOf(w), now))
    const balances = (reading.balances ?? []).filter(b => retained(atOf(b), now))
    const throttle = reading.throttle && retained(reading.throttle.at, now) ? reading.throttle : undefined
    if (!entry && snapshotAt === undefined && windows.length === 0 && balances.length === 0 && !throttle) return false
    if (!entry) {
      if (this.entries.size >= MAX_ENTRIES) this.evictOldest()
      entry = { providerID, account, windows: new Map(), balances: new Map(), clocks: new Map(), updatedAt: 0, contributor: options.contributor, persist: options.persist !== false }
      this.entries.set(key, entry)
    }
    let changed = false
    if (account.unverified === true && entry.account.unverified !== true) {
      entry.account = { ...entry.account, unverified: true }
      for (const id of entry.windows.keys()) this.history.forget(figureKey(key, id))
      changed = true
    }
    if (replace && snapshotAt !== undefined) {
      const keepW = new Set(windows.filter(w => w.source === replace).map(w => w.id))
      for (const [id, w] of entry.windows) {
        if (w.source !== replace || keepW.has(id)) continue
        entry.windows.delete(id)
        this.history.forget(figureKey(key, id))
      }
      const keepB = new Set(balances.filter(b => b.source === replace).map(b => b.id))
      for (const [id, b] of entry.balances) if (b.source === replace && !keepB.has(id)) entry.balances.delete(id)
      // A contribution's own complete snapshot can withdraw its throttle. Other throttle sources report independently.
      if (replace === "contributed" && account.key.startsWith("contrib:") && !throttle) entry.throttle = undefined
      note(entry, replace, snapshotAt, true)
      changed = true
    }
    for (const w of windows) {
      const known = entry.windows.get(w.id)
      if (known?.resetsAt !== undefined && w.resetsAt !== undefined && w.resetsAt <= atOf(w) && w.resetsAt < known.resetsAt) continue
      if (!put(entry, entry.windows, w, replace)) continue
      const series = figureKey(key, w.id)
      if (known && (known.source !== w.source || known.scope !== w.scope || known.kind !== w.kind || known.unit !== w.unit)) this.history.forget(series)
      if (entry.account.unverified !== true) this.history.record(series, w)
      changed = true
    }
    for (const b of balances) changed = put(entry, entry.balances, b, replace) || changed
    if (throttle && (!entry.throttle || throttle.at > entry.throttle.at)) {
      entry.throttle = throttle
      entry.updatedAt = Math.max(entry.updatedAt, throttle.at)
      changed = true
    }
    if (!changed) return false
    if (account.label !== undefined && account.label !== entry.account.label) entry.account = { ...entry.account, label: account.label }
    this.bump()
    return true
  }

  /** Removes selected figures and retires their clocks through the optional cutoff. */
  remove(select: (entry: StoreEntry) => boolean, at?: number): boolean {
    let removed = false
    for (const [key, entry] of this.entries) {
      if (!hasFigures(entry) || !select(this.view(entry))) continue
      for (const id of entry.windows.keys()) this.history.forget(figureKey(key, id))
      entry.windows.clear()
      entry.balances.clear()
      entry.throttle = undefined
      for (const [source, clock] of entry.clocks) note(entry, source, Math.max(clock.latest, finite(at) ? at : clock.latest), true)
      if (entry.clocks.size === 0) this.entries.delete(key)
      removed = true
    }
    if (removed) this.bump()
    return removed
  }

  find(providerID: string, accountKey: string): StoreEntry | undefined {
    const entry = this.entries.get(keyOf(providerID, accountKey))
    return entry && hasFigures(entry) ? this.view(entry) : undefined
  }

  list(now: number): StoreEntry[] {
    this.prune(now)
    return [...this.entries.values()].filter(hasFigures).map(e => this.view(e))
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
    this.prune(now)
    const entries = [...this.entries.values()].filter(e => e.persist).map(e => ({
      ...this.view(e), clocks: [...e.clocks].map(([source, clock]) => ({ source, ...clock })),
    }))
    const kept = new Set(entries.filter(e => e.account.unverified !== true).flatMap(e => e.windows.map(w => figureKey(keyOf(e.providerID, e.account.key), w.id))))
    return { version: 3 as const, entries, history: this.history.serialize(now, key => kept.has(key)) }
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
    if (!oldest) return
    for (const id of oldest[1].windows.keys()) this.history.forget(figureKey(oldest[0], id))
    this.entries.delete(oldest[0])
  }

  private prune(now: number) {
    for (const [key, entry] of this.entries) {
      for (const [id, w] of entry.windows) if (now - atOf(w) > RETENTION_MS) entry.windows.delete(id)
      for (const [id, b] of entry.balances) if (now - atOf(b) > RETENTION_MS) entry.balances.delete(id)
      if (entry.throttle && now - entry.throttle.at > RETENTION_MS) entry.throttle = undefined
      for (const [source, clock] of entry.clocks) if (now - clock.latest > RETENTION_MS) entry.clocks.delete(source)
      if (!hasFigures(entry) && entry.clocks.size === 0) this.entries.delete(key)
    }
    // History goes with its window.
    this.history?.prune(now, key => {
      const at = key.lastIndexOf("\u0001")
      const entry = this.entries.get(key.slice(0, at))
      return entry?.account.unverified !== true && entry?.windows.has(key.slice(at + 1)) === true
    })
  }

  private restore(saved: unknown) {
    // 0.1.x: an array of `{ providerID, windows, throttle, updatedAt }` with no account.
    const legacy = Array.isArray(saved)
    const current = isObj(saved) && saved.version === 3
    const items: unknown[] = legacy ? (saved as unknown[]) : isObj(saved) && (current || saved.version === 2) && Array.isArray(saved.entries) ? saved.entries : []
    for (const item of items.slice(0, MAX_ENTRIES)) {
      if (!isObj(item) || typeof item.providerID !== "string") continue
      const account: AccountRef =
        !legacy && isObj(item.account) && typeof item.account.key === "string"
          ? { key: item.account.key, integrationID: typeof item.account.integrationID === "string" ? item.account.integrationID : undefined, label: typeof item.account.label === "string" ? item.account.label : undefined, ...(item.account.unverified === true ? { unverified: true } : {}) }
          : { key: UNATTRIBUTED }
      const windows = new Map<string, AllowanceWindow>()
      for (const w of Array.isArray(item.windows) ? item.windows.slice(0, MAX_PER_ENTRY) : []) {
        if (isObj(w) && typeof w.id === "string" && finite(w.observedAt) && (w.providerObservedAt === undefined || finite(w.providerObservedAt)) && typeof w.kind === "string" && typeof w.source === "string") windows.set(w.id, w as unknown as AllowanceWindow)
      }
      const balances = new Map<string, Balance>()
      for (const b of Array.isArray(item.balances) ? item.balances.slice(0, MAX_PER_ENTRY) : []) {
        if (isObj(b) && typeof b.id === "string" && finite(b.amount) && finite(b.observedAt) && (b.providerObservedAt === undefined || finite(b.providerObservedAt)) && typeof b.currency === "string" && typeof b.source === "string") balances.set(b.id, b as unknown as Balance)
      }
      const throttle = isObj(item.throttle) && finite(item.throttle.at) ? (item.throttle as unknown as Throttle) : undefined
      const clocks = new Map<SourceKind, SourceClock>()
      const entry: Entry = { providerID: item.providerID, account, windows, balances, clocks, throttle, updatedAt: finite(item.updatedAt) ? item.updatedAt : 0, persist: true }
      if (current && Array.isArray(item.clocks)) {
        for (const clock of item.clocks.slice(0, MAX_PER_ENTRY)) {
          if (!isObj(clock) || typeof clock.source !== "string" || !finite(clock.latest)) continue
          const complete = finite(clock.complete) && clock.complete <= clock.latest ? clock.complete : undefined
          clocks.set(clock.source as SourceKind, { latest: clock.latest, complete })
        }
      }
      for (const figure of [...windows.values(), ...balances.values()]) note(entry, figure.source, atOf(figure))
      if (hasFigures(entry) || clocks.size > 0) this.entries.set(keyOf(item.providerID, account.key), entry)
    }
  }
}
