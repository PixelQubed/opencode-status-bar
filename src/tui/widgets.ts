import { classify, classifyBalance, evidenceTime, headline, ordered, type AllowanceState, type AllowanceWindow } from "../core/allowance"
import { readAt, timeAt, type Timeline } from "../core/chart"
import { age, compact, countdown, money, pct, usd, whole } from "../core/format"
import type { Period } from "../core/history"
import { DEFAULT_PREFS, SIDES, type Prefs, type Side } from "../core/prefs"
import type { Layout, Place } from "./layout"
import { ghostOf, overflowRank, shedRank, yieldOrder, type Keep, type Priority, type Stage } from "../core/layout"
import { optionOf } from "../core/widget-options"
import { readableName } from "../core/provider-logo"
import { basisOf } from "../core/provenance"
import { total, type ContextUsage, type Tokens } from "../core/session-stats"
import { accountGroups, type ProviderTelemetry, type TelemetryState } from "../core/telemetry"

export const ids = ["allowance", "context", "model", "activity", "branch", "tokens", "cost", "server"] as const
export type WidgetID = (typeof ids)[number]
export const titles: Record<WidgetID, string> = {
  allowance: "Provider Allowances",
  context: "Context Window",
  model: "Model",
  activity: "Session Activity",
  branch: "Git Branch",
  tokens: "Session Tokens",
  cost: "Session Cost",
  server: "Telemetry Status",
}

export interface View {
  state?: TelemetryState
  now: number
  sessionID?: string
  model?: string
  providerID?: string
  variant?: string
  agent?: string
  activity?: string
  branch?: string
  context?: ContextUsage
  tokens?: Tokens
  cost?: number
  ascii: boolean
  unavailable: boolean
  prefs?: Prefs
  gaugeCells?: number
}

type Tone = "warning" | "error" | "success" | "textMuted"
interface Segment { text: string; tone?: Tone; id?: WidgetID }
interface Chip { labels: readonly string[]; tone?: Tone }

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" })
const missing = "Unavailable"
const option = (view: View, id: WidgetID, key: string) =>
  optionOf(view.prefs ?? DEFAULT_PREFS, id === "activity" ? "sessions" : id, key)
const fieldWidth = 80

export function cleanText(text: string, ascii: boolean): string {
  const clean = Bun.stripANSI(text)
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ")
    .replace(/[\p{Bidi_Control}\u00ad\u200b\u2060\ufeff]/gu, "")
    .replace(/\p{Cs}/gu, "\ufffd")
    .trim()
    .replace(/^\p{M}+/u, "")
  if (!ascii) return clean
  const plain = clean.normalize("NFKD").replace(/\p{M}/gu, "")
  return Array.from(graphemes.segment(plain), ({ segment }) => /^[\x20-\x7e]+$/.test(segment) ? segment : "?").join("")
}

export const cellWidth = (text: string): number => Bun.stringWidth(text)

/** Trim only at complete graphemes. The omission mark is part of the cell budget. */
export function fitText(text: string, width: number, ascii: boolean): string {
  const budget = Math.floor(width)
  if (!Number.isFinite(budget) || budget <= 0) return ""
  const clean = cleanText(text, ascii)
  if (cellWidth(clean) <= budget) return clean
  const mark = ascii ? ".".repeat(Math.min(3, budget)) : "…"
  let left = budget - cellWidth(mark)
  let head = ""
  for (const { segment } of graphemes.segment(clean)) {
    const cells = cellWidth(segment)
    if (cells > left) break
    head += segment
    left -= cells
  }
  return head.trimEnd() + mark
}

const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value)
const label = (view: View, value: string | undefined, width = fieldWidth) => value === undefined ? "" : fitText(value, width, view.ascii)
const titleCase = (text: string) => text.replace(/(^|[\s-])(\p{Ll})/gu, (_, gap: string, letter: string) => gap + letter.toUpperCase())
const split = (view: View, ...parts: string[]) => parts.filter(Boolean).join(view.ascii ? " | " : " · ")
const options = (view: View) => ({
  now: view.now, staleAfterMs: (view.prefs ?? DEFAULT_PREFS).staleMinutes * 60_000,
  warnAt: Number(option(view, "allowance", "warnAt")),
})
export const providerName = (view: View, id: string, width = fieldWidth) =>
  label(view, Object.hasOwn(Object.prototype, id.trim().toLowerCase()) ? id : readableName(id), width) || "Provider"

const stateLabels: Record<AllowanceState, string> = {
  unknown: missing, expired: "Awaiting Post-Reset Reading", stale: "Stale", exhausted: "Exhausted", warning: "Near Limit", ok: "",
}
const stateTone: Record<AllowanceState, Tone | undefined> = {
  unknown: "textMuted", expired: "textMuted", stale: "warning", exhausted: "error", warning: "warning", ok: undefined,
}
const windowTitles = new Map([
  ["five-hour", "5-Hour"], ["daily", "Daily"], ["weekly", "Weekly"], ["monthly", "Monthly"], ["rolling", "Rolling"],
  ["minute", "Per Minute"], ["cooldown", "Quota Cooldown"], ["budget", "Budget"],
])
export const windowTitle = (w: AllowanceWindow) => windowTitles.get(w.kind) ?? "Allowance"
const unitLabels = new Map([["requests", "Requests"], ["tokens", "Tokens"], ["input-tokens", "Input Tokens"], ["output-tokens", "Output Tokens"]])
const sourceLabels = new Map([
  ["response-headers", "Response Headers"], ["socket-frame", "Model Socket"], ["session-event", "Session Events"],
  ["opencode-usage", "OpenCode Usage"], ["acp-cooldown", "Antigravity Cooldown"], ["provider-endpoint", "Provider Endpoint"],
  ["provider-usage", "Provider Usage"], ["local-tool", "Local Tool"], ["contributed", "Plugin Contribution"],
])

function hasFigures(provider: ProviderTelemetry): boolean {
  return provider.windows.length > 0 || provider.balances.length > 0 || !!provider.throttle
}

/** Current accounts only, including session-scoped readings only for the visible session. */
export function currentProviders(view: View): readonly ProviderTelemetry[] {
  if (view.unavailable || !view.state) return []
  const groups = accountGroups(view.state.providers, view.sessionID)
  const selected = view.providerID ? groups.get(view.providerID)?.current ?? [] : []
  const rest = Array.from(groups, ([id, group]) => id === view.providerID ? [] : group.current).flat()
  return [...selected, ...rest].filter(p => hasFigures(p) && (!p.account.key.startsWith("session:") || !!view.sessionID))
}

function estimate(view: View, basis: string, figure: string): string {
  return basis === "estimated" ? `${view.ascii ? "~" : "≈"}${figure}` : figure
}

export function windowState(view: View, window: AllowanceWindow): AllowanceState {
  const state = classify(window, options(view))
  // Amount-only reports are still readings. They never imply a percentage without a limit.
  if (state === "unknown" && finite(window.remaining) && (evidenceTime(window) ?? Infinity) <= view.now) return "ok"
  return state
}

export function amountLeft(window: AllowanceWindow, full = false): string {
  if (!finite(window.remaining)) return ""
  const unit = window.unit ? unitLabels.get(window.unit) : undefined
  const scalar = full ? whole : compact
  const left = window.unit === "usd" ? usd(window.remaining) : scalar(window.remaining)
  return full && unit ? `${left} ${unit} Left` : `${left} Left`
}

function windowValue(view: View, window: AllowanceWindow, state: AllowanceState, full = false): string {
  if (state === "expired") return full ? stateLabels.expired : "Reset"
  if (state === "unknown" && (evidenceTime(window) ?? Infinity) > view.now) return missing
  const value = finite(window.usedPercent) ? `${pct(window.usedPercent)}${full ? " Used" : ""}` : amountLeft(window, full)
  if (value) return estimate(view, basisOf(window), value)
  if (state === "exhausted") return stateLabels.exhausted
  if (window.kind === "cooldown") return "Cooldown"
  return missing
}

export function gauge(value: number, cells: number, ascii: boolean): string {
  const bars = ascii ? "#" : "█"
  const track = ascii ? "-" : "░"
  const units = Math.round(Math.max(0, Math.min(100, value)) * cells * 8 / 100)
  if (ascii) {
    const filled = Math.round(units / 8)
    return bars.repeat(filled) + track.repeat(cells - filled)
  }
  const filled = Math.floor(units / 8)
  const part = "▏▎▍▌▋▊▉"[units % 8 - 1] ?? ""
  return bars.repeat(filled) + part + track.repeat(cells - filled - part.length)
}

function resetIn(view: View, window: AllowanceWindow): string {
  return finite(window.resetsAt) && window.resetsAt > view.now ? countdown(window.resetsAt - view.now) : ""
}

export function balanceValue(view: View, amount: number, currency: string, basis: string): string {
  const code = /^[a-z]{3}$/i.test(currency) ? currency.toUpperCase() : label(view, currency, 12)
  const value = view.ascii && code !== "USD" ? `${usd(amount).replace("$", "")} ${code}`.trim() : money(amount, code)
  return estimate(view, basis, value)
}

export function throttleText(view: View, provider: ProviderTelemetry): string {
  const throttle = provider.throttle
  if (!throttle || !finite(throttle.at) || throttle.at > view.now) return ""
  const retry = throttle.at + (throttle.retryAfterMs ?? 0) - view.now
  if (retry > 0) return `Retry in ${countdown(retry)}`
  if (view.now - throttle.at > options(view).staleAfterMs) return ""
  return throttle.planLimit ? "Plan Limit Reached" : "Rate Limit Observed"
}

export function displayedAllowance(view: View) {
  const candidates = currentProviders(view)
    .filter(p => view.prefs?.allowanceScope !== "active" || p.providerID === view.providerID)
    .map(provider => ({ provider, window: headline(provider.windows, options(view)), balance: provider.balances[0] }))
  // A finished window can explain the last reading in details without hiding another provider's current figure.
  const choice = candidates.find(({ window, balance }) => {
    const state = window ? windowState(view, window) : classifyBalance(balance, options(view))
    return state === "ok" || state === "warning" || state === "exhausted"
  }) ?? candidates[0]
  return choice
}

function allowanceChip(view: View): Chip | undefined {
  const choice = displayedAllowance(view)
  if (!choice) return undefined
  const { provider, window, balance } = choice
  const name = providerName(view, provider.providerID, 14)
  const unverified = provider.account.unverified ? "Unverified" : ""
  if (window) {
    const state = windowState(view, window)
    const left = option(view, "allowance", "display") === "left" && finite(window.usedPercent)
      && state !== "expired" && state !== "unknown"
    const share = left ? Math.max(0, 100 - window.usedPercent!) : window.usedPercent
    const value = left ? estimate(view, basisOf(window), pct(share!) + " Left") : windowValue(view, window, state)
    const status = state === "stale" || (state === "exhausted" && value !== stateLabels.exhausted && (window.usedPercent ?? 0) < 100)
      ? stateLabels[state]
      : ""
    const reset = state !== "stale" && option(view, "allowance", "reset") ? resetIn(view, window) : ""
    const meter = (state === "ok" || state === "warning" || state === "exhausted") && finite(share)
      && option(view, "allowance", "gauge") !== "none" ? gauge(share, view.gaugeCells ?? 6, view.ascii) : ""
    const summary = [value, status, unverified].filter(Boolean).join(" ")
    const kind = option(view, "allowance", "presentation") === "detailed" ? windowTitle(window) : ""
    return { labels: [[name, kind, meter, summary, reset && `Resets in ${reset}`].filter(Boolean).join(" "),
      [name, meter, summary].filter(Boolean).join(" "), `${name} ${summary}`, `Usage ${summary}`], tone: stateTone[state] }
  }
  if (balance) {
    const state = classifyBalance(balance, options(view))
    const value = state === "unknown" ? missing : balanceValue(view, balance.amount, balance.currency, balance.basis)
    const status = stateLabels[state] === value ? "" : stateLabels[state]
    const summary = [value, status, unverified].filter(Boolean).join(" ")
    return { labels: [`${name} Balance ${summary}`, `Balance ${summary}`], tone: stateTone[state] }
  }
  const throttle = throttleText(view, provider)
  if (!throttle) return undefined
  return { labels: [[name, throttle, unverified].filter(Boolean).join(" "), [throttle, unverified].filter(Boolean).join(" ")], tone: "warning" }
}

function chip(view: View, id: WidgetID): Chip | undefined {
  switch (id) {
    case "allowance": return allowanceChip(view)
    case "context": {
      if (!view.context || !finite(view.context.used)) return undefined
      const { used, limit, percent } = view.context
      if (!finite(percent)) return { labels: [`Context ${compact(used)} Tokens`, `Ctx ${compact(used)}`] }
      const counts = finite(limit) ? `${compact(used)}/${compact(limit)}` : ""
      const figure = pct(percent)
      const meter = option(view, id, "gauge") === "none" ? "" : gauge(percent, view.gaugeCells ?? 6, view.ascii)
      return { labels: [["Context", meter, figure, counts].filter(Boolean).join(" "), `Context ${figure}`, `Ctx ${figure}`],
        tone: percent >= Number(option(view, id, "alertAt")) ? "error" : percent >= Number(option(view, id, "warnAt")) ? "warning" : undefined }
    }
    case "model": {
      const model = label(view, view.model, 32)
      if (!model) return undefined
      const variant = option(view, id, "variant") ? label(view, view.variant, 14) : ""
      return { labels: [split(view, model, variant), model, label(view, model, 14)] }
    }
    case "activity": {
      const status = titleCase(label(view, view.activity, 18))
      const agent = option(view, id, "agent") ? label(view, view.agent, 16) : ""
      if (!status && !agent) return undefined
      const tone = status === "Running" ? "success" : status.toLowerCase().startsWith("waiting") ? "warning" : "textMuted"
      return { labels: [split(view, status, agent), status || agent], tone }
    }
    case "branch": {
      const branch = label(view, view.branch, 22)
      return branch ? { labels: [`Git ${branch}`, `Git ${label(view, branch, 12)}`], tone: "textMuted" } : undefined
    }
    case "tokens": {
      const value = view.tokens && total(view.tokens)
      return finite(value) ? { labels: [`${compact(value)} Tokens`, `${compact(value)} Tok`] } : undefined
    }
    case "cost": return finite(view.cost) ? { labels: [`Cost ${usd(view.cost)}`, usd(view.cost)] } : undefined
    case "server": return view.unavailable ? { labels: ["Telemetry Unavailable"], tone: "warning" }
      : !view.state ? { labels: ["Telemetry Pending"], tone: "textMuted" }
      : undefined
  }
}

export interface Group {
  side: Side
  start: number
  width: number
  parts: Segment[]
}

const priorities: Record<WidgetID, Priority> = {
  allowance: "high", context: "high", model: "high", server: "high",
  activity: "medium", branch: "medium", tokens: "low", cost: "low",
}

export function groups(view: View, widgets: readonly Place[], width: number,
  style?: Pick<Layout, "spacing" | "separator">): Group[] {
  if (!Number.isFinite(width) || width < 1) return []
  const available = Math.floor(width)
  const pad = style?.spacing === "relaxed" ? "  " : style?.spacing === "tight" ? "" : " "
  const mark = style?.separator === "space" ? " " : view.ascii ? "|" : style?.separator === "line" ? "│" : "·"
  const separator = pad + mark + pad
  const gap = cellWidth(separator)
  const cells = widgets.flatMap(({ id, side, on }, order) => {
    const item = on && chip(view, id)
    if (!item) return []
    const labels = option(view, id, "presentation") === "compact" ? item.labels.slice(-1) : item.labels
    const variants = labels.map(text => ({
      text, width: cellWidth(text), reserve: cellWidth(ghostOf(text)),
    })).sort((a, b) => b.width - a.width).filter((v, i, all) => !i || v.width < all[i - 1]!.width)
    return [{ id, side, order, variants, index: 0, tone: item.tone }]
  })
  if (!cells.length && widgets.some(w => w.id === "server" && w.on)) {
    const side = widgets.find(w => w.id === "server")!.side
    const text = fitText("/status-bar", available, view.ascii)
    const size = cellWidth(text)
    return [{ side, start: origin(side, available, size), width: size, parts: [{ id: "server", text, tone: "textMuted" }] }]
  }
  const sizes = (reserve: boolean) => {
    const span = { start: 0, centre: 0, end: 0 }
    for (const cell of cells) {
      const variant = cell.variants[cell.index]
      if (!variant) continue
      span[cell.side] += (span[cell.side] ? gap : 0) + (reserve ? variant.reserve : variant.width)
    }
    return span
  }
  // Only the groups involved in a collision yield. A crowded left side
  // must never cost the right side a widget that still fits.
  const conflicts = (span: Record<Side, number>) => {
    const sides = new Set<Side>()
    if (!span.centre) {
      if (span.start + span.end + (span.start && span.end ? gap : 0) > available)
        for (const side of SIDES) if (span[side]) sides.add(side)
    } else {
      const mid = origin("centre", available, span.centre)
      if (mid < 0) sides.add("centre")
      if (span.start && span.start + gap > mid) sides.add("start").add("centre")
      if (span.end && mid + span.centre + gap + span.end > available) sides.add("end").add("centre")
    }
    return sides
  }
  while (true) {
    const crowded = conflicts(sizes(true))
    if (!crowded.size) break
    const candidates = cells.filter(c => crowded.has(c.side) && c.index < c.variants.length)
    const steps = yieldOrder(candidates.map(cell => {
      const priority = priorities[cell.id]
      const last = cell.index + 1 === cell.variants.length
      const stage = Math.min(3, cell.index + (cell.id === "allowance" ? 0 : 1)) as Stage
      const rank = last ? overflowRank(priority, option(view, cell.id, "keep") as Keep)
        : shedRank({ priority }, stage)
      return { cell, order: cell.order, last, rank }
    }))
    const step = steps[0]
    if (!step) break
    if (step.last) {
      // Never drop a complete reading just to reserve its next digit.
      const actual = conflicts(sizes(false))
      if (!actual.size) break
      if (!actual.has(step.cell.side)) {
        steps.find(s => actual.has(s.cell.side))!.cell.index++
        continue
      }
      if (cells.filter(c => c.index < c.variants.length).length === 1) {
        const variant = step.cell.variants[step.cell.index]!
        const text = fitText(variant.text, available, view.ascii)
        const size = cellWidth(text)
        return [{ side: step.cell.side, start: origin(step.cell.side, available, size), width: size, parts: [{ id: step.cell.id, text, tone: step.cell.tone }] }]
      }
    }
    step.cell.index++
  }
  const span = sizes(false)
  return SIDES.filter(side => span[side]).map(side => {
    const parts: Segment[] = []
    for (const cell of cells) {
      const variant = cell.variants[cell.index]
      if (!variant || cell.side !== side) continue
      if (parts.length) parts.push({ text: separator, tone: "textMuted" })
      parts.push({ id: cell.id, text: variant.text, tone: cell.tone })
    }
    return { side, start: origin(side, available, span[side]), width: span[side], parts }
  })
}

function origin(side: Side, available: number, size: number) {
  return side === "start" ? 0 : side === "end" ? available - size : Math.floor((available - size) / 2)
}

function allowanceDetails(view: View): string[] {
  if (view.unavailable) return ["Telemetry Unavailable"]
  if (!view.state) return ["Waiting for Telemetry"]
  const providers = currentProviders(view)
  if (!providers.length) return ["No Provider Allowance Reported"]
  const lines: string[] = []
  for (const p of providers) {
    if (lines.length) lines.push("")
    lines.push(split(view, providerName(view, p.providerID), label(view, p.account.label), p.account.unverified ? "Unverified Account" : ""))
    for (const w of ordered(p.windows)) {
      const state = windowState(view, w)
      const extra = w.scope && /_(.+)$/.exec(w.scope)?.[1]
      const description = split(view, windowTitle(w), extra ? titleCase(label(view, extra.replace(/[_-]+/g, " "), 25)) : "")
      const figure = windowValue(view, w, state, true)
      const reset = resetIn(view, w)
      const meter = (state === "ok" || state === "warning" || state === "exhausted") && finite(w.usedPercent) ? gauge(w.usedPercent, 10, view.ascii) : ""
      const status = stateLabels[state] === figure ? "" : stateLabels[state]
      lines.push(split(view, description, [meter, figure].filter(Boolean).join(" "), status, reset ? `Resets in ${reset}` : ""))
      const at = evidenceTime(w)
      const observed = finite(at) && at <= view.now ? `Observed ${age(view.now - at)} Ago` : ""
      lines.push(`  ${split(view, titleCase(basisOf(w)), sourceLabels.get(w.source) ?? "", observed)}`)
    }
    for (const b of p.balances) {
      const state = classifyBalance(b, options(view))
      const value = state === "unknown" ? "" : balanceValue(view, b.amount, b.currency, b.basis)
      lines.push(split(view, "Balance", value, stateLabels[state], titleCase(b.basis), sourceLabels.get(b.source) ?? ""))
    }
    const throttled = throttleText(view, p)
    if (throttled) lines.push(throttled)
  }
  return lines
}

export function details(view: View, id: WidgetID): string[] {
  const fact = (name: string, value: string | undefined) => split(view, name, label(view, value) || missing)
  const count = (name: string, value: number | undefined) => fact(name, finite(value) ? whole(value) : undefined)
  switch (id) {
    case "allowance": return allowanceDetails(view)
    case "context": return view.context ? [count("Tokens in Context", view.context.used), count("Context Limit", view.context.limit), fact("Used", finite(view.context.percent) ? pct(view.context.percent) : undefined)] : ["No Context Reading Yet"]
    case "model": return [fact("Model", view.model), fact("Provider", view.providerID ? providerName(view, view.providerID) : undefined), ...(view.variant ? [fact("Reasoning Variant", view.variant)] : [])]
    case "activity": return [fact("Activity", view.activity ? titleCase(view.activity) : undefined), ...(view.agent ? [fact("Agent", view.agent)] : [])]
    case "branch": return [fact("Git Branch", view.branch)]
    case "tokens": return view.tokens ? [count("Total Tokens", total(view.tokens)), count("Input", view.tokens.input), count("Output", view.tokens.output), count("Reasoning", view.tokens.reasoning), count("Cache Read", view.tokens.cache.read), count("Cache Write", view.tokens.cache.write)] : ["No Session Token Reading Yet"]
    case "cost": return [fact("Recorded Session Cost", finite(view.cost) ? usd(view.cost) : undefined)]
    case "server": return view.unavailable ? ["Telemetry Unavailable"] : !view.state ? ["Waiting for Telemetry"] : ["Telemetry Connected", view.state.capture ? "Response Capture On" : "Response Capture Off", `${view.state.sources.filter(s => s.state === "error").length} Sources Reporting Errors`]
  }
}

/** Use absolute percentage levels over the observed span, holding the last observation between sample times. */
export function sparkline(period: Period, width: number, ascii: boolean, fillSpan = false): string {
  if (!Number.isFinite(width) || width < 1) return ""
  const samples = period.samples.filter(s => finite(s.at) && finite(s.used) && s.at < period.resetsAt)
  const first = samples[0], last = samples.at(-1)
  if (!first || !last) return ""
  const levels = ascii ? "._-~=+*#" : "▁▂▃▄▅▆▇█"
  const columns = fillSpan && last.at > first.at ? Math.floor(width) : Math.min(Math.floor(width), samples.length)
  const time: Timeline = { start: first.at, end: last.at, now: last.at, samples, startKnown: false }
  return Array.from({ length: columns }, (_, index) => {
    const value = index === columns - 1 ? last.used : readAt(time, timeAt(time, index / (columns - 1))).used ?? first.used
    return levels[Math.round(Math.max(0, Math.min(100, value)) * (levels.length - 1) / 100)]!
  }).join("")
}
