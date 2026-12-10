/**
 * The server part's side of the coding-agent CLIs (core/cli.ts): finding an executable, running it without a shell
 * under a hard timeout, and the Claude Code bridge's folder. Kept apart from server.ts so qualification runs the same
 * code against the installed CLIs.
 */
import { spawn } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { accessSync, closeSync, constants, copyFileSync, fstatSync, lstatSync, mkdirSync, opendirSync, openSync, readSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"
import { BRIDGE_FILE, BRIDGE_LOCK, BRIDGE_MAX_BYTES, BRIDGE_RECEIPT_FILE, BRIDGE_SCRIPT, CLI_BINARIES, CLI_TIMEOUT_MS, claudeBridgeScript, parseBridge, parseBridgeReceipt, type BridgeDiagnostics, type BridgeInspection, type CliID } from "./core/cli"
import type { ServiceDeps } from "./telemetry/service"

/** A regular file that can be run (on Windows, any file that exists: execute permission is not recorded there). */
const runnable = (path: string) => {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

/**
 * A CLI's executable: its environment override (an absolute path), else a name on PATH, else (Antigravity only) the
 * same install folders the Antigravity ACP plugin falls back to. Script shims (`.cmd`, `.ps1`) are never used: they
 * need a shell.
 */
export function binary(id: CliID): string | undefined {
  const spec = CLI_BINARIES[id]
  const named = process.env[spec.env]?.trim()
  if (named) return isAbsolute(named) && !/\.(cmd|bat|ps1)$/i.test(named) && runnable(named) ? named : undefined
  const names = process.platform === "win32" ? spec.names : spec.names.filter(n => !n.endsWith(".exe"))
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue
    for (const name of names) if (runnable(join(dir, name))) return join(dir, name)
  }
  if (id === "antigravity") {
    const home = process.env.HOME || process.env.USERPROFILE || homedir()
    const extra =
      process.platform === "win32"
        ? [...(process.env.LOCALAPPDATA ? [join(process.env.LOCALAPPDATA, "Programs", "Antigravity", "bin", "agy.exe")] : []), join(home, ".local", "bin", "agy.exe")]
        : [join(home, ".local", "bin", "agy"), join(home, "bin", "agy"), "/opt/homebrew/bin/agy", "/usr/local/bin/agy", "/opt/Antigravity/bin/agy", "/usr/bin/agy"]
    for (const path of extra) if (runnable(path)) return path
  }
  return undefined
}

export const stamp = (file: string) => {
  try {
    const s = statSync(file)
    return `${s.size}:${s.mtimeMs}`
  } catch {
    return undefined
  }
}

/**
 * No shell, a temporary working directory, a hard timeout and an output cap. With `io`, standard input stays open for
 * the exchange and the process is stopped as soon as it is over; otherwise standard input is closed at once.
 */
export const run: ServiceDeps["run"] = (file, args, env, io) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn(file, [...args], { cwd: tmpdir(), windowsHide: true, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"] })
    let out = ""
    let pending = ""
    let settled = false
    const finish = (error?: unknown) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      child.stdin.end()
      child.kill()
      if (error) reject(error)
      else resolve(out)
    }
    const timer = setTimeout(() => finish(Object.assign(new Error("Timed out"), { killed: true })), CLI_TIMEOUT_MS)
    child.on("error", finish)
    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString("utf8")
      out += text
      if (out.length > 1024 * 1024) return finish(new Error("Output too large"))
      if (!io) return
      pending += text
      const lines = pending.split(/\r?\n/)
      pending = lines.pop() ?? ""
      for (const line of lines) {
        if (!line.trim()) continue
        const answer = io.reply(line)
        if (answer.done) return finish()
        for (const next of answer.send) child.stdin.write(`${next}\n`)
      }
    })
    child.on("close", code => (code === 0 || io ? finish() : finish(Object.assign(new Error(`Exit ${code}`), { code }))))
    child.stdin.on("error", () => undefined)
    if (io) for (const line of io.first) child.stdin.write(`${line}\n`)
    else child.stdin.end()
  })

/** Where the Claude Code bridge and the figures it writes live: this plugin's own state folder. */
const bridgeDir = () => join(process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"), "opencode-status-bar")

const LEGACY_WRITER = "75653286718bf85f7850dd8f2f9b9b69fa28f9cd959ece31c58cedeb6a41fccd"
const currentWriter = claudeBridgeScript()
const BRIDGE_LOCK_GRACE_MS = 30_000
type ReadBridgeFile = { state: "missing" | "unreadable" } | { state: "readable"; text: string }

function readBridgeFile(file: string): ReadBridgeFile {
  let fd: number | undefined
  try {
    if (!lstatSync(file).isFile()) return { state: "unreadable" }
    fd = openSync(file, "r")
    if (!fstatSync(fd).isFile()) return { state: "unreadable" }
    const buffer = Buffer.alloc(BRIDGE_MAX_BYTES + 1)
    const length = readSync(fd, buffer, 0, buffer.length, 0)
    return length > BRIDGE_MAX_BYTES ? { state: "unreadable" } : { state: "readable", text: buffer.toString("utf8", 0, length) }
  } catch (error) {
    return { state: (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable" }
  } finally {
    if (fd !== undefined) try { closeSync(fd) } catch { /* The result only concerns the bytes read. */ }
  }
}

function writerState(file: ReadBridgeFile): BridgeDiagnostics["writer"] {
  if (file.state !== "readable") return file.state
  if (file.text === currentWriter) return "current"
  return createHash("sha256").update(file.text).digest("hex") === LEGACY_WRITER ? "legacy" : "unrecognised"
}

function bridgeCommand(script: string): string {
  if (!isAbsolute(script) || /[\u0000-\u001f]/.test(script)) throw new Error("The bridge path is not an absolute command path")
  if (process.platform === "win32") {
    if (/["%!]/.test(script)) throw new Error("The bridge path cannot be quoted safely")
    return `node "${script.replace(/\\/g, "/")}"`
  }
  return `node "${script.replace(/["\\$`]/g, "\\$&")}"`
}

type BridgeLock = { state: "recoverable"; marker: string } | { state: "unresolved" }

function abandonedBridgeLock(directory: string): BridgeLock | undefined {
  const path = join(directory, BRIDGE_LOCK)
  try {
    const stat = lstatSync(path)
    if (!stat.isDirectory()) return { state: "unresolved" }
    if (Date.now() - stat.mtimeMs <= BRIDGE_LOCK_GRACE_MS) return undefined
    const dir = opendirSync(path)
    let owner
    try {
      owner = dir.readSync()
      if (!owner?.isFile() || dir.readSync() !== null) return { state: "unresolved" }
    } finally {
      dir.closeSync()
    }
    const match = /^owner-(\d{1,10})-[0-9a-f-]{36}$/.exec(owner.name)
    if (!match || Number(match[1]) === 0) return { state: "unresolved" }
    try {
      // Signal zero checks existence. A live or inaccessible process still owns this marker.
      process.kill(Number(match[1]), 0)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") return { state: "recoverable", marker: join(path, owner.name) }
    }
    return { state: "unresolved" }
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? undefined : { state: "unresolved" }
  }
}

function recoverBridgeLock(directory: string) {
  const lock = abandonedBridgeLock(directory)
  if (!lock || lock.state !== "recoverable") return
  try {
    // The process is gone. Only the caller that removes its unique marker may remove the directory.
    unlinkSync(lock.marker)
    rmdirSync(join(directory, BRIDGE_LOCK))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
}

type ClaudeBridge = ServiceDeps["bridge"] & {
  inspect(): Promise<BridgeInspection>
}

export function createClaudeBridge(directory: () => string): ClaudeBridge {
  return {
    read: async () => {
      const file = readBridgeFile(join(directory(), BRIDGE_FILE))
      return file.state === "readable" ? file.text : file.state === "unreadable" ? "" : undefined
    },
    inspect: async () => {
      const dir = directory()
      const file = readBridgeFile(join(dir, BRIDGE_FILE))
      const text = file.state === "readable" ? file.text : undefined
      const sample = text !== undefined && parseBridge(text).reason === "unreadable" ? "unreadable" : file.state
      const diagnostic = readBridgeFile(join(dir, BRIDGE_RECEIPT_FILE))
      const value = diagnostic.state === "readable" ? parseBridgeReceipt(diagnostic.text) : undefined
      const lock = abandonedBridgeLock(dir)
      let command: string | undefined
      try { command = bridgeCommand(join(dir, BRIDGE_SCRIPT)) } catch { /* An unreadable command path cannot be verified. */ }
      return {
        text,
        command,
        diagnostics: {
          writer: writerState(readBridgeFile(join(dir, BRIDGE_SCRIPT))),
          sample,
          receipt: value ? { state: "readable", value } : { state: diagnostic.state === "missing" ? "missing" : "unreadable" },
          ...(lock ? { lock: lock.state } : {}),
        },
      }
    },
    /** Only the explicit user action calls prepare. Leave custom or uninspectable scripts in place. */
    prepare: async (expectedCommand?: string) => {
      const dir = directory()
      const script = join(dir, BRIDGE_SCRIPT)
      const command = bridgeCommand(script)
      if (expectedCommand !== undefined && expectedCommand !== command) throw new Error("The saved bridge command belongs to another state folder")
      const before = writerState(readBridgeFile(script))
      if (before === "current") {
        recoverBridgeLock(dir)
        return command
      }
      if (before !== "missing" && before !== "legacy") throw new Error("The existing bridge script is not a recognised generated writer")

      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const temp = script + ".tmp-" + randomUUID()
      try {
        writeFileSync(temp, currentWriter, { flag: "wx", mode: 0o600 })
        const matched = writerState(readBridgeFile(script))
        if (matched === "current") return command
        if (matched !== before) throw new Error("The bridge writer changed during preparation")
        if (matched === "missing") copyFileSync(temp, script, constants.COPYFILE_EXCL)
        else renameSync(temp, script)
        return command
      } finally {
        try { unlinkSync(temp) } catch { /* The destination is already installed or the operation failed. */ }
      }
    },
  }
}

export const bridge = createClaudeBridge(bridgeDir)

