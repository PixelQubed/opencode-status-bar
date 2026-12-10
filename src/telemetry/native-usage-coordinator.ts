import { createHash } from "node:crypto"

export function nativeConnectionKey(connection: { readonly type: "credential"; readonly id: string; readonly method?: string } | { readonly type: "env" } | undefined): string | undefined {
  return connection?.type === "credential" && (connection.method === "key" || connection.method === "oauth")
    ? createHash("sha256").update(JSON.stringify(["opencode-console", connection.method, connection.id])).digest("hex")
    : undefined
}

/** One instance owned by the server-default Status Bar service. Every caller selects its own server first. */
export class NativeUsageCoordinator {
  private readonly scopes = new Map<string, Scope>()
  private disposed = false

  constructor(private readonly clock: Clock, private readonly newPermit: () => string) {}

  acquire(key: string, intent: RefreshIntent, signal?: AbortSignal): Promise<PermitAnswer> {
    if (this.disposed || signal?.aborted || !/^[a-f0-9]{32,64}$/.test(key)) return Promise.resolve({ kind: "unavailable" })
    const now = this.clock.now()
    for (const [id, scope] of this.scopes) {
      if (!scope.pending && now >= scope.attemptedAt + RETAIN_MS) this.scopes.delete(id)
    }

    const existing = this.scopes.get(key)
    if (existing?.pending) return awaitWithSignal(existing.pending.result, signal)
    const gap = intent === "explicit" ? EXPLICIT_GAP_MS : DUE_GAP_MS
    const next = existing ? Math.max(existing.attemptedAt + gap, existing.retryAt) : 0
    if (existing && now < next) {
      return Promise.resolve(existing.reading ? { kind: "shared", reading: existing.reading } : { kind: "wait", retryAt: next })
    }
    if (!existing && this.scopes.size >= MAX_SCOPES) return Promise.resolve({ kind: "unavailable" })

    const scope = existing ?? { attemptedAt: now, retryAt: 0, failures: 0 }
    const permit = this.newPermit()
    const expiresAt = now + PERMIT_MS
    const waiting = Promise.withResolvers<PermitAnswer>()
    const expiry = this.clock.setTimeout(() => this.complete(key, permit, { kind: "error" }), PERMIT_MS)
    scope.attemptedAt = now
    scope.pending = { permit, expiresAt, expiry, result: waiting.promise, resolve: waiting.resolve }
    this.scopes.set(key, scope)
    return Promise.resolve({ kind: "granted", permit, expiresAt })
  }

  complete(key: string, permit: string, outcome: Outcome): Reading | undefined {
    const scope = this.scopes.get(key)
    const pending = scope?.pending
    if (!scope || !pending || pending.permit !== permit) return undefined
    this.clock.clearTimeout(pending.expiry)
    scope.pending = undefined
    const now = this.clock.now()
    if (outcome.kind === "refreshed" && !pending.invalidated && now < pending.expiresAt) {
      const reading = { observedAt: now, limits: outcome.limits }
      scope.reading = reading
      scope.failures = 0
      scope.retryAt = 0
      pending.resolve({ kind: "shared", reading })
      return reading
    }
    if (outcome.kind !== "abandoned" || now >= pending.expiresAt) scope.failures++
    const backoff = BACKOFF_MS[Math.min(Math.max(0, scope.failures - 1), BACKOFF_MS.length - 1)]!
    scope.retryAt = Math.max(scope.attemptedAt + EXPLICIT_GAP_MS, now + backoff)
    pending.resolve({ kind: "wait", retryAt: scope.retryAt })
    return undefined
  }

  invalidate(): void {
    for (const scope of this.scopes.values()) {
      scope.reading = undefined
      if (!scope.pending) continue
      // Hold the same permit until it finishes or expires. An old response cannot replace the invalidated reading.
      scope.pending.invalidated = true
      scope.pending.resolve({ kind: "unavailable" })
    }
  }

  dispose(): void {
    this.disposed = true
    for (const scope of this.scopes.values()) {
      if (!scope.pending) continue
      this.clock.clearTimeout(scope.pending.expiry)
      scope.pending.resolve({ kind: "unavailable" })
    }
    this.scopes.clear()
  }
}

export type RefreshIntent = "explicit" | "due"
export type Reading = { readonly observedAt: number; readonly limits: unknown }
export type PermitAnswer =
  | { readonly kind: "granted"; readonly permit: string; readonly expiresAt: number }
  | { readonly kind: "shared"; readonly reading: Reading }
  | { readonly kind: "wait"; readonly retryAt: number }
  | { readonly kind: "unavailable" }
export type Outcome = { readonly kind: "refreshed"; readonly limits: unknown } | { readonly kind: "abandoned" | "error" }

interface Clock {
  now(): number
  setTimeout(fn: () => void, milliseconds: number): unknown
  clearTimeout(handle: unknown): void
}

interface Scope {
  attemptedAt: number
  retryAt: number
  failures: number
  reading?: Reading
  pending?: {
    permit: string
    expiresAt: number
    expiry: unknown
    invalidated?: boolean
    result: Promise<PermitAnswer>
    resolve(result: PermitAnswer): void
  }
}

const MAX_SCOPES = 64
const PERMIT_MS = 20_000
const EXPLICIT_GAP_MS = 60_000
const DUE_GAP_MS = 5 * 60_000
const RETAIN_MS = 15 * 60_000
const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000, 900_000]

function awaitWithSignal(pending: Promise<PermitAnswer>, signal?: AbortSignal): Promise<PermitAnswer> {
  if (!signal) return pending
  if (signal.aborted) return Promise.resolve({ kind: "unavailable" })
  return new Promise(resolve => {
    const abort = () => resolve({ kind: "unavailable" })
    signal.addEventListener("abort", abort, { once: true })
    void pending.then(result => {
      signal.removeEventListener("abort", abort)
      resolve(result)
    })
  })
}
