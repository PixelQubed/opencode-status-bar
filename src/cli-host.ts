/**
 * The server part's side of the coding-agent CLIs (core/cli.ts): finding an executable, running it without a shell
 * under a hard timeout, and the Claude Code bridge's folder. Kept apart from server.ts so qualification runs the same
 * code against the installed CLIs.
 */
import { spawn } from "node:child_process"
import { accessSync, constants, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { delimiter, isAbsolute, join } from "node:path"
import { BRIDGE_FILE, BRIDGE_MAX_BYTES, BRIDGE_SCRIPT, CLI_BINARIES, CLI_TIMEOUT_MS, claudeBridgeScript, type CliID } from "./core/cli"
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
export const bridge: ServiceDeps["bridge"] = {
  read: async () => {
    try {
      const file = join(bridgeDir(), BRIDGE_FILE)
      if (statSync(file).size > BRIDGE_MAX_BYTES) return "x".repeat(BRIDGE_MAX_BYTES + 1)
      return readFileSync(file, "utf8")
    } catch {
      return undefined
    }
  },
  prepare: async () => {
    mkdirSync(bridgeDir(), { recursive: true })
    const script = join(bridgeDir(), BRIDGE_SCRIPT)
    writeFileSync(script, claudeBridgeScript())
    return `node "${script.replace(/\\/g, "/")}"`
  },
}

