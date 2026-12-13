import type { Plugin } from "@opencode/plugin/tui"
import { contextUsage, observedModel, running, treeTotals } from "../core/session-stats"
import { activityState, compactions, mcpHealth } from "../core/workspace"

type SessionData = Plugin.Context["data"]["session"]
type Messages = ReturnType<SessionData["message"]["list"]>

// The TUI loader supplies the cached messages but not the Desktop client/solid module.
// A revert can refer to a boundary outside the cached page. In that case the usage is unknown.
export function usageStep(messages: Messages, boundary?: string) {
  for (let i = boundary ? messages.findIndex(m => m.id === boundary) - 1 : messages.length - 1; i >= 0; i--) {
    const m = messages[i]!
    if (m.type === "compaction" && m.status === "completed") break
    if (m.type === "assistant" && m.tokens) return { model: m.model, tokens: m.tokens, cost: m.cost }
  }
}

/** Keep the routed session and its descendants if the cached family also lists parents or siblings. */
function descendants(session: SessionData, root: NonNullable<ReturnType<SessionData["get"]>>) {
  const children = new Map<string, typeof root[]>()
  for (const id of new Set(session.family(root.id))) {
    if (id === root.id) continue
    const child = session.get(id)
    if (!child?.parentID) continue
    const group = children.get(child.parentID) ?? []
    group.push(child)
    children.set(child.parentID, group)
  }
  const found = [root]
  for (const parent of found) {
    const group = children.get(parent.id)
    if (!group) continue
    children.delete(parent.id)
    for (const child of group) found.push(child)
  }
  return found
}

export function sessionView(ctx: Plugin.Context, sessionID?: string, includeDetails = false) {
  const { session, location } = ctx.data
  const ref = ctx.location ?? location.default()
  const info = sessionID ? session.get(sessionID) : undefined
  const messages = sessionID ? session.message.list(sessionID) : []
  const step = usageStep(messages, info?.revert?.messageID)
  const selected = ctx.ui.model.current()
  const observed = observedModel(messages)
  const model = observed ?? info?.model ?? (selected && {
    id: selected.modelID, providerID: selected.providerID, variant: selected.variant,
  })
  const models = location.model.list(ref)
  const lookup = (m: { providerID: string; id: string }) =>
    models?.findLast(item => item.id === m.id && item.providerID === m.providerID && item.status !== "deprecated")
  const modelInfo = model && lookup(model)
  const vcs = location.vcs.info(ref)
  const status = info && session.status(info.id)
  const waiting = includeDetails && info ? (session.permission.list(info.id)?.length ?? 0) +
    (session.form.list(info.id, ref)?.length ?? 0) : 0
  const activity = activityState(status, waiting)
  const providers = includeDetails ? location.provider.list(ref) : undefined
  const provider = (id: string) => providers?.find(item => item.id === id)?.name
  const active = includeDetails ? new Map(session.list().filter(s => session.status(s.id) === "running").map(s => [s.id, s])) : undefined
  const mcp = includeDetails ? mcpHealth(location.mcp.server.list(ref)) : undefined
  return {
    sessionID, model: model && (modelInfo?.name ?? model.id), providerID: model?.providerID,
    variant: model?.variant, agent: info?.agent, branch: vcs?.branch.current,
    activity: info ? { running: "Running", idle: "Idle", waiting: "Waiting for You" }[activity] : undefined,
    tokens: info?.tokens, cost: info?.cost, context: step && contextUsage(step, lookup(step.model)?.limit.context),
    expanded: includeDetails ? {
      model: model && {
        id: model.id, providerName: provider(model.providerID), observed: !!observed,
        reasoning: observed?.reasoning, limit: modelInfo?.limit,
      },
      selected: selected && { providerID: selected.providerID, providerName: provider(selected.providerID), id: selected.modelID, variant: selected.variant },
      contextTokens: step?.tokens,
      stepCost: step?.cost,
      compactions: compactions(messages),
      currentSession: info && {
        title: info.title, outcome: info.outcome, waiting, queued: session.pending.list(info.id).length,
        jobs: ctx.data.job.list(info.id).filter(job => job.status === "running").length,
      },
      running: active && running([...active.keys()], id => active.get(id)),
      subagents: info && treeTotals(descendants(session, info).slice(1)),
      workspace: { directory: ref.directory, isWorkspace: !!ref.workspaceID, vcs: vcs?.provider, defaultBranch: vcs?.branch.default },
      clientVersion: ctx.app.version,
      mcp: mcp && {
        connected: mcp.connected, total: mcp.total, pending: mcp.pending,
        failed: mcp.failed.length, needsAuth: mcp.needsAuth.length,
      },
    } : undefined,
  }
}
