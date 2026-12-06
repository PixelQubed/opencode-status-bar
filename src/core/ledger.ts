/**
 * A ledger of the timers, listeners, observers and subscriptions one part of the plugin holds. Everything that must
 * be released on dispose is acquired through it, so disabling the plugin (or hiding the bar) can be checked by
 * counting what is left. It has no host imports.
 */
export type Kind = "timers" | "listeners" | "observers" | "channels" | "subscriptions"
export type Counts = Record<Kind, number>

export const emptyCounts = (): Counts => ({ timers: 0, listeners: 0, observers: 0, channels: 0, subscriptions: 0 })

export class Ledger {
  private readonly held = new Map<number, { kind: Kind; release: () => void }>()
  private next = 0
  private disposed = false

  constructor(private readonly changed: () => void = () => {}) {}

  /** Registers a release function; returns an idempotent function that runs it and forgets it. */
  add(kind: Kind, release: () => void): () => void {
    if (this.disposed) {
      release()
      return () => {}
    }
    const id = this.next++
    this.held.set(id, { kind, release })
    this.changed()
    return () => {
      const entry = this.held.get(id)
      if (!entry) return
      this.held.delete(id)
      entry.release()
      this.changed()
    }
  }

  interval(run: () => void, ms: number): () => void {
    const timer = setInterval(run, ms)
    return this.add("timers", () => clearInterval(timer))
  }

  /** A one-shot timer that forgets itself once it has run. */
  timeout(run: () => void, ms: number): () => void {
    let release: () => void = () => {}
    const timer = setTimeout(() => {
      release()
      run()
    }, ms)
    release = this.add("timers", () => clearTimeout(timer))
    return release
  }

  listen<K extends string>(target: EventTarget, type: K, handler: (event: Event) => void, options?: AddEventListenerOptions | boolean): () => void {
    target.addEventListener(type, handler, options)
    return this.add("listeners", () => target.removeEventListener(type, handler, options))
  }

  counts(): Counts {
    const counts = emptyCounts()
    for (const entry of this.held.values()) counts[entry.kind]++
    return counts
  }

  get size() {
    return this.held.size
  }

  /** Releases everything held; later additions are released at once. */
  dispose() {
    this.disposed = true
    for (const [id, entry] of [...this.held]) {
      this.held.delete(id)
      try {
        entry.release()
      } catch {
        // A failing release must not keep the others alive.
      }
    }
    this.changed()
  }
}

/** Named ledgers, so a diagnostics view can show what each part still holds. */
export class Diagnostics {
  private readonly ledgers = new Map<string, Ledger>()
  private readonly listeners = new Set<() => void>()
  /** Bumps on every change; a reactive reader subscribes through `subscribe`. */
  version = 0

  ledger(name: string): Ledger {
    const ledger = new Ledger(() => this.notify())
    this.ledgers.set(name, ledger)
    this.notify()
    return ledger
  }

  snapshot(): Record<string, Counts> {
    return Object.fromEntries([...this.ledgers].map(([name, ledger]) => [name, ledger.counts()]))
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify() {
    this.version++
    for (const listener of this.listeners) listener()
  }
}
