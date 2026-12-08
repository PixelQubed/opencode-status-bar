/**
 * Local tools: a provider's own command-line tool asked for its usage with its own sign-in, so no credential is read
 * at all. Opt-in (off by default), because the tool's account can differ from OpenCode's and running it costs a
 * process. Each answer must prove it was a local read: an answer that turns out to be a model turn switches that tool
 * off until the server restarts.
 *
 * Retired in 1.0.0: `claude -p /usage` (not a documented print-mode interface; a CLI that stops treating it as local
 * turns it into a paid model turn). Claude subscription figures come from Claude Agent's recorded rate-limit events.
 * Pure parsers only.
 */
import { epochMs, kindFromSeconds, percent, type AllowanceWindow } from "./allowance"

export const TOOL_INTERVAL_MS = 5 * 60_000
export const TOOL_TIMEOUT_MS = 10_000
export const TOOL_MAX_BYTES = 256 * 1024

export interface ToolSource {
  readonly id: string
  /** The provider the figures are recorded under. */
  readonly providerID: string
  /** The OpenCode provider that must be in use for the tool to be worth running. */
  readonly requires: string
  /** Environment variable that names the binary, then the file names looked up on PATH. */
  readonly binaryEnv: string
  readonly binaries: readonly string[]
  readonly args: readonly string[]
  /** Lines written to the tool's standard input, one JSON message each; the answer is read until `done`. */
  readonly input?: readonly string[]
  readonly done?: (stdout: string) => boolean
  /** Reads stdout; `latch` is set when the answer proves the command was not a local read. */
  parse(stdout: string, now: number): { windows: AllowanceWindow[]; latch?: string }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v)) ? Number(v) : undefined)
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
  if (command?.name !== "usage" || body.num_turns !== 0) return { windows: [], latch: "model-turn" }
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
      // The share used is exactly one minus the reported fraction left: calculated, not estimated.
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
        source: "local-tool",
        basis: "calculated",
        fields: [`${group.name}.${bucket.id}.remaining_fraction`, `${group.name}.${bucket.id}.reset_time`],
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
      // The same ids the response headers use, so the newest reading of a window wins whichever route it came by.
      id: `openai-codex:${slot}`,
      kind: kindFromSeconds(minutes === undefined ? undefined : minutes * 60),
      scope: slot,
      windowSeconds: minutes === undefined ? undefined : minutes * 60,
      usedPercent: used,
      limited: used >= 100 ? true : undefined,
      resetsAt: epochMs(resets),
      observedAt: now,
      source: "local-tool",
      basis: "reported",
      fields: [`rateLimits.${slot}.usedPercent`, `rateLimits.${slot}.resetsAt`],
    })
  }
  return { windows }
}

export const TOOLS: readonly ToolSource[] = [
  {
    id: "codex",
    providerID: "openai",
    requires: "openai",
    binaryEnv: "OPENCODE_CODEX_PATH",
    binaries: ["codex.exe", "codex"],
    args: ["app-server", "--listen", "stdio://"],
    input: [
      '{"id":1,"method":"initialize","params":{"clientInfo":{"name":"opencode-status-bar","title":"Status Bar","version":"1.1.0"},"capabilities":{"experimentalApi":true}}}',
      '{"method":"initialized"}',
      `{"id":${CODEX_ANSWER_ID},"method":"account/rateLimits/read"}`,
    ],
    done: codexAnswered,
    parse: parseCodexLimits,
  },
  { id: "antigravity", providerID: "antigravity-acp", requires: "antigravity-acp", binaryEnv: "AGY_BIN", binaries: ["agy.exe", "agy"], args: ["usage", "--json"], parse: parseAgyUsage },
]
