/**
 * The normalised telemetry model the server part's service keeps and the window draws: per provider and account,
 * allowance windows (quota windows and rate limits), balances, a throttle and the health of every source. Also the
 * pure adapters for session events (Claude Agent's recorded rate limit, a retry) and the window's validation of the
 * service's state. Nothing here holds or accepts a credential.
 */
import { epochMs, percent, type AllowanceWindow, type Balance, type Basis, type Seen, type SourceKind, type Throttle, type WindowKind } from "./allowance"

/**
 * Whose figures these are. `key` is never a secret: a connection id (`credential:<id>`), an environment variable's
 * name (`env:<NAME>`), a Console workspace (`workspace:<id>`), a local tool (`tool:<id>`), a contributor
 * (`contrib:<id>`), `default` for a provider with no integration, or `unattributed` for figures stored by 0.1.x.
 */
export interface AccountRef {
  /** Source-local observation whose provider principal has not been established. */
  readonly unverified?: boolean
  readonly integrationID?: string
  readonly key: string
  /** OpenCode's own label for the connection, or the workspace's name. */
  readonly label?: string
}

export const DEFAULT_ACCOUNT = "default"
export const UNATTRIBUTED = "unattributed"

export type SourceTier = "passive" | "opencode" | "endpoint" | "tool" | "contributed"
/** `idle`: nothing seen or tried yet; `none`: not applicable here (not connected, not in use); `off`: switched off. */
export type SourceState = "ok" | "idle" | "none" | "error" | "off"
/** Why a source is in its state; the window translates it. */
export type SourceReason =
  | "pending"
  | "ok"
  | "waiting"
  | "switched-off"
  | "capture-off"
  | "not-connected"
  | "not-in-use"
  | "wrong-credential"
  | "custom-endpoint"
  | "native-route"
  | "not-signed-in"
  | "no-limit"
  | "denied"
  | "throttled"
  | "http"
  | "unreadable"
  | "timeout"
  | "not-installed"
  | "version"
  | "latched"
  | "api-key"
  | "account-mismatch"
  | "bridge-off"
  | "bridge-awaiting"
  | "bridge-legacy"
  | "bridge-state-folder"
  | "bridge-writer-missing"
  | "bridge-writer-unreadable"
  | "bridge-receipt-unreadable"
  | "bridge-sample-unreadable"
  | "bridge-no-windows"
  | "bridge-invalid-input"
  | "bridge-write-failed"
  | "bridge-observed"
  | "bridge-redisplayed"
  | "bridge-lock-recoverable"
  | "bridge-lock-unresolved"
  | "failed"
  | "rejected"

export interface SourceHealth {
  readonly id: string
  readonly tier: SourceTier
  /** The provider whose figures it supplies, when it is one provider's. */
  readonly providerID?: string
  /** A name to show, for a source the window has no copy for (a contributing plugin). */
  readonly label?: string
  readonly state: SourceState
  readonly reason: SourceReason
  /** A short, scrubbed detail such as `HTTP 401`; never a credential or a response body. */
  readonly detail?: string
  /** Last attempt or observation. */
  readonly at?: number
  /** Last success. */
  readonly okAt?: number
  /** Next scheduled attempt. */
  readonly nextAt?: number
  /** The bridge's file evidence, separately from the service's polling times. */
  readonly bridge?: { readonly invokedAt?: number; readonly deliveredAt?: number; readonly observedAt?: number }
}

export interface ProviderTelemetry {
  readonly providerID: string
  readonly account: AccountRef
  /** The account OpenCode uses now; figures of other accounts are kept with their age but not shown as current. */
  readonly current: boolean
  readonly windows: readonly AllowanceWindow[]
  readonly balances: readonly Balance[]
  readonly throttle?: Throttle
  readonly updatedAt: number
  /** Set for figures another plugin published. */
  readonly contributor?: string
}

export interface SourceSettings {
  /** Documented provider endpoints with the key OpenCode holds. On by default. */
  readonly endpoints: boolean
  /** Coding-agent CLIs asked through their documented read-only usage interface, with their own sign-in. On by default. */
  readonly cli: boolean
  /** The CLIs the user switched off one by one (core/cli.ts ids). */
  readonly cliOff: readonly string[]
  /** Where the Claude Code status line bridge is, once it has been prepared; the command the user adds. */
  readonly bridge?: string
}

/** A bar cell selects one entitlement. Its detail can open each of the other current scopes independently. */
export function accountGroups(rows: readonly ProviderTelemetry[], sessionID?: string) {
  const groups = new Map<string, { current: ProviderTelemetry[]; others: number }>()
  for (const row of rows) {
    if (row.account.key.startsWith("session:") && row.account.key !== "session:" + sessionID) continue
    let group = groups.get(row.providerID)
    if (!group) groups.set(row.providerID, group = { current: [], others: 0 })
    if (row.current) group.current.push(row)
    else group.others++
  }
  // Prefer the routed workspace or authenticated provider over optional contributed figures.
  const rank = (p: ProviderTelemetry) => p.account.unverified ? 4 : p.contributor ? 3 : p.account.key.startsWith("workspace:") ? 0 : p.account.key === UNATTRIBUTED ? 2 : 1
  for (const group of groups.values()) group.current.sort((a, b) => rank(a) - rank(b) || a.account.key.localeCompare(b.account.key))
  return groups
}

/** What the service serves the window (`state`); version 2. */
export interface TelemetryState {
  readonly version: 2
  readonly revision: number
  /** The server instance and selection at which a native usage read may be started. */
  readonly nativeGeneration?: string
  /** Older files remain recoverable. Their account attribution cannot be verified retrospectively. */
  readonly legacyHistory?: { readonly source: "telemetry.v2" | "allowances.v1"; readonly entries: number; readonly series: number }
  readonly capture: boolean
  readonly providers: readonly ProviderTelemetry[]
  readonly sources: readonly SourceHealth[]
  readonly seen: readonly Seen[]
  readonly settings: SourceSettings
}

// ---- Claude Agent's recorded rate limit ----------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const finite = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)

const CLAUDE_TYPES: Record<string, { claim: string; kind: WindowKind; seconds: number }> = {
  five_hour: { claim: "5h", kind: "five-hour", seconds: 18_000 },
  seven_day: { claim: "7d", kind: "weekly", seconds: 604_800 },
  seven_day_opus: { claim: "7d_opus", kind: "weekly", seconds: 604_800 },
  seven_day_sonnet: { claim: "7d_sonnet", kind: "weekly", seconds: 604_800 },
}
const CLAUDE_STATUS = new Set(["allowed", "allowed_warning", "rejected"])

function claudeWindow(info: Record<string, unknown>, type: string | undefined, now: number): AllowanceWindow | undefined {
  // Overage is pay-as-you-go spending beyond the plan, not an allowance window.
  const spec = type ? CLAUDE_TYPES[type] : undefined
  if (!spec) return undefined
  const status = typeof info.status === "string" && CLAUDE_STATUS.has(info.status) ? info.status : undefined
  const raw = finite(info.utilization)
  // Claude Code reports utilisation as a fraction of 1; a value above 1 can only be a percentage.
  const used = raw === undefined ? undefined : percent(raw <= 1 ? raw * 100 : raw)
  if (status === undefined && used === undefined) return undefined
  return {
    id: `anthropic-unified:${spec.claim}`,
    kind: spec.kind,
    scope: spec.claim,
    windowSeconds: spec.seconds,
    usedPercent: used,
    resetsAt: epochMs(finite(info.resetsAt)),
    limited: status === "rejected" ? true : undefined,
    status,
    observedAt: now,
    source: "session-event",
    basis: "observed",
    fields: ["rateLimitType", "status", ...(used !== undefined ? ["utilization"] : []), ...(info.resetsAt !== undefined ? ["resetsAt"] : [])].map(f => `native.rateLimit.${f}`),
  }
}

/**
 * The rate-limit event Claude Code last sent, as OpenCode's Claude Agent provider records it on a step
 * (`native.rateLimit`, or keyed by the provider). One window per reported window type; per-window `unifiedWindows`
 * (newer CLIs) are read when present. Returns the provider id the figures belong to.
 */
export function fromClaudeNative(native: unknown, now: number): { providerID: string; windows: AllowanceWindow[] }[] {
  if (!isObj(native)) return []
  const found: { providerID: string; info: Record<string, unknown> }[] = []
  const rate = (value: unknown) => (isObj(value) ? (isObj(value.rateLimit) ? value.rateLimit : isObj(value.rate_limit_info) ? value.rate_limit_info : undefined) : undefined)
  const direct = rate(native)
  if (direct) found.push({ providerID: "claude-agent", info: direct })
  for (const [key, value] of Object.entries(native)) {
    if (key === "rateLimit" || key === "rate_limit_info" || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(key)) continue
    const info = rate(value)
    if (info) found.push({ providerID: key, info })
  }
  return found
    .map(({ providerID, info }) => {
      const windows = new Map<string, AllowanceWindow>()
      const put = (w: AllowanceWindow | undefined) => w && windows.set(w.id, w)
      put(claudeWindow(info, typeof info.rateLimitType === "string" ? info.rateLimitType : undefined, now))
      const unified = info.unifiedWindows
      if (Array.isArray(unified)) for (const u of unified) if (isObj(u)) put(claudeWindow(u, typeof u.rateLimitType === "string" ? u.rateLimitType : typeof u.type === "string" ? u.type : undefined, now))
      if (isObj(unified)) for (const [type, u] of Object.entries(unified)) if (isObj(u)) put(claudeWindow(u, type, now))
      return { providerID, windows: [...windows.values()] }
    })
    .filter(r => r.windows.length > 0)
}

/**
 * A throttle from a retry OpenCode scheduled, when the error is a rate limit or quota refusal. The error's text is
 * read to classify it and never kept.
 */
export function throttleFromRetry(error: unknown, delayMs: number | undefined, now: number, model?: string): Throttle | undefined {
  if (!isObj(error)) return undefined
  const status = finite(error.status) ?? (isObj(error.data) ? finite(error.data.statusCode ?? error.data.status) : undefined)
  const data = isObj(error.data) ? error.data : undefined
  const nested = isObj(data?.error) ? data.error : isObj(error.error) ? error.error : undefined
  const words = [error.type, error.name, error.message, error.code, data?.message, data?.code, data?.responseBody, nested?.code, nested?.message].filter((v): v is string => typeof v === "string").join(" ")
  // OpenAI's Sign in with ChatGPT says the plan's limit is reached with this code, over HTTP 429 or in a stream's
  // `response.failed`; it gives no reset time and asks clients not to infer one.
  const planLimit = /subscription_sharing_usage_limit_exceeded/.test(words)
  const limited = planLimit || status === 429 || /rate.?limit|quota|too many requests|resource.?exhausted|usage.?limit|overloaded/i.test(words)
  if (!limited) return undefined
  const retry = planLimit ? undefined : (finite(error.retryAfterMs) ?? delayMs)
  return { at: now, status: status === 429 ? 429 : undefined, retryAfterMs: retry !== undefined && retry >= 0 ? Math.round(retry) : undefined, model, ...(planLimit ? { planLimit: true } : {}) }
}

// ---- The window's validation of the service's state ----------------------------------------------------------------

const BASES = new Set<Basis>(["observed", "reported", "calculated", "configured", "estimated"])
const text = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, max) : undefined)

export function parseWindow(value: unknown): AllowanceWindow | undefined {
  if (!isObj(value)) return undefined
  if (typeof value.id !== "string" || typeof value.kind !== "string" || typeof value.observedAt !== "number" || !Number.isFinite(value.observedAt) || typeof value.source !== "string") return undefined
  const optNum = (key: string) => (typeof value[key] === "number" && Number.isFinite(value[key]) ? (value[key] as number) : undefined)
  return {
    id: value.id.slice(0, 120),
    kind: value.kind as WindowKind,
    scope: text(value.scope, 60),
    windowSeconds: optNum("windowSeconds"),
    usedPercent: percent(optNum("usedPercent")),
    remaining: optNum("remaining"),
    limit: optNum("limit"),
    unit: typeof value.unit === "string" ? (value.unit as AllowanceWindow["unit"]) : undefined,
    resetsAt: optNum("resetsAt"),
    limited: value.limited === true ? true : undefined,
    status: text(value.status, 180),
    observedAt: value.observedAt,
    providerObservedAt: optNum("providerObservedAt"),
    retrievedAt: optNum("retrievedAt"),
    source: value.source as SourceKind,
    fields: Array.isArray(value.fields) ? value.fields.filter((f): f is string => typeof f === "string").slice(0, 12) : [],
    model: text(value.model, 120),
    basis: BASES.has(value.basis as Basis) ? (value.basis as Basis) : undefined,
    resetBasis: value.resetBasis === "calculated" ? "calculated" : undefined,
  }
}

export function parseBalance(value: unknown): Balance | undefined {
  if (!isObj(value) || typeof value.id !== "string" || typeof value.amount !== "number" || !Number.isFinite(value.amount) || typeof value.currency !== "string" || typeof value.observedAt !== "number" || !Number.isFinite(value.observedAt) || typeof value.source !== "string") return undefined
  return {
    id: value.id.slice(0, 120),
    amount: value.amount,
    currency: value.currency.slice(0, 12),
    exhausted: value.exhausted === true ? true : undefined,
    observedAt: value.observedAt,
    providerObservedAt: finite(value.providerObservedAt),
    retrievedAt: finite(value.retrievedAt),
    source: value.source as SourceKind,
    basis: BASES.has(value.basis as Basis) ? (value.basis as Basis) : "reported",
    fields: Array.isArray(value.fields) ? value.fields.filter((f): f is string => typeof f === "string").slice(0, 12) : [],
  }
}

export function parseThrottle(value: unknown): Throttle | undefined {
  if (!isObj(value) || typeof value.at !== "number") return undefined
  return {
    at: value.at,
    status: typeof value.status === "number" ? value.status : undefined,
    retryAfterMs: typeof value.retryAfterMs === "number" && Number.isFinite(value.retryAfterMs) ? value.retryAfterMs : undefined,
    message: text(value.message, 180),
    model: text(value.model, 120),
    planLimit: value.planLimit === true ? true : undefined,
  }
}

export function parseSeen(value: unknown): Seen[] {
  const out: Seen[] = []
  for (const s of Array.isArray(value) ? value : []) {
    if (!isObj(s) || typeof s.providerID !== "string") continue
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
    out.push({ providerID: s.providerID, responses: n(s.responses), frames: n(s.frames), matched: n(s.matched), lastAt: n(s.lastAt), hints: Array.isArray(s.hints) ? s.hints.filter((h): h is string => typeof h === "string").slice(0, 20) : [] })
  }
  return out
}

const TIERS = new Set<SourceTier>(["passive", "opencode", "endpoint", "tool", "contributed"])
const STATES = new Set<SourceState>(["ok", "idle", "none", "error", "off"])

function parseAccount(value: unknown): AccountRef {
  if (!isObj(value) || typeof value.key !== "string") return { key: UNATTRIBUTED }
  return { key: value.key.slice(0, 256), integrationID: text(value.integrationID, 80), label: text(value.label, 80), unverified: value.unverified === true ? true : undefined }
}

/** The service's state as the window receives it, keeping only well-formed parts; undefined unless version 2. */
export function parseState(value: unknown): TelemetryState | undefined {
  if (!isObj(value) || value.version !== 2 || !Array.isArray(value.providers)) return undefined
  const providers: ProviderTelemetry[] = []
  for (const p of value.providers) {
    if (!isObj(p) || typeof p.providerID !== "string") continue
    providers.push({
      providerID: p.providerID,
      account: parseAccount(p.account),
      current: p.current !== false,
      windows: (Array.isArray(p.windows) ? p.windows : []).map(parseWindow).filter((w): w is AllowanceWindow => w !== undefined),
      balances: (Array.isArray(p.balances) ? p.balances : []).map(parseBalance).filter((b): b is Balance => b !== undefined),
      throttle: parseThrottle(p.throttle),
      updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
      contributor: text(p.contributor, 64),
    })
  }
  const sources: SourceHealth[] = []
  for (const s of Array.isArray(value.sources) ? value.sources : []) {
    if (!isObj(s) || typeof s.id !== "string" || !TIERS.has(s.tier as SourceTier) || !STATES.has(s.state as SourceState)) continue
    const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
    const bridge = s.id === "cli:claude-code" && isObj(s.bridge) ? s.bridge : undefined
    sources.push({
      id: s.id.slice(0, 80),
      tier: s.tier as SourceTier,
      providerID: text(s.providerID, 80),
      label: text(s.label, 40),
      state: s.state as SourceState,
      reason: (typeof s.reason === "string" ? s.reason : "failed") as SourceReason,
      detail: text(s.detail, 140),
      at: n(s.at),
      okAt: n(s.okAt),
      nextAt: n(s.nextAt),
      ...(bridge ? { bridge: { invokedAt: n(bridge.invokedAt), deliveredAt: n(bridge.deliveredAt), observedAt: n(bridge.observedAt) } } : {}),
    })
  }
  const settings = isObj(value.settings) ? value.settings : {}
  const archive = value.legacyHistory
  return {
    version: 2,
    nativeGeneration: text(value.nativeGeneration, 160),
    legacyHistory: isObj(archive) && (archive.source === "telemetry.v2" || archive.source === "allowances.v1") && typeof archive.entries === "number" && typeof archive.series === "number"
      ? { source: archive.source, entries: archive.entries, series: archive.series } : undefined,
    revision: typeof value.revision === "number" ? value.revision : 0,
    capture: value.capture !== false,
    providers,
    sources,
    seen: parseSeen(value.seen),
    settings: {
      endpoints: settings.endpoints !== false,
      cli: settings.cli !== false,
      cliOff: Array.isArray(settings.cliOff) ? settings.cliOff.filter((v): v is string => typeof v === "string").slice(0, 8) : [],
      bridge: typeof settings.bridge === "string" ? settings.bridge.slice(0, 600) : undefined,
    },
  }
}
