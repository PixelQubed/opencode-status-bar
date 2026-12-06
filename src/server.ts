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
import { execFile } from "node:child_process"
import { accessSync, constants } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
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
        const named = process.env[source.binaryEnv]
        if (named) return accessible(named) ? named : undefined
        for (const dir of (process.env.PATH ?? "").split(delimiter)) {
          if (!dir) continue
          for (const name of source.binaries) if (accessible(join(dir, name))) return join(dir, name)
        }
        return undefined
      },
      run: (file, args, env) =>
        new Promise<string>((resolve, reject) => {
          const child = execFile(file, [...args], { cwd: tmpdir(), windowsHide: true, timeout: 10_000, killSignal: "SIGKILL", maxBuffer: 1024 * 1024, env: { ...process.env, ...env } }, (error, stdout) => (error ? reject(error) : resolve(stdout)))
          // A command-line tool that waits on stdin would hang; close it.
          child.stdin?.end()
        }),
      now: () => Date.now(),
      observe: (providerID, windows, now) => void tracker.observe(providerID, { windows }, now),
      changed: () => void rpcRef?.events.emit("changed", { revision: tracker.revision }).catch(() => undefined),
      setTimeout: (fn, ms) => setTimeout(fn, ms),
      clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
    })
    active.setEnabled((activeSaved as { enabled?: unknown } | undefined)?.enabled === true)
    const activeState = () => ({ enabled: active.enabled, results: active.status() })

    const rpc = await ctx.rpc.register(StatusRpc, {
      snapshot: async () => ({ ...tracker.snapshot(capture, Date.now()), seen: seen.list(), active: activeState() }) as unknown as Record<string, unknown>,
      setActive: async input => {
        active.setEnabled((input as { enabled?: unknown } | null)?.enabled === true)
        await ctx.storage.set(ACTIVE_KEY, { enabled: active.enabled } as never).catch(() => undefined)
        return activeState() as unknown as Record<string, unknown>
      },
      refreshActive: async () => {
        await active.refresh()
        return activeState() as unknown as Record<string, unknown>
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
