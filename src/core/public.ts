/**
 * The telemetry contract with other plugins (contract 1), pure and host-free:
 * - `toPublic`: the read-only snapshot a consumer receives from the `telemetry` method. It carries normalised figures
 *   only: no credential, no connection id (accounts are opaque hashes), no provider's free text, no scrubbed error
 *   detail, no field names and no settings.
 * - `validateContribution`, `validateWithdrawal`: what a contributor may publish. Its figures are namespaced under
 *   its own id, so they can never replace a figure Status Bar observed, are always labelled as contributed with the
 *   basis the contributor declares, and must carry a figure: nothing is invented, and a window without a share, a
 *   remaining amount or an exhausted flag is dropped rather than shown as 0 % or 100 %.
 * Neither side depends on the other at runtime; the types are exported as `@pixelqubed/opencode-status-bar/telemetry`.
 */
import { epochMs, percent, usedFrom, type AllowanceWindow, type Balance, type Basis, type SourceKind, type Throttle, type WindowKind } from "./allowance"
import { basisOf } from "./provenance"
import type { AccountRef, SourceReason, SourceState, SourceTier, TelemetryState } from "./telemetry"

export const TELEMETRY_CONTRACT = 1

// ---- Read-only snapshot ---------------------------------------------------------------------------------------------

export interface PublicWindow {
  readonly id: string
  readonly kind: WindowKind
  readonly scope?: string
  readonly windowSeconds?: number
  /** Share used, 0–100; absent when the source reports no share (never 0 or 100 in its place). */
  readonly usedPercent?: number
  readonly limit?: number
  readonly remaining?: number
  readonly unit?: AllowanceWindow["unit"]
  readonly limited?: boolean
  /** Epoch milliseconds. */
  readonly resetsAt?: number
  /** `calculated` when the reset was worked out from a provider's documented schedule. */
  readonly resetBasis?: "calculated"
  /** One of the provider's documented status words (`allowed`, `allowed_warning`, `rejected`), never free text. */
  readonly status?: string
  readonly model?: string
  readonly observedAt: number
  readonly providerObservedAt?: number
  readonly retrievedAt?: number
  readonly source: SourceKind
  readonly basis: Basis
}

export interface PublicBalance {
  readonly id: string
  readonly amount: number
  /** ISO 4217 code, or `credits`. */
  readonly currency: string
  readonly exhausted?: boolean
  readonly observedAt: number
  readonly providerObservedAt?: number
  readonly retrievedAt?: number
  readonly source: SourceKind
  readonly basis: Basis
}

export interface PublicProvider {
  readonly providerID: string
  readonly account: {
    /** Compatibility identifier. For retained records, prefer scopeID within the selected server. */
    readonly id: string
    /** Strong opaque identifier for an attributed account in this server location. Absent for unverified sources. */
    readonly scopeID?: string
    readonly label?: string
    /** Current for this source. A CLI's selection is independent of OpenCode's. */
    readonly current: boolean
    /** The source did not identify a principal to which other readings can safely be joined. */
    readonly unverified?: boolean
  }
  readonly windows: readonly PublicWindow[]
  readonly balances: readonly PublicBalance[]
  readonly throttle?: { readonly at: number; readonly retryAfterMs?: number }
  /** Latest evidence accepted for this scope, in epoch milliseconds. */
  readonly updatedAt: number
  /** Set when another plugin published these figures. */
  readonly contributor?: string
}

export interface PublicSource {
  readonly id: string
  readonly tier: SourceTier
  readonly providerID?: string
  readonly label?: string
  readonly state: SourceState
  readonly reason: SourceReason
  readonly at?: number
  /** For a contributed source, when Status Bar last accepted a publication. */
  readonly okAt?: number
  readonly nextAt?: number
}

export interface PublicTelemetry {
  readonly contract: typeof TELEMETRY_CONTRACT
  readonly revision: number
  readonly providers: readonly PublicProvider[]
  readonly sources: readonly PublicSource[]
}

const STATUS_WORDS = new Set(["allowed", "allowed_warning", "rejected"])

/** FNV-1a, 32 bits, as eight hex digits: enough to tell a handful of accounts apart, and not reversible to an id. */
export function opaque(text: string): string {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, "0")
}

const accountLabel = (account: AccountRef) => (account.key.startsWith("contrib:") || account.key.startsWith("workspace:") || account.key.startsWith("credential:") || account.key.startsWith("env:") ? account.label : undefined)

export function toPublic(state: TelemetryState, scopedID?: (provider: string, account: string) => string): PublicTelemetry {
  return {
    contract: TELEMETRY_CONTRACT,
    revision: state.revision,
    providers: state.providers.map(p => ({
      providerID: p.providerID,
      account: {
        id: opaque(`${p.providerID}\u0001${p.account.key}`),
        scopeID: p.account.unverified ? undefined : scopedID?.(p.providerID, p.account.key),
        label: accountLabel(p.account), current: p.current, unverified: p.account.unverified,
      },
      windows: p.windows.map(w => ({
        id: w.id,
        kind: w.kind,
        scope: w.scope,
        windowSeconds: w.windowSeconds,
        usedPercent: w.usedPercent,
        limit: w.limit,
        remaining: w.remaining,
        unit: w.unit,
        limited: w.limited,
        resetsAt: w.resetsAt,
        resetBasis: w.resetBasis,
        status: w.status !== undefined && STATUS_WORDS.has(w.status) ? w.status : undefined,
        model: w.model,
        observedAt: w.observedAt,
        providerObservedAt: w.providerObservedAt,
        retrievedAt: w.retrievedAt,
        source: w.source,
        basis: basisOf(w) as Basis,
      })),
      balances: p.balances.map(b => ({ id: b.id, amount: b.amount, currency: b.currency, exhausted: b.exhausted, observedAt: b.observedAt, providerObservedAt: b.providerObservedAt, retrievedAt: b.retrievedAt, source: b.source, basis: b.basis })),
      throttle: p.throttle ? { at: p.throttle.at, retryAfterMs: p.throttle.retryAfterMs } : undefined,
      updatedAt: p.updatedAt,
      contributor: p.contributor,
    })),
    sources: state.sources.map(s => ({ id: s.id, tier: s.tier, providerID: s.providerID, label: s.label, state: s.state, reason: s.reason, at: s.at, okAt: s.okAt, nextAt: s.nextAt })),
  }
}

// ---- Contributions --------------------------------------------------------------------------------------------------

export interface ContributedWindow {
  /** Unique within the contribution; stored as `<contributor>:<id>`. */
  readonly id: string
  readonly kind: WindowKind
  readonly basis: Basis
  readonly usedPercent?: number
  readonly limit?: number
  readonly remaining?: number
  readonly unit?: AllowanceWindow["unit"]
  readonly limited?: boolean
  /** Epoch milliseconds (seconds are accepted). */
  readonly resetsAt?: number
  readonly windowSeconds?: number
  readonly model?: string
}

export interface ContributedBalance {
  readonly id: string
  readonly amount: number
  readonly currency: string
  readonly basis: Basis
  readonly exhausted?: boolean
}

/** What a contributor sends to `publish`. */
export interface Contribution {
  readonly contract: typeof TELEMETRY_CONTRACT
  /** The contributing plugin, lower case: `acme-zai-usage`. */
  readonly contributor: string
  /** Shown to the user: "Acme Z.ai usage". */
  readonly label?: string
  /** OpenCode's provider id the figures belong to. */
  readonly providerID: string
  /** An opaque account key attested by the contributor. Omit or set `unverified` for source-local figures. */
  readonly account?: { readonly key: string; readonly label?: string; readonly unverified?: boolean }
  readonly windows?: readonly ContributedWindow[]
  readonly balances?: readonly ContributedBalance[]
  readonly throttle?: { readonly retryAfterMs?: number }
  /** Time of the source observation in epoch milliseconds. Without it, only changed figures acquire a new time. */
  readonly observedAt?: number
  /** How long the figures stay without a new publish; default an hour, at most a day. */
  readonly ttlMs?: number
}

export interface Withdrawal {
  readonly contract: typeof TELEMETRY_CONTRACT
  readonly contributor: string
  /** One provider; all of the contributor's figures when absent. */
  readonly providerID?: string
}

export type RejectReason = "contract" | "contributor" | "provider" | "account" | "observed-at" | "empty" | "too-many" | "too-frequent"

export interface Accepted {
  readonly contributor: string
  readonly label: string
  readonly providerID: string
  readonly account: AccountRef
  readonly windows: AllowanceWindow[]
  readonly balances: Balance[]
  readonly throttle?: { readonly at: number; readonly retryAfterMs?: number }
  readonly observedAt: number
  /** Sender's explicit timestamp, before bounded clock-skew handling. Used to reject replays. */
  readonly reportedAt?: number
  readonly expiresAt: number
}

export const CONTRIBUTION_LIMITS = {
  windows: 16,
  balances: 8,
  label: 40,
  model: 80,
  /** Providers one contributor may publish for, and contributors at once. */
  providers: 8,
  contributors: 16,
  /** Live provider/account pairs per contributor. */
  scopes: 16,
  /** Shortest gap between two publishes for the same provider and account. */
  gapMs: 2_000,
  ttlMs: 60 * 60_000,
  minTtlMs: 60_000,
  maxTtlMs: 24 * 60 * 60_000,
  /** How far in the past or future an observation time may lie. */
  pastMs: 24 * 60 * 60_000,
  futureMs: 60_000,
} as const

const CONTRIBUTOR_ID = /^[a-z0-9][a-z0-9._-]{0,39}$/
const PROVIDER_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/
const PART_ID = /^[a-z0-9][a-z0-9._:-]{0,47}$/
const ACCOUNT_KEY = /^[A-Za-z0-9][A-Za-z0-9._:@-]{0,63}$/
const KINDS = new Set<WindowKind>(["five-hour", "daily", "weekly", "monthly", "rolling", "minute", "cooldown", "budget", "other"])
const BASES = new Set<Basis>(["observed", "reported", "calculated", "configured", "estimated"])
const UNITS = new Set(["requests", "tokens", "input-tokens", "output-tokens", "usd"])
const CURRENCY = /^[A-Za-z]{3}$/

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : undefined)
/** Printable text only, trimmed and clamped; control characters become spaces. */
export const cleanText = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined
  // eslint-disable-next-line no-control-regex
  const text = v.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ").trim()
  return text === "" ? undefined : text.slice(0, max).trimEnd()
}

function contributedWindow(raw: unknown, contributor: string, observedAt: number, retrievedAt: number): AllowanceWindow | undefined {
  if (!isObj(raw) || typeof raw.id !== "string" || !PART_ID.test(raw.id)) return undefined
  const kind = KINDS.has(raw.kind as WindowKind) ? (raw.kind as WindowKind) : undefined
  const basis = BASES.has(raw.basis as Basis) ? (raw.basis as Basis) : undefined
  if (!kind || !basis) return undefined
  const limit = num(raw.limit)
  const remaining = num(raw.remaining)
  const given = num(raw.usedPercent)
  const usedPercent = given !== undefined ? percent(given) : limit !== undefined && remaining !== undefined && limit > 0 ? usedFrom(limit, Math.max(0, remaining)) : undefined
  const limited = raw.limited === true ? true : undefined
  // A window must say something: a share, an amount left, or that it is exhausted. Nothing is filled in.
  if (usedPercent === undefined && limited === undefined && !(limit !== undefined && remaining !== undefined)) return undefined
  const seconds = num(raw.windowSeconds)
  return {
    id: `${contributor}:${raw.id}`,
    kind,
    scope: raw.id,
    windowSeconds: seconds !== undefined && seconds > 0 ? Math.round(seconds) : undefined,
    usedPercent,
    limit: limit !== undefined && limit >= 0 ? limit : undefined,
    remaining: remaining !== undefined ? Math.max(0, remaining) : undefined,
    unit: UNITS.has(raw.unit as string) ? (raw.unit as AllowanceWindow["unit"]) : undefined,
    limited,
    resetsAt: epochMs(num(raw.resetsAt)),
    model: cleanText(raw.model, CONTRIBUTION_LIMITS.model),
    observedAt,
    retrievedAt,
    source: "contributed",
    basis,
    fields: [],
  }
}

function contributedBalance(raw: unknown, contributor: string, observedAt: number, retrievedAt: number): Balance | undefined {
  if (!isObj(raw) || typeof raw.id !== "string" || !PART_ID.test(raw.id)) return undefined
  const amount = num(raw.amount)
  const basis = BASES.has(raw.basis as Basis) ? (raw.basis as Basis) : undefined
  if (amount === undefined || !basis) return undefined
  const currency = typeof raw.currency === "string" && CURRENCY.test(raw.currency) ? raw.currency.toUpperCase() : raw.currency === "credits" ? "credits" : undefined
  if (!currency) return undefined
  return { id: `${contributor}:${raw.id}`, amount, currency, exhausted: raw.exhausted === true ? true : undefined, observedAt, retrievedAt, source: "contributed", basis, fields: [] }
}

export function validateContribution(value: unknown, now: number): { ok: true; value: Accepted } | { ok: false; reason: RejectReason } {
  if (!isObj(value) || value.contract !== TELEMETRY_CONTRACT) return { ok: false, reason: "contract" }
  if (typeof value.contributor !== "string" || !CONTRIBUTOR_ID.test(value.contributor)) return { ok: false, reason: "contributor" }
  if (typeof value.providerID !== "string" || !PROVIDER_ID.test(value.providerID)) return { ok: false, reason: "provider" }
  const contributor = value.contributor
  // No recognised public key starts with `!`, so source-local slots cannot collide with an attested account.
  let accountKey = "!"
  let unverified = true
  let accountLabel: string | undefined
  if (value.account !== undefined) {
    if (!isObj(value.account) || typeof value.account.key !== "string" || !ACCOUNT_KEY.test(value.account.key)) return { ok: false, reason: "account" }
    unverified = value.account.unverified === true
    accountKey = unverified ? `!${value.account.key}` : value.account.key
    accountLabel = cleanText(value.account.label, 80)
  }
  const observedAt = value.observedAt === undefined ? now : num(value.observedAt)
  if (observedAt === undefined || observedAt > now + CONTRIBUTION_LIMITS.futureMs || observedAt < now - CONTRIBUTION_LIMITS.pastMs) return { ok: false, reason: "observed-at" }
  const at = Math.min(observedAt, now)
  const rawWindows = Array.isArray(value.windows) ? value.windows : []
  const rawBalances = Array.isArray(value.balances) ? value.balances : []
  if (rawWindows.length > CONTRIBUTION_LIMITS.windows || rawBalances.length > CONTRIBUTION_LIMITS.balances) return { ok: false, reason: "too-many" }
  const seen = new Set<string>()
  const unique = <T extends { id: string }>(item: T | undefined): item is T => item !== undefined && !seen.has(item.id) && (seen.add(item.id), true)
  const windows = rawWindows.map(w => contributedWindow(w, contributor, at, now)).filter(unique)
  const balances = rawBalances.map(b => contributedBalance(b, contributor, at, now)).filter(unique)
  const retry = isObj(value.throttle) ? num(value.throttle.retryAfterMs) : undefined
  const throttle = isObj(value.throttle) ? { at, retryAfterMs: retry !== undefined && retry >= 0 ? Math.min(retry, CONTRIBUTION_LIMITS.maxTtlMs) : undefined } : undefined
  if (windows.length === 0 && balances.length === 0 && !throttle) return { ok: false, reason: "empty" }
  const ttl = num(value.ttlMs)
  const ttlMs = ttl === undefined ? CONTRIBUTION_LIMITS.ttlMs : Math.min(CONTRIBUTION_LIMITS.maxTtlMs, Math.max(CONTRIBUTION_LIMITS.minTtlMs, ttl))
  return {
    ok: true,
    value: {
      contributor,
      label: cleanText(value.label, CONTRIBUTION_LIMITS.label) ?? contributor,
      providerID: value.providerID,
      account: { key: `contrib:${contributor}:${accountKey}`, label: accountLabel, ...(unverified ? { unverified: true } : {}) },
      windows,
      balances,
      throttle,
      observedAt: at,
      reportedAt: value.observedAt === undefined ? undefined : observedAt,
      expiresAt: now + ttlMs,
    },
  }
}

interface ContributionReading {
  readonly windows: readonly AllowanceWindow[]
  readonly balances: readonly Balance[]
  readonly throttle?: Throttle
}

const evidenceFields = new Set(["observedAt", "providerObservedAt", "retrievedAt"])
const figureValue = (figure: AllowanceWindow | Balance) => JSON.stringify(figure, (key, field) => evidenceFields.has(key) ? undefined : field)

/** An undated publication keeps the time of each equivalent normalised figure, even when a sibling changes. */
export function contributionReading(next: Accepted, previous: ContributionReading | undefined): ContributionReading | undefined {
  const { windows, balances, throttle } = next
  if (!previous || next.reportedAt !== undefined) return { windows, balances, throttle }

  function equivalent<T extends AllowanceWindow | Balance>(incoming: T, existing: readonly T[]): T {
    const prior = existing.find(figure => figure.id === incoming.id)
    return prior && figureValue(prior) === figureValue(incoming) ? prior : incoming
  }
  const nextWindows = windows.map(window => equivalent(window, previous.windows))
  const nextBalances = balances.map(balance => equivalent(balance, previous.balances))
  const nextThrottle = throttle && previous.throttle && throttle.retryAfterMs === previous.throttle.retryAfterMs ? previous.throttle : throttle
  const sameWindows = nextWindows.length === previous.windows.length && nextWindows.every(window => previous.windows.includes(window))
  const sameBalances = nextBalances.length === previous.balances.length && nextBalances.every(balance => previous.balances.includes(balance))
  return sameWindows && sameBalances && nextThrottle === previous.throttle ? undefined : { windows: nextWindows, balances: nextBalances, throttle: nextThrottle }
}

export function validateWithdrawal(value: unknown): { ok: true; value: { contributor: string; providerID?: string } } | { ok: false; reason: RejectReason } {
  if (!isObj(value) || value.contract !== TELEMETRY_CONTRACT) return { ok: false, reason: "contract" }
  if (typeof value.contributor !== "string" || !CONTRIBUTOR_ID.test(value.contributor)) return { ok: false, reason: "contributor" }
  if (value.providerID !== undefined && (typeof value.providerID !== "string" || !PROVIDER_ID.test(value.providerID))) return { ok: false, reason: "provider" }
  return { ok: true, value: { contributor: value.contributor, providerID: value.providerID as string | undefined } }
}
