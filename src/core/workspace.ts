/**
 * Working-tree, activity and runtime summaries, read from data the OpenCode server already reports. Pure functions;
 * the reactive wiring is in `gui/status.ts`.
 */

export interface FileStatus {
  readonly file: string
  readonly additions: number
  readonly deletions: number
  readonly status: "added" | "deleted" | "modified"
}

export interface TreeSummary {
  readonly files: number
  readonly added: number
  readonly modified: number
  readonly deleted: number
  readonly additions: number
  readonly deletions: number
  /** The first few changed files, most changed first. */
  readonly top: readonly FileStatus[]
}

export const CLEAN: TreeSummary = { files: 0, added: 0, modified: 0, deleted: 0, additions: 0, deletions: 0, top: [] }

export function summariseTree(files: readonly FileStatus[] | undefined, top = 6): TreeSummary | undefined {
  if (!files) return undefined
  const valid = files.filter(f => f && typeof f.file === "string")
  if (valid.length === 0) return CLEAN
  const sum = (key: "additions" | "deletions") => valid.reduce((n, f) => n + (Number.isFinite(f[key]) ? f[key] : 0), 0)
  return {
    files: valid.length,
    added: valid.filter(f => f.status === "added").length,
    modified: valid.filter(f => f.status === "modified").length,
    deleted: valid.filter(f => f.status === "deleted").length,
    additions: sum("additions"),
    deletions: sum("deletions"),
    top: [...valid].sort((a, b) => b.additions + b.deletions - (a.additions + a.deletions) || a.file.localeCompare(b.file)).slice(0, top),
  }
}

export interface Compactions {
  readonly count: number
  readonly running: boolean
  readonly lastAt?: number
  readonly lastReason?: "auto" | "manual"
}

interface MessageLike {
  readonly type?: string
  readonly status?: string
  readonly reason?: string
  readonly time?: { readonly created?: unknown }
}

const millis = (value: unknown): number | undefined => {
  if (value instanceof Date) return value.getTime()
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string") {
    const parsed = Date.parse(value)
    return Number.isNaN(parsed) ? undefined : parsed
  }
  return undefined
}

/** Compaction messages of the loaded part of a session; older ones may not be loaded, so the count is a minimum. */
export function compactions(messages: readonly MessageLike[]): Compactions {
  let count = 0
  let running = false
  let lastAt: number | undefined
  let lastReason: "auto" | "manual" | undefined
  for (const m of messages) {
    if (m?.type !== "compaction") continue
    count++
    running = m.status === "running"
    lastAt = millis(m.time?.created) ?? lastAt
    lastReason = m.reason === "auto" || m.reason === "manual" ? m.reason : lastReason
  }
  return { count, running, lastAt, lastReason }
}

export interface McpServerLike {
  readonly name: string
  readonly title?: string
  readonly status: { readonly status: string; readonly error?: string }
}

export interface McpHealth {
  readonly total: number
  readonly connected: number
  readonly pending: number
  readonly disabled: number
  readonly failed: readonly { readonly name: string; readonly error?: string }[]
  readonly needsAuth: readonly string[]
}

export function mcpHealth(servers: readonly McpServerLike[] | undefined): McpHealth | undefined {
  if (!servers) return undefined
  const enabled = servers.filter(s => s.status.status !== "disabled")
  return {
    total: enabled.length,
    connected: enabled.filter(s => s.status.status === "connected").length,
    pending: enabled.filter(s => s.status.status === "pending").length,
    disabled: servers.length - enabled.length,
    failed: enabled.filter(s => s.status.status === "failed").map(s => ({ name: s.title ?? s.name, error: s.status.error })),
    needsAuth: enabled.filter(s => s.status.status === "needs_auth").map(s => s.title ?? s.name),
  }
}

export type ActivityState = "idle" | "running" | "waiting"

/** Running beats idle; a pending permission or question beats both, because it is what the user must act on. */
export function activityState(status: "idle" | "running" | undefined, pendingRequests: number): ActivityState {
  if (pendingRequests > 0) return "waiting"
  return status === "running" ? "running" : "idle"
}
