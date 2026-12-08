/**
 * One allowance window over its current period: the share as recorded locally (a step line, since a figure holds
 * until the next observation), the even pace that would use the whole allowance exactly at the reset, and where the
 * pace so far leads (core/history.ts). Drawn in the host's own colours; follows the provider's used-or-left choice.
 * Says what it is in words for assistive technology, and in the line under it. The key is drawn once per view
 * (ChartKey), not under every chart.
 */
import { Show, createMemo } from "solid-js"
import { project, type Period } from "../core/history"
import { clock, countdown, pct } from "../core/format"
import type { Env } from "./env"

const W = 300
const H = 52

export function UsageChart(props: { env: Env; period: Period; used: number; observedAt: number; left: boolean; tone?: string }) {
  const { env } = props
  const t = env.t
  const now = () => Math.min(env.status.now(), props.period.resetsAt)
  /** Where the chart starts: the period's beginning, else its first sample. */
  const start = () => props.period.startsAt ?? Math.min(props.period.samples[0]?.at ?? props.observedAt, props.observedAt)
  const x = (at: number) => {
    const span = props.period.resetsAt - start()
    return span > 0 ? Math.max(0, Math.min(W, ((at - start()) / span) * W)) : 0
  }
  const shown = (used: number) => (props.left ? 100 - used : used)
  const y = (used: number) => H - (shown(used) / 100) * H
  const fmt = (n: number) => n.toFixed(1)

  /** The recorded share as steps, held to now at the latest figure. */
  const line = createMemo(() => {
    const samples = props.period.samples.filter(s => s.at >= start())
    if (props.observedAt > (samples.at(-1)?.at ?? -Infinity)) samples.push({ at: props.observedAt, used: props.used })
    if (samples.length === 0) return undefined
    let d = `M${fmt(x(samples[0]!.at))},${fmt(y(samples[0]!.used))}`
    for (let i = 1; i < samples.length; i++) d += `H${fmt(x(samples[i]!.at))}V${fmt(y(samples[i]!.used))}`
    d += `H${fmt(x(now()))}`
    const first = x(samples[0]!.at)
    return { d, area: `${d}V${H}H${fmt(first)}Z` }
  })
  const projection = createMemo(() => project(props.period, props.used, now()))
  const projectionPath = createMemo(() => {
    const p = projection()
    if (!p) return undefined
    const end = p.runsOutAt !== undefined && p.runsOutAt < props.period.resetsAt ? { at: p.runsOutAt, used: 100 } : { at: props.period.resetsAt, used: p.atReset }
    return { d: `M${fmt(x(now()))},${fmt(y(props.used))}L${fmt(x(end.at))},${fmt(y(end.used))}`, end }
  })
  const evenPath = () => (props.period.startsAt !== undefined ? `M0,${fmt(y(0))}L${W},${fmt(y(100))}` : undefined)

  /** The line under the chart, and the chart's accessible name. */
  const summary = () => {
    const p = projection()
    if (!p) return t("chart.early")
    if (p.runsOutAt !== undefined && p.runsOutAt < props.period.resetsAt) {
      return p.runsOutAt <= env.status.now()
        ? t("chart.out")
        : t("chart.runsOut", { time: countdown(p.runsOutAt - env.status.now()), clock: clock(p.runsOutAt, env.status.now(), env.locale()) })
    }
    return t(props.left ? "chart.atReset.left" : "chart.atReset.used", { value: pct(shown(p.atReset), env.locale()) })
  }

  return (
    <figure class="osb-chart" data-tone={props.tone}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={summary()}>
        <line class="osb-chart-base" x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} />
        <Show when={evenPath()}>{d => <path class="osb-chart-even" d={d()} />}</Show>
        <Show when={line()}>
          {l => (
            <>
              <path class="osb-chart-area" d={l().area} />
              <path class="osb-chart-line" d={l().d} />
            </>
          )}
        </Show>
        <Show when={projectionPath()}>{p => <path class="osb-chart-projection" d={p().d} />}</Show>
        <line class="osb-chart-now" x1={x(now())} x2={x(now())} y1="0" y2={H} />
      </svg>
      <figcaption>{summary()}</figcaption>
    </figure>
  )
}

/** The key to every chart in a view: the even-pace and projection lines. */
export function ChartKey(props: { t: (key: string) => string }) {
  return (
    <span class="osb-chart-key" aria-hidden="true">
      <span class="osb-key-even">{props.t("chart.even")}</span>
      <span class="osb-key-projection">{props.t("chart.projection")}</span>
    </span>
  )
}