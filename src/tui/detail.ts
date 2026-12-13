import { classifyBalance, evidenceTime, ordered, type AllowanceWindow } from "../core/allowance"
import { age, clock, countdown, pct, usd, whole } from "../core/format"
import { charted, parsePeriods, periodFits, project, type Period } from "../core/history"
import { DEFAULT_PREFS } from "../core/prefs"
import { basisOf, type ShownBasis } from "../core/provenance"
import { add, total, type Tokens } from "../core/session-stats"
import { optionOf } from "../core/widget-options"
import { i18n, type MessageKey } from "../i18n"
import type { sessionView } from "./session"
import { amountLeft, balanceValue, cellWidth, cleanText, currentProviders, details, fitText, gauge, providerName, sparkline,
  throttleText, windowState, windowTitle, type View, type WidgetID } from "./widgets"

type DetailView = View & Partial<ReturnType<typeof sessionView>>
type Fact = (name: string, value: string | undefined) => string[]
const finite = (n: number | undefined): n is number => n !== undefined && Number.isFinite(n)
const count = (n: number | undefined) => finite(n) ? whole(n) : undefined
const cost = (n: number | undefined) => finite(n) ? usd(n) : undefined
const copy = (key: string) => Object.hasOwn(i18n.en, key) ? i18n.en[key as MessageKey] : undefined
const basisNames: Record<ShownBasis, string> = {
  observed: "Observed", reported: "Reported", calculated: "Calculated", configured: "Configured Limit", estimated: "Estimated", unavailable: "Unavailable",
}

function contextDetails(view: DetailView, fact: Fact, width: number): string[] {
  const context = view.context
  const current = view.expanded
  if (!context) return current?.compactions.running ? ["Compacting Context"] : details(view, "context")
  const validLimit = finite(context.limit) && context.limit > 0
  const used = finite(context.percent) ? `${pct(context.percent)} Used` : undefined
  const bar = used && width >= 12 ? gauge(context.percent!, Math.min(32, width), view.ascii) : undefined
  const compacted = current?.compactions
  return [
    ...(used ? [used] : []), ...(bar ? [bar] : []),
    ...fact("Tokens in Context", count(context.used)),
    ...fact("Context Limit", validLimit ? count(context.limit) : "Unavailable"),
    ...fact("Free Context", validLimit && finite(context.used) ? count(Math.max(0, context.limit! - context.used)) : undefined),
    ...(compacted?.running ? ["Compacting Context"] : []),
    ...(compacted?.count ? fact("Compactions in Loaded Messages", count(compacted.count)) : []),
    ...(current?.contextTokens ? ["", "Latest Context Step", ...tokenClasses(current.contextTokens, fact)] : []),
  ]
}

function tokenClasses(tokens: Tokens, fact: Fact): string[] {
  return [
    ...fact("Input", count(tokens.input)), ...fact("Output", count(tokens.output)), ...fact("Reasoning", count(tokens.reasoning)),
    ...fact("Cache Read", count(tokens.cache.read)), ...fact("Cache Write", count(tokens.cache.write)),
  ]
}

function tokenDetails(view: DetailView, fact: Fact): string[] {
  if (!view.tokens) return details(view, "tokens")
  const subagents = view.expanded?.subagents
  return [
    ...fact("Session Total", count(total(view.tokens))),
    ...(subagents?.count ? [
      ...fact("Loaded Subagent Tokens", count(total(subagents.tokens))),
      "", "Session and Loaded Subagents", ...fact("Combined Total", count(total(add(view.tokens, subagents.tokens)))),
    ] : []),
    ...tokenClasses(subagents?.count ? add(view.tokens, subagents.tokens) : view.tokens, fact),
  ]
}

function costDetails(view: DetailView, fact: Fact): string[] {
  const subagents = view.expanded?.subagents
  return [
    ...fact("Recorded Session Cost", cost(view.cost) ?? "Unavailable"),
    ...fact("Latest Context Step", cost(view.expanded?.stepCost)),
    ...(subagents?.count ? [
      ...fact("Loaded Subagent Cost", cost(subagents.cost)),
      ...fact("Session and Loaded Subagents", finite(view.cost) ? cost(view.cost + subagents.cost) : undefined),
    ] : []),
  ]
}

function modelDetails(view: DetailView, fact: Fact): string[] {
  const model = view.expanded?.model
  const selected = view.expanded?.selected
  if (!model) return details(view, "model")
  const differs = selected && (selected.id !== model.id || selected.providerID !== view.providerID || selected.variant !== view.variant)
  return [
    ...fact(model.observed ? "Last Used Model" : "Model", view.model),
    ...fact("Provider", model.providerName ?? (view.providerID ? providerName(view, view.providerID) : undefined)),
    ...fact("Reasoning Variant", view.variant ?? "Default"),
    ...fact("Reasoning Tokens in Last Step", count(model.reasoning)),
    ...fact("Context Limit", count(model.limit?.context)), ...fact("Output Limit", count(model.limit?.output)),
    ...(differs ? fact("Selected Model", [selected.providerName ?? providerName(view, selected.providerID), selected.id, selected.variant].filter(Boolean).join(" / ")) : []),
  ]
}

function activityDetails(view: DetailView, fact: Fact): string[] {
  const running = view.expanded?.running
  if (!running) return details(view, "activity")
  const session = view.expanded?.currentSession
  return [
    ...fact("Current Session", session?.title), ...fact("Activity", view.activity), ...fact("Agent", view.agent),
    ...fact("Last Outcome", session?.outcome && { succeeded: "Succeeded", failed: "Failed", interrupted: "Interrupted" }[session.outcome]),
    ...fact("Awaiting Your Input", session?.waiting ? count(session.waiting) : undefined),
    ...fact("Queued Items", session?.queued ? count(session.queued) : undefined),
    ...fact("Running Background Jobs", session?.jobs ? count(session.jobs) : undefined),
    ...(session ? [""] : []), ...fact("Running Sessions", count(running.sessions)), ...fact("Running Subagents", count(running.subagents)),
    ...running.items.slice(0, 5).flatMap(item => fact(item.parentID ? "Subagent" : "Session", item.title || "Untitled")),
    ...(running.items.length > 5 ? [`${whole(running.items.length - 5)} More Running`] : []),
  ]
}

function workspaceDetails(view: DetailView, fact: Fact): string[] {
  const workspace = view.expanded?.workspace
  if (!workspace) return details(view, "branch")
  return [
    ...fact("Git Branch", view.branch ?? (workspace.vcs === "git" ? "Detached or Unavailable" : "Unavailable")),
    ...fact("Default Branch", workspace.defaultBranch), ...fact(workspace.isWorkspace ? "Workspace Directory" : "Project Directory", workspace.directory),
  ]
}

function serverDetails(view: DetailView, fact: Fact): string[] {
  const { mcp, clientVersion } = view.expanded ?? {}
  const state = view.unavailable ? undefined : view.state
  const errors = state?.sources.filter(s => s.state === "error") ?? []
  return [
    view.unavailable ? "Telemetry Unavailable" : state ? "Telemetry Connected" : "Waiting for Telemetry",
    ...fact("OpenCode Client", clientVersion),
    ...(state ? [
      ...fact("Response Capture", state.capture ? "On" : "Off"),
      ...fact("Provider Endpoint Collection", state.settings.endpoints ? "On" : "Off"),
      ...fact("Local Tool Collection", state.settings.cli ? "On" : "Off"),
      ...fact("Sources Reporting", count(state.sources.filter(s => s.state === "ok").length)),
      ...fact("Sources With Errors", count(errors.length)),
      ...errors.slice(0, 4).flatMap(s => fact(s.label || (s.providerID ? providerName(view, s.providerID) : "Telemetry Source"), copy(`source.reason.${s.reason}`) ?? "Read Failed")),
      ...(errors.length > 4 ? [`${whole(errors.length - 4)} More Sources With Errors`] : []),
    ] : []),
    ...(mcp ? [
      ...fact("MCP Connected", `${whole(mcp.connected)} of ${whole(mcp.total)}`),
      ...fact("MCP Pending", mcp.pending ? count(mcp.pending) : undefined),
      ...fact("MCP Failing", mcp.failed ? count(mcp.failed) : undefined),
      ...fact("MCP Needs Authentication", mcp.needsAuth ? count(mcp.needsAuth) : undefined),
    ] : []),
  ]
}

function windowName(w: AllowanceWindow): string {
  if (w.source === "local-tool" && w.id.startsWith("codex:")) {
    const [, pool, slot] = w.id.split(":")
    const title = (slot ?? pool) === "individual-budget" ? "Individual Budget" : windowTitle(w)
    return slot ? `${title} / ${pool}` : title
  }
  const scope = w.scope && /_(.+)$/.exec(w.scope)?.[1]
  return scope ? `${windowTitle(w)} / ${scope.replace(/_/g, " ")}` : windowTitle(w)
}

function historyLines(view: DetailView, w: AllowanceWindow, period: Period | undefined, issue: string, width: number): string[] {
  if (!period || !periodFits(period, w, view.now) || period.samples.length < 2) return [issue]
  const samples = period.samples.filter(s => s.at <= view.now && s.at < period.resetsAt)
  if (samples.length < 2) return [issue]
  const lines = [
    basisOf(w) === "estimated" ? "Recorded Estimate History" : "Recorded Usage History",
    sparkline({ ...period, samples }, Math.min(width, 42), view.ascii, true),
    `${pct(samples[0]!.used)} to ${pct(samples.at(-1)!.used)} Used (${whole(samples.length)} Readings)`,
  ]
  if (windowState(view, w) !== "stale" && basisOf(w) !== "estimated" && finite(w.usedPercent) && !w.limited && w.usedPercent < 100) {
    const pace = project({ ...period, samples }, w.usedPercent, view.now)
    if (pace) lines.push(pace.runsOutAt !== undefined && pace.runsOutAt < period.resetsAt
      ? `Projected Exhaustion in ${countdown(pace.runsOutAt - view.now)}`
      : `Projected ${pct(pace.atReset)} Used at Reset`)
  }
  return lines
}

function allowanceWindow(view: DetailView, w: AllowanceWindow, account: { unverified?: boolean }, periods: Record<string, Period> | undefined, fact: Fact, width: number) {
  const status = windowState(view, w)
  const basis = basisOf(w)
  const observed = evidenceTime(w)
  const reset = w.resetsAt
  const leftFirst = optionOf(view.prefs ?? DEFAULT_PREFS, "allowance", "display") === "left"
  const estimated = basis === "estimated" ? view.ascii ? "~" : "≈" : ""
  const lines = [windowName(w)]
  if (status === "expired") lines.push("Reset Passed. Waiting for a New Reading.")
  else if (finite(observed) && observed <= view.now) {
    const share = w.usedPercent
    if (finite(share)) {
      const used = `${estimated}${pct(share)} Used`
      const left = `${estimated}${pct(100 - share)} Left`
      const figures = leftFirst ? [left, used] : [used, left]
      const figure = figures.join(view.ascii ? " | " : " · ")
      lines.push(...(cellWidth(figure) <= width ? [figure] : figures))
      if (status !== "stale" && width >= 12) lines.push(gauge(leftFirst ? 100 - share : share, Math.min(32, width), view.ascii))
    }
    const amount = amountLeft(w, true)
    if (amount) lines.push(estimated + amount)
    if (!finite(share) && !amount && status !== "exhausted" && w.kind !== "cooldown") lines.push("No Share Reported")
    if (status === "stale") lines.push("Stale Reading")
    else if (status === "exhausted") lines.push("Exhausted")
    else if (status === "warning") lines.push("Near Limit")
  } else lines.push("No Current Reading")
  if (finite(reset) && reset > view.now && finite(new Date(reset).getTime())) {
    lines.push(...fact(w.resetBasis === "calculated" ? "Calculated Reset" : "Reset", `In ${countdown(reset - view.now)} at ${clock(reset, view.now, "en-GB")}`))
  }
  lines.push(...fact(basisNames[basis], copy(`allowance.source.${w.source}`) ?? "Provider Evidence"))
  if (finite(observed) && observed <= view.now) lines.push(`Last Observed ${age(view.now - observed)} Ago`)
  if (charted(w) && status !== "unknown" && status !== "expired") {
    const issue = account.unverified ? "History Unavailable for Unverified Account"
      : periods ? "History Needs Two Readings in This Period" : "History Unavailable"
    const period = !account.unverified && periods && Object.hasOwn(periods, w.id) ? periods[w.id] : undefined
    lines.push(...historyLines(view, w, period, issue, width))
  }
  return lines
}

function allowanceDetails(view: DetailView, width: number, fact: Fact, history: unknown): string[] {
  const providers = currentProviders(view)
  if (!providers.length) return details(view, "allowance")
  // The caller reads history for one exact account. Do not apply the resulting window IDs across accounts.
  const periods = providers.length === 1 && history !== undefined ? parsePeriods(history) : undefined
  return providers.flatMap(p => [
    providerName(view, p.providerID), ...fact("Account", p.account.label), ...(p.account.unverified ? ["Unverified Account"] : []),
    ...ordered(p.windows).flatMap(w => ["", ...allowanceWindow(view, w, p.account, periods, fact, width)]),
    ...p.balances.flatMap(b => {
      const state = classifyBalance(b, { now: view.now, staleAfterMs: (view.prefs ?? DEFAULT_PREFS).staleMinutes * 60_000, warnAt: 80 })
      return ["", ...fact(state === "stale" ? "Last Reported Balance" : "Reported Balance", state === "unknown" ? "Unavailable" : balanceValue(view, b.amount, b.currency, b.basis)),
        ...fact(basisNames[b.basis], copy(`allowance.source.${b.source}`) ?? "Provider Evidence"), ...(state === "exhausted" ? ["Exhausted"] : [])]
    }),
    ...(throttleText(view, p) ? ["", throttleText(view, p)] : []),
  ])
}

/** Format cached widget and account data for a native terminal detail view. */
export function detailLines(view: DetailView, id: WidgetID, width: number, history?: unknown): string[] {
  if (!Number.isFinite(width) || width < 1) return []
  const cells = Math.floor(width)
  const fact: Fact = (name, value) => {
    const text = value && cleanText(value, view.ascii)
    if (!text) return []
    const line = `${cleanText(name, view.ascii)}${view.ascii ? " | " : " · "}${text}`
    return cellWidth(line) <= cells ? [line] : [name, text]
  }
  const lines = {
    allowance: () => allowanceDetails(view, cells, fact, history),
    context: () => contextDetails(view, fact, cells),
    model: () => modelDetails(view, fact),
    activity: () => activityDetails(view, fact),
    branch: () => workspaceDetails(view, fact),
    tokens: () => tokenDetails(view, fact),
    cost: () => costDetails(view, fact),
    server: () => serverDetails(view, fact),
  }[id]()
  return lines.map(line => fitText(line, cells, view.ascii))
}
