/**
 * Active usage reads: the opt-in way to learn a plan's usage when no response has carried it. The server part reads a
 * connected account's credential from OpenCode's own store and makes one GET to that provider's usage endpoint.
 *
 * Two kinds of source, both a fixed allowlist:
 * - HTTP: one GET to a provider's usage endpoint with the credential OpenCode holds;
 * - command: the provider's own CLI run for its local usage command (`claude -p /usage`, `agy usage`), which loads its
 *   own account, so no credential is read at all. Each answer must prove it was a local command with zero model
 *   turns; if one ever is not, that source is switched off until the server restarts.
 *
 * Boundaries, enforced here and in `src/active.ts`:
 * - nothing outside the allowlist is ever requested or run, and redirects are refused;
 * - the credential stays in the server part: it is sent only to its own endpoint, never stored, logged, returned over
 *   RPC or shown, and error text is scrubbed of it;
 * - never a model request: these are usage reads, one per source every few minutes, shared by every window;
 * - nothing is estimated: a figure is the provider's own, or there is none.
 * Pure functions only, so the parsing is tested without a network.
 */
import { epochMs, kindFromSeconds, percent, type AllowanceWindow } from "./allowance"

export const ACTIVE_INTERVAL_MS = 5 * 60_000
export const ACTIVE_MIN_GAP_MS = 60_000
export const ACTIVE_TIMEOUT_MS = 12_000
export const ACTIVE_MAX_BYTES = 256 * 1024

interface SourceBase {
  readonly id: string
  /** Display name for the diagnostics line. */
  readonly name: string
  /** The provider id the figures are recorded under. */
  readonly providerID: string
}

export interface HttpSource extends SourceBase {
  readonly kind: "http"
  /** The OpenCode integration whose connection supplies the credential. */
  readonly integrationID: string
  /** The credential type that can read this endpoint; anything else is skipped, not guessed at. */
  readonly credential: "key" | "oauth"
  readonly url: string
  parse(body: unknown, now: number): AllowanceWindow[]
}

export interface CommandSource extends SourceBase {
  readonly kind: "command"
  /** The OpenCode provider that must exist for the command to be worth running. */
  readonly requires: string
  /** Environment variable that names the binary, then the file names looked up on PATH. */
  readonly binaryEnv: string
  readonly binaries: readonly string[]
  readonly args: readonly string[]
  /** Run `--version` first and require at least this version. */
  readonly minVersion?: readonly [number, number, number]
  /** Lines written to the command's standard input, one JSON message each; the answer is read until `done`. */
  readonly input?: readonly string[]
  readonly done?: (stdout: string) => boolean
  /** Only run when this other source did not produce figures (a fallback for it). */
  readonly fallbackFor?: string
  /** False when the provider's own key or endpoint setting does not make the plan unreadable. Default true. */
  readonly subscriptionOnly?: boolean
  /** Reads the command's stdout; `latch` is set when the answer proves the command was not a local one. */
  parse(stdout: string, now: number): { windows: AllowanceWindow[]; latch?: string }
}

export type ActiveSource = HttpSource | CommandSource

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)

/** OpenCode Go with an API key: `{ usage: { rolling, weekly, monthly } }`, each `{ percent, status, resetsAt }`. */
export function parseGoUsage(body: unknown, now: number): AllowanceWindow[] {
  const usage = isObj(body) && isObj(body.usage) ? body.usage : undefined
  if (!usage) return []
  const windows: AllowanceWindow[] = []
  for (const name of ["rolling", "weekly", "monthly"] as const) {
    const w = usage[name]
    if (!isObj(w)) continue
    const used = percent(num(w.percent))
    if (used === undefined) continue
    const resets = typeof w.resetsAt === "string" ? Date.parse(w.resetsAt) : NaN
    windows.push({
      id: `opencode-go:${name}`,
      kind: name,
      scope: `go-${name}`,
      usedPercent: used,
      limited: used >= 100 || w.status === "rate-limited" ? true : undefined,
      resetsAt: Number.isFinite(resets) ? resets : undefined,
      observedAt: now,
      source: "provider-usage",
      fields: [`usage.${name}.percent`, `usage.${name}.resetsAt`],
    })
  }
  return windows
}

/** ChatGPT plan usage: `{ rate_limit: { primary_window, secondary_window } }`, each with used_percent and a window length. */
export function parseChatgptUsage(body: unknown, now: number): AllowanceWindow[] {
  const limit = isObj(body) && isObj(body.rate_limit) ? body.rate_limit : undefined
  if (!limit) return []
  const windows: AllowanceWindow[] = []
  for (const slot of ["primary", "secondary"] as const) {
    const w = limit[`${slot}_window`]
    if (!isObj(w)) continue
    const used = percent(num(w.used_percent))
    if (used === undefined) continue
    const seconds = num(w.limit_window_seconds)
    const after = num(w.reset_after_seconds)
    const at = epochMs(num(w.reset_at))
    windows.push({
      // The same id the response headers use, so a direct read and a header observation replace each other.
      id: `openai-codex:${slot}`,
      kind: kindFromSeconds(seconds),
      scope: slot,
      windowSeconds: seconds,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: at ?? (after === undefined ? undefined : now + after * 1000),
      observedAt: now,
      source: "provider-usage",
      fields: [`rate_limit.${slot}_window.used_percent`, `rate_limit.${slot}_window.reset_at`],
    })
  }
  return windows
}

// ---- Command sources ------------------------------------------------------------------------------------------------

const GROUP_SLUG = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").replace(/-models$/, "")

/** `agy usage --json`: groups of buckets with `remaining_fraction` and `reset_time`. A zero epoch means "not started". */
export function parseAgyUsage(stdout: string, now: number): { windows: AllowanceWindow[]; latch?: string } {
  let body: unknown
  try {
    body = JSON.parse(stdout)
  } catch {
    return { windows: [] }
  }
  if (!isObj(body)) return { windows: [] }
  const command = isObj(body.command) ? body.command : undefined
  if (command?.name !== "usage" || body.num_turns !== 0) return { windows: [], latch: "agy answered with a model turn: reads are off until the server restarts" }
  const data = command && isObj(command.data) ? command.data : undefined
  const windows: AllowanceWindow[] = []
  for (const group of Array.isArray(data?.groups) ? data.groups : []) {
    if (!isObj(group) || typeof group.name !== "string") continue
    for (const bucket of Array.isArray(group.buckets) ? group.buckets : []) {
      if (!isObj(bucket) || typeof bucket.id !== "string") continue
      const remaining = num(bucket.remaining_fraction)
      if (remaining === undefined) continue
      const weekly = bucket.window === "weekly"
      const reset = typeof bucket.reset_time === "string" ? Date.parse(bucket.reset_time) : NaN
      const used = percent((1 - Math.min(1, Math.max(0, remaining))) * 100)
      windows.push({
        id: `antigravity:${bucket.id}`,
        kind: weekly ? "weekly" : bucket.window === "5h" ? "five-hour" : "other",
        scope: `${weekly ? "weekly" : "5h"}_${GROUP_SLUG(group.name)}`,
        windowSeconds: weekly ? 604_800 : bucket.window === "5h" ? 18_000 : undefined,
        usedPercent: used,
        limited: used !== undefined && used >= 100 ? true : undefined,
        // A zero epoch is the CLI's "no window started yet", not a reset time.
        resetsAt: Number.isFinite(reset) && reset > Date.UTC(2000, 0, 1) ? reset : undefined,
        observedAt: now,
        source: "provider-usage",
        fields: [`${group.name}.${bucket.id}.remaining_fraction`, `${group.name}.${bucket.id}.reset_time`],
      })
    }
  }
  return { windows }
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"]
const RESET_AT = /^(?:([A-Za-z]{3}) (\d{1,2})(?:,? (\d{4}))?(?: at |,? )|\bat )?(\d{1,2})(?::(\d{2}))?(am|pm) \(([^)]+)\)$/i

function wall(zone: string, ms: number) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" }).formatToParts(new Date(ms))
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour"), minute: get("minute"), second: get("second") }
}

/** The instant of a wall-clock time in a zone; two passes so a DST change lands on the right offset. */
function instant(zone: string, year: number, month: number, day: number, hour: number, minute: number): number | undefined {
  const wanted = Date.UTC(year, month - 1, day, hour, minute)
  try {
    let at = wanted
    for (let i = 0; i < 2; i++) {
      const w = wall(zone, at)
      at = wanted - (Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second) - at)
    }
    return at
  } catch {
    return undefined
  }
}

/** "Dec 4 at 12:20am (Europe/Rome)" or "4:20pm (UTC)" as an instant: the next occurrence, within eight days, else none. */
export function resetFromText(text: string, now: number): number | undefined {
  const m = RESET_AT.exec(text.trim())
  if (!m) return undefined
  const [, monthName, dayText, yearText, hourText, minuteText, meridiem, zone] = m
  let hour = Number(hourText) % 12
  if (meridiem!.toLowerCase() === "pm") hour += 12
  const minute = Number(minuteText ?? 0)
  let at: number | undefined
  try {
    if (dayText === undefined) {
      const today = wall(zone!, now)
      at = instant(zone!, today.year, today.month, today.day, hour, minute)
      if (at !== undefined && at < now - 60_000) {
        const next = new Date(Date.UTC(today.year, today.month - 1, today.day + 1))
        at = instant(zone!, next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), hour, minute)
      }
    } else {
      const month = MONTHS.indexOf(monthName!.toLowerCase())
      if (month < 0) return undefined
      const year = yearText ? Number(yearText) : wall(zone!, now).year
      at = instant(zone!, year, month + 1, Number(dayText), hour, minute)
      if (at !== undefined && !yearText && at < now - 86_400_000) at = instant(zone!, year + 1, month + 1, Number(dayText), hour, minute)
    }
  } catch {
    return undefined
  }
  return at !== undefined && at - now <= 8 * 86_400_000 ? at : undefined
}

const CLAUDE_LINES: readonly { re: RegExp; id: string; kind: AllowanceWindow["kind"]; seconds: number; scope: string }[] = [
  { re: /^Current session: (.*)$/, id: "5h", kind: "five-hour", seconds: 18_000, scope: "5h" },
  { re: /^Current week \(all models\): (.*)$/, id: "7d", kind: "weekly", seconds: 604_800, scope: "7d" },
]

/** `claude -p /usage --output-format json`: a local command whose `result` text has one line per window. */
export function parseClaudeUsage(stdout: string, now: number): { windows: AllowanceWindow[]; latch?: string } {
  let body: unknown
  try {
    const value = JSON.parse(stdout)
    body = Array.isArray(value) ? value.find(entry => isObj(entry) && entry.type === "result") : value
  } catch {
    return { windows: [] }
  }
  if (!isObj(body)) return { windows: [] }
  if (body.local_command !== "usage" || body.num_turns !== 0) return { windows: [], latch: "claude answered with a model turn: reads are off until the server restarts" }
  if (typeof body.result !== "string") return { windows: [] }
  const windows: AllowanceWindow[] = []
  for (const line of body.result.split(/\r?\n/)) {
    // A model-specific weekly window, e.g. "Current week (Fable): 0% used · resets ...".
    const model = /^Current week \((?!all models)([^)]+)\): (.*)$/.exec(line.trim())
    const specs = model
      ? [{ re: /^Current week \([^)]+\): (.*)$/, id: `7d_${GROUP_SLUG(model[1]!)}`, kind: "weekly" as const, seconds: 604_800, scope: `7d_${GROUP_SLUG(model[1]!)}` }]
      : CLAUDE_LINES
    for (const spec of specs) {
      const found = spec.re.exec(line.trim())
      if (!found) continue
      const parts = found[1]!.split(" · ")
      const used = /^(\d{1,3}(?:\.\d+)?)% used$/.exec(parts[0]!.trim())
      if (!used) continue
      const reset = parts.slice(1).map(p => p.trim()).find(p => p.startsWith("resets "))
      windows.push({
        // The same ids the response headers use, so a direct read and a header observation replace each other.
        id: `anthropic-unified:${spec.id}`,
        kind: spec.kind,
        scope: spec.scope,
        windowSeconds: spec.seconds,
        usedPercent: percent(Number(used[1])),
        resetsAt: reset ? resetFromText(reset.slice("resets ".length), now) : undefined,
        observedAt: now,
        source: "provider-usage",
        fields: [`${spec.id}.used`, `${spec.id}.resets`],
      })
    }
  }
  return { windows }
}

/**
 * `codex app-server` answering `account/rateLimits/read` (the Codex CLI's own, supported JSON-RPC call, made with the
 * Codex CLI's own sign-in): `{ id: 2, result: { rateLimits: { primary, secondary } } }`, each window `{ usedPercent,
 * windowDurationMins, resetsAt }` with the reset in seconds or milliseconds. Output lines that are not the answer are
 * ignored.
 */
export const CODEX_ANSWER_ID = 2
export function codexAnswered(stdout: string): boolean {
  return stdout.split(/\r?\n/).some(line => {
    if (!line.includes(`"id":${CODEX_ANSWER_ID}`) && !line.includes(`"id": ${CODEX_ANSWER_ID}`)) return false
    try {
      const value = JSON.parse(line)
      return isObj(value) && value.id === CODEX_ANSWER_ID
    } catch {
      return false
    }
  })
}
export function parseCodexLimits(stdout: string, now: number): { windows: AllowanceWindow[]; latch?: string } {
  let result: Record<string, unknown> | undefined
  for (const line of stdout.split(/\r?\n/)) {
    try {
      const value = JSON.parse(line)
      if (isObj(value) && value.id === CODEX_ANSWER_ID && isObj(value.result)) result = value.result
    } catch {
      // Not JSON (a log line): not the answer.
    }
  }
  if (!result) return { windows: [] }
  const byId = isObj(result.rateLimitsByLimitId) ? result.rateLimitsByLimitId : undefined
  const snapshot = byId && isObj(byId.codex) ? byId.codex : isObj(result.rateLimits) ? result.rateLimits : undefined
  if (!snapshot) return { windows: [] }
  const windows: AllowanceWindow[] = []
  for (const slot of ["primary", "secondary"] as const) {
    const w = snapshot[slot]
    if (!isObj(w)) continue
    const used = percent(num(w.usedPercent ?? w.used_percent))
    if (used === undefined) continue
    const minutes = num(w.windowDurationMins ?? w.window_duration_mins)
    const resets = num(w.resetsAt ?? w.resets_at)
    windows.push({
      // The same ids the response headers and the ChatGPT endpoint use, so every route replaces the others.
      id: `openai-codex:${slot}`,
      kind: kindFromSeconds(minutes === undefined ? undefined : minutes * 60),
      scope: slot,
      windowSeconds: minutes === undefined ? undefined : minutes * 60,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: epochMs(resets),
      observedAt: now,
      source: "provider-usage",
      fields: [`rateLimits.${slot}.usedPercent`, `rateLimits.${slot}.resetsAt`],
    })
  }
  return { windows }
}

export const SOURCES: readonly ActiveSource[] = [
  { kind: "command", id: "claude", name: "Claude subscription", providerID: "claude-agent", requires: "claude-agent", binaryEnv: "OPENCODE_CLAUDE_PATH", binaries: ["claude.exe", "claude"], args: ["-p", "/usage", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config", "--setting-sources", ""], minVersion: [2, 1, 325], parse: parseClaudeUsage },
  { kind: "command", id: "antigravity", name: "Antigravity", providerID: "antigravity-acp", requires: "antigravity-acp", binaryEnv: "AGY_BIN", binaries: ["agy.exe", "agy"], args: ["usage", "--json"], parse: parseAgyUsage },
  { kind: "http", id: "opencode-go", name: "OpenCode Go", integrationID: "opencode-go", credential: "key", url: "https://opencode.ai/zen/go/v1/usage", providerID: "opencode", parse: parseGoUsage },
  { kind: "http", id: "chatgpt", name: "ChatGPT plan", integrationID: "openai", credential: "oauth", url: "https://chatgpt.com/backend-api/wham/usage", providerID: "openai", parse: parseChatgptUsage },
  {
    kind: "command",
    id: "codex",
    name: "ChatGPT plan (Codex CLI)",
    providerID: "openai",
    requires: "openai",
    binaryEnv: "OPENCODE_CODEX_PATH",
    binaries: ["codex.exe", "codex"],
    args: ["app-server", "--listen", "stdio://"],
    input: [
      '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"opencode-status-bar","title":"Status Bar","version":"0.1.0"},"capabilities":{"experimentalApi":true}}}',
      '{"method":"initialized"}',
      `{"id":${CODEX_ANSWER_ID},"method":"account/rateLimits/read"}`,
    ],
    done: codexAnswered,
    fallbackFor: "chatgpt",
    subscriptionOnly: false,
    parse: parseCodexLimits,
  },
]

/** One source's last attempt, as shown in the diagnostics. Never contains a credential. */
export interface ActiveResult {
  readonly id: string
  readonly name: string
  readonly at: number
  /** `ok`, `none` (not connected or a credential type this read cannot use) or `error`. */
  readonly state: "ok" | "none" | "error"
  readonly message: string
}

/** Text that is safe to show: the secret removed, control characters flattened, length capped. */
export function scrub(text: string, secrets: readonly string[]): string {
  let out = text
  for (const secret of secrets) if (secret.length >= 6) out = out.split(secret).join("[redacted]")
  return out.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 140)
}
