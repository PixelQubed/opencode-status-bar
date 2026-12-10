import type { Context } from "@opencode/plugin/promise/plugin"
import { randomUUID } from "node:crypto"
import { json } from "./core/json"
import { OPENCODE_PROVIDER, readUsageLimits } from "./core/sources"
import { NativeUsageRpc } from "./native-usage-rpc"
import { NativeUsageCoordinator, nativeConnectionKey } from "./telemetry/native-usage-coordinator"

export async function registerNativeUsage(ctx: Context, generation: () => string | undefined) {
  const coordinator = new NativeUsageCoordinator({
    now: Date.now,
    setTimeout: (fn, milliseconds) => setTimeout(fn, milliseconds),
    clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  }, randomUUID)
  const activeKey = async () => nativeConnectionKey(await ctx.integration.connection.active(OPENCODE_PROVIDER))

  const registration = await ctx.rpc.register(NativeUsageRpc, {
    binding: async input => {
      if (!object(input) || typeof input.generation !== "string" || generation() !== input.generation) return {}
      const key = await activeKey()
      if (!key || generation() !== input.generation) return {}
      return { key, directory: ctx.location.directory }
    },
    acquire: async (input, call) => {
      if (!object(input) || typeof input.key !== "string" || (input.intent !== "explicit" && input.intent !== "due")) return { kind: "unavailable" }
      if (await activeKey() !== input.key) return { kind: "unavailable" }
      return json(await coordinator.acquire(input.key, input.intent, call.signal))
    },
    complete: async input => {
      if (!object(input) || typeof input.key !== "string" || typeof input.permit !== "string") return {}
      if (input.kind === "refreshed" && await activeKey() === input.key) {
        const limits = readUsageLimits(input.limits)
        if (limits !== undefined) {
          return json(coordinator.complete(input.key, input.permit, { kind: "refreshed", limits }) ?? {})
        }
      }
      coordinator.complete(input.key, input.permit, { kind: input.kind === "abandoned" ? "abandoned" : "error" })
      return {}
    },
  })
  const stopping = new AbortController()
  void (async () => {
    try {
      for await (const event of ctx.event.subscribe({ types: ["credential.updated", "credential.switched"], signal: stopping.signal })) {
        if (event.data.integrationID === OPENCODE_PROVIDER) coordinator.invalidate()
      }
    } finally {
      coordinator.dispose()
    }
  })().catch(() => undefined)
  return { dispose: async () => { stopping.abort(); coordinator.dispose(); await registration.dispose() } }
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value)
