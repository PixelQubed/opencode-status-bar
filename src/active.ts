/**
 * The server half of active usage reads (see core/active.ts for the boundaries). Off until the user turns it on in
 * Settings. When on, it reads each allowlisted source at most every five minutes, one at a time, for every window.
 */
import { ACTIVE_INTERVAL_MS, ACTIVE_MAX_BYTES, ACTIVE_MIN_GAP_MS, ACTIVE_TIMEOUT_MS, SOURCES, scrub, type ActiveResult, type CommandSource, type HttpSource } from "./core/active"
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
  /** The provider's record when OpenCode knows it (so a command is only run for providers in use), else undefined. */
  present(providerID: string): Promise<{ settings?: Record<string, unknown> } | undefined>
  /** The binary a command source runs: its environment override, else a name found on PATH; undefined when none. */
  binary(source: CommandSource): string | undefined
  /** Runs a binary with fixed arguments and returns stdout; rejects on failure or timeout. Never uses a shell. */
  run(file: string, args: readonly string[], env: Record<string, string | undefined>, io?: { input?: readonly string[]; done?: (stdout: string) => boolean }): Promise<string>
  now(): number
  observe(providerID: string, windows: AllowanceWindow[], now: number): void
  changed(): void
  setTimeout(fn: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

const ALLOWED = new Set(SOURCES.filter((s): s is HttpSource => s.kind === "http").map(s => new URL(s.url).origin + new URL(s.url).pathname))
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
  /** Command sources switched off for the rest of this server run, with the reason. */
  private readonly latched = new Map<string, string>()
  private readonly versionOk = new Set<string>()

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

  /** Whether the command-line tool of a command source can be found now. */
  hasBinary(id: string): boolean {
    const source = SOURCES.find((s): s is CommandSource => s.kind === "command" && s.id === id)
    return source ? this.deps.binary(source) !== undefined : false
  }

  /**
   * The user asked for a read now; honoured at most once a minute, unless `force` (a changed setting must be tried at
   * once). A read in progress is waited for, then repeated when forced, since it may have used the old setting.
   */
  async refresh(force = false): Promise<void> {
    if (!this.on) return
    if (this.running) {
      await this.running
      if (!force) return
    }
    if (!force && this.deps.now() - this.lastRun < ACTIVE_MIN_GAP_MS) return
    this.stopTimer()
    await this.run()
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
        if (source.kind === "command" && source.fallbackFor && this.results.get(source.fallbackFor)?.state === "ok") {
          this.results.set(source.id, { id: source.id, name: source.name, at: this.deps.now(), state: "none", message: "Not needed: the direct read worked" })
          continue
        }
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

  private async read(source: (typeof SOURCES)[number]): Promise<ActiveResult> {
    return source.kind === "http" ? this.readHttp(source) : this.readCommand(source)
  }

  private async readCommand(source: CommandSource): Promise<ActiveResult> {
    const at = this.deps.now()
    const result = (state: ActiveResult["state"], message: string): ActiveResult => ({ id: source.id, name: source.name, at, state, message })
    const latch = this.latched.get(source.id)
    if (latch) return result("error", latch)
    try {
      let provider = await this.deps.present(source.requires).catch(() => undefined)
      // A fallback runs when its direct read failed (not when nothing is connected): a failed read means a sign-in exists,
      // whatever the provider lookup says.
      if (!provider && source.fallbackFor && this.results.get(source.fallbackFor)?.state === "error") provider = {}
      if (!provider) return result("none", "Provider not in use")
      // A provider configured with its own key or endpoint is not the subscription, so there is no plan to read.
      const settings = provider.settings
      if (source.subscriptionOnly !== false && settings && (settings.apiKey || settings.authToken || settings.baseURL)) return result("none", "Configured with its own key or endpoint, not the subscription")
      const file = this.deps.binary(source)
      if (!file) return result("none", "Command-line tool not found")
      const env: Record<string, string | undefined> = {}
      const configDir = Array.isArray(settings?.configDir) ? settings.configDir[0] : settings?.configDir
      if (source.id === "claude" && typeof configDir === "string" && configDir.length > 0 && configDir.length < 400) env.CLAUDE_CONFIG_DIR = configDir
      if (source.minVersion && !this.versionOk.has(source.id)) {
        const found = /(\d+)\.(\d+)\.(\d+)/.exec(await this.deps.run(file, ["--version"], env))
        if (!found) return result("error", "Version not recognised")
        const have = [Number(found[1]), Number(found[2]), Number(found[3])] as const
        const need = source.minVersion
        const old = have[0] !== need[0] ? have[0] < need[0] : have[1] !== need[1] ? have[1] < need[1] : have[2] < need[2]
        if (old) return result("error", `Version ${found[0]} is too old (${need.join(".")} or newer is needed)`)
        this.versionOk.add(source.id)
      }
      const stdout = await this.deps.run(file, source.args, env, source.input ? { input: source.input, done: source.done } : undefined)
      if (stdout.length > ACTIVE_MAX_BYTES) return result("error", "Output too large")
      const parsed = source.parse(stdout, at)
      if (parsed.latch) {
        this.latched.set(source.id, parsed.latch)
        return result("error", parsed.latch)
      }
      if (parsed.windows.length === 0) return result("error", "No usage figures in the output")
      this.deps.observe(source.providerID, parsed.windows, at)
      return result("ok", `${parsed.windows.length} window${parsed.windows.length === 1 ? "" : "s"}`)
    } catch (error) {
      const e = error as { killed?: boolean; code?: unknown; message?: string }
      if (e?.killed) return result("error", "Timed out")
      if (e?.code === "ENOENT") return result("none", "Command-line tool not found")
      return result("error", scrub(typeof e?.code === "number" ? `Exit ${e.code}` : (e?.message ?? "Failed"), []))
    }
  }

  private async readHttp(source: HttpSource): Promise<ActiveResult> {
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
