import type { Plugin } from "@opencode/plugin/tui"
import { contextUsage, observedModel } from "../core/session-stats"

type Messages = ReturnType<Plugin.Context["data"]["session"]["message"]["list"]>

// The TUI loader supplies the cached messages but not the Desktop client/solid module.
// A revert can refer to a boundary outside the cached page. In that case the usage is unknown.
export function usageStep(messages: Messages, boundary?: string) {
  for (let i = boundary ? messages.findIndex(m => m.id === boundary) - 1 : messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.type === "compaction" && m.status === "completed") break
    if (m.type === "assistant" && m.tokens) return { model: m.model, tokens: m.tokens }
  }
}

export function sessionView(ctx: Plugin.Context, sessionID?: string) {
  const { session, location } = ctx.data
  const ref = ctx.location ?? location.default()
  const info = sessionID ? session.get(sessionID) : undefined
  const messages = sessionID ? session.message.list(sessionID) : []
  const step = usageStep(messages, info?.revert?.messageID)
  const selected = ctx.ui.model.current()
  const model = observedModel(messages) ?? info?.model ?? (selected && {
    id: selected.modelID, providerID: selected.providerID, variant: selected.variant,
  })
  const models = location.model.list(ref)
  const lookup = (m: { providerID: string; id: string }) =>
    models?.findLast(item => item.id === m.id && item.providerID === m.providerID && item.status !== "deprecated")
  return {
    sessionID, model: model && (lookup(model)?.name ?? model.id), providerID: model?.providerID,
    variant: model?.variant, agent: info?.agent, branch: location.vcs.info(ref)?.branch.current,
    activity: sessionID && info ? session.status(sessionID) === "running" ? "Running" : "Idle" : undefined,
    tokens: info?.tokens, cost: info?.cost, context: step && contextUsage(step, lookup(step.model)?.limit.context),
  }
}
