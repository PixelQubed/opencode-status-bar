/**
 * Where the Codex CLI is, when the user says so. The setting accepts the executable itself or the folder it lives in
 * (its own folder, a `bin` folder beside it, or an npm global folder that holds `node_modules/@openai/codex`).
 * Pure: the file system is passed in, so the lookup is tested without one.
 */

export const MAX_CODEX_PATH = 400

/** What the user typed, made safe to store: trimmed, outer quotes removed, control characters dropped, bounded. */
export const cleanCodexPath = (value: unknown): string => {
  if (typeof value !== "string") return ""
  // eslint-disable-next-line no-control-regex
  let text = value.replace(/[\u0000-\u001f\u007f]/g, "").trim()
  if (text.length >= 2 && (text[0] === '"' || text[0] === "'") && text[text.length - 1] === text[0]) text = text.slice(1, -1).trim()
  return text.slice(0, MAX_CODEX_PATH)
}

/** Whether a path is absolute on Windows (drive or UNC) or POSIX. A relative path is never run. */
export const isAbsolutePath = (path: string) => /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/")

export interface CodexFs {
  /** What the path is, or undefined when it does not exist or cannot be run/read. */
  readonly kind: (path: string) => "file" | "dir" | undefined
  readonly join: (...parts: string[]) => string
  readonly dirname: (path: string) => string
  /** The native executable inside an npm install under `dir` (see server.ts). */
  readonly native: (dir: string) => string | undefined
  readonly windows: boolean
}

/** The executable for a configured location, or undefined when nothing runnable is there. */
export const resolveCodex = (configured: string, fs: CodexFs): string | undefined => {
  const path = cleanCodexPath(configured)
  if (!path || !isAbsolutePath(path)) return undefined
  const kind = fs.kind(path)
  if (kind === "file") {
    // An npm shim (codex.cmd, codex.ps1) cannot be run without a shell; the real executable sits in the package beside it.
    if (/\.(cmd|bat|ps1)$/i.test(path)) return fs.native(fs.dirname(path))
    return path
  }
  if (kind !== "dir") return undefined
  const exe = fs.windows ? "codex.exe" : "codex"
  for (const candidate of [fs.join(path, exe), fs.join(path, "bin", exe)]) if (fs.kind(candidate) === "file") return candidate
  return fs.native(path) ?? fs.native(fs.dirname(path))
}
