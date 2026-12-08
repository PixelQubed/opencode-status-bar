/**
 * Server part: runs the telemetry service (src/telemetry/service.ts) and connects it to OpenCode. It observes the
 * headers and socket frames of model responses OpenCode already receives, the steps and retries OpenCode records, and
 * OpenCode's account switches; it never sends a model request, never reads a body, never changes a response, frame or
 * retry decision, and never throws into OpenCode: every observer is wrapped. The only requests it makes are the
 * documented usage reads in core/endpoints.ts (with the key OpenCode already holds) and, when the user turns them on,
 * the local tools in core/tools.ts.
 */
import { Plugin } from "@opencode/plugin"
import { spawn } from "node:child_process"
import { accessSync, constants, readdirSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { resolveCodex, type CodexFs } from "./core/codex-path"
import { json } from "./core/json"
import type { ToolSource } from "./core/tools"
import { STATUS_BAR_ID, StatusRpc } from "./rpc"
import { GitSyncCache, acceptableDirectory, readGitSync } from "./core/git-sync"
import { TelemetryService, type Connection, type ServiceDeps } from "./telemetry/service"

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

/** A local tool's executable: the location the user gave, else its environment override, else a name on PATH. */
function binary(tool: ToolSource, codexPath: string): string | undefined {
  // A location the user gave wins; if it holds nothing runnable the tool reports "not installed" rather than quietly
  // using another Codex.
  if (tool.id === "codex" && codexPath) {
    const found = resolveCodex(codexPath, codexFs)
    return found && accessible(found) ? found : undefined
  }
  const named = process.env[tool.binaryEnv]
  if (named) return accessible(named) ? named : undefined
  for (const dir of (process.env.PATH ?? "").split(delimiter)) {
    if (!dir) continue
    for (const name of tool.binaries) if (accessible(join(dir, name))) return join(dir, name)
    // An npm-installed Codex is a `.cmd` shim, which cannot be run without a shell; its real executable sits in the
    // package next to it.
    if (tool.id === "codex") {
      const found = codexNative(dir)
      if (found) return found
    }
  }
  return undefined
}

/** No shell, a temporary working directory, a hard timeout; a tool that speaks over standard input is stopped once it has answered. */
const run: ServiceDeps["run"] = (file, args, env, io) =>
  new Promise<string>((resolve, reject) => {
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
    if (io?.input) for (const line of io.input) child.stdin.write(`${line}\n`)
    else child.stdin.end()
  })

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export default Plugin.define({
  id: STATUS_BAR_ID,
  async setup(ctx) {
    const capture = ctx.options.capture !== false
    let emit: (revision: number) => void = () => undefined

    const connection = (c: Awaited<ReturnType<typeof ctx.integration.connection.active>>): Connection | undefined =>
      !c ? undefined : c.type === "credential" ? { type: "credential", id: c.id, label: c.label, method: c.method } : { type: "env", name: c.name }

    const service = new TelemetryService(
      {
        load: key => ctx.storage.get(key),
        save: async (key, value) => void (await ctx.storage.set(key, value as never)),
        providers: async () =>
          (await ctx.provider.list()).data.map(p => {
            const settings = (p.settings ?? {}) as Record<string, unknown>
            return { id: p.id, integrationID: p.integrationID, activation: p.activation, baseURL: settings.baseURL ?? settings.baseUrl }
          }),
        integrations: async () => (await ctx.integration.list()).data.map(i => ({ id: i.id, connections: i.connections.length })),
        active: async integrationID => connection(await ctx.integration.connection.active(integrationID)),
        // Resolved from OpenCode's own store inside the server part; it goes nowhere but the documented endpoint.
        secret: async integrationID => {
          const active = await ctx.integration.connection.active(integrationID)
          if (!active) return undefined
          const value = await ctx.integration.connection.resolve(active)
          if (!value) return undefined
          return value.type === "key" ? { type: "key", secret: value.key } : { type: value.type }
        },
        fetch: (url, init) => fetch(url, init),
        binary,
        run,
        now: () => Date.now(),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
        random: () => Math.random(),
        emit: revision => emit(revision),
      },
      capture,
    )
    await service.start()

    const state = () => json(service.state())
    const gitSync = new GitSyncCache(directory => readGitSync((file, args, env) => run(file, args, env), directory), () => Date.now())
    const rpc = await ctx.rpc.register(StatusRpc, {
      state: async () => state(),
      setSources: async input => {
        await service.setSources(input)
        return state()
      },
      refresh: async () => {
        await service.refresh()
        return state()
      },
      gitSync: async input => {
        const directory = isObj(input) ? input.directory : undefined
        if (!acceptableDirectory(directory)) return { ok: false, reason: "unavailable" }
        return json(await gitSync.get(directory))
      },
      history: async input => {
        const providerID = isObj(input) ? input.providerID : undefined
        return typeof providerID === "string" && providerID.length > 0 && providerID.length <= 200 ? json(service.history(providerID)) : {}
      },
      report: async input => ({ accepted: service.report(input) }),
      telemetry: async () => json(service.telemetry()),
      publish: async input => service.publish(input),
      withdraw: async input => service.withdraw(input),
      // 0.1.x windows.
      snapshot: async () => json(service.legacySnapshot()),
      setActive: async input => {
        const given = isObj(input) ? input : {}
        await service.setSources({ tools: given.enabled, codexPath: given.codexPath })
        return json(service.legacySnapshot().active)
      },
      refreshActive: async () => {
        await service.refresh()
        return json(service.legacySnapshot().active)
      },
    })
    emit = revision => void rpc.events.emit("changed", { revision }).catch(() => undefined)

    const registrations: { dispose(): Promise<void> }[] = [rpc]
    if (capture) {
      registrations.push(
        await ctx.session.hook("http.response", input => {
          try {
            service.observeResponse(input.model.providerID, input.response.headers, input.response.status, input.model.id)
          } catch {
            // An observer must never disturb the request it watches.
          }
        }),
        await ctx.session.hook("experimental.ws.receive", input => {
          try {
            service.observeFrame(input.model.providerID, input.frame, input.model.id)
          } catch {
            // As above.
          }
        }),
      )
    }
    registrations.push(
      // Read only: the decision is never changed.
      await ctx.session.hook("retry", input => {
        try {
          service.observeRetry(input.model.providerID, input.error, input.decision.retry ? input.decision.delay : undefined, input.model.id)
        } catch {
          // As above.
        }
      }),
    )

    // Steps (Claude Agent's recorded rate limit) and account changes, until the plugin is disposed.
    const abort = new AbortController()
    void (async () => {
      try {
        const events = ctx.event.subscribe({
          types: ["session.step.ended", "credential.switched", "credential.updated", "integration.updated", "provider.updated"],
          signal: abort.signal,
        })
        for await (const event of events) {
          if (abort.signal.aborted) break
          try {
            const e = event as { type: string; data?: Record<string, unknown> }
            if (e.type === "session.step.ended") service.observeStep(e.data)
            else if (e.type === "credential.switched" || e.type === "credential.updated") void service.accountsChanged(typeof e.data?.integrationID === "string" ? e.data.integrationID : undefined)
            else if (e.type === "integration.updated") void service.accountsChanged()
            else if (e.type === "provider.updated") void service.accountsChanged(undefined, true)
          } catch {
            // One bad event must not end the subscription.
          }
        }
      } catch {
        // The stream ended (the server is stopping, or the plugin was disposed).
      }
    })()

    return async () => {
      abort.abort()
      await service.dispose()
      for (const registration of registrations) await registration.dispose().catch(() => undefined)
    }
  },
})
