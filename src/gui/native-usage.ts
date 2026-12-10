import { createKeyed, type ServerRef } from "@opencode/plugin/gui"
import type { RpcClient } from "@opencode/client/promise/api"
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js"
import { json } from "../core/json"
import type { UsageRefresh } from "../core/prefs"
import { budgetLabel, OPENCODE_PROVIDER, readUsageLimits } from "../core/sources"
import { StatusRpc } from "../rpc"
import { NativeUsageRpc } from "../native-usage-rpc"
import type { PermitAnswer, Reading, RefreshIntent } from "../telemetry/native-usage-coordinator"

type Route = {
  readonly server: ServerRef
  readonly options: { readonly location?: { readonly directory: string }; readonly signal: AbortSignal }
  readonly rpc: RpcClient<typeof StatusRpc>
}

type Binding = { readonly key: string; readonly directory: string }

export function createNativeUsage(input: {
  readonly route: Accessor<Route | undefined>
  readonly generation: Accessor<string | undefined>
  readonly policy: Accessor<UsageRefresh>
  trackInterval(fn: () => void, ms: number): () => void
}) {
  const [usageSynced, setUsageSynced] = createSignal<number | undefined>()
  const [unavailable, setUnavailable] = createSignal<"unsupported" | "unavailable" | undefined>()
  const cached = createMemo(() => {
    const route = input.route()
    if (!route) return undefined
    try {
      const location = route.options.location
      const data = route.server.data.location
      const directory = data.info(location as never)?.directory ?? location?.directory
      return data.usage.limits(directory ? { directory } as never : undefined)
    } catch {
      return undefined
    }
  })
  // This output is only for a separately labelled detail caption/card. It never enters current gauges or history.
  const cachedHint = createMemo(() => nativeCacheHint(cached()))
  const selected = createMemo(() => {
    const route = input.route()
    const generation = input.generation()
    return route && generation ? { route, generation } : undefined
  }, undefined, { equals: (a, b) => a?.route === b?.route && a?.generation === b?.generation })

  let perform: ((intent: RefreshIntent) => Promise<void>) | undefined
  createKeyed(selected, selection => {
    const { route, generation } = selection
    const abort = new AbortController()
    const signal = AbortSignal.any([abort.signal, route.options.signal])
    const scopedOptions = { ...route.options, signal }
    let pending: Promise<void> | undefined

    const current = () => selected() === selection && !signal.aborted
    const fetchOnce = async (intent: RefreshIntent) => {
      // The same host-authenticated client is used for the origin lookup, the default arbiter, and the direct read.
      const client = route.server.client
      const native = client.rpc(NativeUsageRpc)
      const binding = await native.binding({ generation }, scopedOptions) as Binding | undefined
      if (!current()) return
      if (!binding?.key || !binding.directory) {
        setUnavailable("unavailable")
        return
      }
      const { key, directory } = binding
      const permit = await native.acquire({ key, intent }, { signal }) as PermitAnswer
      if (!current()) return
      const report = async (reading: Reading) => {
        if (!current()) return
        // Recheck the local generation and handle on both leader and follower before publishing the same evidence time.
        const again = await native.binding({ generation }, scopedOptions) as Binding | undefined
        if (!current() || again?.key !== key || again.directory !== directory) return
        const result = await route.rpc.report({
          kind: "opencode-usage", freshness: "refreshed", generation, nativeKey: key, observedAt: reading.observedAt, limits: json(reading.limits),
        }, scopedOptions) as { accepted?: boolean }
        if (current() && result.accepted) setUsageSynced(reading.observedAt)
      }
      if (permit.kind === "shared") return report(permit.reading)
      if (permit.kind !== "granted") {
        if (permit.kind === "unavailable") setUnavailable("unavailable")
        return
      }

      let outcome: "abandoned" | "error" = "abandoned"
      let completed = false
      try {
        const response = await client.experimental.usage.limits({ location: { directory } }, {
          signal: AbortSignal.any([signal, AbortSignal.timeout(17_000)]),
        })
        if (!current() || response.location.directory !== directory) return
        const again = await native.binding({ generation }, scopedOptions) as Binding | undefined
        if (!current() || again?.key !== key || again.directory !== directory) return
        const reading = await native.complete({
          key, permit: permit.permit, kind: "refreshed", limits: json(response.data),
        }, { signal }) as Reading | undefined
        completed = true
        if (reading && typeof reading.observedAt === "number") await report(reading)
        else if (current()) setUnavailable("unavailable")
      } catch (error) {
        if (current()) {
          outcome = "error"
          setUnavailable(unavailableReason(error))
        }
      } finally {
        // Return the permit to the captured arbiter. The failed-attempt cooldown still applies. If this window
        // disappears before cleanup can reach that server, the arbiter expires the permit on its own.
        if (!completed) await native.complete({ key, permit: permit.permit, kind: outcome }, { signal: AbortSignal.timeout(2_000) }).catch(() => undefined)
      }
    }
    const refresh = (intent: RefreshIntent) => {
      if (!pending) {
        setUnavailable(undefined)
        pending = fetchOnce(intent).catch(error => {
          if (current()) setUnavailable(unavailableReason(error))
        }).finally(() => { pending = undefined })
      }
      return pending
    }
    perform = refresh
    setUsageSynced(undefined)
    setUnavailable(undefined)

    createKeyed(() => {
      if (input.policy() !== "auto") return undefined
      const integrations = route.server.data.location.integration.list(route.options.location as never)
      return integrations?.some(integration => integration.id === OPENCODE_PROVIDER && integration.connections.length > 0) || undefined
    }, () => {
      const due = () => { void refresh("due") }
      if (!cached()) due()
      onCleanup(input.trackInterval(due, 5 * 60_000))
    })
    onCleanup(() => {
      abort.abort()
      if (perform === refresh) {
        perform = undefined
        setUsageSynced(undefined)
        setUnavailable(undefined)
      }
    })
  })

  return {
    usageSynced,
    cachedHint,
    unavailable,
    refreshOpencode: () => perform?.("explicit") ?? Promise.resolve(),
    refreshOpencodeOnOpen: () => { if (input.policy() === "open") void perform?.("due") },
  }
}

function unavailableReason(error: unknown): "unsupported" | "unavailable" {
  return typeof error === "object" && error !== null && "type" in error
    && (error.type === "rpc.unavailable" || error.type === "rpc.method_not_found") ? "unsupported" : "unavailable"
}

export interface NativeCacheHint {
  readonly workspace: string
  readonly meters: readonly { readonly kind: "rolling" | "weekly" | "monthly"; readonly usedPercent: number }[]
  readonly budgets: readonly { readonly label: string; readonly spent: number; readonly limit: number }[]
}

function nativeCacheHint(raw: unknown): NativeCacheHint | undefined {
  const value = readUsageLimits(raw)
  if (!value?.workspace) return undefined
  const workspace = value.workspace.name || value.workspace.id
  const meters = (["rolling", "weekly", "monthly"] as const).flatMap(kind => {
    const meter = value.go?.[kind]
    return meter ? [{ kind, usedPercent: meter.percent }] : []
  })
  const budgets = (value.budgets ?? []).slice(0, 8).map(budget => ({ label: budgetLabel(budget), spent: budget.spent, limit: budget.limit }))
  return meters.length || budgets.length ? { workspace, meters, budgets } : undefined
}
