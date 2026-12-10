/**
 * Server part: runs the telemetry service (src/telemetry/service.ts) and connects it to OpenCode. It observes the
 * headers and socket frames of model responses OpenCode already receives, the steps and retries OpenCode records, and
 * OpenCode's account switches; it never sends a model request, never reads a body, never changes a response, frame or
 * retry decision, and never throws into OpenCode: every observer is wrapped. The only requests it makes are the
 * documented usage reads in core/endpoints.ts (with the key OpenCode already holds) and the coding-agent CLIs'
 * documented read-only usage interfaces in core/cli.ts (with the CLI's own sign-in).
 */
import { Plugin } from "@opencode/plugin"
import { createHash } from "node:crypto"
import { binary, bridge, run, stamp } from "./cli-host"
import { json } from "./core/json"
import { registerNativeUsage } from "./native-usage-server"
import { STATUS_BAR_ID, StatusRpc } from "./rpc"
import { GitSyncCache, acceptableDirectory, readGitSync } from "./core/git-sync"
import { TelemetryService, type Connection, type ServiceDeps } from "./telemetry/service"
import pkg from "../package.json" with { type: "json" }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v)

export default Plugin.define({
  id: STATUS_BAR_ID,
  async setup(ctx) {
    const capture = ctx.options.capture !== false
    let emit: (revision: number) => void = () => undefined

    type HostConnection = NonNullable<Awaited<ReturnType<typeof ctx.integration.connection.active>>>
    const handles = new WeakMap<Connection, HostConnection>()
    const connection = (value: HostConnection): Connection => {
      const handle: Connection = Object.freeze(value.type === "credential"
        ? { type: "credential", id: value.id, label: value.label, method: value.method }
        : { type: "env", name: value.name })
      handles.set(handle, Object.freeze({ ...value }))
      return handle
    }

    const service = new TelemetryService(
      {
        location: ctx.location.directory,
        load: key => ctx.storage.get(key),
        save: async (key, value) => void (await ctx.storage.set(key, value as never)),
        providers: async () =>
          (await ctx.provider.list()).data.map(p => {
            const settings = (p.settings ?? {}) as Record<string, unknown>
            return { id: p.id, integrationID: p.integrationID, activation: p.activation, baseURL: settings.baseURL ?? settings.baseUrl }
          }),
        integrations: async () => (await ctx.integration.list()).data.map(i => ({ id: i.id, connections: i.connections.length })),
        active: async integrationID => {
          const active = await ctx.integration.connection.active(integrationID)
          return active ? connection(active) : undefined
        },
        // Resolved from OpenCode's own store inside the server part; it goes nowhere but the documented endpoint.
        secret: async (_integrationID, captured) => {
          const handle = handles.get(captured)
          if (!handle) return undefined
          const value = await ctx.integration.connection.resolve(handle)
          if (!value) return undefined
          if (value.type !== "key") return { type: value.type }
          const origin = typeof value.metadata?.server === "string" ? URL.parse(value.metadata.server)?.origin : "https://opencode.ai"
          const nativeConsoleKey = typeof value.metadata?.orgID === "string" && value.metadata.orgID.length > 0
            && (origin === "https://opencode.ai" || origin === "https://console.opencode.ai")
          return { type: "key", secret: value.key, nativeConsoleKey }
        },
        fetch: (url, init) => fetch(url, init),
        binary,
        stamp,
        run,
        hash: text => createHash("sha256").update(text).digest("hex").slice(0, 16),
        bridge,
        version: pkg.version,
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
      prepareBridge: async () => ({ command: (await service.prepareBridge()) ?? null, state: state() }),
      gitSync: async input => {
        const directory = isObj(input) ? input.directory : undefined
        if (!acceptableDirectory(directory)) return { ok: false, reason: "unavailable" }
        return json(await gitSync.get(directory))
      },
      history: async input => {
        const providerID = isObj(input) ? input.providerID : undefined
        const accountKey = isObj(input) ? input.accountKey : undefined
        return typeof providerID === "string" && providerID.length > 0 && providerID.length <= 200 &&
          (accountKey === undefined || (typeof accountKey === "string" && accountKey.length > 0 && accountKey.length <= 400))
          ? json(service.history(providerID, accountKey)) : {}
      },
      report: async input => ({ accepted: isObj(input) && input.kind === "opencode-usage" && input.freshness === "refreshed"
        ? await service.reportBoundNative(input) : service.report(input) }),
      telemetry: async () => json(service.telemetry()),
      publish: async input => service.publish(input),
      withdraw: async input => service.withdraw(input),
      // 0.1.x windows.
      snapshot: async () => json(service.legacySnapshot()),
      setActive: async input => {
        const given = isObj(input) ? input : {}
        await service.setSources({ cli: given.enabled })
        return json(service.legacySnapshot().active)
      },
      refreshActive: async () => {
        await service.refresh()
        return json(service.legacySnapshot().active)
      },
    })
    emit = revision => void rpc.events.emit("changed", { revision }).catch(() => undefined)

    const nativeUsage = await registerNativeUsage(ctx, () => service.nativeGeneration)
    const registrations: { dispose(): Promise<void> }[] = [rpc, nativeUsage]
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
            else if (e.type === "credential.switched" || e.type === "credential.updated") void service.accountsChanged(typeof e.data?.integrationID === "string" ? e.data.integrationID : undefined).catch(() => undefined)
            else if (e.type === "integration.updated") void service.accountsChanged().catch(() => undefined)
            else if (e.type === "provider.updated") void service.accountsChanged(undefined, true).catch(() => undefined)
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
