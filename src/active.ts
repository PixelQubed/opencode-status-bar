/**
 * The server half of active usage reads (see core/active.ts for the boundaries). Off until the user turns it on in
 * Settings. When on, it reads each allowlisted source at most every five minutes, one at a time, for every window.
 */
import { ACTIVE_INTERVAL_MS, ACTIVE_MAX_BYTES, ACTIVE_MIN_GAP_MS, ACTIVE_TIMEOUT_MS, SOURCES, scrub, type ActiveResult, type ActiveSource } from "./core/active"
import type { AllowanceWindow } from "./core/allowance"

export interface ResolvedCredential {
  readonly type: "key" | "oauth"
  readonly secret: string
  readonly expires?: number
  readonly metadata?: Record<string, unknown>
}

export interface ActiveDeps {
  credential(integrationID: string): Promise<ResolvedCredential | undefined>
  fetch(url: string, init: RequestInit): Promise<Response>
  now(): number
  observe(providerID: string, windows: AllowanceWindow[], now: number): void
  changed(): void
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const ALLOWED = new Set(SOURCES.map(s => new URL(s.url).origin + new URL(s.url).pathname))
const accountId = (metadata: Record<string, unknown> | undefined): string | undefined => {
  for (const key of ["accountId", "account_id", "chatgptAccountId"]) {
    const v = metadata?.[key]
    if (typeof v === "string" && /^[\w-]{4,80}$/.test(v)) return v
  }
  return undefined
}

export class ActiveReader {
  private on = false
  private timer: unknown
  private running: Promise<void> | undefined
  private lastRun = 0
  private readonly results = new Map<string, ActiveResult>()

  constructor(private readonly deps: ActiveDeps) {}

  get enabled() {
    return this.on
  }

  status(): ActiveResult[] {
    return [...this.results.values()]
  }

  setEnabled(enabled: boolean) {
    if (enabled === this.on) return
    this.on = enabled
    this.stopTimer()
    if (!enabled) {
      this.results.clear()
      this.deps.changed()
      return
    }
    this.schedule(2_000)
  }

  /** The user asked for a read now; honoured at most once a minute. */
  refresh(): Promise<void> {
    if (!this.on) return Promise.resolve()
    if (this.running) return this.running
    if (this.deps.now() - this.lastRun < ACTIVE_MIN_GAP_MS) return Promise.resolve()
    this.stopTimer()
    return this.run()
  }

  dispose() {
    this.on = false
    this.stopTimer()
  }

  private stopTimer() {
    if (this.timer !== undefined) this.deps.clearTimeout(this.timer)
    this.timer = undefined
  }

  private schedule(ms: number) {
    this.stopTimer()
    if (!this.on) return
    this.timer = this.deps.setTimeout(() => void this.run(), ms)
  }

  private run(): Promise<void> {
    if (this.running) return this.running
    this.lastRun = this.deps.now()
    this.running = (async () => {
      for (const source of SOURCES) {
        if (!this.on) break
        this.results.set(source.id, await this.read(source))
      }
      this.deps.changed()
    })()
      .catch(() => undefined)
      .finally(() => {
        this.running = undefined
        this.schedule(ACTIVE_INTERVAL_MS)
      })
    return this.running
  }

  private async read(source: ActiveSource): Promise<ActiveResult> {
    const at = this.deps.now()
    const result = (state: ActiveResult["state"], message: string): ActiveResult => ({ id: source.id, name: source.name, at, state, message })
    let secret = ""
    try {
      const credential = await this.deps.credential(source.integrationID)
      if (!credential) return result("none", "Not connected")
      if (credential.type !== source.credential) return result("none", `Connected with ${credential.type === "key" ? "an API key" : "a sign-in"}, which cannot read plan usage`)
      secret = credential.secret
      if (credential.expires !== undefined && credential.expires < at) return result("error", "The sign-in has expired; it renews when OpenCode next uses it")
      const url = new URL(source.url)
      if (url.protocol !== "https:" || !ALLOWED.has(url.origin + url.pathname)) return result("error", "Endpoint not allowed")
      const headers: Record<string, string> = { Authorization: `Bearer ${secret}`, Accept: "application/json", "User-Agent": "opencode-status-bar" }
      const account = source.id === "chatgpt" ? accountId(credential.metadata) : undefined
      if (account) headers["ChatGPT-Account-Id"] = account
      const response = await this.deps.fetch(source.url, { method: "GET", headers, redirect: "error", signal: AbortSignal.timeout(ACTIVE_TIMEOUT_MS) })
      if (!response.ok) return result("error", `HTTP ${response.status}`)
      const text = await response.text()
      if (text.length > ACTIVE_MAX_BYTES) return result("error", "Response too large")
      const windows = source.parse(JSON.parse(text), at)
      if (windows.length === 0) return result("error", "No usage figures in the response")
      this.deps.observe(source.providerID, windows, at)
      return result("ok", `${windows.length} window${windows.length === 1 ? "" : "s"}`)
    } catch (error) {
      return result("error", scrub(error instanceof Error ? error.message : String(error), [secret]))
    }
  }
}
