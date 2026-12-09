/**
 * The detail views a widget opens: one per built-in widget, one per provider's allowance and one per contributed
 * widget. Each kind of view is in its own module under details/; they share one scope (details/scope.ts).
 */
import type { Contributions } from "./contrib"
import type { Env } from "./env"
import { createAllowanceViews } from "./details/allowance"
import { createFactViews } from "./details/facts"
import { createDetailScope, type Detail, type DetailActions, type DetailOptions } from "./details/scope"
import { createSessionViews } from "./details/session"
import { createWorkspaceViews } from "./details/workspace"

export type { Detail, DetailActions, DetailOptions } from "./details/scope"

export function createDetails(env: Env, actions: DetailActions, contrib: Contributions, options: DetailOptions = {}) {
  const scope = createDetailScope(env, contrib, options)
  const look = scope.look
  const { serverDetail, branchDetail } = createWorkspaceViews(scope)
  const { allowanceDetail } = createAllowanceViews(scope)
  const { activityDetail, modelDetail, contextDetail, tokensDetail } = createSessionViews(scope)
  const { factDetail, contributedDetail } = createFactViews(scope)

  return {
    /** A view's frame from its own options: width, room, type, size, colour and motion. */
    frame: (id: string) => look.frame(id),
    /** The detail of a built-in widget, a provider allowance or a contributed widget, or undefined for any other id. */
    detail(id: string): Detail | undefined {
      if (id.startsWith("allowance:")) return allowanceDetail(id.slice("allowance:".length))
      switch (id) {
        case "server":
          return serverDetail()
        case "branch":
          return branchDetail()
        case "sessions":
          return activityDetail()
        case "model":
          return modelDetail()
        case "context":
          return contextDetail()
        case "tokens":
          return tokensDetail()
        case "cost":
        case "directory":
        case "title":
        case "duration":
        case "clock":
        case "mcp":
        case "requests":
          return factDetail(id)
      }
      return contrib.isContributed(id) && contrib.registry.get(id) ? contributedDetail(id) : undefined
    },
  }
}
