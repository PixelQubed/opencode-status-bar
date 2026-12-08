/**
 * One allowance window over its current period, as the share left: it starts at 100 % at the period's beginning and
 * falls to the right towards the reset. The recorded share is a solid step line (a figure holds until the next
 * observation), the even pace a dotted line from 100 % to 0 % at the reset, and where the pace so far leads a faint
 * dashed line (core/history.ts). Pointing at the chart reads the share at that moment (recorded before now, projected
 * after it) and reports it through `onPoint`, so the window's own figure shows it. Drawn in the host's colours. The
 * key is drawn once per view (ChartKey), not under every chart.
 */
import { Show, createMemo, createSignal } from "solid-js"
import { project, type Period } from "../core/history"
import { clock, countdown, pct } from "../core/format"
import type { Env } from "./env"

const W = 300
const H = 36

/** A point the pointer is on: the share used then, and whether it is projected rather than recorded. */
export interface ChartPoint {
  readonly at: number
  readonly used: number
  readonly projected: boolean
}

export function UsageChart(props: { env: Env; period: Period; used: number; observedAt: number; tone?: string; onPoint?: (p: ChartPoint | undefined) => void }) {
  const { env } = props
  const t = env.t
  const now = () => Math.min(env.status.now(), props.period.resetsAt)
  /** Where the chart starts: the period's beginning, else its first sample. */
  const start = () => props.period.startsAt ?? Math.min(props.period.samples[0]?.at ?? props.observedAt, props.observedAt)
  const span = () => Math.max(1, props.period.resetsAt - start())
  const x = (at: number) => Math.max(0, Math.min(W, ((at - start()) / span()) * W))
  // Always the share left: 100 % at the top.
  const y = (used: number) => (used / 100) * H
  const fmt = (n: number) => n.toFixed(1)

  /** The recorded samples in this period, with the latest figure. */
  const samples = createMemo(() => {
    const list = props.period.samples.filter(s => s.at >= start())
    if (props.observedAt > (list.at(-1)?.at ?? -Infinity)) list.push({ at: props.observedAt, used: props.used })
    return list
  })
  /** The recorded share as steps, held to now at the latest figure. */
  const line = createMemo(() => {
    const s = samples()
    if (s.length === 0) return undefined
    let d = `M${fmt(x(s[0]!.at))},${fmt(y(s[0]!.used))}`
    for (let i = 1; i < s.length; i++) d += `H${fmt(x(s[i]!.at))}V${fmt(y(s[i]!.used))}`
    d += `H${fmt(x(now()))}`
    return { d, area: `${d}V${H}H${fmt(x(s[0]!.at))}Z` }
  })
  const projection = createMemo(() => project(props.period, props.used, now()))
  const projectionEnd = createMemo(() => {
    const p = projection()
    if (!p) return undefined
    return p.runsOutAt !== undefined && p.runsOutAt < props.period.resetsAt ? { at: p.runsOutAt, used: 100 } : { at: props.period.resetsAt, used: p.atReset }
  })
  const evenPath = () => (props.period.startsAt !== undefined ? `M0,${fmt(y(0))}L${W},${fmt(y(100))}` : undefined)

  /** The share at a moment: the recorded figure before now, the projection after it. */
  const pointAt = (at: number): ChartPoint | undefined => {
    if (at <= now()) {
      const before = samples().filter(s => s.at <= at)
      const s = before.at(-1)
      return s ? { at, used: s.used, projected: false } : undefined
    }
    const end = projectionEnd()
    if (!end || at > end.at + 1) return undefined
    const f = (at - now()) / Math.max(1, end.at - now())
    return { at, used: Math.min(100, props.used + (end.used - props.used) * f), projected: true }
  }
  const [point, setPoint] = createSignal<ChartPoint | undefined>()
  const move = (event: PointerEvent) => {
    const rect = (event.currentTarget as SVGSVGElement).getBoundingClientRect()
    const fraction = rect.width > 0 ? Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)) : 0
    const p = pointAt(start() + fraction * span())
    setPoint(p)
    props.onPoint?.(p)
  }
  const leave = () => {
    setPoint(undefined)
    props.onPoint?.(undefined)
  }

  /** The line under the chart, and the chart's accessible name: where the pace leads, or the moment pointed at. */
  const summary = () => {
    const p = projection()
    if (!p) return t("chart.early")
    if (p.runsOutAt !== undefined && p.runsOutAt < props.period.resetsAt) {
      return p.runsOutAt <= env.status.now()
        ? t("chart.out")
        : t("chart.runsOut", { time: countdown(p.runsOutAt - env.status.now()), clock: clock(p.runsOutAt, env.status.now(), env.locale()) })
    }
    return t("chart.atReset.left", { value: pct(100 - p.atReset, env.locale()) })
  }
  const caption = () => {
    const p = point()
    if (!p) return summary()
    const when = clock(p.at, env.status.now(), env.locale())
    return t(p.projected ? "chart.point.projected" : "chart.point.recorded", { time: when })
  }

  return (
    <figure class="osb-chart" data-tone={props.tone}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label={summary()} onPointerMove={move} onPointerLeave={leave}>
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
        <Show when={projectionEnd()}>{end => <path class="osb-chart-projection" d={`M${fmt(x(now()))},${fmt(y(props.used))}L${fmt(x(end().at))},${fmt(y(end().used))}`} />}</Show>
        <line class="osb-chart-now" x1={x(now())} x2={x(now())} y1="0" y2={H} />
        <Show when={point()}>{p => <line class="osb-chart-cursor" x1={x(p().at)} x2={x(p().at)} y1="0" y2={H} />}</Show>
      </svg>
      <figcaption>{caption()}</figcaption>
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
