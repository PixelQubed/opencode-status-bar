/**
 * The one telemetry service. It owns every figure the bar shows and every request made for one:
 * - passive sources: response headers, socket frames, Claude Agent's recorded rate limit, retries (no requests);
 * - OpenCode's usage route and the Antigravity plugin's cooldown, which only a window can read and reports here;
 * - documented provider endpoints with the key OpenCode already holds (default on, one switch);
 * - coding-agent CLIs' documented read-only usage interfaces, with their own sign-in (default on; core/cli.ts);
 * - figures other plugins publish through the telemetry contract (core/public.ts), kept apart and never persisted.
 * Figures are kept per provider and account (OpenCode's connection, never a secret); only the account OpenCode uses now
 * is current. One scheduler paces every request, one store keeps every figure, and windows are told of a change at most
 * once a second. One source's failure is recorded in its own health entry and affects nothing else. Everything the
 * environment provides is injected, so the service is tested without OpenCode.
 */
import type { AllowanceWindow, Snapshot, Throttle } from "../core/allowance"
import { AGY_ENV, AGY_MIN_VERSION, AGY_USAGE_ARGS, AGY_VERSION_ARGS, BRIDGE_INTERVAL_MS, BRIDGE_MAX_BYTES, CLI_IDS, CLI_INTERVAL_MS, CLI_MAX_BYTES, CLI_PROVIDER, CODEX_ARGS, CodexExchange, atLeast, parseAgyUsage, parseBridge, parseVersion, type CliID, type CliReading } from "../core/cli"
import { ENDPOINTS, ENDPOINT_MAX_BYTES, ENDPOINT_TIMEOUT_MS, sameHost, scrub, type EndpointSource } from "../core/endpoints"
import { readFrame } from "../core/frames"
import { headerMap, readHeaders, type HeaderSource } from "../core/headers"
import type { Period } from "../core/history"
import { SeenCounter } from "../core/seen"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, fromAcpState, fromUsageLimits, type AcpState, type UsageLimits } from "../core/sources"
import { TelemetryStore, type ObserveOptions, type Reading, type StoreEntry } from "../core/store"
import { DEFAULT_ACCOUNT, UNATTRIBUTED, fromClaudeNative, parseWindow, throttleFromRetry, type AccountRef, type SourceHealth, type SourceReason, type SourceSettings, type SourceState, type TelemetryState } from "../core/telemetry"
import { CONTRIBUTION_LIMITS, toPublic, validateContribution, validateWithdrawal, type PublicTelemetry, type RejectReason } from "../core/public"
import { Scheduler, type TaskResult } from "./scheduler"

export const STORE_KEY = "telemetry.v2"
export const LEGACY_STORE_KEY = "allowances.v1"
export const SETTINGS_KEY = "sources.v2"
export const LEGACY_SETTINGS_KEY = "active.v1"
const SAVE_DELAY_MS = 2000
const ANNOUNCE_DELAY_MS = 1000
const ACCOUNT_TTL_MS = 60_000
/** OpenCode's own Go figures this recent make the Go key endpoint unnecessary. */
const NATIVE_FRESH_MS = 15 * 60_000
const START_ACCOUNTS_MS = 3_000

export interface ProviderRecord {
  readonly id: string
  readonly integrationID?: string
  readonly activation?: string
  /** A base URL from the provider's settings, when it has one. */
  readonly baseURL?: unknown
}
export type Connection = { readonly type: "credential"; readonly id: string; readonly label?: string; readonly method?: string } | { readonly type: "env"; readonly name: string }
/** A credential for a documented endpoint; only a key is ever used. */
export interface Secret {
  readonly type: string
  readonly secret?: string
}

export interface ServiceDeps {
  load(key: string): Promise<unknown>
  save(key: string, value: unknown): Promise<void>
  providers(): Promise<readonly ProviderRecord[]>
  /** Every integration with its number of connections (never their secrets). */
  integrations(): Promise<readonly { readonly id: string; readonly connections: number }[]>
  /** The connection OpenCode uses now for an integration: its id and label, never its secret. */
  active(integrationID: string): Promise<Connection | undefined>
  /** The active connection's credential, resolved only for a documented endpoint of that integration. */
  secret(integrationID: string): Promise<Secret | undefined>
  fetch(url: string, init: RequestInit): Promise<Response>
  /** A CLI's executable, resolved to an absolute path that can be run, or undefined when it is not installed. */
  binary(id: CliID): string | undefined
  /** What identifies one build of an executable (size and modification time), so its version is asked once. */
  stamp(file: string): string | undefined
  /**
   * Runs an executable with fixed arguments, no shell and a hard timeout; rejects on failure or timeout. With `io`,
   * `first` is written to standard input and each output line goes to `reply`, which may answer and ends the process.
   */
  run(file: string, args: readonly string[], env: Record<string, string | undefined>, io?: { first: readonly string[]; reply(line: string): { send: readonly string[]; done: boolean } }): Promise<string>
  /** A one-way digest of an account identifier, so the identifier itself is never kept. */
  hash(text: string): string
  /** The Claude Code status line bridge: the file it writes (undefined when absent), and preparing its script. */
  bridge: { read(): Promise<string | undefined>; prepare(): Promise<string> }
  /** This plugin's version, sent as the client version to the Codex app-server. */
  readonly version: string
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
  random(): number
  /** Tells every window a new revision exists. */
  emit(revision: number): void
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const ALLOWED = new Set(ENDPOINTS.map(e => e.url))

/** The account a connection stands for; a provider without a connection is the provider's default. */
export function accountOf(integrationID: string, conn: Connection | undefined): AccountRef {
  if (!conn) return { key: DEFAULT_ACCOUNT }
  if (conn.type === "credential") return { integrationID, key: `credential:${conn.id}`, label: conn.label?.slice(0, 80) }
  return { integrationID, key: `env:${conn.name}`, label: conn.name.slice(0, 80) }
}

function retryAfterMs(headers: Headers, now: number): number | undefined {
  const value = headers.get("retry-after")
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined
}

/** A plugin that has published figures: what it holds and how its last attempt went. */
interface Contributor {
  label: string
  at?: number
  rejectedAt?: number
  reason?: RejectReason
  /** Per provider and account (`providerID \u0001 accountKey`): when its figures lapse without a new publish. */
  readonly expires: Map<string, number>
  readonly lastPublish: Map<string, number>
}

interface Mark {
  at?: number
  state?: SourceState
  reason?: SourceReason
}

export class TelemetryService {
  private store = new TelemetryStore()
  private readonly seen = new SeenCounter()
  private readonly scheduler: Scheduler
  private settings: { endpoints: boolean; cli: boolean; cliOff: string[]; bridge?: string } = { endpoints: true, cli: true, cliOff: [] }
  private revision = 0
  private announceTimer: unknown
  private saveTimer: unknown
  private providerCache: { at: number; list: readonly ProviderRecord[] } | undefined
  private countCache: { at: number; counts: Map<string, number> } | undefined
  private readonly activeCache = new Map<string, { at: number; conn?: Connection }>()
  private accountsAt = 0
  private readonly marks = new Map<string, Mark>()
  private currentWorkspace: string | undefined
  /** CLIs switched off for the rest of this run because an answer was not the read asked for. */
  private readonly latched = new Set<string>()
  /** Each CLI's version per executable build, asked once. */
  private readonly versions = new Map<string, string | undefined>()
  /** The last Claude Code bridge time recorded, so an unchanged file is not recorded again. */
  private bridgeAt: number | undefined
  /** The account each endpoint last read, so a switch of account is read at once. */
  private readonly lastAccount = new Map<string, string>()
  private readonly contributors = new Map<string, Contributor>()
  private stopStore: (() => void) | undefined
  private disposed = false

  constructor(
    private readonly deps: ServiceDeps,
    private readonly capture: boolean,
  ) {
    this.scheduler = new Scheduler({ now: deps.now, setTimeout: deps.setTimeout, clearTimeout: deps.clearTimeout, random: deps.random, changed: () => this.changed(false) })
  }

  private async load(key: string) {
    try {
      return await this.deps.load(key)
    } catch {
      return undefined
    }
  }

  async start() {
    const saved = await this.load(STORE_KEY)
    const legacy = saved === undefined ? await this.load(LEGACY_STORE_KEY) : undefined
    this.store = new TelemetryStore(saved ?? legacy)
    this.stopStore = this.store.onChange(() => this.changed(true))
    if (saved === undefined && legacy !== undefined) this.scheduleSave()
    // Figures read by the local tools of 1.0 (accounts `tool:*`) belong to no source now; they leave with their history.
    if (this.store.remove(e => e.account.key.startsWith("tool:"))) this.scheduleSave()
    this.settings = migrateSettings(await this.load(SETTINGS_KEY), await this.load(LEGACY_SETTINGS_KEY))
    let newest = 0
    for (const e of this.store.list(this.deps.now())) if (e.account.key.startsWith("workspace:") && e.updatedAt > newest) [newest, this.currentWorkspace] = [e.updatedAt, e.account.key]
    // Which account each integration uses, before the first window asks; a slow answer does not hold up loading.
    let limit: unknown
    await Promise.race([this.refreshAccounts().catch(() => undefined), new Promise(resolve => (limit = this.deps.setTimeout(() => resolve(undefined), START_ACCOUNTS_MS)))])
    this.deps.clearTimeout(limit)
    for (const source of ENDPOINTS) this.scheduler.add({ id: `endpoint:${source.id}`, minIntervalMs: source.intervalMs, enabled: () => this.settings.endpoints, run: () => this.readEndpoint(source) })
    for (const id of CLI_IDS) {
      this.scheduler.add({
        id: `cli:${id}`,
        minIntervalMs: id === "claude-code" ? BRIDGE_INTERVAL_MS : CLI_INTERVAL_MS,
        // Looking for the bridge's file costs one file check, so a bridge the user has just added shows within minutes.
        noneRecheckMs: id === "claude-code" ? BRIDGE_INTERVAL_MS : undefined,
        enabled: () => this.cliOn(id),
        run: () => this.readCli(id),
      })
    }
  }

  // ---- Passive sources ----------------------------------------------------------------------------------------------

  /** A model response OpenCode received: its headers only, never its body. */
  observeResponse(providerID: string, headers: HeaderSource, status: number | undefined, model: string | undefined) {
    const now = this.deps.now()
    const reading = readHeaders(headers, { now, status, model })
    const matched = reading.windows.length > 0 || reading.throttle !== undefined
    this.seen.response(providerID, headerMap(headers).keys(), matched, now)
    if (!matched) return
    this.mark("headers", now)
    void this.record(providerID, reading, now)
  }

  /** A frame of a model WebSocket OpenCode received. */
  observeFrame(providerID: string, frame: unknown, model: string | undefined) {
    const now = this.deps.now()
    const reading = readFrame(frame as never, { now, model })
    const matched = reading !== undefined && (reading.windows.length > 0 || reading.throttle !== undefined)
    this.seen.frame(providerID, matched, now)
    if (!matched || !reading) return
    this.mark("frames", now)
    void this.record(providerID, reading, now)
  }

  /** A finished step: Claude Agent records the rate limit Claude Code last reported as the step's provider metadata. */
  observeStep(data: unknown) {
    if (!isObj(data) || data.native === undefined) return
    const now = this.deps.now()
    for (const { providerID, windows } of fromClaudeNative(data.native, now)) {
      this.mark("claude-agent", now)
      void this.record(providerID, { windows }, now)
    }
  }

  /** OpenCode scheduled a retry; a rate-limit or quota refusal becomes a throttle (never an allowance). */
  observeRetry(providerID: string, error: unknown, delayMs: number | undefined, model: string | undefined) {
    const now = this.deps.now()
    const throttle: Throttle | undefined = throttleFromRetry(error, delayMs, now, model)
    if (!throttle) return
    this.mark("retries", now)
    void this.record(providerID, { throttle }, now)
  }

  private async record(providerID: string, reading: Reading, now: number, options?: ObserveOptions) {
    try {
      const account = await this.accountFor(providerID)
      if (!this.disposed) this.store.observe(providerID, account, reading, now, options)
    } catch {
      // An observer must never disturb what it watches.
    }
  }

  /** Records a passive source's latest observation; true when its state or reason changed (worth announcing). */
  private mark(id: string, at: number, state: SourceState = "ok", reason: SourceReason = "ok"): boolean {
    const before = this.marks.get(id)
    this.marks.set(id, { at, state, reason })
    return before?.state !== state || before?.reason !== reason
  }

  // ---- What only a window can read ----------------------------------------------------------------------------------

  /**
   * A window's reading of OpenCode's usage route or of the Antigravity plugin's cooldown, or (once) the figures a 0.1.x
   * window kept for global monitoring. Validated here; true when accepted.
   */
  report(input: unknown): boolean {
    if (!isObj(input) || this.disposed) return false
    const now = this.deps.now()
    const given = typeof input.observedAt === "number" && Number.isFinite(input.observedAt) ? input.observedAt : now
    const at = given > now || given < now - 86_400_000 ? now : given
    this.scheduler.touch()
    // A reading that changes no figure is not announced (the store announces those that do); a change of a source's
    // state is, so the settings page stays right.
    if (input.kind === "opencode-usage") {
      if (input.limits === null) {
        if (this.mark("opencode-usage", at, "none", "not-signed-in")) this.changed(false)
        return true
      }
      if (!isObj(input.limits)) return false
      const limits = input.limits as UsageLimits
      const ws = isObj(limits.workspace) && typeof limits.workspace.id === "string" && /^[\w-]{1,80}$/.test(limits.workspace.id) ? limits.workspace : undefined
      const account: AccountRef = ws ? { key: `workspace:${ws.id}`, label: typeof ws.name === "string" ? ws.name.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 80) : undefined } : { key: DEFAULT_ACCOUNT }
      if (ws) this.currentWorkspace = account.key
      this.store.observe(OPENCODE_PROVIDER, account, { windows: fromUsageLimits(limits, at) }, at, { replace: "opencode-usage" })
      if (this.mark("opencode-usage", at)) this.changed(false)
      return true
    }
    if (input.kind === "acp-cooldown") {
      const state = isObj(input.state) ? (input.state as AcpState) : undefined
      this.store.observe(ANTIGRAVITY_PROVIDER, { key: DEFAULT_ACCOUNT }, { windows: fromAcpState(state, at) }, at, { replace: "acp-cooldown" })
      if (this.mark("acp-cooldown", at)) this.changed(false)
      return true
    }
    if (input.kind === "legacy" && Array.isArray(input.providers)) {
      for (const p of input.providers.slice(0, 8)) {
        if (!isObj(p) || (p.providerID !== OPENCODE_PROVIDER && p.providerID !== ANTIGRAVITY_PROVIDER)) continue
        const windows = (Array.isArray(p.windows) ? p.windows : [])
          .map(parseWindow)
          .filter((w): w is AllowanceWindow => w !== undefined && (w.source === "opencode-usage" || w.source === "acp-cooldown") && w.observedAt <= now)
        this.store.observe(p.providerID, { key: UNATTRIBUTED }, { windows }, now)
      }
      return true
    }
    return false
  }

  // ---- Contributions from other plugins ------------------------------------------------------------------------------

  /** Figures another plugin publishes (contract 1): validated, namespaced, labelled, held in memory only. */
  publish(value: unknown): { accepted: boolean; reason?: RejectReason } {
    if (this.disposed) return { accepted: false, reason: "contract" }
    const now = this.deps.now()
    const result = validateContribution(value, now)
    if (!result.ok) return this.reject(isObj(value) && typeof value.contributor === "string" ? value.contributor : undefined, result.reason, now)
    const c = result.value
    let entry = this.contributors.get(c.contributor)
    if (!entry) {
      if (this.contributors.size >= CONTRIBUTION_LIMITS.contributors) return { accepted: false, reason: "too-many" }
      entry = { label: c.label, expires: new Map(), lastPublish: new Map() }
      this.contributors.set(c.contributor, entry)
    }
    const key = `${c.providerID}\u0001${c.account.key}`
    const providers = new Set([...entry.expires.keys()].map(k => k.split("\u0001")[0]))
    if (!providers.has(c.providerID) && providers.size >= CONTRIBUTION_LIMITS.providers) return this.reject(c.contributor, "too-many", now)
    const last = entry.lastPublish.get(key)
    if (last !== undefined && now - last < CONTRIBUTION_LIMITS.gapMs) return this.reject(c.contributor, "too-frequent", now)
    entry.lastPublish.set(key, now)
    entry.expires.set(key, c.expiresAt)
    entry.label = c.label
    entry.at = now
    entry.rejectedAt = entry.reason = undefined
    const changed = this.store.observe(c.providerID, c.account, { windows: c.windows, balances: c.balances, throttle: c.throttle }, now, { replace: "contributed", contributor: c.label, persist: false })
    if (!changed) this.changed(false)
    return { accepted: true }
  }

  /** Removes a contributor's figures, for one provider or all of them. */
  withdraw(value: unknown): { removed: boolean; reason?: RejectReason } {
    const result = validateWithdrawal(value)
    if (!result.ok) return { removed: false, reason: result.reason }
    const { contributor, providerID } = result.value
    const prefix = `contrib:${contributor}:`
    const removed = this.store.remove(e => e.account.key.startsWith(prefix) && (providerID === undefined || e.providerID === providerID))
    const entry = this.contributors.get(contributor)
    if (entry) {
      for (const key of [...entry.expires.keys()]) {
        if (providerID !== undefined && !key.startsWith(`${providerID}\u0001`)) continue
        entry.expires.delete(key)
        entry.lastPublish.delete(key)
      }
      if (entry.expires.size === 0) this.contributors.delete(contributor)
      this.changed(false)
    }
    return { removed }
  }

  private reject(contributor: string | undefined, reason: RejectReason, now: number) {
    // Only a contributor that has published before gets a health entry, so junk calls cannot grow the list.
    const entry = contributor ? this.contributors.get(contributor) : undefined
    if (entry) {
      const fresh = entry.reason !== reason
      entry.rejectedAt = now
      entry.reason = reason
      if (fresh) this.changed(false)
    }
    return { accepted: false, reason }
  }

  /** Drops figures whose contributor has not published again within their time to live. */
  private expireContributions(now: number) {
    const lapsed = new Set<string>()
    for (const [id, entry] of this.contributors) {
      for (const [key, until] of entry.expires) {
        if (until > now) continue
        lapsed.add(key)
        entry.expires.delete(key)
        entry.lastPublish.delete(key)
      }
      if (entry.expires.size === 0) this.contributors.delete(id)
    }
    if (lapsed.size > 0) this.store.remove(e => lapsed.has(`${e.providerID}\u0001${e.account.key}`))
  }

  // ---- Accounts -----------------------------------------------------------------------------------------------------

  private async providerList(): Promise<readonly ProviderRecord[]> {
    const now = this.deps.now()
    if (this.providerCache && now - this.providerCache.at < ACCOUNT_TTL_MS) return this.providerCache.list
    let list: readonly ProviderRecord[]
    try {
      list = await this.deps.providers()
    } catch {
      list = this.providerCache?.list ?? []
    }
    this.providerCache = { at: now, list }
    return list
  }

  private async connectionOf(integrationID: string): Promise<Connection | undefined> {
    const now = this.deps.now()
    const cached = this.activeCache.get(integrationID)
    if (cached && now - cached.at < ACCOUNT_TTL_MS) return cached.conn
    let conn: Connection | undefined
    try {
      conn = await this.deps.active(integrationID)
    } catch {
      conn = cached?.conn
    }
    this.activeCache.set(integrationID, { at: now, conn })
    return conn
  }

  async accountFor(providerID: string): Promise<AccountRef> {
    const record = (await this.providerList()).find(p => p.id === providerID)
    if (!record?.integrationID) return { key: DEFAULT_ACCOUNT }
    return accountOf(record.integrationID, await this.connectionOf(record.integrationID))
  }

  private integrationOf(providerID: string): string | undefined {
    return this.providerCache?.list.find(p => p.id === providerID)?.integrationID
  }

  /** Reads which account each integration uses now and how many it has. */
  private async refreshAccounts() {
    this.accountsAt = this.deps.now()
    try {
      const list = await this.deps.integrations()
      this.countCache = { at: this.deps.now(), counts: new Map(list.map(i => [i.id, i.connections])) }
    } catch {
      // Unknown counts: figures without an account stay shown.
    }
    const ids = new Set<string>()
    for (const e of this.store.list(this.deps.now())) if (e.account.integrationID) ids.add(e.account.integrationID)
    for (const p of await this.providerList()) if (p.integrationID) ids.add(p.integrationID)
    for (const id of ids) await this.connectionOf(id)
  }

  /**
   * OpenCode reported a change of account or connection. Caches are dropped, the current account of every figure is
   * worked out again, and an endpoint whose account changed is read now rather than at the old account's next turn.
   */
  async accountsChanged(integrationID?: string, providers = false) {
    if (this.disposed) return
    if (integrationID) this.activeCache.delete(integrationID)
    else this.activeCache.clear()
    this.countCache = undefined
    if (providers) this.providerCache = undefined
    await this.refreshAccounts()
    this.changed(false)
    const moved: string[] = []
    for (const source of ENDPOINTS) {
      const last = this.lastAccount.get(source.id)
      if (last === undefined) continue
      const integration = this.endpointIntegration(source)
      if (accountOf(integration, await this.connectionOf(integration)).key !== last) moved.push(`endpoint:${source.id}`)
    }
    if (moved.length) void this.scheduler.poke(moved, true)
  }

  private endpointIntegration(source: EndpointSource): string {
    for (const id of source.providers) {
      const integrationID = this.integrationOf(id)
      if (integrationID) return integrationID
    }
    return source.integrationID
  }

  /** Whether figures of this account are the ones OpenCode uses now. */
  private isCurrent(e: StoreEntry): boolean {
    const key = e.account.key
    // A CLI keeps one account (recordCli() retires the others).
    if (key === DEFAULT_ACCOUNT || key.startsWith("cli:") || key.startsWith("contrib:")) return true
    if (key.startsWith("workspace:")) return this.currentWorkspace === undefined || key === this.currentWorkspace
    if (key === UNATTRIBUTED) {
      // Stored before accounts were recorded: shown only where it cannot belong to another account.
      const integrationID = this.integrationOf(e.providerID)
      if (!integrationID) return true
      const count = this.countCache?.counts.get(integrationID)
      return count === undefined || count <= 1
    }
    const integrationID = e.account.integrationID
    if (!integrationID) return true
    const cached = this.activeCache.get(integrationID)
    if (!cached) return true
    return accountOf(integrationID, cached.conn).key === key
  }

  // ---- Documented endpoints -----------------------------------------------------------------------------------------

  private nativeGoFresh(now: number): boolean {
    return this.store
      .list(now)
      .some(e => e.providerID === OPENCODE_PROVIDER && e.windows.some(w => w.source === "opencode-usage" && w.id.startsWith("opencode-go:") && now - w.observedAt < NATIVE_FRESH_MS))
  }

  private async readEndpoint(source: EndpointSource): Promise<TaskResult> {
    const now = this.deps.now()
    const providers = await this.providerList()
    const record = source.providers.map(id => providers.find(p => p.id === id)).find(r => r !== undefined)
    if (record?.activation === "disabled") return { state: "none", reason: "not-in-use" }
    // A key configured for another endpoint may not belong to this one.
    if (record && !sameHost(record.baseURL, source.hosts)) return { state: "none", reason: "custom-endpoint" }
    const integrationID = record?.integrationID ?? source.integrationID
    const conn = await this.connectionOf(integrationID)
    if (!conn) return { state: "none", reason: "not-connected" }
    if (conn.type === "credential" && conn.method !== undefined && conn.method !== "key") return { state: "none", reason: "wrong-credential" }
    if (source.id === "opencode-go" && this.nativeGoFresh(now)) return { state: "none", reason: "native-route" }
    let secret = ""
    try {
      const credential = await this.deps.secret(integrationID)
      if (!credential || credential.type !== "key" || typeof credential.secret !== "string" || credential.secret.length === 0) return { state: "none", reason: "wrong-credential" }
      secret = credential.secret
      if (!ALLOWED.has(source.url) || new URL(source.url).protocol !== "https:") return { state: "error", reason: "failed", detail: "Endpoint not allowed" }
      const response = await this.deps.fetch(source.url, {
        method: "GET",
        headers: { Authorization: `Bearer ${secret}`, Accept: "application/json", "User-Agent": "opencode-status-bar" },
        redirect: "error",
        signal: AbortSignal.timeout(ENDPOINT_TIMEOUT_MS),
      })
      if (response.status === 429) return { state: "error", reason: "throttled", detail: "HTTP 429", retryAfterMs: retryAfterMs(response.headers, now) }
      if (response.status === 401 || response.status === 403) return { state: "error", reason: "denied", detail: `HTTP ${response.status}` }
      if (!response.ok) return { state: "error", reason: "http", detail: `HTTP ${response.status}` }
      const length = Number(response.headers.get("content-length") ?? "0")
      if (length > ENDPOINT_MAX_BYTES) return { state: "error", reason: "unreadable", detail: "Response too large" }
      const text = await response.text()
      if (text.length > ENDPOINT_MAX_BYTES) return { state: "error", reason: "unreadable", detail: "Response too large" }
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        return { state: "error", reason: "unreadable" }
      }
      const figures = source.parse(body, now)
      const account = accountOf(integrationID, conn)
      this.lastAccount.set(source.id, account.key)
      if (figures.windows.length === 0 && figures.balances.length === 0) {
        // The account has nothing to show: drop this endpoint's earlier figures for it.
        this.store.observe(source.providerID, account, {}, now, { replace: "provider-endpoint" })
        return figures.empty ? { state: "none", reason: figures.empty } : { state: "error", reason: "unreadable" }
      }
      this.store.observe(source.providerID, account, figures, now, { replace: "provider-endpoint" })
      return { state: "ok", reason: "ok" }
    } catch (error) {
      const e = error as { name?: string; message?: string }
      if (e?.name === "TimeoutError" || e?.name === "AbortError") return { state: "error", reason: "timeout" }
      return { state: "error", reason: "failed", detail: scrub(typeof e?.message === "string" ? e.message : String(error), [secret]) }
    }
  }

  // ---- Coding-agent CLIs ------------------------------------------------------------------------------------------

  private cliOn(id: CliID): boolean {
    return this.settings.cli && !this.settings.cliOff.includes(id)
  }

  /** One CLI's read. A CLI that is missing, too old or signed out is "none": quiet, rechecked now and then. */
  private async readCli(id: CliID): Promise<TaskResult> {
    if (this.latched.has(id)) return { state: "error", reason: "latched" }
    try {
      if (id === "claude-code") return await this.readBridge()
      const file = this.deps.binary(id)
      if (!file) return { state: "none", reason: "not-installed" }
      const reading = id === "codex" ? await this.readCodex(file) : await this.readAgy(file)
      return this.recordCli(id, reading)
    } catch (error) {
      const e = error as { killed?: boolean; code?: unknown; message?: string }
      if (e?.killed) return { state: "error", reason: "timeout" }
      if (e?.code === "ENOENT") return { state: "none", reason: "not-installed" }
      return { state: "error", reason: "failed", detail: scrub(typeof e?.code === "number" ? `Exit ${e.code}` : (e?.message ?? "Failed"), []) }
    }
  }

  private async readCodex(file: string): Promise<CliReading> {
    const exchange = new CodexExchange({ version: this.deps.version }, this.deps.now())
    const stdout = await this.deps.run(file, CODEX_ARGS, {}, { first: exchange.first(), reply: line => exchange.reply(line) })
    if (stdout.length > CLI_MAX_BYTES) return { reason: "unreadable", windows: [] }
    return exchange.result()
  }

  private async readAgy(file: string): Promise<CliReading> {
    const stamp = this.deps.stamp(file)
    const key = `${file}\u0001${stamp ?? ""}`
    if (!this.versions.has(key)) this.versions.set(key, parseVersion(await this.deps.run(file, AGY_VERSION_ARGS, AGY_ENV)))
    const version = this.versions.get(key)
    if (!atLeast(version, AGY_MIN_VERSION)) return { reason: "version", windows: [], version }
    const stdout = await this.deps.run(file, AGY_USAGE_ARGS, AGY_ENV)
    if (stdout.length > CLI_MAX_BYTES) return { reason: "unreadable", windows: [], version }
    return { ...parseAgyUsage(stdout, this.deps.now()), version }
  }

  private async readBridge(): Promise<TaskResult> {
    const text = await this.deps.bridge.read()
    if (text === undefined) return { state: "none", reason: this.deps.binary("claude-code") ? "bridge-off" : "not-installed" }
    if (text.length > BRIDGE_MAX_BYTES) return { state: "error", reason: "unreadable" }
    const reading = parseBridge(text)
    if (reading.at !== undefined && reading.at === this.bridgeAt) return { state: "ok", reason: "ok" }
    this.bridgeAt = reading.at
    return this.recordCli("claude-code", reading)
  }

  /**
   * Keeps a CLI's figures under its own account (`cli:<id>`, with a digest of the CLI's account when it names one).
   * A CLI's account is shown as an OpenCode provider's only when they are the same sign-in by construction: the
   * Antigravity CLI is the executable the Antigravity ACP provider runs. Otherwise it is its own provider entry.
   */
  private async recordCli(id: CliID, reading: CliReading): Promise<TaskResult> {
    const detail = reading.version ? `v${reading.version}` : undefined
    if (reading.reason === "latched") {
      this.latched.add(id)
      return { state: "error", reason: "latched", detail }
    }
    if (reading.reason === "version" || reading.reason === "not-signed-in" || reading.reason === "api-key" || reading.reason === "no-limit") return { state: "none", reason: reading.reason, detail }
    if (reading.reason !== "ok") return { state: "error", reason: reading.reason === "unreadable" ? "unreadable" : "failed", detail }
    if (this.disposed) return { state: "ok", reason: "ok" }
    const providerID = id === "antigravity" && (await this.providerList()).some(p => p.id === ANTIGRAVITY_PROVIDER) ? ANTIGRAVITY_PROVIDER : CLI_PROVIDER[id]
    const key = reading.identity ? `cli:${id}:${this.deps.hash(reading.identity)}` : `cli:${id}`
    // One CLI shows one account: a switch of account in the CLI retires the earlier account's figures.
    this.store.remove(e => e.account.key.startsWith(`cli:${id}`) && (e.account.key !== key || e.providerID !== providerID))
    const at = reading.windows[0]?.observedAt ?? this.deps.now()
    this.store.observe(providerID, { key, label: reading.plan }, { windows: reading.windows }, at, { replace: "local-tool" })
    return { state: "ok", reason: "ok", detail }
  }

  /** Writes the Claude Code status line bridge and returns the command the user adds to Claude Code themselves. */
  async prepareBridge(): Promise<string | undefined> {
    try {
      this.settings.bridge = await this.deps.bridge.prepare()
      await this.deps.save(SETTINGS_KEY, { ...this.settings }).catch(() => undefined)
      this.changed(false)
      return this.settings.bridge
    } catch {
      return undefined
    }
  }

  // ---- Settings and refresh -----------------------------------------------------------------------------------------

  sourceSettings(): SourceSettings {
    return { endpoints: this.settings.endpoints, cli: this.settings.cli, cliOff: [...this.settings.cliOff], bridge: this.settings.bridge }
  }

  async setSources(input: unknown) {
    const given = isObj(input) ? input : {}
    const before = { ...this.settings }
    if (typeof given.endpoints === "boolean") this.settings.endpoints = given.endpoints
    if (typeof given.cli === "boolean") this.settings.cli = given.cli
    if (Array.isArray(given.cliOff)) this.settings.cliOff = CLI_IDS.filter(id => (given.cliOff as unknown[]).includes(id))
    // A source switched off takes its figures with it.
    if (before.endpoints && !this.settings.endpoints) for (const e of this.store.list(this.deps.now())) this.store.observe(e.providerID, e.account, {}, this.deps.now(), { replace: "provider-endpoint" })
    for (const id of CLI_IDS) if (!this.cliOn(id) && (before.cli && !before.cliOff.includes(id))) this.store.remove(e => e.account.key.startsWith(`cli:${id}`))
    await this.deps.save(SETTINGS_KEY, { ...this.settings }).catch(() => undefined)
    this.scheduler.update()
    this.changed(false)
    // A CLI switched on is read at once, so the settings page can say whether it answered.
    const on = CLI_IDS.filter(id => this.cliOn(id) && !(before.cli && !before.cliOff.includes(id))).map(id => `cli:${id}`)
    if (on.length) await this.scheduler.poke(on, true)
  }

  /**
   * One provider's windows over their current period, by window id, from the accounts OpenCode uses now (the figures
   * the bar shows). Where two current entries have the same window, the one with the newer sample is kept.
   */
  history(providerID: string): Record<string, Period> {
    const now = this.deps.now()
    const out: Record<string, Period> = {}
    for (const e of this.store.list(now)) {
      if (e.providerID !== providerID || !this.isCurrent(e)) continue
      for (const [id, p] of Object.entries(this.store.historyOf(e.providerID, e.account.key, now))) {
        if ((out[id]?.samples.at(-1)?.at ?? -1) < (p.samples.at(-1)?.at ?? -1)) out[id] = p
      }
    }
    return out
  }

  /** The user asked for fresh figures: every source that asks runs now, unless it ran within the last minute. */
  async refresh() {
    await this.scheduler.poke()
  }

  // ---- What the window reads ----------------------------------------------------------------------------------------

  private health(): SourceHealth[] {
    const passive = (id: string, tier: SourceHealth["tier"], providerID?: string, off = false): SourceHealth => {
      if (off) return { id, tier, providerID, state: "off", reason: "capture-off" }
      const m = this.marks.get(id)
      if (!m?.at) return { id, tier, providerID, state: "idle", reason: "waiting" }
      return { id, tier, providerID, state: m.state ?? "ok", reason: m.reason ?? "ok", at: m.at, okAt: m.state === "ok" || m.state === undefined ? m.at : undefined }
    }
    const list: SourceHealth[] = [
      passive("headers", "passive", undefined, !this.capture),
      passive("frames", "passive", undefined, !this.capture),
      passive("claude-agent", "passive", "claude-agent"),
      passive("retries", "passive"),
      passive("opencode-usage", "opencode", OPENCODE_PROVIDER),
      passive("acp-cooldown", "opencode", ANTIGRAVITY_PROVIDER),
    ]
    for (const source of ENDPOINTS) {
      const h = this.scheduler.health(`endpoint:${source.id}`)
      if (h) list.push({ id: `endpoint:${source.id}`, tier: "endpoint", providerID: source.providerID, ...h })
    }
    for (const id of CLI_IDS) {
      const h = this.scheduler.health(`cli:${id}`)
      if (h) list.push({ id: `cli:${id}`, tier: "tool", providerID: id === "antigravity" && this.providerCache?.list.some(p => p.id === ANTIGRAVITY_PROVIDER) ? ANTIGRAVITY_PROVIDER : CLI_PROVIDER[id], ...h })
    }
    for (const [id, c] of this.contributors) {
      const providers = [...new Set([...c.expires.keys()].map(k => k.split("\u0001")[0]!))]
      const rejected = c.rejectedAt !== undefined && (c.at === undefined || c.rejectedAt >= c.at)
      list.push({
        id: `contrib:${id}`,
        tier: "contributed",
        providerID: providers.length === 1 ? providers[0] : undefined,
        label: c.label,
        state: rejected ? "error" : "ok",
        reason: rejected ? "rejected" : "ok",
        detail: rejected ? c.reason : undefined,
        at: rejected ? c.rejectedAt : c.at,
        okAt: c.at,
      })
    }
    return list
  }

  /** Everything the window draws. Asking also keeps the scheduler awake. */
  state(): TelemetryState {
    this.scheduler.touch()
    const now = this.deps.now()
    this.expireContributions(now)
    if (now - this.accountsAt > ACCOUNT_TTL_MS) {
      // Accounts can change without an event reaching this part (another process); check again in the background.
      this.accountsAt = now
      void this.refreshAccounts().then(() => this.changed(false))
    }
    return {
      version: 2,
      revision: this.revision,
      capture: this.capture,
      providers: this.store.list(now).map(e => ({ ...e, current: this.isCurrent(e) })),
      sources: this.health(),
      seen: this.seen.list(),
      settings: this.sourceSettings(),
    }
  }

  /** The read-only snapshot for other plugins: normalised figures only (core/public.ts). */
  telemetry(): PublicTelemetry {
    return toPublic(this.state())
  }

  /** The 0.1.x snapshot, for a window that has not reloaded since the update: current figures merged per provider. */
  legacySnapshot(): Snapshot {
    const state = this.state()
    type Merged = { windows: Map<string, AllowanceWindow>; throttle?: Throttle; updatedAt: number }
    const merged = new Map<string, Merged>()
    for (const p of state.providers) {
      if (!p.current) continue
      const entry: Merged = merged.get(p.providerID) ?? { windows: new Map(), updatedAt: 0 }
      for (const w of p.windows) if ((entry.windows.get(w.id)?.observedAt ?? -1) <= w.observedAt) entry.windows.set(w.id, w)
      if (p.throttle && (!entry.throttle || p.throttle.at > entry.throttle.at)) entry.throttle = p.throttle
      entry.updatedAt = Math.max(entry.updatedAt, p.updatedAt)
      merged.set(p.providerID, entry)
    }
    return {
      version: 1,
      revision: state.revision,
      capture: state.capture,
      providers: [...merged].map(([providerID, e]) => ({ providerID, windows: [...e.windows.values()], throttle: e.throttle, updatedAt: e.updatedAt })),
      seen: state.seen,
      active: { enabled: state.settings.cli, results: [], codexPath: "", codexFound: false },
    }
  }

  // ---- Change, persistence, disposal --------------------------------------------------------------------------------

  private changed(persist: boolean) {
    if (this.disposed) return
    this.revision++
    if (persist) this.scheduleSave()
    if (this.announceTimer !== undefined) return
    this.announceTimer = this.deps.setTimeout(() => {
      this.announceTimer = undefined
      if (!this.disposed) this.deps.emit(this.revision)
    }, ANNOUNCE_DELAY_MS)
  }

  private scheduleSave() {
    if (this.saveTimer !== undefined) return
    this.saveTimer = this.deps.setTimeout(() => {
      this.saveTimer = undefined
      void this.deps.save(STORE_KEY, this.store.serialize(this.deps.now())).catch(() => undefined)
    }, SAVE_DELAY_MS)
  }

  async dispose() {
    if (this.disposed) return
    this.disposed = true
    this.scheduler.dispose()
    this.stopStore?.()
    this.contributors.clear()
    if (this.announceTimer !== undefined) this.deps.clearTimeout(this.announceTimer)
    if (this.saveTimer !== undefined) this.deps.clearTimeout(this.saveTimer)
    this.announceTimer = this.saveTimer = undefined
    await this.deps.save(STORE_KEY, this.store.serialize(this.deps.now())).catch(() => undefined)
  }
}

/**
 * The saved source settings. CLI reads are on unless the user turned them off: `cli: false` (1.1.1+), or the earlier
 * opt-in left off where it was saved (1.0 `tools: false`; 0.1.x `active.v1` `enabled: false`), kept as an opt-out
 * because it cannot be told apart from one. 1.1.0 saved neither, so its installations start with CLI reads on.
 */
export function migrateSettings(saved: unknown, legacy: unknown): { endpoints: boolean; cli: boolean; cliOff: string[]; bridge?: string } {
  if (isObj(saved)) {
    const cli = typeof saved.cli === "boolean" ? saved.cli : saved.tools !== false
    const cliOff = Array.isArray(saved.cliOff) ? CLI_IDS.filter(id => (saved.cliOff as unknown[]).includes(id)) : []
    return { endpoints: saved.endpoints !== false, cli, cliOff, bridge: typeof saved.bridge === "string" ? saved.bridge : undefined }
  }
  return { endpoints: true, cli: !(isObj(legacy) && legacy.enabled === false), cliOff: [] }
}
