/**
 * Allowance windows over their current period (core/chart.ts reads them; core/history.ts keeps them, from figures the
 * plugin already records). Drawn in the host's colours at the plotting area's measured size, so lines, columns and
 * the pointer all use the same coordinates whatever the view's width, the app's zoom or the display's scale.
 *
 * One pointer layer covers the whole plotting area: moving over it (or pressing the arrow keys while it has focus)
 * reads every series at that moment, draws a crosshair and a point on each line, and shows a tooltip outside the view
 * (never clipped, never under the pointer). Leaving clears it. Readings say what they are: recorded, held from the last
 * observation, projected from the pace so far, or nothing yet; nothing between observations is interpolated.
 */
import { For, Index, Show, createEffect, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import { evenAt, fractionOf, pointerFraction, readAt, timeAt, type Reading, type Timeline } from "../core/chart"
import { clock, dateFormat, pct } from "../core/format"
import type { Env } from "./env"

export type GraphStyle = "area" | "line" | "columns" | "sparkline"

export interface GraphLook {
  readonly style: GraphStyle
  /** The plotting area's height, px. */
  readonly height: number
  /** The recorded line's width, px. */
  readonly line: number
  /** Columns' corner rounding, %. */
  readonly rounding: number
  readonly projection: boolean
  readonly even: boolean
  readonly markers: boolean
  readonly crosshair: boolean
  readonly points: boolean
  readonly snap: boolean
  readonly tooltip: boolean
  readonly tooltipValues: "full" | "usage"
  /** Draw the share left (falling from the top) rather than the share used. */
  readonly left: boolean
  /** Device pixels per CSS pixel inside the view (its scale included), for columns on whole device pixels. */
  readonly dpr: number
}

/** One window on a graph: its period as core/chart.ts reads it, its name and its series colour (1 to 4). */
export interface Series {
  readonly key: string
  readonly name: string
  readonly timeline: Timeline
  readonly colour?: number
}

/** A moment shared between graphs (synchronised hover): a time, or nothing. */
export interface Hover {
  readonly at: () => number | undefined
  readonly set: (at: number | undefined) => void
}

export const createHover = (): Hover => {
  const [at, set] = createSignal<number | undefined>(undefined)
  return { at, set: v => set(() => v) }
}

/** The plotting area's width in its own CSS pixels, kept current. */
export function measuredWidth(el: () => HTMLElement | undefined): () => number {
  const [w, setW] = createSignal(0)
  onMount(() => {
    const target = el()
    if (!target || typeof ResizeObserver === "undefined") return
    setW(target.clientWidth)
    const observer = new ResizeObserver(entries => {
      const box = entries[0]?.contentRect
      if (box) setW(Math.round(box.width * 100) / 100)
    })
    observer.observe(target)
    onCleanup(() => observer.disconnect())
  })
  return w
}

/** A period's start or reset under its graph: the time, with the date when the period spans more than a day. */
const endLabel = (at: number, span: number, locale: string) =>
  dateFormat(locale, span > 86_400_000 ? { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" } : { hour: "2-digit", minute: "2-digit" }).format(at)
const f1 = (n: number) => (Math.round(n * 100) / 100).toString()
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/** How close, in px, a pointer must be to an observation to settle on it in snap mode. */
const SNAP_PX = 10
/** Time markers: the first step that leaves at least a few between start and reset. */
const STEPS = [3_600_000, 3 * 3_600_000, 6 * 3_600_000, 86_400_000, 7 * 86_400_000]

/**
 * A graph of one or more windows. `axis: "time"` draws one window from its start to its reset; `axis: "period"` draws
 * several, each across the same width from its own start to its own reset, so their pace compares directly and the
 * even pace is one line for all.
 */
export function PeriodGraph(props: {
  env: Env
  series: readonly Series[]
  look: GraphLook
  axis: "time" | "period"
  /** Shared hover (cards with synchronised hover); else the graph keeps its own. */
  hover?: Hover
  /** Each series' reading under the pointer, or undefined when the pointer leaves. */
  onRead?: (readings: readonly Reading[] | undefined) => void
  label: string
  /** Demonstration figures (the settings preview): their readings are never called recorded. */
  demo?: boolean
}) {
  const { env } = props
  const t = env.t
  let area: HTMLDivElement | undefined
  let svg: SVGSVGElement | undefined
  const w = measuredWidth(() => area)
  const H = () => props.look.height
  const first = () => props.series[0]?.timeline
  const inset = () => Math.max(1, props.look.line / 2 + 0.5)
  const shown = (used: number) => (props.look.left ? 100 - used : used)
  const y = (used: number) => inset() + (1 - shown(used) / 100) * (H() - 2 * inset())
  const xOf = (tl: Timeline, at: number) => fractionOf(tl, at) * w()

  // ---- The pointer: a fraction of the plotting area, shared as a time on the time axis.
  const own = createHover()
  const [local, setLocal] = createSignal<number | undefined>(undefined)
  const hover = () => props.hover ?? own
  const fraction = (): number | undefined => {
    if (props.axis === "period") return local()
    const tl = first()
    const at = hover().at()
    return tl && at !== undefined && at >= tl.start && at <= tl.end ? fractionOf(tl, at) : undefined
  }
  /** Snap mode: the nearest observation or now on any series, when within a few pixels. */
  const settle = (f: number) => {
    if (!props.look.snap || w() <= 0) return f
    let best: number | undefined
    for (const s of props.series)
      for (const at of [...s.timeline.samples.map(p => p.at), s.timeline.now]) {
        const g = fractionOf(s.timeline, at)
        if (best === undefined || Math.abs(g - f) < Math.abs(best - f)) best = g
      }
    return best !== undefined && Math.abs(best - f) * w() <= SNAP_PX ? best : f
  }
  // The shared hover this graph last set a moment on, while it is set: what it clears when it goes.
  let pointed: Hover | undefined
  const point = (f: number | undefined) => {
    if (props.axis === "period") return setLocal(() => f)
    const tl = first()
    const at = f === undefined || !tl ? undefined : timeAt(tl, f)
    const h = hover()
    h.set(at)
    pointed = at === undefined ? undefined : h
  }
  let frame = 0
  let pending: number | undefined
  const move = (event: PointerEvent) => {
    if (!svg) return
    pending = event.clientX
    if (frame) return
    // One reading a frame: the pointer can report many moves between two paints.
    frame = requestAnimationFrame(() => {
      frame = 0
      if (pending === undefined || !svg) return
      const rtl = getComputedStyle(svg).direction === "rtl"
      point(settle(pointerFraction(pending, svg.getBoundingClientRect(), rtl)))
    })
  }
  const leave = () => {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    pending = undefined
    point(undefined)
  }
  onCleanup(() => {
    if (frame) cancelAnimationFrame(frame)
    // A graph that goes away while pointed at leaves no hover behind (a synchronised one would keep its crosshair). It
    // reads nothing reactive to know: a cleanup runs while its graph is being taken down, and a read then would bring
    // the figures it drew up to date in the middle of that, which breaks the page.
    pointed?.set(undefined)
    pointed = undefined
  })
  const key = (event: KeyboardEvent) => {
    const f = fraction()
    const step = event.shiftKey ? 0.1 : 1 / 48
    const next =
      event.key === "ArrowRight" || event.key === "ArrowUp" ? (f ?? fractionOf(first()!, first()!.now)) + step
      : event.key === "ArrowLeft" || event.key === "ArrowDown" ? (f ?? fractionOf(first()!, first()!.now)) - step
      : event.key === "Home" ? 0
      : event.key === "End" ? 1
      : undefined
    if (next === undefined || !first()) return
    event.preventDefault()
    point(clamp(next, 0, 1))
  }

  /** Every series' reading at the pointer. */
  const readings = createMemo(() => {
    const f = fraction()
    return f === undefined ? undefined : props.series.map(s => readAt(s.timeline, timeAt(s.timeline, f)))
  })
  createEffect(on(readings, r => props.onRead?.(r), { defer: true }))

  // ---- Paths, at the measured width.
  const steps = (tl: Timeline) => {
    const s = tl.samples
    if (s.length === 0 || w() <= 0) return undefined
    let d = `M${f1(xOf(tl, s[0]!.at))},${f1(y(s[0]!.used))}`
    for (let i = 1; i < s.length; i++) d += `H${f1(xOf(tl, s[i]!.at))}V${f1(y(s[i]!.used))}`
    d += `H${f1(xOf(tl, tl.now))}`
    // The area under the line, to the baseline.
    return { d, area: `${d}V${f1(H())}H${f1(xOf(tl, s[0]!.at))}Z` }
  }
  const projectionPath = (tl: Timeline) => {
    const end = tl.projectionEnd
    const latest = tl.samples.at(-1)
    if (!props.look.projection || !end || !latest || w() <= 0) return undefined
    return `M${f1(xOf(tl, tl.now))},${f1(y(latest.used))}L${f1(xOf(tl, end.at))},${f1(y(end.used))}`
  }
  const evenPath = () => {
    const tl = first()
    if (!props.look.even || !tl?.startKnown || w() <= 0) return undefined
    return `M0,${f1(y(0))}L${f1(w())},${f1(y(100))}`
  }
  /** Columns: the period in equal buckets, on whole device pixels; each holds the reading at its end. */
  const columns = createMemo(() => {
    const tl = first()
    if (props.look.style !== "columns" || !tl || w() <= 0) return []
    const dpr = props.look.dpr
    const gap = 1
    const n = clamp(Math.floor(w() / 7), 4, 96)
    const out: { x: number; w: number; y: number; h: number; projected: boolean }[] = []
    for (let i = 0; i < n; i++) {
      const x0 = Math.round(((i * w()) / n) * dpr) / dpr
      const x1 = Math.round((((i + 1) * w()) / n) * dpr) / dpr
      const startAt = timeAt(tl, i / n)
      const endAt = timeAt(tl, (i + 1) / n)
      const r = readAt(tl, startAt > tl.now ? endAt : Math.min(endAt, tl.now))
      if (r.used === undefined || (r.kind === "projected" && !props.look.projection)) continue
      const top = y(r.used)
      const bottom = H()
      out.push({ x: x0, w: Math.max(1 / dpr, x1 - x0 - gap), y: Math.min(top, bottom - 1), h: Math.max(1, bottom - top), projected: r.kind === "projected" })
    }
    return out
  })
  const markers = createMemo(() => {
    const tl = first()
    if (!props.look.markers || props.axis !== "time" || !tl || w() <= 0) return []
    const span = tl.end - tl.start
    const step = STEPS.find(s => span / s <= 8) ?? STEPS.at(-1)!
    const out: number[] = []
    // Whole hours or days in local time.
    const startAt = new Date(tl.start)
    if (step >= 86_400_000) startAt.setHours(0, 0, 0, 0)
    else startAt.setMinutes(0, 0, 0)
    for (let at = startAt.getTime() + step; at < tl.end; at += step) if (at > tl.start) out.push(xOf(tl, at))
    return out
  })
  const colourOf = (s: Series) => (props.axis === "period" ? String(s.colour ?? 1) : undefined)

  return (
    <div class="osb-graph" data-style={props.look.style} data-axis={props.axis}>
      <div ref={area} class="osb-graph-area" style={{ height: `${H()}px` }}>
        <Show when={w() > 0}>
          <svg
            ref={svg}
            width={w()}
            height={H()}
            viewBox={`0 0 ${f1(w())} ${H()}`}
            role="img"
            aria-label={props.label}
            tabIndex={0}
            onPointerMove={move}
            onPointerDown={move}
            onPointerLeave={leave}
            onPointerCancel={leave}
            onBlur={leave}
            onKeyDown={key}
          >
            <For each={markers()}>{x => <line class="osb-graph-marker" x1={f1(x)} x2={f1(x)} y1="0" y2={H()} />}</For>
            <line class="osb-graph-base" x1="0" x2={f1(w())} y1={H() - 0.5} y2={H() - 0.5} />
            <Show when={evenPath()}>{d => <path class="osb-graph-even" d={d()} />}</Show>
            <For each={columns()}>
              {c => <rect class="osb-graph-col" data-projected={c.projected ? "" : undefined} x={f1(c.x)} y={f1(c.y)} width={f1(c.w)} height={f1(c.h)} rx={f1(Math.min(c.w / 2, 3) * (props.look.rounding / 100))} />}
            </For>
            {/* By position, not by object: new figures (new series objects for the same windows) redraw each line in
                place rather than building its group again. */}
            <Index each={props.series}>
              {s => (
                <g class="osb-graph-series" data-series={colourOf(s())}>
                  <Show when={props.look.style !== "columns" && steps(s().timeline)}>
                    {p => (
                      <>
                        <Show when={props.look.style === "area"}>
                          <path class="osb-graph-fill" d={p().area} />
                        </Show>
                        <path class="osb-graph-line" d={p().d} stroke-width={props.look.line} />
                      </>
                    )}
                  </Show>
                  <Show when={props.look.style !== "columns" && projectionPath(s().timeline)}>{d => <path class="osb-graph-projection" d={d()} />}</Show>
                </g>
              )}
            </Index>
            <Show when={props.axis === "time" && first()}>{tl => <line class="osb-graph-now" x1={f1(xOf(tl(), tl().now))} x2={f1(xOf(tl(), tl().now))} y1="0" y2={H()} />}</Show>
            <Show when={fraction() !== undefined}>
              <Show when={props.look.crosshair}>
                <line class="osb-graph-cross" x1={f1(fraction()! * w())} x2={f1(fraction()! * w())} y1="0" y2={H()} />
              </Show>
              <Show when={props.look.points}>
                <Index each={props.series}>
                  {(s, i) => (
                    <Show when={readings()?.[i]}>
                      {r => (
                        <>
                          <Show when={props.look.even && r().even !== undefined}>
                            <circle class="osb-graph-pt" data-kind="even" cx={f1(fraction()! * w())} cy={f1(y(r().even!))} r="2" />
                          </Show>
                          <Show when={r().used !== undefined}>
                            <circle class="osb-graph-pt" data-kind={r().kind} data-series={colourOf(s())} cx={f1(fraction()! * w())} cy={f1(y(r().used!))} r="3" />
                          </Show>
                        </>
                      )}
                    </Show>
                  )}
                </Index>
              </Show>
            </Show>
          </svg>
        </Show>
      </div>
      <Show when={props.look.markers && props.axis === "time" && first()}>
        {tl => (
          <div class="osb-graph-ends" aria-hidden="true">
            <span>{endLabel(tl().start, tl().end - tl().start, env.locale())}</span>
            <span>{endLabel(tl().end, tl().end - tl().start, env.locale())}</span>
          </div>
        )}
      </Show>
      <Show when={props.look.tooltip && fraction() !== undefined && readings() && svg}>
        <GraphTip env={env} anchor={svg!} fraction={fraction()!} series={props.series} readings={readings()!} look={props.look} axis={props.axis} demo={props.demo === true} />
      </Show>
    </div>
  )
}

/** The tooltip: above the plotting area at the pointer's moment (below it when there is no room), inside the window. */
function GraphTip(props: { env: Env; anchor: SVGSVGElement; fraction: number; series: readonly Series[]; readings: readonly Reading[]; look: GraphLook; axis: "time" | "period"; demo: boolean }) {
  const { env } = props
  const t = env.t
  let el: HTMLDivElement | undefined
  const [pos, setPos] = createSignal({ left: -9999, top: -9999 })
  const place = () => {
    if (!el) return
    const rect = props.anchor.getBoundingClientRect()
    const rtl = getComputedStyle(props.anchor).direction === "rtl"
    const x = rect.left + (rtl ? 1 - props.fraction : props.fraction) * rect.width
    const width = el.offsetWidth
    const height = el.offsetHeight
    const above = rect.top - height - 8
    const below = rect.bottom + 8
    if (above >= 8 || below + height <= window.innerHeight - 8) {
      // Above the plotting area, else below it, centred on the moment and kept inside the window.
      const left = clamp(x - width / 2, 8, window.innerWidth - width - 8)
      setPos({ left: Math.round(left), top: Math.round(above >= 8 ? above : below) })
      return
    }
    // No room above or below (a very short window): beside the moment, on the side with room, never under the pointer.
    const right = x + 12
    const left = right + width <= window.innerWidth - 8 ? right : Math.max(8, x - 12 - width)
    setPos({ left: Math.round(left), top: Math.round(clamp(rect.top + rect.height / 2 - height / 2, 8, Math.max(8, window.innerHeight - height - 8))) })
  }
  createEffect(on(() => [props.fraction, props.readings], () => queueMicrotask(place)))
  onMount(place)
  const now = () => env.status.now()
  const when = (at: number) => clock(at, now(), env.locale())
  const value = (used: number) => pct(Math.round((props.look.left ? 100 - used : used) * 10) / 10, env.locale())
  const other = (used: number) => pct(Math.round((props.look.left ? used : 100 - used) * 10) / 10, env.locale())
  const kind = (r: Reading) =>
    props.demo && (r.kind === "recorded" || r.kind === "held") ? t("chart.read.demo")
    : r.kind === "recorded" ? t("chart.read.recorded")
    : r.kind === "held" ? t("chart.read.held", { time: when(r.observedAt!) })
    : r.kind === "projected" ? t("chart.read.projected")
    : t("chart.read.none")
  const full = () => props.look.tooltipValues === "full"
  const shownKey = props.look.left ? "allowance.left" : "allowance.used"
  const otherKey = props.look.left ? "allowance.used" : "allowance.left"
  return (
    <Portal>
      <div ref={el} class="osb-tip" role="status" style={{ left: `${pos().left}px`, top: `${pos().top}px` }}>
        <Show
          when={props.axis === "time"}
          fallback={
            <>
              <b>{t("chart.through", { value: pct(Math.round(props.fraction * 100), env.locale()) })}</b>
              {/* The even pace is the same for every window at the same share of its period: said once. */}
              <Show when={full() && props.look.even && props.readings.some(r => r.even !== undefined)}>
                <span class="osb-tip-kind">{t("chart.tip.even", { value: value(props.readings.find(r => r.even !== undefined)!.even!) })}</span>
              </Show>
            </>
          }
        >
          <b>{when(props.readings[0]?.at ?? 0)}</b>
        </Show>
        <Index each={props.readings}>
          {(r, i) => (
            <div class="osb-tip-row" data-kind={r().kind}>
              <Show when={props.axis === "period"}>
                <span class="osb-tip-name" data-series={String(props.series[i]?.colour ?? 1)}>
                  {props.series[i]?.name} · {when(r().at)}
                </span>
              </Show>
              <span>
                <Show when={r().used !== undefined} fallback={t("chart.read.none")}>
                  <b>{t(shownKey, { value: value(r().used!) })}</b>
                  <Show when={full()}> · {t(otherKey, { value: other(r().used!) })}</Show>
                </Show>
              </span>
              <Show when={r().used !== undefined}>
                <span class="osb-tip-kind">{kind(r())}</span>
              </Show>
              <Show when={full() && props.axis === "time" && r().even !== undefined && props.look.even}>
                <span class="osb-tip-kind">{t("chart.tip.even", { value: value(r().even!) })}</span>
              </Show>
              <Show when={full() && props.axis === "time" && r().kind !== "projected" && props.look.projection && props.series[i]?.timeline.projectionEnd}>
                {end => <span class="osb-tip-kind">{t("chart.tip.projection", { value: value(end().used), time: when(end().at) })}</span>}
              </Show>
            </div>
          )}
        </Index>
      </div>
    </Portal>
  )
}

/** A small line of the period beside a window's figure: what has been used so far, and where the pace leads. */
export function Sparkline(props: { series: Series; look: GraphLook; label: string }) {
  const W = 64
  const H = 16
  const tl = () => props.series.timeline
  const shown = (used: number) => (props.look.left ? 100 - used : used)
  const y = (used: number) => 1 + (1 - shown(used) / 100) * (H - 2)
  const x = (at: number) => fractionOf(tl(), at) * W
  const path = () => {
    const s = tl().samples
    if (s.length === 0) return undefined
    let d = `M${f1(x(s[0]!.at))},${f1(y(s[0]!.used))}`
    for (let i = 1; i < s.length; i++) d += `H${f1(x(s[i]!.at))}V${f1(y(s[i]!.used))}`
    return `${d}H${f1(x(tl().now))}`
  }
  const projection = () => {
    const end = tl().projectionEnd
    const latest = tl().samples.at(-1)
    return props.look.projection && end && latest ? `M${f1(x(tl().now))},${f1(y(latest.used))}L${f1(x(end.at))},${f1(y(end.used))}` : undefined
  }
  return (
    <svg class="osb-spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={props.label}>
      <Show when={props.look.even && tl().startKnown}>
        <path class="osb-graph-even" d={`M0,${f1(y(0))}L${W},${f1(y(100))}`} />
      </Show>
      <Show when={path()}>{d => <path class="osb-graph-line" d={d()} stroke-width={Math.max(1, props.look.line * 0.8)} />}</Show>
      <Show when={projection()}>{d => <path class="osb-graph-projection" d={d()} />}</Show>
    </svg>
  )
}

/**
 * Windows compared side by side: a bar each of the share now, with a mark where the even pace would be and, fainter,
 * how far the pace so far leads by the reset.
 */
export function CompareBars(props: {
  env: Env
  rows: readonly { key: string; name: string; used: number; tone?: string; timeline?: Timeline; text: string }[]
  look: { projection: boolean; even: boolean; rounding: number; left: boolean }
}) {
  const shown = (used: number) => clamp(props.look.left ? 100 - used : used, 0, 100)
  return (
    <div class="osb-compare">
      {/* By position, not by object: new figures move each bar in place rather than building its row again. */}
      <Index each={props.rows}>
        {r => {
          const even = () => (props.look.even && r().timeline ? evenAt(r().timeline!, r().timeline!.now) : undefined)
          const reset = () => (props.look.projection ? r().timeline?.projectionEnd?.used : undefined)
          const radius = () => `${(4 * props.look.rounding) / 100}px`
          return (
            <div class="osb-compare-row" data-tone={r().tone}>
              <span class="osb-compare-name">{r().name}</span>
              <span class="osb-compare-track" style={{ "border-radius": radius() }}>
                <Show when={reset() !== undefined}>
                  <span
                    class="osb-compare-ahead"
                    style={{
                      "inset-inline-start": `${Math.min(shown(r().used), shown(reset()!))}%`,
                      width: `${Math.abs(shown(reset()!) - shown(r().used))}%`,
                      "border-radius": radius(),
                    }}
                  />
                </Show>
                <span class="osb-compare-fill" style={{ width: `${shown(r().used)}%`, "border-radius": radius() }} />
                <Show when={even() !== undefined}>
                  <span class="osb-compare-even" style={{ "inset-inline-start": `${shown(even()!)}%` }} />
                </Show>
              </span>
              <span class="osb-compare-value">{r().text}</span>
            </div>
          )
        }}
      </Index>
    </div>
  )
}

/** The key to the graphs in a view: what each line is, only those drawn. */
export function GraphKey(props: { t: (key: string) => string; even: boolean; projection: boolean; series?: readonly Series[] }): JSX.Element {
  return (
    <span class="osb-chart-key" aria-hidden="true">
      <Index each={props.series ?? []}>{s => <span class="osb-key-series" data-series={String(s().colour ?? 1)}>{s().name}</span>}</Index>
      <Show when={props.even}>
        <span class="osb-key-even">{props.t("chart.even")}</span>
      </Show>
      <Show when={props.projection}>
        <span class="osb-key-projection">{props.t("chart.projection")}</span>
      </Show>
    </span>
  )
}
