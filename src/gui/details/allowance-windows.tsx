/**
 * An allowance's windows in a detail view: each as a card with its graph, every one in a single graph with a line
 * each, or compared side by side as bars; and the words for a window's pace and reset.
 */
import { For, Match, Show, Switch, createMemo, createSignal, type JSX } from "solid-js"
import { ordered, type AllowanceWindow } from "../../core/allowance"
import { emptyTimeline, noHistory, stillTimeline, timeline, type Reading, type Timeline } from "../../core/chart"
import { OVER_TIME_STYLES, TIME_STYLES } from "../../core/detail-options"
import { age, clock, countdown, pct } from "../../core/format"
import { lengthOf, periodFits, type Period } from "../../core/history"
import { basisOf } from "../../core/provenance"
import { Row } from "../parts"
import type { ProviderView } from "../status"
import { CompareBars, GraphKey, PeriodGraph, Sparkline, type GraphLook, type Hover, type Series } from "../usage-chart"
import type { DetailScope } from "./scope"

export const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/**
 * A provider's windows in their order, keyed by window id rather than by object: new figures (new objects for the
 * same windows) update what each window draws in place, its graph, hover and measured width kept, instead of building
 * it again.
 */
export const EachWindow = (p: { provider: ProviderView; children: (w: () => AllowanceWindow) => JSX.Element }) => {
  const ids = createMemo(() => ordered(p.provider.windows).map(w => w.id), [], { equals: sameIds })
  return (
    <For each={ids()}>
      {id => {
        // The window as last found. When the windows change, the graphs below can update before `ids` drops a window
        // that has gone, so this keeps the last figures for that moment rather than reading a window that is no longer
        // there (which a <Show> accessor reports as a stale read, and which failed the whole settings page).
        let last: AllowanceWindow | undefined
        const w = createMemo(() => (last = p.provider.windows.find(x => x.id === id) ?? last))
        return <Show when={w()}>{(_: () => AllowanceWindow) => p.children(w as () => AllowanceWindow)}</Show>
      }}
    </For>
  )
}

/** A graph's room, empty, while the history it will draw is on its way. */
export const GraphRoom = (p: { height: number; busy?: boolean }) => (
  <div class="osb-graph" aria-busy={p.busy === false ? undefined : "true"}>
    <div class="osb-graph-area" style={{ height: `${p.height}px` }} />
  </div>
)

export function createWindowViews(scope: DetailScope) {
  const { env, look, n, demo } = scope
  const { status, t, locale, prefs } = env
  const { ShareBar } = scope.parts

  /** A badge for a state that is not ok, in its tone. */
  const StateBadge = (b: { state: string; tone: string | undefined }) => (
    <Show when={b.state !== "ok"}>
      <span class="osb-badge" data-tone={b.tone}>
        {t(`allowance.state.${b.state}`)}
      </span>
    </Show>
  )
  /** Where the pace leads, labelled as a projection; under compared bars, with the window's name first. */
  const Projected = (p: { text: string; name?: string }) => (
    <span class="osb-meta osb-summary">
      <Show when={p.name}>
        <b>{p.name}</b> ·{" "}
      </Show>
      <span class="osb-tag" data-basis="projected">
        {t("chart.basis.projected")}
      </span>{" "}
      {p.text}
    </span>
  )

  /** A window's tone in its view: its state's, from the widget's warning level, so it reads as it does in the bar. */
  const toneOfWindow = (state: string) => (state === "exhausted" ? "danger" : state === "warning" ? "warning" : state === "ok" ? "success" : undefined)
  /** A window that can be graphed now: a share, a reset ahead, not stale. */
  const live = (w: AllowanceWindow, id: string) => w.usedPercent !== undefined && w.resetsAt !== undefined && w.resetsAt > status.now() && env.stateOf(w, id) !== "stale"
  /** A window in its current period: a share and a reset ahead, stale or not. */
  const current = (w: AllowanceWindow) => w.usedPercent !== undefined && w.resetsAt !== undefined && w.resetsAt > status.now()
  /** The window's period as recorded; a stale window's as far as it was seen, with no pace read from it. */
  const timelineOf = (w: AllowanceWindow, id: string, period: Period | undefined): Timeline | undefined => {
    if (!period || !current(w) || !periodFits(period, w, status.now())) return undefined
    const tl = timeline(period, w.usedPercent!, w.observedAt, status.now())
    return env.stateOf(w, id) === "stale" ? stillTimeline(tl) : tl
  }
  /** A current window's period with nothing recorded, for the chosen style to draw empty, where its length is known. */
  const emptyOf = (w: AllowanceWindow): Timeline | undefined => {
    const length = lengthOf(w)
    return current(w) && length !== undefined ? emptyTimeline(w.resetsAt!, length, status.now()) : undefined
  }
  /** Why a window has no graph: its own reason, or a server part from before 1.1.0, which keeps no history. A window that
   *  has reset since it was seen says so in its reset line. */
  const whyNone = (w: AllowanceWindow, period: Period | undefined): string | undefined => {
    if (w.resetsAt !== undefined && w.resetsAt <= status.now()) return undefined
    const why = noHistory(w, period, demo())
    if (!why) return undefined
    if (why === "no-period" && !status.serverCurrent()) return t("chart.none.server")
    return t(`chart.none.${why}`)
  }
  /** Where the pace leads, in words; the projection is labelled as one. */
  const interpretation = (tl: Timeline | undefined, left: boolean) => {
    const p = tl?.projection
    if (!tl || tl.stale) return undefined
    if (!p) return t("chart.early")
    if (p.runsOutAt !== undefined && p.runsOutAt < tl.end) {
      return p.runsOutAt <= status.now() ? t("chart.out") : t("chart.runsOut", { time: countdown(p.runsOutAt - status.now()), clock: clock(p.runsOutAt, status.now(), locale()) })
    }
    return left ? t("chart.atReset.left", { value: pct(100 - p.atReset, locale()) }) : t("chart.atReset.used", { value: pct(p.atReset, locale()) })
  }
  const resetText = (w: AllowanceWindow, id: string) => {
    if (w.resetsAt === undefined) return undefined
    if (w.resetsAt <= status.now()) return t("allowance.reset.passed")
    const how = look.dopt(id, "reset")
    if (how === "off") return undefined
    const parts = [
      how !== "time" ? t("allowance.resets", { time: countdown(w.resetsAt - status.now()) }) : t("allowance.resetsAt", { time: clock(w.resetsAt, status.now(), locale()) }),
      how === "both" ? clock(w.resetsAt, status.now(), locale()) : "",
      w.resetBasis === "calculated" ? t("allowance.reset.calculated") : "",
    ]
    return parts.filter(Boolean).join(" · ")
  }
  const iso = (at: number | undefined) => (at === undefined ? t("na") : new Date(at).toISOString())

  /** Technical detail for Developer mode: where the figure came from, how fresh it is, and the history behind the graph.
   *  Not for demonstration figures, which have no source, observation or history. */
  const WindowDiag = (d: { window: AllowanceWindow; period?: Period; tl?: Timeline }) => (
    <dl class="osb-dl osb-diag">
      <Row k={t("chart.diag.source")}>{`${d.window.source} · ${basisOf(d.window)}`}</Row>
      <Row k={t("chart.diag.observed")}>{iso(d.window.observedAt)}</Row>
      <Row k={t("chart.diag.providerTime")}>{iso(d.window.providerObservedAt)}</Row>
      <Row k={t("chart.diag.retrieved")}>{iso(d.window.retrievedAt)}</Row>
      <Row k={t("chart.diag.cacheRead")}>{iso(status.snapshotAt())}</Row>
      <Row k={t("chart.diag.resets")}>{iso(d.window.resetsAt)}</Row>
      <Row k={t("chart.diag.starts")}>{iso(d.period?.startsAt)}</Row>
      <Row k={t("chart.diag.history")}>
        {d.period ? t("chart.diag.samples", { count: d.period.samples.length, since: iso(d.period.samples[0]?.at) }) : (whyNone(d.window, d.period) ?? t("na"))}
      </Row>
      <Row k={t("chart.diag.rate")}>{d.tl?.projection ? `${((d.tl.projection.rate * 3_600_000) || 0).toFixed(2)} %/h` : t("na")}</Row>
    </dl>
  )

  const WindowCard = (d: { window: AllowanceWindow; id: string; period?: Period; pending?: boolean; hover?: Hover }) => {
    const w = () => d.window
    const state = () => env.stateOf(w(), d.id)
    const tone = () => toneOfWindow(state())
    const style = () => String(look.dopt(d.id, "graph"))
    const g = () => look.graph(d.id)
    const tl = createMemo(() => timelineOf(w(), d.id, d.period))
    const series = (): Series | undefined => (tl() ? { key: w().id, name: env.windowName(w()), timeline: tl()! } : undefined)
    // With nothing recorded for its period, the chosen style is still drawn: the period empty (axes, markers and the
    // even pace), with the reason beneath, rather than the share as a bar as if another style were chosen.
    const empty = createMemo((): Series | undefined => {
      if (tl()) return undefined
      const span = emptyOf(w())
      return span ? { key: w().id, name: env.windowName(w()), timeline: span } : undefined
    })
    // The moment the pointer is on in the graph: the window's figure shows the share then, said as what it is.
    const [reading, setReading] = createSignal<Reading | undefined>()
    const shown = (used: number) => pct(Math.round((g().left ? 100 - used : used) * 10) / 10, locale())
    // A window that has reset since it was seen: its last figure is of a period that is over, so nothing is said of
    // now (its history stays; its reset line says why).
    const expired = () => state() === "expired"
    const figure = () => {
      if (expired()) return t("na")
      const r = reading()
      if (r?.kind === "none") return t("na")
      if (r?.used !== undefined) return t(g().left ? "allowance.left" : "allowance.used", { value: shown(r.used) })
      return w().usedPercent !== undefined ? t(g().left ? "allowance.left" : "allowance.used", { value: shown(w().usedPercent!) }) : ""
    }
    const provenance = () =>
      demo() ? t("settings.detail.demo") : [t(`allowance.basis.${basisOf(w())}`), t(`allowance.source.${w().source}`), w().model ? t("allowance.model", { model: w().model! }) : "", t("allowance.seen", { age: age(status.now() - w().observedAt) })]
        .filter(Boolean)
        .join(" · ")
    const overTime = () => OVER_TIME_STYLES.includes(style()) && tl() !== undefined
    // The first read of the history is on its way and the window can be graphed: keep the graph's room, empty.
    const waiting = () => d.pending === true && OVER_TIME_STYLES.includes(style()) && live(w(), d.id)
    const summary = () => (look.on(d.id, "summary") ? interpretation(tl(), g().left) : undefined)
    return (
      <div class="osb-win" data-tone={tone()}>
        <div class="osb-win-head">
          <b title={provenance()}>{env.windowName(w())}</b>
          <Show when={basisOf(w()) === "estimated" || basisOf(w()) === "calculated"}>
            <span class="osb-tag">{t(`allowance.basis.${basisOf(w())}`)}</span>
          </Show>
          <StateBadge state={state()} tone={tone()} />
          <Show when={style() === "sparkline" && w().usedPercent !== undefined}>
            {/* An expired window's sparkline is its slot, empty: `empty()` needs a current period. */}
            <Show when={series() ?? empty()} fallback={<svg class="osb-spark" width="64" height="16" viewBox="0 0 64 16" aria-hidden="true" />}>
              {s => <Sparkline series={s()} look={g()} label={summary() ?? env.windowName(w())} />}
            </Show>
          </Show>
          <span data-point={reading()?.kind}>{figure()}</span>
        </div>
        <Show when={w().usedPercent !== undefined}>
          <Switch>
            <Match when={overTime()}>
              <PeriodGraph env={env} series={[series()!]} look={g()} axis="time" hover={d.hover} onRead={r => setReading(r?.[0])} label={summary() ?? env.windowName(w())} demo={demo()} />
            </Match>
            <Match when={waiting()}>
              <GraphRoom height={g().height} />
            </Match>
            <Match when={OVER_TIME_STYLES.includes(style()) && empty()}>
              {s => <PeriodGraph env={env} series={[s()]} look={g()} axis="time" hover={d.hover} onRead={r => setReading(r?.[0])} label={env.windowName(w())} demo={demo()} />}
            </Match>
            <Match when={OVER_TIME_STYLES.includes(style())}>
              <GraphRoom height={g().height} busy={false} />
            </Match>
            <Match when={!TIME_STYLES.includes(style()) && !expired()}>
              <ShareBar id={d.id} value={g().left ? 100 - w().usedPercent! : w().usedPercent!} muted={state() === "stale"} />
            </Match>
          </Switch>
        </Show>
        <Show when={summary()}>{s => <Projected text={s()} />}</Show>
        <Show when={!tl() && !d.pending && TIME_STYLES.includes(style()) && whyNone(w(), d.period)}>{why => <span class="osb-meta osb-why">{why()}</span>}</Show>
        <Show when={w().remaining !== undefined && w().limit !== undefined}>
          <span class="osb-meta">
            {t("allowance.remaining", { remaining: n(w().remaining!), limit: n(w().limit!), unit: w().unit ? t(`unit.${w().unit}`) : "" })}
          </span>
        </Show>
        <Show when={w().remaining !== undefined && w().limit === undefined}>
          <span class="osb-meta">{t("allowance.amountRemaining", { amount: [n(w().remaining!), w().unit && t(`unit.${w().unit}`)].filter(Boolean).join(" ") })}</span>
        </Show>
        <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{text()}</span>}</Show>
        <Show when={w().source === "acp-cooldown" && w().status}>
          <span class="osb-meta">{w().status}</span>
        </Show>
        <Show when={prefs().developer && !demo()}>
          <WindowDiag window={w()} period={d.period} tl={tl()} />
        </Show>
      </div>
    )
  }

  /** Every graphed window in one graph, each across the width from its own start to its own reset. */
  const CombinedGraph = (d: { provider: ProviderView; id: string; periods: Record<string, Period>; awaits: (w: AllowanceWindow) => boolean }) => {
    const g = () => look.graph(d.id)
    // One graph of every window draws lines: the card styles that do not become a line here.
    const combinedLook = createMemo((): GraphLook => (g().style === "sparkline" || g().style === "columns" ? { ...g(), style: "line" } : g()))
    const series = createMemo(() =>
      ordered(d.provider.windows)
        .map(w => ({ w, tl: timelineOf(w, d.id, d.periods[w.id]) }))
        .filter((s): s is { w: AllowanceWindow; tl: Timeline } => s.tl !== undefined)
        .slice(0, 4)
        .map((s, i): Series => ({ key: s.w.id, name: env.windowName(s.w), timeline: s.tl, colour: i + 1 })),
    )
    // While the history is on its way, a window that can be graphed keeps its place in the graph rather than drawing
    // its own bar for a moment.
    const waitingIds = createMemo(
      () => ordered(d.provider.windows).filter(w => d.awaits(w) && live(w, d.id) && !series().some(s => s.key === w.id)).map(w => w.id),
      [],
      { equals: sameIds },
    )
    const inGraph = (id: string) => series().some(s => s.key === id) || waitingIds().includes(id)
    return (
      <>
        <Show when={series().length > 0 || waitingIds().length > 0}>
          <div class="osb-win osb-combined">
            <Show when={series().length > 0} fallback={<GraphRoom height={combinedLook().height} />}>
              <PeriodGraph env={env} series={series()} look={combinedLook()} axis="period" label={t("chart.combined")} demo={demo()} />
            </Show>
            <span class="osb-meta">{t("chart.combined")}</span>
            <Show when={look.on(d.id, "legend")}>
              <GraphKey t={t} series={series()} even={g().even && series().some(s => s.timeline.startKnown)} projection={g().projection} />
            </Show>
          </div>
        </Show>
        <EachWindow provider={d.provider}>
          {w => (
            <Show when={inGraph(w().id)} fallback={<WindowCard window={w()} id={d.id} period={d.periods[w().id]} pending={d.awaits(w())} />}>
              <WindowLine window={w()} id={d.id} period={d.periods[w().id]} colour={series().find(s => s.key === w().id)?.colour} />
            </Show>
          )}
        </EachWindow>
      </>
    )
  }

  /** A window's figures without its graph, under a combined graph: its name, state, figure, pace and reset. */
  const WindowLine = (d: { window: AllowanceWindow; id: string; period?: Period; colour?: number }) => {
    const w = () => d.window
    const state = () => env.stateOf(w(), d.id)
    const g = () => look.graph(d.id)
    const tl = createMemo(() => timelineOf(w(), d.id, d.period))
    const summary = () => (look.on(d.id, "summary") ? interpretation(tl(), g().left) : undefined)
    return (
      <div class="osb-win" data-tone={toneOfWindow(state())}>
        <div class="osb-win-head">
          <b class="osb-key-series" data-series={d.colour !== undefined ? String(d.colour) : undefined}>
            {env.windowName(w())}
          </b>
          <StateBadge state={state()} tone={toneOfWindow(state())} />
          <span>{w().usedPercent !== undefined ? t(g().left ? "allowance.left" : "allowance.used", { value: pct(g().left ? 100 - w().usedPercent! : w().usedPercent!, locale()) }) : ""}</span>
        </div>
        <Show when={summary()}>{s => <Projected text={s()} />}</Show>
        <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{text()}</span>}</Show>
        <Show when={prefs().developer && !demo()}>
          <WindowDiag window={w()} period={d.period} tl={tl()} />
        </Show>
      </div>
    )
  }

  /** Every window as a bar of its share now, compared side by side. */
  const Compared = (d: { provider: ProviderView; id: string; periods: Record<string, Period> }) => {
    const g = () => look.graph(d.id)
    const barsLook = createMemo(() => ({ projection: g().projection, even: g().even, rounding: look.num(d.id, "rounding", 100), left: g().left }), undefined, {
      equals: (a, b) => a !== undefined && a.projection === b.projection && a.even === b.even && a.rounding === b.rounding && a.left === b.left,
    })
    const rows = () =>
      ordered(d.provider.windows)
        .filter(w => w.usedPercent !== undefined)
        .map(w => ({
          key: w.id,
          name: env.windowName(w),
          used: w.usedPercent!,
          tone: toneOfWindow(env.stateOf(w, d.id)),
          timeline: timelineOf(w, d.id, d.periods[w.id]),
          text: pct(g().left ? 100 - w.usedPercent! : w.usedPercent!, locale()),
        }))
    return (
      <div class="osb-win osb-compared">
        <CompareBars env={env} rows={rows()} look={barsLook()} />
        <EachWindow provider={d.provider}>
          {w => (
            <Show when={look.on(d.id, "summary") && interpretation(timelineOf(w(), d.id, d.periods[w().id]), g().left)}>
              {s => <Projected name={env.windowName(w())} text={s()} />}
            </Show>
          )}
        </EachWindow>
        <Show when={look.dopt(d.id, "reset") !== "off"}>
          <EachWindow provider={d.provider}>{w => <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{`${env.windowName(w())} · ${text()}`}</span>}</Show>}</EachWindow>
        </Show>
        <Show when={prefs().developer && !demo()}>
          <EachWindow provider={d.provider}>{w => <WindowDiag window={w()} period={d.periods[w().id]} tl={timelineOf(w(), d.id, d.periods[w().id])} />}</EachWindow>
        </Show>
      </div>
    )
  }

  return { toneOfWindow, StateBadge, live, timelineOf, WindowCard, CombinedGraph, Compared }
}
