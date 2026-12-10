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
import { AGY_ENV, AGY_MIN_VERSION, AGY_USAGE_ARGS, AGY_VERSION_ARGS, BRIDGE_INTERVAL_MS, CLI_IDS, CLI_INTERVAL_MS, CLI_MAX_BYTES, CLI_PROVIDER, CODEX_ARGS, CodexExchange, atLeast, parseAgyUsage, parseBridge, parseVersion, type BridgeInspection, type BridgeOutcome, type CliID, type CliReading } from "../core/cli"
import { ENDPOINTS, ENDPOINT_MAX_BYTES, ENDPOINT_TIMEOUT_MS, sameHost, scrub, type EndpointSource } from "../core/endpoints"
import { readFrame } from "../core/frames"
import { headerMap, readHeaders, type HeaderSource } from "../core/headers"
import type { Period } from "../core/history"
import { SeenCounter } from "../core/seen"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, fromAcpState, fromUsageLimits, readUsageLimits, type AcpState } from "../core/sources"
import { createHash } from "node:crypto"
import { nativeConnectionKey } from "./native-usage-coordinator"
import { TelemetryStore, type Reading, type StoreEntry } from "../core/store"
import { DEFAULT_ACCOUNT, fromClaudeNative, throttleFromRetry, type AccountRef, type SourceHealth, type SourceReason, type SourceSettings, type SourceState, type TelemetryState } from "../core/telemetry"
import { CONTRIBUTION_LIMITS, contributionReading, toPublic, validateContribution, validateWithdrawal, type PublicTelemetry, type RejectReason } from "../core/public"
import { Scheduler, type TaskResult } from "./scheduler"

export const STORE_KEY = "telemetry.v3"
export const PREVIOUS_STORE_KEY = "telemetry.v2"
export const LEGACY_STORE_KEY = "allowances.v1"
export const SETTINGS_KEY = "sources.v2"
export const LEGACY_SETTINGS_KEY = "active.v1"
const SAVE_DELAY_MS = 2000
const ANNOUNCE_DELAY_MS = 1000
const ACCOUNT_TTL_MS = 60_000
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
  readonly nativeConsoleKey?: boolean
}

export interface ServiceDeps {
  /** The resolved OpenCode location owning this plugin instance. */
  readonly location?: string
  load(key: string): Promise<unknown>
  save(key: string, value: unknown): Promise<void>
  providers(): Promise<readonly ProviderRecord[]>
  /** Every integration with its number of connections (never their secrets). */
  integrations(): Promise<readonly { readonly id: string; readonly connections: number }[]>
  /** The connection OpenCode uses now for an integration: its id and label, never its secret. */
  active(integrationID: string): Promise<Connection | undefined>
  /** Resolves the exact previously captured handle for a documented endpoint of its integration. */
  secret(integrationID: string, connection: Connection): Promise<Secret | undefined>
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
  /** The Claude Code status line sample and diagnostics, and writer preparation on explicit request. */
  bridge: { read(): Promise<string | undefined>; inspect?(): Promise<BridgeInspection>; prepare(expectedCommand?: string): Promise<string> }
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
const unbound = (generation: number, source: string): AccountRef => ({ key: `unbound:${generation}:${source}`, unverified: true })
const unavailable = { state: "none", reason: "not-connected" } as const
const CLAUDE_BRIDGE = "cli:claude-code"
const bridgeOutcomes: Record<BridgeOutcome, TaskResult> = {
  "invalid-input": { state: "error", reason: "bridge-invalid-input" },
  "no-eligible-windows": { state: "none", reason: "bridge-no-windows" },
  "windows-written": { state: "ok", reason: "bridge-observed" },
  redisplayed: { state: "ok", reason: "bridge-redisplayed" },
  "write-failed": { state: "error", reason: "bridge-write-failed" },
}

function bridgeResult(inspection: BridgeInspection | undefined, configured: string | undefined, legacySample: boolean, hasSample: boolean, outcome: BridgeOutcome | undefined, installed: () => boolean): TaskResult {
  const state = inspection?.diagnostics
  if (configured && inspection && configured !== inspection.command) return { state: "error", reason: "bridge-state-folder" }
  if (state?.writer === "legacy" || (!state && legacySample)) return { state: "none", reason: "bridge-legacy" }
  if (state?.writer === "unreadable" || state?.writer === "unrecognised") return { state: "error", reason: "bridge-writer-unreadable" }
  if (state?.lock) return { state: "error", reason: state.lock === "recoverable" ? "bridge-lock-recoverable" : "bridge-lock-unresolved" }
  if (state?.writer === "missing" && configured) return { state: "error", reason: "bridge-writer-missing" }
  if (state?.receipt.state === "unreadable" || (state?.receipt.state === "readable" && !outcome)) return { state: "error", reason: "bridge-receipt-unreadable" }
  if (outcome === "write-failed" || outcome === "invalid-input" || outcome === "no-eligible-windows") return bridgeOutcomes[outcome]
  if (state?.sample === "unreadable" || (outcome && !hasSample)) return { state: "error", reason: "bridge-sample-unreadable" }
  if (outcome) return bridgeOutcomes[outcome]
  if (configured || state?.writer === "current" || hasSample) return { state: "none", reason: "bridge-awaiting" }
  return { state: "none", reason: installed() ? "bridge-off" : "not-installed" }
}

function archiveSummary(v2: unknown, v1: unknown) {
  if (isObj(v2) && v2.version === 2 && Array.isArray(v2.entries)) {
    return { source: PREVIOUS_STORE_KEY, entries: v2.entries.length, series: isObj(v2.history) ? Object.keys(v2.history).length : 0 } as const
  }
  if (Array.isArray(v1)) return { source: LEGACY_STORE_KEY, entries: v1.length, series: 0 } as const
  return undefined
}

/** The account a connection stands for; a provider without a connection is the provider's default. */
export function accountOf(integrationID: string, conn: Connection | undefined): AccountRef {
  if (!conn) return { key: DEFAULT_ACCOUNT }
  if (conn.type === "credential") return { integrationID, key: `credential:${conn.id}`, label: conn.label?.slice(0, 80) }
  return { integrationID, key: `env:${conn.name}`, label: conn.name.slice(0, 80), unverified: true }
}

function retryAfterMs(headers: Headers, now: number): number | undefined {
  const value = headers.get("retry-after")
  if (!value) return undefined
  const seconds = Number(value)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(value)
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined
}

function sameConnection(integrationID: string, a: Connection | undefined, b: Connection | undefined) {
  return accountOf(integrationID, a).key === accountOf(integrationID, b).key &&
    (a?.type !== "credential" || b?.type !== "credential" || a.method === b.method)
}

/** A plugin that has published figures: what it holds and how its last attempt went. */
interface Contributor {
  label: string
  at?: number
  rejectedAt?: number
  reason?: RejectReason
  /** Per provider and account (`providerID \u0001 accountKey`): when its figures lapse without a new publish. */
  readonly expires: Map<string, number>
  readonly lastPublish: Map<string, { at: number; observedAt: number; reportedAt?: number; figures: number }>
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
  private saveQueue = Promise.resolve()
  private disposal: Promise<void> | undefined
  private finishStartupWait?: () => void
  private loaded = false
  private historyWritable = false
  private readonly storeKey: string
  private legacyHistory?: ReturnType<typeof archiveSummary>
  private providerCache: { at: number; list: readonly ProviderRecord[] } | undefined
  private providerPending?: Promise<readonly ProviderRecord[]>
  private readonly activeCache = new Map<string, { at: number; conn?: Connection }>()
  private readonly activePending = new Map<string, Promise<Connection | undefined>>()
  private accountsPending?: Promise<void>
  private accountsAt = 0
  private readonly instanceID = crypto.randomUUID()
  private accountGeneration = 0
  private accountReads = new AbortController()
  private endpointReads = new AbortController()
  private cliGeneration = 0
  private readonly marks = new Map<string, Mark>()
  private currentWorkspace?: string
  private nativeAt?: number
  private readonly acpAt = new Map<string, number>()
  private readonly currentCli = new Map<CliID, { providerID: string; accountKey: string }>()
  /** CLIs switched off for the rest of this run because an answer was not the read asked for. */
  private readonly latched = new Set<string>()
  /** Each CLI's version per executable build, asked once. */
  private readonly versions = new Map<string, string | undefined>()
  private bridgeRead = 0
  private bridgeHealth: Pick<SourceHealth, "state" | "reason" | "bridge"> | undefined
  private bridgeSelection?: { deliveredAt: number; ids: ReadonlySet<string> }
  /** Endpoints already selected once and their current requests. */
  private readonly attemptedEndpoints = new Map<string, string>()
  private readonly pendingEndpoints = new Map<string, Promise<TaskResult>>()
  private readonly contributors = new Map<string, Contributor>()
  private stopStore: (() => void) | undefined
  private disposed = false

  constructor(
    private readonly deps: ServiceDeps,
    private readonly capture: boolean,
  ) {
    this.storeKey = deps.location ? `${STORE_KEY}.${deps.hash(deps.location)}` : STORE_KEY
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
    const [saved, previous, legacy, settings, legacySettings] = await Promise.all([
      this.deps.load(this.storeKey).then(value => ({ value }), () => undefined),
      this.load(PREVIOUS_STORE_KEY), this.load(LEGACY_STORE_KEY), this.load(SETTINGS_KEY), this.load(LEGACY_SETTINGS_KEY),
    ])
    if (this.disposed) return
    this.legacyHistory = archiveSummary(previous, legacy)
    const existing = saved?.value
    const verifiedFormat = isObj(existing) && existing.version === 3 && Array.isArray(existing.entries)
    // Host storage is shared. A failed read or newer format cannot authorise replacing existing history on disposal.
    this.historyWritable = saved !== undefined && (existing == null || verifiedFormat)
    this.store = new TelemetryStore(verifiedFormat ? existing : undefined)
    this.stopStore = this.store.onChange(() => this.changed(true))
    this.loaded = true
    this.settings = migrateSettings(settings, legacySettings)
    // Which account each integration uses, before the first window asks; a slow answer does not hold up loading.
    const timeout = new Promise<void>(resolve => {
      const timer = this.deps.setTimeout(resolve, START_ACCOUNTS_MS)
      this.finishStartupWait = () => { this.deps.clearTimeout(timer); resolve() }
    })
    await Promise.race([this.refreshAccounts().catch(() => undefined), timeout])
    this.finishStartupWait?.()
    this.finishStartupWait = undefined
    if (this.disposed) return
    for (const source of ENDPOINTS) this.scheduler.add({ id: `endpoint:${source.id}`, minIntervalMs: source.intervalMs, enabled: () => this.settings.endpoints, run: () => this.runEndpoint(source) })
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
    if (this.disposed || !this.capture) return
    const now = this.deps.now()
    const reading = readHeaders(headers, { now, status, model })
    const matched = reading.windows.length > 0 || reading.throttle !== undefined
    this.seen.response(providerID, headerMap(headers).keys(), matched, now)
    if (!matched) return
    this.mark("headers", now)
    this.recordUnbound(providerID, "headers", reading, now)
  }

  /** A frame of a model WebSocket OpenCode received. */
  observeFrame(providerID: string, frame: unknown, model: string | undefined) {
    if (this.disposed || !this.capture) return
    const now = this.deps.now()
    const reading = readFrame(frame as never, { now, model })
    const matched = reading !== undefined && (reading.windows.length > 0 || reading.throttle !== undefined)
    this.seen.frame(providerID, matched, now)
    if (!matched || !reading) return
    this.mark("frames", now)
    this.recordUnbound(providerID, "frames", reading, now)
  }

  /** A finished step: Claude Agent records the rate limit Claude Code last reported as the step's provider metadata. */
  observeStep(data: unknown) {
    if (this.disposed || !isObj(data) || data.native === undefined) return
    const now = this.deps.now()
    for (const { providerID, windows } of fromClaudeNative(data.native, now)) {
      this.mark("claude-agent", now)
      this.recordUnbound(providerID, "claude-agent", { windows }, now)
    }
  }

  /** OpenCode scheduled a retry; a rate-limit or quota refusal becomes a throttle (never an allowance). */
  observeRetry(providerID: string, error: unknown, delayMs: number | undefined, model: string | undefined) {
    if (this.disposed) return
    const now = this.deps.now()
    const throttle: Throttle | undefined = throttleFromRetry(error, delayMs, now, model)
    if (!throttle) return
    this.mark("retries", now)
    this.recordUnbound(providerID, "retry", { throttle }, now)
  }

  /** These host hooks do not carry the binding used at dispatch. A later active-account read cannot supply it. */
  private recordUnbound(providerID: string, source: string, reading: Reading, now: number) {
    const account = unbound(this.accountGeneration, source)
    const previous = this.store.find(providerID, account.key)
    if (previous && previous.updatedAt >= now) return
    // An anonymous session response describes a single observation. Do not retain earlier partial windows beside it.
    this.store.remove(e => e.providerID === providerID && e.account.key === account.key)
    this.store.observe(providerID, account, reading, now, { persist: false })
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
    // Older windows can still send legacy data, but it is not evidence of a current workspace or account.
    if (input.kind === "legacy") return Array.isArray(input.providers)
    if (input.kind !== "opencode-usage" && input.kind !== "acp-cooldown") return false
    if (input.generation !== this.nativeGeneration) return false
    if (input.kind === "opencode-usage") return input.freshness === "cached"
    const now = this.deps.now()
    const at = input.observedAt
    if (typeof at !== "number" || !Number.isFinite(at) || at > now || at < now - 86_400_000) return false
    const sessionID = input.sessionID
    if (typeof sessionID !== "string" || !/^[\w.-]{1,200}$/.test(sessionID) || !isObj(input.state)) return false
    if (at <= (this.acpAt.get(sessionID) ?? -Infinity)) return false
    const windows = fromAcpState(input.state as AcpState, at)
    if (this.acpAt.size >= 200 && !this.acpAt.has(sessionID)) {
      const oldest = this.acpAt.keys().next().value
      if (oldest !== undefined) this.acpAt.delete(oldest)
    }
    this.acpAt.delete(sessionID)
    this.acpAt.set(sessionID, at)
    this.store.observe(ANTIGRAVITY_PROVIDER, { key: `session:${sessionID}`, unverified: true }, { windows }, now, { replace: "acp-cooldown", replaceObservedAt: at, persist: false })
    if (at > (this.marks.get("acp-cooldown")?.at ?? -Infinity) && this.mark("acp-cooldown", at)) this.changed(false)
    return true
  }

  get nativeGeneration() {
    return `${this.instanceID}:${this.accountGeneration}`
  }

  async reportBoundNative(input: unknown): Promise<boolean> {
    if (!isObj(input) || this.disposed || input.kind !== "opencode-usage" || input.freshness !== "refreshed"
      || input.generation !== this.nativeGeneration) return false
    let connection: Connection | undefined
    try {
      // Verify the initiating connection through OpenCode itself. The service's passive cache can lag an account switch.
      connection = await this.deps.active(OPENCODE_PROVIDER)
    } catch {
      return false
    }
    if (this.disposed || input.generation !== this.nativeGeneration) return false
    const key = nativeConnectionKey(connection)
    if (key ? input.nativeKey !== key : connection !== undefined || input.nativeKey !== undefined || input.limits !== null) return false
    const now = this.deps.now()
    const at = input.observedAt
    if (typeof at !== "number" || !Number.isFinite(at) || at > now || at < now - 86_400_000) return false
    return this.reportNative(input.limits, at, now, connection)
  }

  private reportNative(value: unknown, at: number, now: number, connection: Connection | undefined): boolean {
    if (at <= (this.nativeAt ?? -Infinity)) return false
    if (value === null) {
      this.nativeAt = at
      this.currentWorkspace = undefined
      this.mark("opencode-usage", at, "none", "not-signed-in")
      this.changed(false)
      return true
    }
    const limits = readUsageLimits(value)
    const workspace = limits?.workspace
    if (!workspace || connection?.type !== "credential") return false
    const identity = accountOf(OPENCODE_PROVIDER, connection)
    const account = { key: `workspace:${workspace.id}:${identity.key}`, label: workspace.name }
    const previous = this.store.find(OPENCODE_PROVIDER, account.key)
    if (previous?.windows.some(window => window.source === "opencode-usage" && window.observedAt > at)) return false
    const windows = fromUsageLimits(limits, at, this.deps.hash).map(window => ({ ...window, retrievedAt: at }))
    this.nativeAt = at
    this.currentWorkspace = account.key
    this.mark("opencode-usage", at)
    if (!this.store.observe(OPENCODE_PROVIDER, account, { windows }, now, { replace: "opencode-usage", replaceObservedAt: at })) this.changed(false)
    return true
  }

  // ---- Contributions from other plugins ------------------------------------------------------------------------------

  /** Figures another plugin publishes (contract 1): validated, namespaced, labelled, held in memory only. */
  publish(value: unknown): { accepted: boolean; reason?: RejectReason } {
    if (this.disposed) return { accepted: false, reason: "contract" }
    const now = this.deps.now()
    const result = validateContribution(value, now)
    if (!result.ok) return this.reject(isObj(value) && typeof value.contributor === "string" ? value.contributor : undefined, result.reason, now)
    const c = result.value
    this.expireContributions(now)
    let entry = this.contributors.get(c.contributor)
    if (!entry && this.contributors.size >= CONTRIBUTION_LIMITS.contributors) return { accepted: false, reason: "too-many" }
    const key = `${c.providerID}\u0001${c.account.key}`
    if (entry && !entry.expires.has(key) && entry.expires.size >= CONTRIBUTION_LIMITS.scopes) return this.reject(c.contributor, "too-many", now)
    const providers = new Set([...(entry?.expires.keys() ?? [])].map(k => k.split("\u0001")[0]))
    if (!providers.has(c.providerID) && providers.size >= CONTRIBUTION_LIMITS.providers) return this.reject(c.contributor, "too-many", now)
    const last = entry?.lastPublish.get(key)
    if (last && now - last.at < CONTRIBUTION_LIMITS.gapMs) return this.reject(c.contributor, "too-frequent", now)
    const previous = this.store.find(c.providerID, c.account.key)
    const count = (row: StoreEntry | undefined) => row ? row.windows.length + row.balances.length + Number(row.throttle !== undefined) : 0
    // Pruning or eviction can erase the prior values while a scope is still live. Only dated evidence can recover it.
    if (last && c.reportedAt === undefined && count(previous) < last.figures) return this.reject(c.contributor, "observed-at", now)
    if (last && c.reportedAt !== undefined && (c.observedAt <= last.observedAt || c.reportedAt <= (last.reportedAt ?? -Infinity))) {
      return this.reject(c.contributor, "observed-at", now)
    }
    const reading = contributionReading(c, previous)
    if (reading && !this.store.observe(c.providerID, c.account, reading, now, { replace: "contributed", replaceObservedAt: c.observedAt, contributor: c.label, persist: false })) {
      return this.reject(c.contributor, "observed-at", now)
    }
    if (!entry) {
      entry = { label: c.label, expires: new Map(), lastPublish: new Map() }
      this.contributors.set(c.contributor, entry)
    }
    // Publication controls source health and lifetime. Only new evidence updates figures and history.
    const retained = reading ? this.store.find(c.providerID, c.account.key) : previous
    entry.lastPublish.set(key, {
      at: now,
      observedAt: retained?.updatedAt ?? c.observedAt,
      reportedAt: c.reportedAt ?? last?.reportedAt,
      figures: count(retained),
    })
    entry.expires.set(key, c.expiresAt)
    entry.label = c.label
    entry.at = now
    entry.rejectedAt = entry.reason = undefined
    if (!reading) this.changed(false)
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

  private providerList(): Promise<readonly ProviderRecord[]> {
    const now = this.deps.now()
    if (this.disposed) return Promise.resolve([])
    if (this.providerCache && now - this.providerCache.at < ACCOUNT_TTL_MS) return Promise.resolve(this.providerCache.list)
    if (this.providerPending) return this.providerPending
    const signal = this.accountReads.signal
    const read = this.deps.providers().then(list => {
      if (signal.aborted) return []
      this.providerCache = { at: this.deps.now(), list }
      return list
    }, () => signal.aborted ? [] : (this.providerCache?.list ?? [])).finally(() => {
      if (this.providerPending === read) this.providerPending = undefined
    })
    this.providerPending = read
    return read
  }

  private connectionOf(integrationID: string, fresh = false): Promise<Connection | undefined> {
    const now = this.deps.now()
    if (this.disposed) return Promise.resolve(undefined)
    const cached = this.activeCache.get(integrationID)
    if (!fresh && cached && now - cached.at < ACCOUNT_TTL_MS) return Promise.resolve(cached.conn)
    const pending = this.activePending.get(integrationID)
    if (pending) return pending
    const signal = this.accountReads.signal
    const read = this.deps.active(integrationID).then(conn => {
      if (signal.aborted) return undefined
      if (cached && !sameConnection(integrationID, cached.conn, conn)) {
        // A different host may change selection without delivering a notification to this process.
        void this.accountsChanged(integrationID)
        return undefined
      }
      this.activeCache.set(integrationID, { at: this.deps.now(), conn })
      if (!cached) this.changed(false)
      return conn
    }, () => {
      if (!signal.aborted && this.activeCache.delete(integrationID)) this.changed(false)
      return undefined
    }).finally(() => {
      if (this.activePending.get(integrationID) === read) this.activePending.delete(integrationID)
    })
    this.activePending.set(integrationID, read)
    return read
  }

  /** Reads current selection without promoting anything from the account labels or restore order. */
  private refreshAccounts(): Promise<void> {
    if (this.disposed) return Promise.resolve()
    if (this.accountsPending) return this.accountsPending
    this.accountsAt = this.deps.now()
    const signal = this.accountReads.signal
    const refresh = (async () => {
      const providers = await this.providerList()
      if (signal.aborted) return
      const ids = new Set<string>([OPENCODE_PROVIDER])
      for (const e of this.store.list(this.deps.now())) if (e.account.integrationID) ids.add(e.account.integrationID)
      for (const p of providers) if (p.integrationID) ids.add(p.integrationID)
      await Promise.all([...ids].map(id => this.connectionOf(id)))
    })().finally(() => {
      if (this.accountsPending === refresh) this.accountsPending = undefined
    })
    this.accountsPending = refresh
    return refresh
  }

  /**
   * OpenCode reported a change of account or connection. Caches are dropped, the current account of every figure is
   * worked out again, and an endpoint whose account changed is read now rather than at the old account's next turn.
   */
  async accountsChanged(integrationID?: string, providers = false) {
    if (this.disposed) return
    const interrupted = [...this.pendingEndpoints]
    const affected = new Set(interrupted.map(([id]) => id))
    for (const [id, integration] of this.attemptedEndpoints) if (!integrationID || integrationID === integration) affected.add(id)
    this.accountGeneration++
    this.accountReads.abort()
    this.accountReads = new AbortController()
    const signal = this.accountReads.signal
    this.providerPending = undefined
    this.activePending.clear()
    this.accountsPending = undefined
    if (integrationID) this.activeCache.delete(integrationID)
    else this.activeCache.clear()
    if (providers || !integrationID) this.providerCache = undefined
    this.currentWorkspace = undefined
    this.nativeAt = undefined
    this.acpAt.clear()
    this.marks.delete("opencode-usage")
    this.marks.delete("acp-cooldown")
    this.store.remove(e => e.account.key.startsWith("unbound:") || e.account.key.startsWith("session:") ||
      (e.account.key.startsWith("env:") && (!integrationID || integrationID === e.account.integrationID)) ||
      (e.account.key.startsWith("workspace:") && e.account.key.includes(":unbound:")))
    this.changed(false)
    await this.refreshAccounts()
    // Let the scheduler finish an interrupted task first, so that its completion cannot replace a newly queued read.
    if (affected.size > 0) void Promise.allSettled(interrupted.map(([, task]) => task)).then(() => {
      if (!signal.aborted) void this.scheduler.poke([...affected].map(id => `endpoint:${id}`), true)
    })
  }

  /** Whether figures of this account are the ones OpenCode uses now. */
  private isCurrent(e: StoreEntry): boolean {
    const key = e.account.key
    if (key.startsWith("contrib:")) return true
    if (key.startsWith("cli:")) return [...this.currentCli.values()].some(current => current.providerID === e.providerID && current.accountKey === key)
    if (key.startsWith("session:")) return this.acpAt.has(key.slice("session:".length))
    if (key.startsWith("workspace:")) return key === this.currentWorkspace
    if (key.startsWith("unbound:")) return key.startsWith(`unbound:${this.accountGeneration}:`)
    const integrationID = e.account.integrationID
    if (!integrationID) return false
    const isEndpoint = ENDPOINTS.some(source => source.providerID === e.providerID && source.providers.some(id =>
      this.providerCache?.list.some(provider => provider.id === id && provider.activation !== "disabled" &&
        (provider.integrationID ?? source.integrationID) === integrationID && sameHost(provider.baseURL, source.hosts))))
    if (!isEndpoint) return false
    const selected = this.activeCache.get(integrationID)?.conn
    return selected !== undefined && accountOf(integrationID, selected).key === key
  }

  // ---- Documented endpoints -----------------------------------------------------------------------------------------

  private runEndpoint(source: EndpointSource): Promise<TaskResult> {
    const run = this.readEndpoint(source).finally(() => {
      if (this.pendingEndpoints.get(source.id) === run) this.pendingEndpoints.delete(source.id)
    })
    this.pendingEndpoints.set(source.id, run)
    return run
  }

  private async readEndpoint(source: EndpointSource): Promise<TaskResult> {
    const signal = AbortSignal.any([this.accountReads.signal, this.endpointReads.signal])
    const providers = await this.providerList()
    if (signal.aborted) return unavailable
    const record = source.providers.map(id => providers.find(p => p.id === id)).find(r => r !== undefined)
    if (!record) return unavailable
    if (record.activation === "disabled") return { state: "none", reason: "not-in-use" }
    // A key configured for another endpoint may not belong to this one.
    if (!sameHost(record.baseURL, source.hosts)) return { state: "none", reason: "custom-endpoint" }
    const integrationID = record.integrationID ?? source.integrationID
    this.attemptedEndpoints.set(source.id, integrationID)
    const conn = await this.connectionOf(integrationID, true)
    if (signal.aborted || !conn) return unavailable
    if (conn.type === "credential" && conn.method !== undefined && conn.method !== "key") return { state: "none", reason: "wrong-credential" }
    let secret = ""
    try {
      const credential = await this.deps.secret(integrationID, conn)
      if (signal.aborted) return unavailable
      if (!credential || credential.type !== "key" || typeof credential.secret !== "string" || credential.secret.length === 0) return { state: "none", reason: "wrong-credential" }
      // The native route owns the read only when it would use this exact eligible Console key.
      if (source.id === "opencode-go" && credential.nativeConsoleKey && conn.type === "credential") {
        const native = await this.connectionOf(OPENCODE_PROVIDER, true)
        if (signal.aborted) return unavailable
        if (native?.type === "credential" && native.id === conn.id && native.method === "key") return { state: "none", reason: "native-route" }
      }
      secret = credential.secret
      if (!ALLOWED.has(source.url) || new URL(source.url).protocol !== "https:") return { state: "error", reason: "failed", detail: "Endpoint not allowed" }
      const response = await this.deps.fetch(source.url, {
        method: "GET",
        headers: { Authorization: `Bearer ${secret}`, Accept: "application/json", "User-Agent": "opencode-status-bar" },
        redirect: "error",
        signal: AbortSignal.any([signal, AbortSignal.timeout(ENDPOINT_TIMEOUT_MS)]),
      })
      if (signal.aborted) return unavailable
      const now = this.deps.now()
      if (response.status === 429) return { state: "error", reason: "throttled", detail: "HTTP 429", retryAfterMs: retryAfterMs(response.headers, now) }
      if (response.status === 401 || response.status === 403) return { state: "error", reason: "denied", detail: `HTTP ${response.status}` }
      if (!response.ok) return { state: "error", reason: "http", detail: `HTTP ${response.status}` }
      const length = Number(response.headers.get("content-length") ?? "0")
      if (length > ENDPOINT_MAX_BYTES) return { state: "error", reason: "unreadable", detail: "Response too large" }
      const text = await response.text()
      if (signal.aborted) return unavailable
      if (text.length > ENDPOINT_MAX_BYTES) return { state: "error", reason: "unreadable", detail: "Response too large" }
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        return { state: "error", reason: "unreadable" }
      }
      const selected = await this.connectionOf(integrationID, true)
      if (signal.aborted || !selected || !sameConnection(integrationID, conn, selected)) return unavailable
      const figures = source.parse(body, now)
      const account = accountOf(integrationID, conn)
      const options = { replace: "provider-endpoint", replaceObservedAt: now, persist: conn.type === "credential" } as const
      if (figures.windows.length === 0 && figures.balances.length === 0) {
        if (figures.empty) this.store.observe(source.providerID, account, {}, now, options)
        return figures.empty ? { state: "none", reason: figures.empty } : { state: "error", reason: "unreadable" }
      }
      this.store.observe(source.providerID, account, {
        windows: figures.windows.map(window => ({ ...window, retrievedAt: now })),
        balances: figures.balances.map(balance => ({ ...balance, retrievedAt: now })),
      }, this.deps.now(), options)
      return { state: "ok", reason: "ok" }
    } catch (error) {
      if (signal.aborted) return unavailable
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
    const generation = this.cliGeneration
    try {
      if (id === "claude-code") return await this.readBridge(generation)
      const file = this.deps.binary(id)
      if (!file) {
        this.retireCliSelection(id)
        return { state: "none", reason: "not-installed" }
      }
      const reading = id === "codex" ? await this.readCodex(file) : await this.readAgy(file, generation)
      return this.recordCli(id, reading, generation)
    } catch (error) {
      if (this.disposed || generation !== this.cliGeneration) return unavailable
      const e = error as { killed?: boolean; code?: unknown; message?: string }
      this.retireCliSelection(id)
      if (e?.killed) return { state: "error", reason: "timeout" }
      if (e?.code === "ENOENT") return { state: "none", reason: "not-installed" }
      return { state: "error", reason: "failed", detail: scrub(typeof e?.code === "number" ? `Exit ${e.code}` : (e?.message ?? "Failed"), []) }
    }
  }

  private async readCodex(file: string): Promise<CliReading> {
    const exchange = new CodexExchange({ version: this.deps.version }, this.deps.now)
    const stdout = await this.deps.run(file, CODEX_ARGS, {}, { first: exchange.first(), reply: line => exchange.reply(line) })
    if (stdout.length > CLI_MAX_BYTES) return { reason: "unreadable", windows: [] }
    return exchange.result()
  }

  private async readAgy(file: string, generation: number): Promise<CliReading> {
    const stamp = this.deps.stamp(file)
    const key = `${file}\u0001${stamp ?? ""}`
    if (!this.versions.has(key)) this.versions.set(key, parseVersion(await this.deps.run(file, AGY_VERSION_ARGS, AGY_ENV)))
    const version = this.versions.get(key)
    if (!atLeast(version, AGY_MIN_VERSION)) return { reason: "version", windows: [], version }
    if (this.disposed || generation !== this.cliGeneration) return { reason: "unreadable", windows: [] }
    const stdout = await this.deps.run(file, AGY_USAGE_ARGS, AGY_ENV)
    if (stdout.length > CLI_MAX_BYTES) return { reason: "unreadable", windows: [], version }
    return { ...parseAgyUsage(stdout, this.deps.now()), version }
  }

  private async readBridge(generation: number): Promise<TaskResult> {
    const read = ++this.bridgeRead
    let inspection: BridgeInspection | undefined
    let reading: ReturnType<typeof parseBridge> | undefined
    let failed = false
    try {
      inspection = await this.deps.bridge.inspect?.()
      const text = inspection ? inspection.text : await this.deps.bridge.read()
      if (text !== undefined) reading = parseBridge(text)
    } catch {
      failed = true
    }
    if (this.disposed || generation !== this.cliGeneration || read !== this.bridgeRead || !this.cliOn("claude-code")) return unavailable

    const now = this.deps.now()
    const configured = this.settings.bridge
    const matchesWriter = !inspection || (inspection.diagnostics.writer === "current" && (!configured || inspection.command === configured))
    const deliveredAt = reading?.selectedAt
    const usable = matchesWriter && reading?.format === "observed" && reading.reason === "ok" && deliveredAt !== undefined && deliveredAt <= now
    if (reading && usable && deliveredAt >= (this.bridgeSelection?.deliveredAt ?? 0)) {
      const { windows } = reading
      const current = this.currentCli.get("claude-code")
      this.bridgeSelection = { deliveredAt, ids: new Set(windows.map(window => window.id)) }
      this.currentCli.set("claude-code", { providerID: CLI_PROVIDER["claude-code"], accountKey: CLAUDE_BRIDGE })
      const changed = this.store.observe(CLI_PROVIDER["claude-code"], { key: CLAUDE_BRIDGE, unverified: true }, { windows }, now, { persist: false })
      if (!changed && current?.accountKey !== CLAUDE_BRIDGE) this.changed(false)
    }
    const receipt = inspection?.diagnostics.receipt
    const delivery = receipt?.state === "readable" && receipt.value.deliveredAt <= now ? receipt.value : undefined
    const windows = this.selectedBridgeWindows(this.store.find(CLI_PROVIDER["claude-code"], CLAUDE_BRIDGE)?.windows ?? [])
    const observation = windows.length > 0 ? Math.max(...windows.map(window => window.observedAt)) : undefined
    const result: TaskResult = failed ? { state: "error", reason: "bridge-receipt-unreadable" }
      : reading?.reason === "unreadable" && !inspection ? { state: "error", reason: "bridge-sample-unreadable" }
      : bridgeResult(inspection, configured, reading?.format === "legacy", usable, delivery?.outcome, () => this.deps.binary("claude-code") !== undefined)
    this.bridgeHealth = { ...result, bridge: { invokedAt: delivery?.invokedAt, deliveredAt: delivery?.deliveredAt, observedAt: observation } }
    return result
  }

  private selectedBridgeWindows(windows: readonly AllowanceWindow[]) {
    const selection = this.currentCli.get("claude-code") && this.bridgeSelection
    return selection ? windows.filter(window => selection.ids.has(window.id)) : []
  }

  private retireCliSelection(id: CliID) {
    if (this.currentCli.delete(id)) this.changed(false)
    // A paused bridge can reselect the same observed file after it resumes. Keep its volatile clocks without
    // manufacturing an empty observation that retires the file's unchanged evidence.
    if (id !== "claude-code") this.store.remove(e => e.account.key === `cli:${id}` && e.account.unverified === true)
  }

  /** Keep a CLI under its own provider and independently attributed account. Retain verified prior history. */
  private recordCli(id: CliID, reading: CliReading, generation: number): TaskResult {
    if (this.disposed || generation !== this.cliGeneration) return unavailable
    const detail = reading.version ? `v${reading.version}` : undefined
    if (reading.reason === "latched") {
      this.retireCliSelection(id)
      this.latched.add(id)
      return { state: "error", reason: "latched", detail }
    }
    if (reading.reason === "version" || reading.reason === "not-signed-in" || reading.reason === "api-key" || reading.reason === "no-limit") {
      this.retireCliSelection(id)
      return { state: "none", reason: reading.reason, detail }
    }
    if (reading.reason !== "ok") {
      this.retireCliSelection(id)
      return { state: "error", reason: reading.reason === "unreadable" || reading.reason === "account-mismatch" ? reading.reason : "failed", detail }
    }
    const providerID = CLI_PROVIDER[id]
    const key = reading.identity ? `cli:${id}:${this.deps.hash(reading.identity)}` : `cli:${id}`
    if (reading.identity) this.store.remove(e => e.account.key === `cli:${id}` && e.account.unverified === true)
    const at = reading.windows[0]?.observedAt ?? this.deps.now()
    const current = this.currentCli.get(id)
    this.currentCli.set(id, { providerID, accountKey: key })
    const changed = this.store.observe(providerID, { key, label: reading.plan, ...(reading.identity === undefined ? { unverified: true } : {}) }, { windows: reading.windows }, this.deps.now(), {
      replace: "local-tool", replaceObservedAt: at, persist: reading.identity !== undefined,
    })
    if (!changed && (current?.providerID !== providerID || current.accountKey !== key)) this.changed(false)
    return { state: "ok", reason: "ok", detail }
  }

  /** Writes the Claude Code status line bridge and returns the command the user adds to Claude Code themselves. */
  async prepareBridge(): Promise<string | undefined> {
    if (this.disposed) return undefined
    try {
      const command = await this.deps.bridge.prepare(this.settings.bridge)
      if (this.disposed) return undefined
      this.settings.bridge = command
      await this.write(SETTINGS_KEY, { ...this.settings })
      if (this.disposed) return undefined
      if (this.cliOn("claude-code")) await this.readBridge(this.cliGeneration)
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
    if (this.disposed) return
    const given = isObj(input) ? input : {}
    const before = { ...this.settings }
    if (typeof given.endpoints === "boolean") this.settings.endpoints = given.endpoints
    if (typeof given.cli === "boolean") this.settings.cli = given.cli
    if (Array.isArray(given.cliOff)) this.settings.cliOff = CLI_IDS.filter(id => (given.cliOff as unknown[]).includes(id))
    if (before.endpoints !== this.settings.endpoints) {
      this.endpointReads.abort()
      this.endpointReads = new AbortController()
    }
    if (before.cli !== this.settings.cli || before.cliOff.join() !== this.settings.cliOff.join()) this.cliGeneration++
    for (const id of CLI_IDS) if (!this.cliOn(id) && (before.cli && !before.cliOff.includes(id))) {
      this.retireCliSelection(id)
      if (id === "claude-code") this.bridgeHealth = undefined
    }
    this.scheduler.update()
    this.changed(false)
    // A CLI switched on is read at once, so the settings page can say whether it answered.
    const on = CLI_IDS.filter(id => this.cliOn(id) && !(before.cli && !before.cliOff.includes(id))).map(id => `cli:${id}`)
    await this.write(SETTINGS_KEY, { ...this.settings })
    if (this.disposed) return
    if (on.length) await this.scheduler.poke(on, true)
  }

  /**
   * One exact account's windows over their current periods. A legacy provider-only request must be unambiguous.
   */
  history(providerID: string, accountKey?: string): Record<string, Period> {
    const now = this.deps.now()
    const entries = accountKey === undefined ? this.visibleEntries(now) : this.store.list(now)
    const accounts = entries.filter(e => e.providerID === providerID && (accountKey === undefined ? this.isCurrent(e) : e.account.key === accountKey))
    return accounts.length === 1 && !accounts[0]!.account.unverified ? this.store.historyOf(providerID, accounts[0]!.account.key, now) : {}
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
      if (h) list.push({ id: `cli:${id}`, tier: "tool", providerID: CLI_PROVIDER[id], ...h,
        ...(id === "claude-code" && this.cliOn(id) ? this.bridgeHealth : {}),
      })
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

  /** Switching retrieval off hides its readings without manufacturing a newer, empty provider observation. */
  private visibleEntries(now: number): StoreEntry[] {
    return this.store.list(now).flatMap(entry => {
      if (entry.providerID === CLI_PROVIDER["claude-code"] && entry.account.key === CLAUDE_BRIDGE) {
        const windows = this.selectedBridgeWindows(entry.windows)
        return windows.length ? [{ ...entry, windows, updatedAt: Math.max(...windows.map(window => window.observedAt)) }] : []
      }
      if (this.settings.endpoints) return [entry]
      const windows = entry.windows.filter(w => w.source !== "provider-endpoint")
      const balances = entry.balances.filter(b => b.source !== "provider-endpoint")
      if (windows.length === entry.windows.length && balances.length === entry.balances.length) return [entry]
      if (!windows.length && !balances.length && !entry.throttle) return []
      const updatedAt = Math.max(entry.throttle?.at ?? 0, ...windows.map(w => w.observedAt), ...balances.map(b => b.observedAt))
      return [{ ...entry, windows, balances, updatedAt }]
    })
  }

  /** Everything the window draws. Asking also keeps the scheduler awake. */
  state(): TelemetryState {
    if (!this.disposed) this.scheduler.touch()
    const now = this.deps.now()
    this.expireContributions(now)
    if (!this.disposed && now - this.accountsAt > ACCOUNT_TTL_MS) {
      // Accounts can change without an event reaching this part (another process); check again in the background.
      void this.refreshAccounts().catch(() => undefined)
    }
    return {
      version: 2,
      revision: this.revision,
      nativeGeneration: this.nativeGeneration,
      legacyHistory: this.legacyHistory,
      capture: this.capture,
      providers: this.visibleEntries(now).map(e => ({ ...e, current: this.isCurrent(e) })),
      sources: this.health(),
      seen: this.seen.list(),
      settings: this.sourceSettings(),
    }
  }

  /** The read-only snapshot for other plugins: normalised figures only (core/public.ts). */
  telemetry(): PublicTelemetry {
    return toPublic(this.state(), (provider, account) => createHash("sha256")
      .update(JSON.stringify([this.deps.location ?? null, provider, account])).digest("hex"))
  }

  /** The 0.1.x format cannot name an account. Only providers with one unambiguous current entry fit it. */
  legacySnapshot(): Snapshot {
    const state = this.state()
    const current = new Map<string, (typeof state.providers)[number] | null>()
    for (const p of state.providers) {
      if (!p.current) continue
      current.set(p.providerID, current.has(p.providerID) ? null : p)
    }
    return {
      version: 1,
      revision: state.revision,
      capture: state.capture,
      providers: [...current.values()].flatMap(e => e ? [{ providerID: e.providerID, windows: e.windows, throttle: e.throttle, updatedAt: e.updatedAt }] : []),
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
    if (this.disposed || !this.historyWritable || this.saveTimer !== undefined) return
    this.saveTimer = this.deps.setTimeout(() => {
      this.saveTimer = undefined
      if (!this.disposed) void this.write(this.storeKey, this.store.serialize(this.deps.now()))
    }, SAVE_DELAY_MS)
  }

  /** Keep snapshots in invocation order even when host storage writes finish on different clocks. */
  private write(key: string, value: unknown): Promise<void> {
    const queued = this.saveQueue.then(() => this.deps.save(key, value)).catch(() => undefined)
    this.saveQueue = queued
    return queued
  }

  dispose(): Promise<void> {
    if (this.disposal) return this.disposal
    this.disposed = true
    this.finishStartupWait?.()
    this.accountReads.abort()
    this.endpointReads.abort()
    this.scheduler.dispose()
    this.stopStore?.()
    this.contributors.clear()
    if (this.announceTimer !== undefined) this.deps.clearTimeout(this.announceTimer)
    if (this.saveTimer !== undefined) this.deps.clearTimeout(this.saveTimer)
    this.announceTimer = this.saveTimer = undefined
    this.disposal = this.loaded && this.historyWritable ? this.write(this.storeKey, this.store.serialize(this.deps.now())) : this.saveQueue
    return this.disposal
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
