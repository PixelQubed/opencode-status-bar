/**
 * Server part: observes the allowance headers and socket frames of model responses OpenCode already receives, and
 * serves the latest figures to the window. It never sends a model request, never reads a body, never changes a
 * response or frame, and never throws into OpenCode: every observer is wrapped. The only requests it ever makes are
 * the opt-in, allowlisted usage reads in `active.ts`, which stay off until the user turns them on.
 */
import { Plugin } from "@opencode/plugin"
import { readFrame } from "./core/frames"
import { headerMap, readHeaders } from "./core/headers"
import { SeenCounter } from "./core/seen"
import { ActiveReader } from "./active"
import { spawn } from "node:child_process"
import { accessSync, constants, readdirSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { cleanCodexPath, resolveCodex, type CodexFs } from "./core/codex-path"
import { json } from "./core/json"
import { Tracker } from "./core/tracker"
import { STATUS_BAR_ID, StatusRpc } from "./rpc"

const STORAGE_KEY = "allowances.v1"
const ACTIVE_KEY = "active.v1"
const accessible = (path: string) => {
  try {
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}
/**
 * The native Codex executable inside an npm install: `dir` is the npm global folder (with `node_modules/@openai/codex`
 * in it) or the `@openai/codex` package folder itself.
 */
const codexNative = (dir: string): string | undefined => {
  for (const scope of [join(dir, "node_modules", "@openai", "codex", "node_modules", "@openai"), join(dir, "node_modules", "@openai")]) {
    try {
      for (const platform of readdirSync(scope)) {
        if (!platform.startsWith("codex-")) continue
        const vendor = join(scope, platform, "vendor")
        for (const triple of readdirSync(vendor)) {
          const exe = join(vendor, triple, "bin", process.platform === "win32" ? "codex.exe" : "codex")
          if (accessible(exe)) return exe
        }
      }
    } catch {
      // Not an npm install here.
    }
  }
  return undefined
}
const codexFs: CodexFs = {
  kind: path => {
    try {
      const stat = statSync(path)
      return stat.isDirectory() ? "dir" : stat.isFile() ? "file" : undefined
    } catch {
      return undefined
    }
  },
  join,
  dirname,
  native: codexNative,
  windows: process.platform === "win32",
}
const SAVE_DELAY_MS = 2000
const ANNOUNCE_DELAY_MS = 1000

export default Plugin.define({
  id: STATUS_BAR_ID,
  async setup(ctx) {
    const capture = ctx.options.capture !== false
    let saved: unknown
    try {
      saved = await ctx.storage.get(STORAGE_KEY)
    } catch {
      saved = undefined
    }
    const tracker = new Tracker(saved)
    const seen = new SeenCounter()

    let activeSaved: unknown
    try {
      activeSaved = await ctx.storage.get(ACTIVE_KEY)
    } catch {
      activeSaved = undefined
    }
    // Where the user says the Codex CLI is (empty: look it up from the environment and PATH).
    let codexPath = cleanCodexPath((activeSaved as { codexPath?: unknown } | undefined)?.codexPath)
    let rpcRef: { events: { emit(name: "changed", value: { revision: number }): Promise<unknown> } } | undefined
    const active = new ActiveReader({
      // The credential is resolved from OpenCode's own store inside the server part and goes nowhere but the request.
      credential: async integrationID => {
        const connection = await ctx.integration.connection.active(integrationID)
        if (!connection) return undefined
        const value = (await ctx.integration.connection.resolve(connection)) as { type: string; key?: string; access?: string; expires?: number; metadata?: Record<string, unknown> } | undefined
        if (!value) return undefined
        if (value.type === "key" && typeof value.key === "string") return { type: "key", secret: value.key }
        if (value.type === "oauth" && typeof value.access === "string") return { type: "oauth", secret: value.access, expires: value.expires, metadata: value.metadata }
        return undefined
      },
      fetch: (url, init) => fetch(url, init),
      present: async providerID => {
        const record = (await ctx.provider.get({ providerID } as never).catch(() => undefined)) as { settings?: Record<string, unknown> } | undefined
        return record ? { settings: record.settings } : undefined
      },
      binary: source => {
        // A location the user gave wins; if it holds nothing runnable the source reports "not found" rather than
        // quietly using another Codex.
        if (source.id === "codex" && codexPath) {
          const found = resolveCodex(codexPath, codexFs)
          return found && accessible(found) ? found : undefined
        }
        const named = process.env[source.binaryEnv]
        if (named) return accessible(named) ? named : undefined
        for (const dir of (process.env.PATH ?? "").split(delimiter)) {
          if (!dir) continue
          for (const name of source.binaries) if (accessible(join(dir, name))) return join(dir, name)
          // An npm-installed Codex is a `.cmd` shim, which cannot be run without a shell; its real executable sits in
          // the package next to it.
          if (source.id === "codex") {
            const found = codexNative(dir)
            if (found) return found
          }
        }
        return undefined
      },
      run: (file, args, env, io) =>
        new Promise<string>((resolve, reject) => {
          // No shell, a temporary working directory, a hard timeout. A tool that speaks over standard input (Codex's
          // app-server) is sent its messages and stopped as soon as it has answered; any other has its input closed.
          const child = spawn(file, [...args], { cwd: tmpdir(), windowsHide: true, env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "ignore"] })
          let out = ""
          let settled = false
          const finish = (error?: unknown) => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            child.kill()
            if (error) reject(error)
            else resolve(out)
          }
          const timer = setTimeout(() => finish(Object.assign(new Error("Timed out"), { killed: true })), 10_000)
          child.on("error", finish)
          child.stdout.on("data", (chunk: Buffer) => {
            out += chunk.toString("utf8")
            if (out.length > 1024 * 1024) return finish(new Error("Output too large"))
            if (io?.done?.(out)) finish()
          })
          child.on("close", code => (code === 0 || io?.done ? finish() : finish(Object.assign(new Error(`Exit ${code}`), { code }))))
          child.stdin.on("error", () => undefined)
          if (io?.input) for (const line of io.input) child.stdin.write(`${line}
`)
          else child.stdin.end()
        }),
      now: () => Date.now(),
      observe: (providerID, windows, now) => void tracker.observe(providerID, { windows }, now),
      changed: () => void rpcRef?.events.emit("changed", { revision: tracker.revision }).catch(() => undefined),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    })
    active.setEnabled((activeSaved as { enabled?: unknown } | undefined)?.enabled === true)
    
    const activeState = () => ({
      enabled: active.enabled,
      results: active.status(),
      codexPath,
      codexFound: active.hasBinary("codex"),
    })

    const rpc = await ctx.rpc.register(StatusRpc, {
      snapshot: async () => json({ ...tracker.snapshot(capture, Date.now()), seen: seen.list(), active: activeState() }),
      setActive: async input => {
        const given = (input ?? {}) as { enabled?: unknown; codexPath?: unknown }
        if (typeof given.enabled === "boolean") active.setEnabled(given.enabled)
        const moved = typeof given.codexPath === "string" && cleanCodexPath(given.codexPath) !== codexPath
        if (typeof given.codexPath === "string") codexPath = cleanCodexPath(given.codexPath)
        await ctx.storage.set(ACTIVE_KEY, { enabled: active.enabled, codexPath } as never).catch(() => undefined)
        // A new location is tried at once, so the settings page can say whether the CLI was found.
        if (moved && active.enabled) await active.refresh(true).catch(() => undefined)
        return json(activeState())
      },
      refreshActive: async () => {
        await active.refresh()
        return json(activeState())
      },
    })
    rpcRef = rpc

    // Announce at most once a second, with the newest revision, however many responses arrive: every open window
    // reads the snapshot on each announcement.
    let announce: ReturnType<typeof setTimeout> | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const stop = tracker.onChange(() => {
      if (!announce) {
        announce = setTimeout(() => {
          announce = undefined
          void rpc.events.emit("changed", { revision: tracker.revision }).catch(() => undefined)
        }, ANNOUNCE_DELAY_MS)
      }
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        void ctx.storage.set(STORAGE_KEY, tracker.serialize(Date.now()) as never).catch(() => undefined)
      }, SAVE_DELAY_MS)
    })

    const registrations: { dispose(): Promise<void> }[] = [rpc]
    if (capture) {
      registrations.push(
        await ctx.session.hook("http.response", input => {
          try {
            const now = Date.now()
            const reading = readHeaders(input.response.headers, { now, status: input.response.status, model: input.model.id })
            const matched = tracker.observe(input.model.providerID, reading, now)
            seen.response(input.model.providerID, headerMap(input.response.headers).keys(), matched, now)
          } catch {
            // An observer must never disturb the request it watches.
          }
        }),
        await ctx.session.hook("experimental.ws.receive", input => {
          try {
            const now = Date.now()
            const reading = readFrame(input.frame, { now, model: input.model.id })
            const matched = reading ? tracker.observe(input.model.providerID, reading, now) : false
            seen.frame(input.model.providerID, matched, now)
          } catch {
            // As above.
          }
        }),
      )
    }

    return async () => {
      active.dispose()
      stop()
      if (announce) clearTimeout(announce)
      if (timer) clearTimeout(timer)
      await ctx.storage.set(STORAGE_KEY, tracker.serialize(Date.now()) as never).catch(() => undefined)
      for (const registration of registrations) await registration.dispose().catch(() => undefined)
    }
  },
})
