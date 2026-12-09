/**
 * Coding-agent command-line tools that report the user's plan usage through a documented, read-only interface, with
 * the tool's own sign-in: no credential is read, no sign-in is started, no model request is made. Each operation is
 * version-gated to the first release that documents it, and each answer is checked to be the read it asked for.
 *
 * - Codex CLI 0.48.0+: `codex app-server` (stdio JSON-RPC) `initialize`, `account/read`, `account/rateLimits/read`.
 *   The protocol is the CLI's own (`codex app-server generate-json-schema`); none of these starts a thread or a turn.
 * - Antigravity CLI 1.5.22+: `agy usage --json`, "check account quota from the command line without starting a
 *   conversation" (the CLI's changelog). The answer must say `command.name: "usage"` and `num_turns: 0`.
 * - Claude Code: no command reports plan usage without a session. Its status line input carries `rate_limits` (Pro and
 *   Max plans), so an optional bridge the user adds to their own status line writes those figures to a file this
 *   plugin reads (`claudeBridgeScript`). Claude Code is never run.
 * - Gemini CLI: account quota is shown only by the interactive `/stats model`; not supported.
 *
 * Pure: process creation, files and hashing are the caller's.
 */
import { epochMs, kindFromSeconds, percent, type AllowanceWindow } from "./allowance"

export const CLI_INTERVAL_MS = 5 * 60_000
export const BRIDGE_INTERVAL_MS = 60_000
export const CLI_TIMEOUT_MS = 10_000
export const CLI_MAX_BYTES = 256 * 1024

export type CliID = "codex" | "antigravity" | "claude-code"
export const CLI_IDS: readonly CliID[] = ["codex", "antigravity", "claude-code"]

/** Where a CLI's figures are recorded when its account cannot be shown to be one OpenCode uses. */
export const CLI_PROVIDER: Record<CliID, string> = { codex: "cli-codex", antigravity: "cli-antigravity", "claude-code": "cli-claude-code" }

export interface CliBinary {
  /** Environment variable that names the executable, then the file names looked up on PATH. */
  readonly env: string
  readonly names: readonly string[]
}
export const CLI_BINARIES: Record<CliID, CliBinary> = {
  codex: { env: "OPENCODE_CODEX_PATH", names: ["codex.exe", "codex"] },
  // The same lookup as the Antigravity ACP plugin (AGY_BIN, then PATH), so both run the same executable.
  antigravity: { env: "AGY_BIN", names: ["agy.exe", "agy"] },
  "claude-code": { env: "CLAUDE_CODE_PATH", names: ["claude.exe", "claude"] },
}

export const CODEX_MIN_VERSION = "0.48.0"
export const AGY_MIN_VERSION = "1.5.22"

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)

/** The first `major.minor.patch` in a version string, or undefined. */
export function parseVersion(text: unknown): string | undefined {
  if (typeof text !== "string") return undefined
  return /(\d+)\.(\d+)\.(\d+)/.exec(text)?.slice(1, 4).join(".")
}
export function atLeast(version: string | undefined, min: string): boolean {
  if (!version) return false
  const a = version.split(".").map(Number)
  const b = min.split(".").map(Number)
  for (let i = 0; i < 3; i++) if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  return true
}

export type CliReason = "ok" | "not-installed" | "version" | "not-signed-in" | "api-key" | "no-limit" | "unreadable" | "latched" | "bridge-off"

export interface CliReading {
  readonly reason: CliReason
  readonly windows: AllowanceWindow[]
  /** An identifier of the CLI's account, from the CLI's own account read (hashed by the caller before it is kept). */
  readonly identity?: string
  /** The plan the CLI reports, shown beside its name. */
  readonly plan?: string
  readonly version?: string
}

const PLAN_NAMES: Record<string, string> = { free: "Free", go: "Go", plus: "Plus", pro: "Pro", prolite: "Pro Lite", promax: "Pro Max", team: "Team", business: "Business", enterprise: "Enterprise", edu: "Edu" }
export const planName = (plan: unknown): string | undefined => (typeof plan === "string" && plan && plan !== "unknown" ? (PLAN_NAMES[plan] ?? undefined) : undefined)

// ---- Codex CLI ------------------------------------------------------------------------------------------------------

/** `codex app-server` reads standard input as JSON-RPC lines; nothing else is ever sent. */
export const CODEX_ARGS = ["app-server"] as const

/**
 * One exchange with the Codex app-server: `initialize`, then (only once its answer names a supported version)
 * `initialized`, `account/read` and `account/rateLimits/read`. Answers are matched by id; notifications are ignored.
 */
export class CodexExchange {
  private version: string | undefined
  private identity: string | undefined
  private plan: string | undefined
  /** The app-server answers concurrent requests in any order: the limits wait for the account answer. */
  private accountRead = false
  private limits: Record<string, unknown> | undefined | null = null
  private outcome: CliReading | undefined

  constructor(private readonly client: { readonly version: string }, private readonly now: number) {}

  first(): string[] {
    return [JSON.stringify({ id: 1, method: "initialize", params: { clientInfo: { name: "opencode-status-bar", title: "Status Bar", version: this.client.version }, capabilities: { experimentalApi: true } } })]
  }

  /** Reads one line of output; returns lines to send, and whether the exchange is over. */
  reply(line: string): { send: string[]; done: boolean } {
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      return { send: [], done: false }
    }
    if (!isObj(message) || typeof message.id !== "number") return { send: [], done: false }
    const result = isObj(message.result) ? message.result : undefined
    if (message.id === 1) {
      this.version = parseVersion(result?.userAgent)
      if (!atLeast(this.version, CODEX_MIN_VERSION)) return this.end({ reason: "version", windows: [], version: this.version })
      return {
        send: [JSON.stringify({ method: "initialized" }), JSON.stringify({ id: 2, method: "account/read", params: { refreshToken: false } }), JSON.stringify({ id: 3, method: "account/rateLimits/read" })],
        done: false,
      }
    }
    if (message.id === 2) {
      this.accountRead = true
      // An error here (an older protocol) leaves the account unknown; the limits read still answers.
      if (result) {
        const account = isObj(result.account) ? result.account : undefined
        if (!account) return this.end({ reason: "not-signed-in", windows: [], version: this.version })
        if (account.type !== "chatgpt") return this.end({ reason: "api-key", windows: [], version: this.version })
        const routing = isObj(result.workspaceRouting) ? result.workspaceRouting : undefined
        const id = [routing?.chatgptAccountId, result.userId, account.email].find(v => typeof v === "string" && v)
        this.identity = typeof id === "string" ? id : undefined
        this.plan = planName(account.planType)
      }
      return this.limits === null ? { send: [], done: false } : this.finish()
    }
    if (message.id === 3) {
      if (!result) return this.end({ reason: isObj(message.error) && message.error.code === -32601 ? "version" : "unreadable", windows: [], version: this.version })
      this.limits = result
      return this.accountRead ? this.finish() : { send: [], done: false }
    }
    return { send: [], done: false }
  }

  private finish() {
    const result = this.limits ?? {}
    const windows = codexWindows(result, this.now)
    return this.end({ reason: windows.length ? "ok" : "no-limit", windows, identity: this.identity, plan: planName(codexSnapshot(result)?.planType) ?? this.plan, version: this.version })
  }

  result(): CliReading {
    return this.outcome ?? { reason: "unreadable", windows: [], version: this.version }
  }

  private end(reading: CliReading) {
    this.outcome = reading
    return { send: [], done: true }
  }
}

function codexSnapshot(result: Record<string, unknown>): Record<string, unknown> | undefined {
  const byId = isObj(result.rateLimitsByLimitId) ? result.rateLimitsByLimitId : undefined
  return byId && isObj(byId.codex) ? byId.codex : isObj(result.rateLimits) ? result.rateLimits : undefined
}

/** `rateLimits` (or the `codex` bucket of `rateLimitsByLimitId`): `primary` and `secondary` windows. */
export function codexWindows(result: Record<string, unknown>, now: number): AllowanceWindow[] {
  const snapshot = codexSnapshot(result)
  if (!snapshot) return []
  const windows: AllowanceWindow[] = []
  for (const slot of ["primary", "secondary"] as const) {
    const w = snapshot[slot]
    if (!isObj(w)) continue
    const used = percent(num(w.usedPercent))
    if (used === undefined) continue
    const minutes = num(w.windowDurationMins)
    windows.push({
      id: `codex:${slot}`,
      kind: kindFromSeconds(minutes === undefined ? undefined : minutes * 60),
      scope: slot,
      windowSeconds: minutes === undefined ? undefined : minutes * 60,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: epochMs(num(w.resetsAt)),
      observedAt: now,
      source: "local-tool",
      basis: "reported",
      fields: [`rateLimits.${slot}.usedPercent`, `rateLimits.${slot}.resetsAt`],
    })
  }
  return windows
}

// ---- Antigravity CLI ------------------------------------------------------------------------------------------------

export const AGY_VERSION_ARGS = ["--version"] as const
export const AGY_USAGE_ARGS = ["usage", "--json"] as const
/** The CLI updates itself on start unless told not to; a usage read must not. */
export const AGY_ENV = { AGY_CLI_DISABLE_AUTO_UPDATE: "true" } as const

const GROUP_SLUG = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/-models$/, "")

/**
 * `agy usage --json`: `command.data.groups[].buckets[]` with `window`, `remaining_fraction` and an optional
 * `reset_time`. An answer that is not the usage command, or that took a turn, switches the source off (`latched`).
 */
export function parseAgyUsage(stdout: string, now: number): CliReading {
  let body: unknown
  try {
    body = JSON.parse(stdout)
  } catch {
    return { reason: "unreadable", windows: [] }
  }
  if (!isObj(body)) return { reason: "unreadable", windows: [] }
  const command = isObj(body.command) ? body.command : undefined
  if (command?.name !== "usage" || body.num_turns !== 0) return { reason: "latched", windows: [] }
  const data = isObj(command.data) ? command.data : undefined
  const windows: AllowanceWindow[] = []
  for (const group of Array.isArray(data?.groups) ? data.groups : []) {
    if (!isObj(group) || typeof group.name !== "string") continue
    for (const bucket of Array.isArray(group.buckets) ? group.buckets : []) {
      if (!isObj(bucket) || typeof bucket.id !== "string" || bucket.disabled === true) continue
      const remaining = num(bucket.remaining_fraction)
      if (remaining === undefined) continue
      const weekly = bucket.window === "weekly"
      const fiveHour = bucket.window === "5h"
      const reset = typeof bucket.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN
      // The share used is exactly one minus the reported fraction left: calculated, not estimated.
      const used = percent((1 - Math.min(1, Math.max(0, remaining))) * 100)
      windows.push({
        id: `antigravity:${bucket.id}`,
        kind: weekly ? "weekly" : fiveHour ? "five-hour" : "other",
        scope: `${weekly ? "weekly" : fiveHour ? "5h" : "other"}_${GROUP_SLUG(group.name)}`,
        windowSeconds: weekly ? 604_800 : fiveHour ? 18_000 : undefined,
        usedPercent: used,
        limited: used !== undefined && used >= 100 ? true : undefined,
        // No reset time (or a zero epoch) means no window has started: no reset is assumed.
        resetsAt: Number.isFinite(reset) && reset > Date.UTC(2000, 0, 1) ? reset : undefined,
        observedAt: now,
        source: "local-tool",
        basis: "calculated",
        fields: [`${group.name}.${bucket.id}.remaining_fraction`, `${group.name}.${bucket.id}.reset_time`],
      })
    }
  }
  return { reason: windows.length ? "ok" : "no-limit", windows }
}

// ---- Claude Code status line bridge ---------------------------------------------------------------------------------

export const BRIDGE_FILE = "claude-code-usage.json"
export const BRIDGE_SCRIPT = "claude-statusline-bridge.mjs"
/** A bridge file older than this is not read as current; the status line runs on every Claude Code update. */
export const BRIDGE_MAX_BYTES = 16 * 1024

/**
 * What the bridge wrote: the time Claude Code last ran the status line and its `rate_limits`. `observedAt` is that
 * time, so a figure is only as fresh as Claude Code's last update.
 */
export function parseBridge(text: string): CliReading & { at?: number } {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return { reason: "unreadable", windows: [] }
  }
  if (!isObj(body) || body.v !== 1) return { reason: "unreadable", windows: [] }
  const at = num(body.at)
  if (at === undefined) return { reason: "unreadable", windows: [] }
  const limits = isObj(body.rate_limits) ? body.rate_limits : undefined
  const windows: AllowanceWindow[] = []
  for (const [key, kind, seconds] of [["five_hour", "five-hour", 18_000], ["seven_day", "weekly", 604_800]] as const) {
    const w = limits && isObj(limits[key]) ? limits[key] : undefined
    const used = percent(num(w?.used_percentage))
    if (used === undefined) continue
    windows.push({
      id: `claude-code:${key}`,
      kind,
      scope: key,
      windowSeconds: seconds,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: epochMs(num(w?.resets_at)),
      observedAt: at,
      source: "local-tool",
      basis: "reported",
      fields: [`rate_limits.${key}.used_percentage`, `rate_limits.${key}.resets_at`],
    })
  }
  return { reason: windows.length ? "ok" : "no-limit", windows, at, version: parseVersion(body.version) }
}

/**
 * The bridge the user adds to Claude Code's `statusLine` setting themselves. It keeps only `rate_limits` and the
 * Claude Code version from the status line input, writes them atomically beside itself (only when the input carries a
 * figure, so a refresh without one leaves the last figures), and prints nothing, or what the user's own status line
 * command prints when it is given after `--then`.
 */
export const claudeBridgeScript = (): string => `#!/usr/bin/env node
// OpenCode Status Bar: Claude Code status line bridge. Keeps only rate_limits and the version; prints nothing, or the
// output of the command given after --then (your own status line), which receives the same input.
import { writeFileSync, renameSync } from "node:fs"
import { spawn } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
const chunks = []
for await (const chunk of process.stdin) chunks.push(chunk)
const input = Buffer.concat(chunks)
try {
  const body = JSON.parse(input.toString("utf8"))
  const keep = w => (w && typeof w === "object" ? { used_percentage: w.used_percentage, resets_at: w.resets_at } : undefined)
  const limits = body && typeof body.rate_limits === "object" && body.rate_limits ? body.rate_limits : {}
  const out = { v: 1, at: Date.now(), version: typeof body?.version === "string" ? body.version.slice(0, 40) : undefined, rate_limits: { five_hour: keep(limits.five_hour), seven_day: keep(limits.seven_day) } }
  // A refresh without figures (before a session's first response, or not a subscription) keeps the last ones.
  if ([out.rate_limits.five_hour, out.rate_limits.seven_day].some(w => typeof w?.used_percentage === "number")) {
    const file = join(dirname(fileURLToPath(import.meta.url)), ${JSON.stringify(BRIDGE_FILE)})
    writeFileSync(file + ".tmp", JSON.stringify(out))
    renameSync(file + ".tmp", file)
  }
} catch {}
const then = process.argv.indexOf("--then")
if (then > 0 && process.argv[then + 1]) {
  const child = spawn(process.argv.slice(then + 1).join(" "), { shell: true, stdio: ["pipe", "inherit", "inherit"] })
  child.stdin.end(input)
  child.on("exit", code => process.exit(code ?? 0))
}
`
