/**
 * Adapters from telemetry OpenCode or another plugin already exposes into allowance windows, and validation of the
 * server part's snapshot as the window receives it. All pure.
 */
import { epochMs, percent, usedFrom, type AllowanceWindow, type ProviderAllowance, type Seen, type Snapshot, type WindowKind } from "./allowance"
import { opaque } from "./public"
import { DEFAULT_ACCOUNT, parseSeen, parseThrottle, parseWindow, type TelemetryState } from "./telemetry"

/** The provider id under which OpenCode's own Go allowance and Console budgets are listed. */
export const OPENCODE_PROVIDER = "opencode"
/** The Antigravity ACP plugin's provider id. */
export const ANTIGRAVITY_PROVIDER = "antigravity-acp"

interface Meter {
  readonly percent: number
  readonly limited?: boolean
  readonly resetsAt: number
}

/** The shape of OpenCode's `UsageLimitsInfo` this adapter reads (2.4.5). */
export interface UsageLimits {
  /** The Console workspace the figures belong to: the account of this source. */
  readonly workspace?: { readonly id: string; readonly name?: string }
  readonly go?: { readonly rolling?: Meter; readonly weekly?: Meter; readonly monthly?: Meter }
  readonly budgets?: readonly UsageBudget[]
}

export interface UsageBudget {
  readonly id: string
  readonly limit: number
  readonly spent: number
  readonly resetsAt: number
  readonly per?: "set" | "model"
  readonly scope?: "each" | "combined"
  readonly coverage?: "all" | "models"
  readonly shared?: boolean
  readonly picked?: boolean
  readonly inputPriceAtLeast?: number
  readonly vendors?: readonly string[]
  readonly models?: readonly { readonly providerID: string; readonly modelID: string; readonly name: string }[]
}

const goWindows = ["rolling", "weekly", "monthly"] as const
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const label = (value: string) => value.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 80)

/** Keep only data used by native usage. A missing meter is valid; a malformed supplied meter invalidates the snapshot. */
export function readUsageLimits(value: unknown): UsageLimits | null | undefined {
  if (value === null) return null
  if (!object(value) || !object(value.workspace) || typeof value.workspace.id !== "string" || !/^[\w-]{1,80}$/.test(value.workspace.id)) return undefined
  const name = typeof value.workspace.name === "string" ? label(value.workspace.name) || undefined : undefined
  const budgets: UsageBudget[] = []
  if (value.budgets !== undefined) {
    if (!Array.isArray(value.budgets) || value.budgets.length > 128) return undefined
    for (const raw of value.budgets) {
      const budget = readUsageBudget(raw)
      if (!budget) return undefined
      budgets.push(budget)
    }
  }
  const go: Partial<Record<(typeof goWindows)[number], Meter>> = {}
  if (value.go !== undefined) {
    if (!object(value.go)) return undefined
    for (const kind of goWindows) {
      const meter = value.go[kind]
      if (meter === undefined) continue
      if (!object(meter) || !finite(meter.percent) || meter.percent < 0 || meter.percent > 100
        || (meter.limited !== undefined && typeof meter.limited !== "boolean") || !finite(meter.resetsAt)) return undefined
      go[kind] = { percent: meter.percent, limited: meter.limited, resetsAt: meter.resetsAt }
    }
  }
  return { workspace: { id: value.workspace.id, name }, budgets, go: value.go === undefined ? undefined : go }
}

function readUsageBudget(value: unknown): UsageBudget | undefined {
  if (!object(value)) return undefined
  const { id, limit, spent, resetsAt, per, scope, coverage, shared, picked, inputPriceAtLeast } = value
  if (typeof id !== "string" || !/^[\w.-]{1,120}$/.test(id) || !finite(limit) || limit < 0 || !finite(spent) || spent < 0 || !finite(resetsAt)) return undefined
  if (per !== undefined && per !== "set" && per !== "model") return undefined
  if (scope !== undefined && scope !== "each" && scope !== "combined") return undefined
  if (coverage !== undefined && coverage !== "all" && coverage !== "models") return undefined
  if (shared !== undefined && typeof shared !== "boolean" || picked !== undefined && typeof picked !== "boolean") return undefined
  if (inputPriceAtLeast !== undefined && (!finite(inputPriceAtLeast) || inputPriceAtLeast < 0)) return undefined

  const vendors: string[] = []
  if (value.vendors !== undefined) {
    if (!Array.isArray(value.vendors) || value.vendors.length > 128) return undefined
    for (const vendor of value.vendors) {
      if (typeof vendor !== "string" || vendor.length > 160) return undefined
      vendors.push(vendor)
    }
  }
  const models: NonNullable<UsageBudget["models"]>[number][] = []
  if (value.models !== undefined) {
    if (!Array.isArray(value.models) || value.models.length > 512) return undefined
    for (const model of value.models) {
      if (!object(model) || typeof model.providerID !== "string" || !model.providerID || model.providerID.length > 160
        || typeof model.modelID !== "string" || !model.modelID || model.modelID.length > 200 || typeof model.name !== "string") return undefined
      models.push({ providerID: model.providerID, modelID: model.modelID, name: label(model.name) })
    }
  }
  return { id, limit, spent, resetsAt, per, scope, coverage, shared, picked, inputPriceAtLeast,
    vendors: value.vendors === undefined ? undefined : vendors, models: value.models === undefined ? undefined : models }
}

export function budgetLabel(budget: UsageBudget): string {
  const model = budget.models?.length === 1 ? budget.models[0]?.name : undefined
  const title = model || (budget.scope === "combined" || budget.shared ? "Shared" : budget.scope === "each" ? "Per member" : undefined)
  const identifier = budget.id.length <= 14 ? budget.id : `${budget.id.slice(-8)}-${opaque(budget.id).slice(0, 5)}`
  return title ? `${title.slice(0, 37)} (${identifier})` : identifier
}

function budgetID(budget: UsageBudget, digest: (input: string) => string): string {
  const models = budget.models?.map(model => JSON.stringify([model.providerID, model.modelID])).sort()
  const vendors = budget.vendors?.toSorted()
  const policy = [budget.per, budget.scope, budget.coverage, budget.shared, budget.picked, budget.inputPriceAtLeast, vendors, models]
  if (budget.id.length <= 100 && policy.every(value => value === undefined)) return `opencode-budget:${budget.id}`
  return `opencode-budget:${budget.id.slice(0, 75)}:${digest(JSON.stringify([budget.id, ...policy]))}`
}

/** OpenCode Go meters and Console budgets, exactly as the server reported them. */
export function fromUsageLimits(info: UsageLimits | null | undefined, observedAt: number, digest = opaque): AllowanceWindow[] {
  if (!info) return []
  const windows: AllowanceWindow[] = []
  const kinds: Record<string, WindowKind> = { rolling: "rolling", weekly: "weekly", monthly: "monthly" }
  for (const name of goWindows) {
    const meter = info.go?.[name]
    if (!meter || typeof meter.percent !== "number") continue
    windows.push({
      id: `opencode-go:${name}`,
      kind: kinds[name]!,
      scope: `go-${name}`,
      usedPercent: percent(meter.percent),
      limited: meter.limited === true ? true : undefined,
      resetsAt: epochMs(meter.resetsAt),
      observedAt,
      source: "opencode-usage",
      basis: "reported",
      fields: [`go.${name}.percent`, `go.${name}.limited`, `go.${name}.resetsAt`],
    })
  }
  for (const budget of info.budgets ?? []) {
    if (typeof budget.limit !== "number" || typeof budget.spent !== "number") continue
    windows.push({
      id: budgetID(budget, digest),
      kind: "budget",
      scope: `budget_${budgetLabel(budget)}`,
      limit: budget.limit,
      remaining: Math.max(0, budget.limit - budget.spent),
      usedPercent: usedFrom(budget.limit, Math.max(0, budget.limit - budget.spent)),
      unit: "usd",
      limited: budget.spent >= budget.limit && budget.limit > 0 ? true : undefined,
      resetsAt: epochMs(budget.resetsAt),
      observedAt,
      source: "opencode-usage",
      basis: "configured",
      fields: [`budgets[${budget.id}].limit`, `budgets[${budget.id}].spent`, `budgets[${budget.id}].resetsAt`],
    })
  }
  return windows
}

/** The Antigravity ACP plugin's per-session state, as far as this bar reads it. */
export interface AcpState {
  readonly cooldownUntil?: number | null
  readonly lastError?: string | null
}

/**
 * An exhausted window while the Antigravity plugin holds a quota cooldown. The plugin reports no percentages, so
 * outside a cooldown there is nothing to show and the allowance stays unknown.
 */
export function fromAcpState(state: AcpState | undefined, now: number): AllowanceWindow[] {
  const until = state?.cooldownUntil
  if (typeof until !== "number" || until <= now) return []
  return [
    {
      id: "antigravity:cooldown",
      kind: "cooldown",
      scope: "cooldown",
      limited: true,
      resetsAt: until,
      status: typeof state?.lastError === "string" ? state.lastError.slice(0, 180) : undefined,
      observedAt: now,
      source: "acp-cooldown",
      basis: "observed",
      fields: ["cooldownUntil", "lastError"],
    },
  ]
}

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)

/** A 0.1.x server part's snapshot (version 1), keeping only well-formed providers and windows. */
export function parseSnapshot(value: unknown): Snapshot | undefined {
  if (!isObj(value) || value.version !== 1 || !Array.isArray(value.providers)) return undefined
  const providers: ProviderAllowance[] = []
  for (const p of value.providers) {
    if (!isObj(p) || typeof p.providerID !== "string" || !Array.isArray(p.windows)) continue
    providers.push({
      providerID: p.providerID,
      windows: p.windows.map(parseWindow).filter((w): w is AllowanceWindow => w !== undefined),
      throttle: parseThrottle(p.throttle),
      updatedAt: typeof p.updatedAt === "number" ? p.updatedAt : 0,
    })
  }
  const seen: Seen[] = parseSeen(value.seen)
  const activeRaw = isObj(value.active) ? value.active : undefined
  const active = activeRaw
    ? {
        enabled: activeRaw.enabled === true,
        codexPath: typeof activeRaw.codexPath === "string" ? activeRaw.codexPath.slice(0, 400) : "",
        codexFound: activeRaw.codexFound === true,
        results: (Array.isArray(activeRaw.results) ? activeRaw.results : [])
          .filter(isObj)
          .filter(r => typeof r.id === "string" && typeof r.name === "string")
          .map(r => ({
            id: r.id as string,
            name: r.name as string,
            at: typeof r.at === "number" ? r.at : 0,
            state: r.state === "ok" || r.state === "none" ? (r.state as "ok" | "none") : ("error" as const),
            message: typeof r.message === "string" ? r.message.slice(0, 140) : "",
          })),
      }
    : undefined
  return { version: 1, revision: typeof value.revision === "number" ? value.revision : 0, capture: value.capture !== false, providers, seen: Array.isArray(value.seen) ? seen : undefined, active }
}

/** A 0.1.x snapshot as a version 2 state: every figure current, no accounts, no source health. */
export function legacyState(snapshot: Snapshot): TelemetryState {
  return {
    version: 2,
    revision: snapshot.revision,
    capture: snapshot.capture,
    providers: snapshot.providers.map(p => ({ providerID: p.providerID, account: { key: DEFAULT_ACCOUNT }, current: true, windows: p.windows, balances: [], throttle: p.throttle, updatedAt: p.updatedAt })),
    sources: [],
    seen: snapshot.seen ?? [],
    settings: { endpoints: false, cli: snapshot.active?.enabled !== false, cliOff: [] },
  }
}

/** The family of a provider id, for grouping OpenAI and Anthropic variants such as `openai-oauth`. */
export function family(providerID: string): string {
  const id = providerID.toLowerCase()
  if (id.startsWith("openai") || id === "chatgpt" || id.startsWith("codex")) return "openai"
  if (id.startsWith("anthropic") || id.startsWith("claude")) return "anthropic"
  if (id.startsWith("antigravity") || id === "google-agy") return "antigravity"
  if (id === OPENCODE_PROVIDER || id.startsWith("opencode")) return "opencode"
  return id
}
