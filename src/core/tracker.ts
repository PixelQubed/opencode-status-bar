/**
 * Keeps the latest observation of each allowance window per provider. An observation replaces the window with the
 * same id; a response that reports nothing changes nothing. Windows older than the retention limit are dropped, so a
 * provider that stopped reporting ends as "unknown" rather than as a figure from weeks ago.
 */
import type { AllowanceWindow, ProviderAllowance, Snapshot, Throttle } from "./allowance"

export const RETENTION_MS = 14 * 86_400_000

interface Entry {
  windows: Map<string, AllowanceWindow>
  throttle?: Throttle
  updatedAt: number
}

export class Tracker {
  private readonly providers = new Map<string, Entry>()
  private listeners = new Set<() => void>()
  revision = 0

  constructor(saved?: unknown) {
    this.restore(saved)
  }

  observe(providerID: string, reading: { windows: readonly AllowanceWindow[]; throttle?: Throttle }, now: number) {
    if (reading.windows.length === 0 && !reading.throttle) return false
    const entry: Entry = this.providers.get(providerID) ?? { windows: new Map(), updatedAt: now }
    for (const window of reading.windows) entry.windows.set(window.id, window)
    if (reading.throttle) entry.throttle = reading.throttle
    entry.updatedAt = now
    this.providers.set(providerID, entry)
    this.revision++
    for (const listener of this.listeners) listener()
    return true
  }

  onChange(listener: () => void) {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  snapshot(capture: boolean, now: number): Snapshot {
    this.prune(now)
    const providers: ProviderAllowance[] = [...this.providers].map(([providerID, entry]) => ({
      providerID,
      windows: [...entry.windows.values()],
      throttle: entry.throttle,
      updatedAt: entry.updatedAt,
    }))
    return { version: 1, revision: this.revision, capture, providers }
  }

  /** The stored form: the snapshot's providers only. */
  serialize(now: number) {
    return this.snapshot(true, now).providers
  }

  private prune(now: number) {
    for (const [id, entry] of this.providers) {
      for (const [key, window] of entry.windows) if (now - window.observedAt > RETENTION_MS) entry.windows.delete(key)
      if (entry.throttle && now - entry.throttle.at > RETENTION_MS) entry.throttle = undefined
      if (entry.windows.size === 0 && !entry.throttle) this.providers.delete(id)
    }
  }

  private restore(saved: unknown) {
    if (!Array.isArray(saved)) return
    for (const item of saved) {
      if (!item || typeof item !== "object") continue
      const p = item as Partial<ProviderAllowance>
      if (typeof p.providerID !== "string" || !Array.isArray(p.windows)) continue
      const windows = new Map<string, AllowanceWindow>()
      for (const w of p.windows) {
        if (w && typeof w === "object" && typeof w.id === "string" && typeof w.observedAt === "number" && typeof w.kind === "string") windows.set(w.id, w)
      }
      this.providers.set(p.providerID, { windows, throttle: p.throttle, updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0 })
    }
  }
}
