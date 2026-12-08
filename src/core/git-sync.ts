/**
 * Commits ahead of and behind the branch's upstream: what OpenCode does not report (its VCS data has the branch and
 * the working tree only). Read by the server part, where the repository is, only while the branch widget's "ahead and
 * behind" option is on, at the moments the working tree is read anyway; one answer per directory serves every window
 * for 20 seconds.
 *
 * Two local, read-only Git commands, no shell, no network: `git rev-parse --abbrev-ref @{upstream}` and
 * `git rev-list --left-right --count @{upstream}...HEAD`. The figures are against the upstream as last fetched; the
 * bar never fetches. Optional locks and the file-system monitor are off, so a read never takes a repository lock or
 * starts a helper.
 */
export interface GitSync {
  /** The upstream branch, such as `origin/main`; undefined when the branch has none. */
  readonly upstream?: string
  /** Commits on HEAD that the upstream does not have. */
  readonly ahead: number
  /** Commits on the upstream that HEAD does not have. */
  readonly behind: number
}

export type GitSyncResult = { readonly ok: true; readonly sync: GitSync } | { readonly ok: false; readonly reason: "no-upstream" | "unavailable" }

export type Runner = (file: string, args: readonly string[], env: Record<string, string>) => Promise<string>

const ENV = { GIT_OPTIONAL_LOCKS: "0", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" }
const base = (directory: string) => ["-C", directory, "-c", "core.fsmonitor=false", "--no-optional-locks"]

/** `rev-list --left-right --count` prints "<left>\t<right>": left is the upstream's own commits, right HEAD's. */
export function parseCounts(out: string): { ahead: number; behind: number } | undefined {
  const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(out)
  return m ? { behind: Number(m[1]), ahead: Number(m[2]) } : undefined
}

/** A directory the window may ask about: absolute (POSIX, a Windows drive or a UNC path), of sane length, no control characters. */
export const acceptableDirectory = (d: unknown): d is string =>
  typeof d === "string" && d.length > 0 && d.length <= 1000 && /^(\/|[A-Za-z]:[\\/]|\\\\[^\\])/.test(d) && !/[\u0000-\u001f]/.test(d)

export async function readGitSync(run: Runner, directory: string): Promise<GitSyncResult> {
  let upstream: string
  try {
    upstream = (await run("git", [...base(directory), "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"], ENV)).trim()
  } catch (error) {
    // Git exits 128 without an upstream (and outside a repository, which the bar never asks about: it asks only where
    // OpenCode reports a branch); a missing binary or a timeout has no exit code.
    const code = (error as { code?: unknown }).code
    if (code === "ENOENT" || (error as { killed?: boolean }).killed) return { ok: false, reason: "unavailable" }
    return { ok: false, reason: typeof code === "number" ? "no-upstream" : "unavailable" }
  }
  if (!upstream || upstream === "@{upstream}") return { ok: false, reason: "no-upstream" }
  try {
    const counts = parseCounts(await run("git", [...base(directory), "rev-list", "--left-right", "--count", "@{upstream}...HEAD"], ENV))
    return counts ? { ok: true, sync: { upstream: upstream.slice(0, 200), ...counts } } : { ok: false, reason: "unavailable" }
  } catch {
    return { ok: false, reason: "unavailable" }
  }
}

/** One answer per directory for `freshMs`, and one read at a time per directory, whatever the number of windows. */
export class GitSyncCache {
  private readonly entries = new Map<string, { at: number; value?: GitSyncResult; pending?: Promise<GitSyncResult> }>()
  constructor(
    private readonly read: (directory: string) => Promise<GitSyncResult>,
    private readonly now: () => number,
    private readonly freshMs = 20_000,
    private readonly max = 32,
  ) {}

  get(directory: string): Promise<GitSyncResult> {
    const entry = this.entries.get(directory)
    if (entry?.pending) return entry.pending
    if (entry?.value && this.now() - entry.at < this.freshMs) return Promise.resolve(entry.value)
    const pending = this.read(directory).then(
      value => {
        this.entries.set(directory, { at: this.now(), value })
        return value
      },
      () => {
        const value: GitSyncResult = { ok: false, reason: "unavailable" }
        this.entries.set(directory, { at: this.now(), value })
        return value
      },
    )
    this.entries.set(directory, { at: entry?.at ?? 0, value: entry?.value, pending })
    // Bounded: the oldest directories go first.
    while (this.entries.size > this.max) this.entries.delete(this.entries.keys().next().value!)
    return pending
  }
}

/** The window's check of the server's answer. */
export function parseGitSync(value: unknown): GitSyncResult | undefined {
  if (typeof value !== "object" || value === null) return undefined
  const v = value as Record<string, unknown>
  if (v.ok === false) return { ok: false, reason: v.reason === "no-upstream" ? "no-upstream" : "unavailable" }
  const s = v.sync as Record<string, unknown> | undefined
  if (v.ok !== true || !s) return undefined
  const n = (x: unknown) => (typeof x === "number" && Number.isInteger(x) && x >= 0 && x < 1e7 ? x : undefined)
  const ahead = n(s.ahead)
  const behind = n(s.behind)
  if (ahead === undefined || behind === undefined) return undefined
  return { ok: true, sync: { ahead, behind, upstream: typeof s.upstream === "string" ? s.upstream.slice(0, 200) : undefined } }
}
