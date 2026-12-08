/**
 * Server part: runs the telemetry service (src/telemetry/service.ts) and connects it to OpenCode. It observes the
 * headers and socket frames of model responses OpenCode already receives, the steps and retries OpenCode records, and
 * OpenCode's account switches; it never sends a model request, never reads a body, never changes a response, frame or
 * retry decision, and never throws into OpenCode: every observer is wrapped. The only requests it makes are the
 * documented usage reads in core/endpoints.ts (with the key OpenCode already holds), and two local, read-only Git
 * commands for a branch's commits ahead and behind when the branch widget asks for them (core/git-sync.ts).
 */
import { Plugin } from "@opencode/plugin"
import { spawn } from "node:child_process"
import { tmpdir } from "node:os"
import { json } from "./core/json"
import { STATUS_BAR_ID, StatusRpc } from "./rpc"
import { GitSyncCache, acceptableDirectory, readGitSync } from "./core/git-sync"
import { TelemetryService, type Connection } from "./telemetry/service"

/** Runs Git for the branch's ahead and behind: no shell, a temporary working directory, a hard timeout, bounded output. */
const run = (file: string, args: readonly string[], env: Record<string, string | undefined>) =>
  new Promise<string>((resolve, reject) => {
    const child = spawn(file, [...args], { cwd: tmpdir(), windowsHide: true, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "ignore"] })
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
      if (out.length > 1024 * 1024) finish(new Error("Output too large"))
    })
    child.on("close", code => (code === 0 ? finish() : finish(Object.assign(new Error(`Exit ${code}`), { code }))))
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
      // Local tools are gone (1.1.0): the switch of 0.1.x windows stays off and changes nothing.
      setActive: async () => json(service.legacySnapshot().active),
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
