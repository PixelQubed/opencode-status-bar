/**
 * The detail views opened by clicking a widget. Each is a short list of facts, grouped, with the basis of every figure
 * stated: observed, reported by OpenCode, configured, stale or unavailable. None of them is a dashboard.
 */
import { ErrorBoundary, For, Match, Show, Switch, createEffect, createMemo, createSignal, on, untrack, type JSX } from "solid-js"
import { classifyBalance, ordered, type AllowanceWindow, type Balance } from "../core/allowance"
import { noHistory, timeline, type Reading, type Timeline } from "../core/chart"
import { cleanDetail } from "../core/contrib"
import { TIME_STYLES } from "../core/detail-options"
import { age, clock, countdown, dateFormat, middle, money, pct, usd, whole } from "../core/format"
import { DEFAULT_LOOK, type GaugeLook } from "../core/gauge"
import { basisOf } from "../core/provenance"
import { total, type Tokens } from "../core/session-stats"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER } from "../core/sources"
import type { Contributions } from "./contrib"
import { createDetailLook } from "./detail-look"
import { ManagerRestart } from "./manager"
import type { Env } from "./env"
import { Gauge } from "./gauges"
import { carryPeriods, periodFits, type Period } from "../core/history"
import { Meter, ProviderMark, Row } from "./parts"
import { CompareBars, GraphKey, PeriodGraph, Sparkline, createHover, measuredWidth, type GraphLook, type Hover, type Series } from "./usage-chart"
import type { ProviderView } from "./status"

export interface DetailActions {
  /** Closes the open detail view. */
  close(refocus: boolean): void
  openSettings(): void
}

export interface Detail {
  readonly label: string
  readonly body: () => JSX.Element
}

export interface DetailOptions {
  /** True while the views show demonstration figures (the Detail View settings' preview): no history is theirs. */
  readonly demo?: () => boolean
}

/** One provider's history as a view read it: whose it is (provider and accounts), for which figures, and the periods. */
interface HistoryRead {
  readonly key: string
  readonly observedAt?: number
  readonly periods: Readonly<Record<string, Period>>
}

const sameIds = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])
const samePeriods = (a: Readonly<Record<string, Period>>, b: Readonly<Record<string, Period>>) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
}

export function createDetails(env: Env, actions: DetailActions, contrib: Contributions, options: DetailOptions = {}) {
  const { ctx, status, t, tn, locale, prefs } = env
  const n = (value: number) => whole(value, locale())
  const look = createDetailLook(env)
  /**
   * The history each provider's view last read, by provider and account, kept while these views live: a view opened
   * again starts from it, and reads again only when there are new figures.
   */
  const historyRead = new Map<string, HistoryRead>()
  const demo = () => options.demo?.() === true

  /**
   * Read again, in a view's top corner: the icon turns while the reading runs (at least one turn, so a quick answer is
   * still seen), and the button cannot be pressed again meanwhile.
   */
  const Refresh = (r: { label: string; note: string; run: () => Promise<unknown> | void }) => {
    const [busy, setBusy] = createSignal(false)
    const press = async () => {
      if (busy()) return
      setBusy(true)
      const turn = new Promise(done => setTimeout(done, 700))
      await Promise.allSettled([Promise.resolve().then(r.run), turn])
      setBusy(false)
    }
    return (
      <span class="osb-refresh" data-busy={busy() ? "" : undefined}>
        <ctx.ui.Tooltip value={r.note} placement="top">
          <ctx.ui.IconButton icon="refresh" size="small" variant="ghost" label={r.label} disabled={busy()} onClick={() => void press()} />
        </ctx.ui.Tooltip>
      </span>
    )
  }

  /** Token counts by kind; the tokens view's options hide reasoning or cache rows and add each kind's share. */
  const TokenRows = (k: { tokens: Tokens; id?: string }) => {
    const shows = (key: string) => (k.id === "tokens" ? look.on("tokens", key) : true)
    const share = () => k.id === "tokens" && look.on("tokens", "share")
    const sum = () => total(k.tokens)
    const value = (v: number) => (share() && sum() > 0 ? `${n(v)} · ${pct((v / sum()) * 100, locale())}` : n(v))
    return (
      <dl class="osb-dl">
        <Row k={t("tokens.input")}>{value(k.tokens.input)}</Row>
        <Row k={t("tokens.output")}>{value(k.tokens.output)}</Row>
        <Show when={shows("reasoning")}>
          <Row k={t("tokens.reasoning")}>{value(k.tokens.reasoning)}</Row>
        </Show>
        <Show when={shows("cache")}>
          <Row k={t("tokens.cacheRead")}>{value(k.tokens.cache.read)}</Row>
          <Row k={t("tokens.cacheWrite")}>{value(k.tokens.cache.write)}</Row>
        </Show>
        <Row k={t("tokens.total")}>
          <b>{n(sum())}</b>
        </Row>
      </dl>
    )
  }

  /**
   * A share as a full-width bar in a view, as its options draw it: a meter, a segmented bar (the bar's own gauge, on
   * whole device pixels at the view's width), or nothing.
   */
  const ShareBar = (b: { id: string; value: number; muted?: boolean }) => {
    const style = () => String(look.dopt(b.id, "graph"))
    let box: HTMLSpanElement | undefined
    const width = measuredWidth(() => box)
    const segmentsLook = (): GaugeLook => ({
      ...DEFAULT_LOOK,
      style: "segments",
      length: Math.floor(width()),
      thickness: 150,
      segments: look.num(b.id, "segments", 10),
      segmentGap: look.num(b.id, "segmentGap", 1),
      rounding: look.num(b.id, "rounding", 100),
      animate: look.dopt(b.id, "motion") !== "off",
    })
    return (
      <Switch>
        <Match when={style() === "segments"}>
          <span ref={box} class="osb-win-gauge">
            <Show when={width() > 0}>
              <Gauge look={segmentsLook()} base={{ ring: 14, line: 1.5, dpr: env.dpr() * look.frame(b.id).scale }} share={{ value: b.value, tone: b.muted ? "muted" : undefined }} />
            </Show>
          </span>
        </Match>
        <Match when={style() !== "none"}>
          <Meter value={b.value} tone={b.muted ? "muted" : undefined} radius={look.num(b.id, "rounding", 100)} />
        </Match>
      </Switch>
    )
  }

  // ---- Allowances
  /** A window's tone in its view: its state's, from the widget's warning level, so it reads as it does in the bar. */
  const toneOfWindow = (state: string) => (state === "exhausted" ? "danger" : state === "warning" ? "warning" : state === "ok" ? "success" : undefined)
  /** A window that can be graphed now: a share, a reset ahead, not stale. */
  const live = (w: AllowanceWindow, id: string) => w.usedPercent !== undefined && w.resetsAt !== undefined && w.resetsAt > status.now() && env.stateOf(w, id) !== "stale"
  const timelineOf = (w: AllowanceWindow, id: string, period: Period | undefined): Timeline | undefined =>
    period && live(w, id) && periodFits(period, w, status.now()) ? timeline(period, w.usedPercent!, w.observedAt, status.now()) : undefined
  /** Why a window has no graph: its own reason, or a server part from before 1.1.0, which keeps no history. */
  const whyNone = (w: AllowanceWindow, period: Period | undefined): string | undefined => {
    const why = noHistory(w, period, demo())
    if (!why) return undefined
    if (why === "no-period" && !status.serverCurrent()) return t("chart.none.server")
    return t(`chart.none.${why}`)
  }
  /** Where the pace leads, in words; the projection is labelled as one. */
  const interpretation = (tl: Timeline | undefined, left: boolean) => {
    const p = tl?.projection
    if (!tl) return undefined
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

  /** Technical detail for Developer mode: where the figure came from, how fresh it is, and the history behind the graph. */
  const WindowDiag = (d: { window: AllowanceWindow; period?: Period; tl?: Timeline }) => (
    <dl class="osb-dl osb-diag">
      <Row k={t("chart.diag.source")}>{`${d.window.source} · ${basisOf(d.window)}`}</Row>
      <Row k={t("chart.diag.observed")}>{iso(d.window.observedAt)}</Row>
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
    // The moment the pointer is on in the graph: the window's figure shows the share then, said as what it is.
    const [reading, setReading] = createSignal<Reading | undefined>()
    const shown = (used: number) => pct(Math.round((g().left ? 100 - used : used) * 10) / 10, locale())
    const figure = () => {
      const r = reading()
      if (r?.kind === "none") return t("na")
      if (r?.used !== undefined) return t(g().left ? "allowance.left" : "allowance.used", { value: shown(r.used) })
      return w().usedPercent !== undefined ? t(g().left ? "allowance.left" : "allowance.used", { value: shown(w().usedPercent!) }) : ""
    }
    const provenance = () =>
      [t(`allowance.basis.${basisOf(w())}`), t(`allowance.source.${w().source}`), w().model ? t("allowance.model", { model: w().model! }) : "", t("allowance.seen", { age: age(status.now() - w().observedAt) })]
        .filter(Boolean)
        .join(" · ")
    const overTime = () => ["area", "line", "columns"].includes(style()) && tl() !== undefined
    // The first read of the history is on its way and the window can be graphed: keep the graph's room, empty.
    const waiting = () => d.pending === true && ["area", "line", "columns"].includes(style()) && live(w(), d.id)
    const summary = () => (look.on(d.id, "summary") ? interpretation(tl(), g().left) : undefined)
    return (
      <div class="osb-win" data-tone={tone()}>
        <div class="osb-win-head">
          <b title={provenance()}>{env.windowName(w())}</b>
          <Show when={basisOf(w()) === "estimated" || basisOf(w()) === "calculated"}>
            <span class="osb-tag">{t(`allowance.basis.${basisOf(w())}`)}</span>
          </Show>
          <Show when={state() !== "ok"}>
            <span class="osb-badge" data-tone={tone()}>
              {t(`allowance.state.${state()}`)}
            </span>
          </Show>
          <Show when={style() === "sparkline" && series()}>{s => <Sparkline series={s()} look={g()} label={summary() ?? env.windowName(w())} />}</Show>
          <span data-point={reading()?.kind}>{figure()}</span>
        </div>
        <Show when={w().usedPercent !== undefined}>
          <Switch>
            <Match when={overTime()}>
              <PeriodGraph env={env} series={[series()!]} look={g()} axis="time" hover={d.hover} onRead={r => setReading(r?.[0])} label={summary() ?? env.windowName(w())} />
            </Match>
            <Match when={waiting()}>
              <GraphRoom height={g().height} />
            </Match>
            <Match when={style() !== "sparkline" || !series()}>
              <ShareBar id={d.id} value={g().left ? 100 - w().usedPercent! : w().usedPercent!} muted={state() === "stale"} />
            </Match>
          </Switch>
        </Show>
        <Show when={summary()}>
          {s => (
            <span class="osb-meta osb-summary">
              <span class="osb-tag" data-basis="projected">
                {t("chart.basis.projected")}
              </span>{" "}
              {s()}
            </span>
          )}
        </Show>
        <Show when={!tl() && !d.pending && TIME_STYLES.includes(style()) && whyNone(w(), d.period)}>{why => <span class="osb-meta osb-why">{why()}</span>}</Show>
        <Show when={w().remaining !== undefined && w().limit !== undefined}>
          <span class="osb-meta">
            {t("allowance.remaining", { remaining: n(w().remaining!), limit: n(w().limit!), unit: w().unit ? t(`unit.${w().unit}`) : "" })}
          </span>
        </Show>
        <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{text()}</span>}</Show>
        <Show when={w().source === "acp-cooldown" && w().status}>
          <span class="osb-meta">{w().status}</span>
        </Show>
        <Show when={prefs().developer}>
          <WindowDiag window={w()} period={d.period} tl={tl()} />
        </Show>
      </div>
    )
  }

  /**
   * A provider's windows in their order, keyed by window id rather than by object: new figures (new objects for the
   * same windows) update what each window draws in place, its graph, hover and measured width kept, instead of building
   * it again.
   */
  const EachWindow = (p: { provider: ProviderView; children: (w: () => AllowanceWindow) => JSX.Element }) => {
    const ids = createMemo(() => ordered(p.provider.windows).map(w => w.id), [], { equals: sameIds })
    return <For each={ids()}>{id => <Show when={p.provider.windows.find(w => w.id === id)}>{w => p.children(w)}</Show>}</For>
  }

  /** A graph's room, empty, while the history it will draw is on its way. */
  const GraphRoom = (p: { height: number }) => (
    <div class="osb-graph" aria-busy="true">
      <div class="osb-graph-area" style={{ height: `${p.height}px` }} />
    </div>
  )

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
              <PeriodGraph env={env} series={series()} look={combinedLook()} axis="period" label={t("chart.combined")} />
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
          <Show when={state() !== "ok"}>
            <span class="osb-badge" data-tone={toneOfWindow(state())}>
              {t(`allowance.state.${state()}`)}
            </span>
          </Show>
          <span>{w().usedPercent !== undefined ? t(g().left ? "allowance.left" : "allowance.used", { value: pct(g().left ? 100 - w().usedPercent! : w().usedPercent!, locale()) }) : ""}</span>
        </div>
        <Show when={summary()}>
          {s => (
            <span class="osb-meta osb-summary">
              <span class="osb-tag" data-basis="projected">
                {t("chart.basis.projected")}
              </span>{" "}
              {s()}
            </span>
          )}
        </Show>
        <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{text()}</span>}</Show>
        <Show when={prefs().developer}>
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
              {s => (
                <span class="osb-meta osb-summary">
                  <b>{env.windowName(w())}</b> · <span class="osb-tag" data-basis="projected">{t("chart.basis.projected")}</span> {s()}
                </span>
              )}
            </Show>
          )}
        </EachWindow>
        <Show when={look.dopt(d.id, "reset") !== "off"}>
          <EachWindow provider={d.provider}>{w => <Show when={resetText(w(), d.id)}>{text => <span class="osb-meta">{`${env.windowName(w())} · ${text()}`}</span>}</Show>}</EachWindow>
        </Show>
        <Show when={prefs().developer}>
          <EachWindow provider={d.provider}>{w => <WindowDiag window={w()} period={d.periods[w().id]} tl={timelineOf(w(), d.id, d.periods[w().id])} />}</EachWindow>
        </Show>
      </div>
    )
  }

  /** Money or credit left: an amount in its currency, never a percentage of anything. */
  const BalanceDetail = (d: { balance: Balance }) => {
    const b = () => d.balance
    const state = () => classifyBalance(b(), env.opts())
    const tone = () => (state() === "exhausted" ? "danger" : undefined)
    return (
      <div class="osb-win" data-tone={tone()}>
        <div class="osb-win-head">
          <b title={[t(`allowance.basis.${b().basis}`), t(`allowance.source.${b().source}`), t("allowance.seen", { age: age(status.now() - b().observedAt) })].join(" · ")}>{t("allowance.balance")}</b>
          <Show when={b().basis === "estimated" || b().basis === "calculated"}>
            <span class="osb-tag">{t(`allowance.basis.${b().basis}`)}</span>
          </Show>
          <Show when={state() !== "ok"}>
            <span class="osb-badge" data-tone={tone()}>
              {t(`allowance.state.${state()}`)}
            </span>
          </Show>
          <span>{money(b().amount, b().currency, locale())}</span>
        </div>
      </div>
    )
  }

  // ---- Restarting the server so it loads this plugin's capture: only through the Extension Manager's idle-guarded
  // restart, and only after a second click, because it also relaunches the app and ends open terminals.
  const manager = env.ctx.use(ManagerRestart)
  const [asking, setAsking] = createSignal(false)
  const [restartNote, setRestartNote] = createSignal<string | undefined>()
  const restartServer = async () => {
    setAsking(false)
    const live = manager()
    if (live.status !== "active") return
    try {
      await live.value.restart({ reason: "Status bar: load the plugin's server part", whenIdle: true, server: true })
      setRestartNote(t("allowance.restart.requested"))
    } catch {
      setRestartNote(t("allowance.restart.failed"))
    }
  }
  const ServerRestart = () => (
    <div class="osb-actions">
      <Show
        when={manager().status === "active"}
        fallback={
          <p class="osb-note">
            {t("allowance.restart.command")} <code>opencode service restart</code>
          </p>
        }
      >
        <Show
          when={asking()}
          fallback={
            <ctx.ui.Button size="small" variant="ghost" icon="refresh" disabled={restartNote() !== undefined} onClick={() => setAsking(true)}>
              {t("allowance.restart.button")}
            </ctx.ui.Button>
          }
        >
          <p class="osb-note">{t("allowance.restart.confirm")}</p>
          <ctx.ui.Button size="small" variant="ghost" onClick={() => void restartServer()}>
            {t("allowance.restart.yes")}
          </ctx.ui.Button>
          <ctx.ui.Button size="small" variant="ghost" onClick={() => setAsking(false)}>
            {t("allowance.restart.no")}
          </ctx.ui.Button>
        </Show>
        <Show when={restartNote()}>
          <p class="osb-note">{restartNote()}</p>
        </Show>
      </Show>
    </div>
  )

  /** Why a provider has no figure: the server part is old, saw nothing, or saw responses it could not read. */
  const WhyUnknown = (d: { provider: ProviderView }) => {
    const seen = () => status.seenOf(d.provider.providerID)
    return (
      <Switch>
        <Match when={!status.serverCurrent()}>
          <p class="osb-note">{t("allowance.server.old")}</p>
          <ServerRestart />
        </Match>
        <Match when={seen() && seen()!.responses + seen()!.frames > 0 && seen()!.matched === 0}>
          <p class="osb-note">{t("allowance.seen.none", { count: seen()!.responses + seen()!.frames, provider: d.provider.name })}</p>
          <Show when={seen()!.hints.length > 0}>
            <p class="osb-meta">{t("allowance.seen.hints", { names: seen()!.hints.join(", ") })}</p>
          </Show>
        </Match>
        <Match when={true}>
          <p class="osb-note">{t("allowance.unknown.detail", { provider: d.provider.name })}</p>
        </Match>
      </Switch>
    )
  }

  const AllowanceDetail = (d: { provider: ProviderView }) => {
    const display = `allowance:${d.provider.providerID}`
    // Each window over its period, read from the server part when the view opens and when new figures arrive: the
    // history it already keeps, no request to any provider.
    // Opened again, the view starts from the history it last read, so it does not draw bars while it reads again.
    // Undefined until the first read: the cards then keep the graph's room instead of drawing a bar for a moment.
    const providerID = d.provider.providerID
    // What was read is this provider's history as of the accounts its figures are of: a switch of account never draws
    // the other account's periods, and switching back starts from what was read of that one.
    const whose = () => `${providerID}\u0001${d.provider.accountKey}`
    // Only the periods still current for the windows as they are now.
    const seed = (key: string): HistoryRead | undefined => {
      const cached = historyRead.get(key)
      return cached && { ...cached, periods: carryPeriods(cached.periods, {}, untrack(() => d.provider.windows), status.now()) }
    }
    const [read, setRead] = createSignal<HistoryRead | undefined>(seed(untrack(whose)))
    // What was read for the accounts shown now: the last read, else (just switched) what was read of them before, at once.
    const mine = createMemo(() => {
      const r = read()
      const key = whose()
      return r?.key === key ? r : untrack(() => seed(key))
    })
    // Each window's period while it is still the window's own (core/history.ts periodFits): one that a reset ended, or
    // that the latest figures no longer bear out, is not drawn.
    const periods = createMemo(
      () => {
        const all = mine()?.periods ?? {}
        const out: Record<string, Period> = {}
        for (const w of d.provider.windows) {
          const p = all[w.id]
          if (p && periodFits(p, w, status.now())) out[w.id] = p
        }
        return out
      },
      {},
      { equals: samePeriods },
    )
    let asked = 0
    createEffect(
      on(
        () => [d.provider.observedAt, whose()] as const,
        ([observedAt, key]) => {
          const had = untrack(mine)
          if (untrack(read) !== had) setRead(had)
          // Read already for these figures (the view opened again, its tab shown again): nothing new to read. A read
          // that found nothing is tried again, in case the server part was not answering.
          if (had && observedAt !== undefined && had.observedAt === observedAt && Object.keys(had.periods).length > 0) return
          const n = ++asked
          setReading(true)
          void status.history(providerID).then(next => {
            // An answer to an earlier read that arrives after a later one is not drawn.
            if (n !== asked) return
            setReading(false)
            const before = untrack(read)
            const kept: HistoryRead = { key, observedAt, periods: carryPeriods(before?.key === key ? before.periods : undefined, next, untrack(() => d.provider.windows), status.now()) }
            historyRead.set(key, kept)
            setRead(kept)
          })
        },
      ),
    )
    const pending = () => mine() === undefined
    // Whether a window waits for the read on its way, keeping its graph's room rather than drawing a bar for a moment:
    // before the first read (or the first of another account), or when new figures ended the period it had (a reset).
    // A window that had no history keeps what it draws.
    const [reading, setReading] = createSignal(false)
    const awaits = (w: AllowanceWindow) => pending() || (reading() && mine()?.periods[w.id] !== undefined && periods()[w.id] === undefined)
    const layout = () => String(look.dopt(display, "layout"))
    const g = () => look.graph(display)
    const charted = () => d.provider.windows.some(w => timelineOf(w, display, periods()[w.id]) !== undefined)
    // One moment for every card's graph when hover is synchronised; else each graph keeps its own.
    const shared = createHover()
    const hover = () => (look.on(display, "sync") ? shared : undefined)
    const graphed = () => layout() === "cards" && ["area", "line", "columns", "sparkline"].includes(String(look.dopt(display, "graph")))
    /** Whether the view draws anything from the history: a graph, or the pace marks on the compared bars. */
    const drawsHistory = () => layout() !== "cards" || graphed()
    const keyShown = () => charted() && look.on(display, "legend") && (layout() === "stacked" || graphed())
    const refreshed = () => {
      if (d.provider.providerID === OPENCODE_PROVIDER) {
        const at = status.usageSynced()
        return at !== undefined ? t("allowance.refreshed", { age: age(status.now() - at) }) : t("allowance.refreshed.host")
      }
      return d.provider.observedAt !== undefined ? t("allowance.lastObserved", { age: age(status.now() - d.provider.observedAt) }) : t("allowance.never")
    }
    return (
      <>
        <div class="osb-head">
          <Show when={look.on(display, "icon")}>
            <ProviderMark env={env} providerID={d.provider.providerID} name={d.provider.name} />
          </Show>
          <div class="osb-head-text">
            <h2>{d.provider.name}</h2>
            <Show when={d.provider.account || d.provider.contributor}>
              <p class="osb-meta">
                {[d.provider.account ? t("allowance.account", { account: d.provider.account }) : "", d.provider.contributor ? t("allowance.contributor", { name: d.provider.contributor }) : ""].filter(Boolean).join(" · ")}
              </p>
            </Show>
          </div>
          <Show when={status.serverCurrent() || d.provider.providerID === OPENCODE_PROVIDER}>
            <Refresh
              label={t("allowance.refresh")}
              note={status.pollable(d.provider.providerID) ? t("allowance.refresh.note") : t("allowance.refresh.passive", { provider: d.provider.name })}
              run={() => status.refresh(d.provider.providerID)}
            />
          </Show>
        </div>
        <Show
          when={d.provider.windows.length > 0 || d.provider.balances.length > 0}
          fallback={d.provider.providerID === ANTIGRAVITY_PROVIDER ? <p class="osb-note">{t("allowance.acp.none")}</p> : <WhyUnknown provider={d.provider} />}
        >
          <Switch>
            <Match when={layout() === "combined"}>
              <CombinedGraph provider={d.provider} id={display} periods={periods()} awaits={awaits} />
            </Match>
            <Match when={layout() === "stacked" && d.provider.windows.length > 0}>
              <Compared provider={d.provider} id={display} periods={periods()} />
            </Match>
            <Match when={true}>
              <EachWindow provider={d.provider}>{w => <WindowCard window={w()} id={display} period={periods()[w().id]} pending={awaits(w())} hover={hover()} />}</EachWindow>
            </Match>
          </Switch>
          <For each={d.provider.balances}>{b => <BalanceDetail balance={b} />}</For>
          <div class="osb-meta osb-refreshed">
            <span>{charted() && drawsHistory() ? `${refreshed()} · ${t(demo() ? "chart.demo" : "chart.local")}` : refreshed()}</span>
            <Show when={keyShown()}>
              <GraphKey t={t} even={g().even} projection={g().projection} />
            </Show>
          </div>
        </Show>
        <Show when={d.provider.others > 0}>
          <p class="osb-meta">{tn("allowance.otherAccounts", d.provider.others)}</p>
        </Show>
        <Show when={d.provider.throttle}>
          {th => (
            <p class="osb-note">
              {th().retryAfterMs !== undefined && th().at + th().retryAfterMs! > status.now()
                ? t("allowance.throttle.retry", { age: age(status.now() - th().at), time: countdown(th().at + th().retryAfterMs! - status.now()) })
                : t("allowance.throttle", { age: age(status.now() - th().at) })}
              {th().message ? ` · ${th().message}` : ""}
            </p>
          )}
        </Show>
        <Switch>
          <Match when={status.link() === "unavailable" && d.provider.providerID !== OPENCODE_PROVIDER}>
            <p class="osb-note">{t("allowance.unavailable")}</p>
          </Match>
          <Match when={!status.capture() && d.provider.providerID !== OPENCODE_PROVIDER}>
            <p class="osb-note">{t("allowance.capture.off")}</p>
          </Match>
        </Switch>
      </>
    )
  }

  // ---- Server and runtime health
  const serverDetail = (): Detail => ({
    label: t("widget.server"),
    body: () => (
      <Show when={status.connection()} fallback={<p class="osb-note">{t("server.none")}</p>}>
        {c => (
          <>
            <h2>{c().name}</h2>
            <dl class="osb-dl">
              <Row k={t("server.state")}>{t(!c().connected ? "server.disconnected" : !c().compatible ? "server.incompatible" : "server.connected")}</Row>
              <Row k={t("server.kind")}>{c().builtin ? t("server.builtin") : t(c().local ? "server.local" : "server.remote")}</Row>
              <Row k={t("server.url")}>
                <span class="osb-mono">{c().url}</span>
              </Row>
              <Show when={status.mcp()}>
                {m => (
                  <Row k={t("server.mcp")}>
                    {m().total === 0 ? t("server.mcp.none") : t("server.mcp.count", { connected: m().connected, total: m().total })}
                  </Row>
                )}
              </Show>
            </dl>
            <Show when={status.mcp()}>
              {m => (
                <>
                  <Show when={m().failed.length > 0}>
                    <h3>{t("server.mcp.failed")}</h3>
                    <ul class="osb-list">
                      <For each={m().failed.slice(0, 5)}>
                        {f => (
                          <li data-tone="danger">
                            <ctx.ui.Icon name="circle-exclamation" size="small" />
                            <span title={f.error}>{f.error ? `${f.name}: ${middle(f.error, 60)}` : f.name}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={m().needsAuth.length > 0}>
                    <h3>{t("server.mcp.auth")}</h3>
                    <ul class="osb-list">
                      <For each={m().needsAuth.slice(0, 5)}>
                        {name => (
                          <li data-tone="warning">
                            <ctx.ui.Icon name="key" size="small" />
                            <span>{name}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                </>
              )}
            </Show>
            <p class="osb-note">{t("server.note")}</p>
          </>
        )}
      </Show>
    ),
  })

  // ---- Git
  const branchDetail = (): Detail => ({
    label: t("widget.branch"),
    body: () => (
      <Show when={status.vcs()} fallback={<p class="osb-note">{t("branch.none")}</p>}>
        {v => (
          <>
            <div class="osb-head">
              <h2 class="osb-mono">{v().branch.current ?? t("branch.detached")}</h2>
              <Show when={env.flag("branch", "status") || env.flag("branch", "sync")}>
                <Refresh label={t("branch.refresh")} note={t("branch.refresh.note")} run={() => status.refreshGit()} />
              </Show>
            </div>
            <dl class="osb-dl">
              <Show when={v().branch.default}>
                <Row k={t("branch.default")}>
                  <span class="osb-mono">{v().branch.default}</span>
                </Row>
              </Show>
              <Row k={t("branch.workspace")}>{t(status.worktree() ? "branch.worktree" : "branch.root")}</Row>
              <Row k={t("branch.directory")}>
                <span class="osb-mono" title={status.directory()}>
                  {middle(status.directory() ?? "", 44)}
                </span>
              </Row>
              <Show when={look.on("branch", "sync")}>
              <Row k={t("branch.sync")}>
                <Show
                  when={env.flag("branch", "sync")}
                  fallback={<span class="osb-faint">{t("branch.sync.off")}</span>}
                >
                  <Show
                    when={status.sync()}
                    fallback={<span class="osb-faint">{status.syncProblem() === "no-upstream" ? t("branch.sync.none") : t("branch.sync.unavailable")}</span>}
                  >
                    {s => (
                      <span title={t("branch.sync.note")}>
                        {s().ahead === 0 && s().behind === 0 ? t("branch.sync.even", { upstream: s().upstream ?? "" }) : t("branch.sync.value", { ahead: s().ahead, behind: s().behind, upstream: s().upstream ?? "" })}
                      </span>
                    )}
                  </Show>
                </Show>
              </Row>
              </Show>
            </dl>
            <Show when={env.flag("branch", "status")}>
              <h3>{t("branch.tree")}</h3>
              <Show when={status.tree()} fallback={<p class="osb-note">{t("branch.tree.reading")}</p>}>
                {tree => (
                  <Show when={tree().files > 0} fallback={<p class="osb-ok">{t("branch.tree.clean")}</p>}>
                    <dl class="osb-dl">
                      <Row k={t("branch.tree.changed")}>{tn("branch.tree.files", tree().files)}</Row>
                      <Show when={look.on("branch", "lines")}>
                        <Row k={t("branch.tree.lines")}>
                          <span class="osb-add">+{n(tree().additions)}</span> <span class="osb-del">−{n(tree().deletions)}</span>
                        </Row>
                      </Show>
                      <Row k={t("branch.tree.kinds")}>{t("branch.tree.kinds.value", { modified: tree().modified, added: tree().added, deleted: tree().deleted })}</Row>
                    </dl>
                    <Show when={look.on("branch", "files")}>
                      <ul class="osb-list osb-files">
                        <For each={tree().top.slice(0, look.num("branch", "fileCount", 8))}>
                          {f => (
                            <li>
                              <span class="osb-mono" data-kind={f.status} title={f.file}>
                                {middle(f.file, 34)}
                              </span>
                              <Show when={look.on("branch", "lines")}>
                                <span class="osb-mono">
                                  <span class="osb-add">+{f.additions}</span> <span class="osb-del">−{f.deletions}</span>
                                </span>
                              </Show>
                            </li>
                          )}
                        </For>
                      </ul>
                      <Show when={tree().files > Math.min(tree().top.length, look.num("branch", "fileCount", 8))}>
                        <p class="osb-note">{t("branch.tree.more", { count: tree().files - Math.min(tree().top.length, look.num("branch", "fileCount", 8)) })}</p>
                      </Show>
                    </Show>
                  </Show>
                )}
              </Show>
              <p class="osb-meta">{status.treeAt() !== undefined ? t("branch.tree.read", { age: age(status.now() - status.treeAt()!) }) : ""}</p>
            </Show>
          </>
        )}
      </Show>
    ),
  })

  // ---- Activity
  const activityDetail = (): Detail => ({
    label: t("widget.sessions"),
    body: () => (
      <Show when={status.sessions()}>
        {s => (
          <>
            <Show when={status.activity()}>
              {a => (
                <>
                  <h2>{t(`activity.state.${a().state}`)}</h2>
                  <dl class="osb-dl">
                    <Show when={a().agent}>
                      <Row k={t("activity.agent")}>{a().agent}</Row>
                    </Show>
                    <Show when={a().waiting > 0}>
                      <Row k={t("activity.waiting")}>{a().waiting}</Row>
                    </Show>
                    <Show when={a().queued > 0}>
                      <Row k={t("activity.queued")}>{a().queued}</Row>
                    </Show>
                    <Row k={t("sessions.running")}>{s().sessions}</Row>
                    <Row k={t("sessions.subagents")}>{s().subagents}</Row>
                  </dl>
                </>
              )}
            </Show>
            <Show when={s().items.length > 0} fallback={<p class="osb-note">{t("sessions.idle")}</p>}>
              <h3>{t("sessions.running")}</h3>
              <ul class="osb-list">
                <For each={s().items.slice(0, 8)}>
                  {item => (
                    <li data-child={item.parentID ? "" : undefined}>
                      <ctx.ui.Icon name={item.parentID ? "fork" : "speech-bubble"} size="small" />
                      <span>{item.title || t("sessions.untitled")}</span>
                    </li>
                  )}
                </For>
              </ul>
              <Show when={s().items.length > 8}>
                <p class="osb-note">{t("sessions.more", { count: s().items.length - 8 })}</p>
              </Show>
            </Show>
            <Show when={s().background.length > 0}>
              <h3>{t("sessions.background")}</h3>
              <ul class="osb-list">
                <For each={s().background.slice(0, 8)}>
                  {task => (
                    <li>
                      <ctx.ui.Icon name={task.type === "subagent" ? "fork" : "terminal"} size="small" />
                      <span>{task.agent ? `${task.agent}: ${task.label}` : task.label}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </>
        )}
      </Show>
    ),
  })

  // ---- Model, context, tokens
  const modelDetail = (): Detail => ({
    label: t("widget.model"),
    body: () => (
      <Show when={status.model()} fallback={<p class="osb-note">{t("model.none")}</p>}>
        {m => {
          const differs = () => m().observed && m().selected && (m().selected!.id !== m().id || m().selected!.variant !== m().observedVariant)
          return (
            <>
              <h2>{m().name}</h2>
              <dl class="osb-dl">
                <Row k={t("model.provider")}>{m().provider}</Row>
                <Show when={m().observed}>
                  <Row k={`${t("model.observed")} · ${t("model.variant")}`}>{m().observedVariant ?? t("model.variant.default")}</Row>
                  <Row k={t("model.reasoning")}>{n(m().reasoning)}</Row>
                </Show>
                <Show when={m().selected}>
                  {sel => (
                    <Row k={t("model.selected")}>
                      {sel().id}
                      {sel().variant ? ` · ${sel().variant}` : ""}
                    </Row>
                  )}
                </Show>
                <Show when={m().limit}>
                  {l => (
                    <>
                      <Row k={t("model.limit")}>{n(l().context)}</Row>
                      <Row k={t("model.output")}>{n(l().output)}</Row>
                    </>
                  )}
                </Show>
              </dl>
              <Show when={differs()}>
                <p class="osb-note">{t("model.differs")}</p>
              </Show>
              </>
          )
        }}
      </Show>
    ),
  })

  const contextDetail = (): Detail => ({
    label: t("widget.context"),
    body: () => (
      <Show when={status.context()} fallback={<p class="osb-note">{t("context.none")}</p>}>
        {c => (
          <>
            <h2>
              {t("widget.context")}
              {c().percent !== undefined ? ` · ${pct(c().percent!, locale())}` : ""}
            </h2>
            <Show when={c().percent !== undefined && look.dopt("context", "graph") !== "none"}>
              <div class="osb-win" data-tone={c().percent! >= 95 ? "danger" : c().percent! >= Number(env.opt("context", "warnAt")) ? "warning" : "success"}>
                <ShareBar id="context" value={c().percent!} />
              </div>
            </Show>
            <dl class="osb-dl">
              <Row k={t("context.used")}>{n(c().used)}</Row>
              <Show when={c().limit} fallback={<Row k={t("context.limit")}>{t("na")}</Row>}>
                <Row k={t("context.limit")}>{n(c().limit!)}</Row>
                <Row k={t("context.free")}>{n(Math.max(0, c().limit! - c().used))}</Row>
              </Show>
              <Show when={look.on("context", "compactions") && status.compaction()}>
                {k => (
                  <Row k={t("context.compactions")}>
                    {k().running
                      ? t("context.compacting")
                      : k().count === 0
                        ? t("context.compactions.none")
                        : `${tn("context.compactions.count", k().count)}${k().lastAt !== undefined ? ` · ${t(k().lastReason === "manual" ? "context.compactions.manual" : "context.compactions.auto", { age: age(status.now() - k().lastAt!) })}` : ""}`}
                  </Row>
                )}
              </Show>
            </dl>
            <Show when={look.on("context", "tokens")}>
              <h3>{t("tokens.last")}</h3>
              <TokenRows tokens={c().tokens} />
            </Show>
            <p class="osb-note">{c().limit ? t("context.note") : t("context.unknown")}</p>
          </>
        )}
      </Show>
    ),
  })

  const tokensDetail = (): Detail => ({
    label: t("widget.tokens"),
    body: () => (
      <Show when={status.tokens()}>
        {k => (
          <>
            <h2>{k().count > 1 ? t("tokens.tree.other", { count: k().count - 1 }) : t("tokens.tree.one")}</h2>
            <TokenRows tokens={k().tokens} id="tokens" />
            <Show when={k().cost > 0 && look.on("tokens", "cost")}>
              <dl class="osb-dl" style={{ "margin-top": "4px" }}>
                <Row k={t("tokens.cost")}>{usd(k().cost, locale())}</Row>
              </dl>
            </Show>
            <p class="osb-note">{t("tokens.note")}</p>
          </>
        )}
      </Show>
    ),
  })

  // ---- Extra information: short lists of facts, all from data the window already holds.
  const stamp = (at: number) => dateFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(at)
  const factDetail = (id: string): Detail => ({
    label: t(`widget.${id}`),
    body: () => (
      <>
        <dl class="osb-dl">
          <Switch>
            <Match when={id === "cost"}>
              <Show when={status.tokens()}>
                {k => (
                  <>
                    <Row k={t("tokens.cost")}>
                      <b>{usd(k().cost, locale())}</b>
                    </Row>
                    <Row k={t("tokens.total")}>{n(total(k().tokens))}</Row>
                    <Row k={t("detail.sessions")}>{k().count}</Row>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "directory"}>
              <Row k={t("detail.directory")}>{status.directory() ?? t("na")}</Row>
              <Show when={status.vcs()}>{v => <Row k={t("branch.current")}>{v().branch.current ?? t("branch.detached")}</Row>}</Show>
              <Show when={status.worktree()}>
                <Row k={t("detail.worktree")}>{t("detail.yes")}</Row>
              </Show>
            </Match>
            <Match when={id === "title"}>
              <Row k={t("widget.title")}>{status.facts()?.title ?? t("na")}</Row>
              <Show when={status.activity()?.agent}>{a => <Row k={t("detail.agent")}>{a()}</Row>}</Show>
            </Match>
            <Match when={id === "duration"}>
              <Show when={status.facts()}>
                {f => (
                  <>
                    <Row k={t("detail.started")}>{stamp(f().created)}</Row>
                    <Row k={t("detail.updated")}>{stamp(f().updated)}</Row>
                    <Show when={f().busy !== undefined && status.activity()?.state === "running"}>
                      <Row k={t("detail.busySince")}>{stamp(f().busy!)}</Row>
                    </Show>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "clock"}>
              <Row k={t("detail.now")}>{dateFormat(locale(), { dateStyle: "full", timeStyle: "medium" }).format(status.now())}</Row>
              <Row k={t("detail.zone")}>{Intl.DateTimeFormat().resolvedOptions().timeZone}</Row>
            </Match>
            <Match when={id === "mcp"}>
              <Show when={status.mcp()} fallback={<Row k={t("server.mcp")}>{t("server.mcp.none")}</Row>}>
                {m => (
                  <>
                    <Row k={t("server.mcp")}>{t("server.mcp.count", { connected: m().connected, total: m().total })}</Row>
                    <For each={m().failed}>{f => <Row k={f.name}>{t("server.mcp.failed")}</Row>}</For>
                    <For each={m().needsAuth}>{name => <Row k={name}>{t("server.mcp.auth")}</Row>}</For>
                  </>
                )}
              </Show>
            </Match>
            <Match when={id === "requests"}>
              <Row k={t("requests.waiting.label")}>{status.activity()?.waiting ?? 0}</Row>
              <Row k={t("requests.queued.label")}>{status.activity()?.queued ?? 0}</Row>
            </Match>
          </Switch>
        </dl>
      </>
    ),
  })

  const allowanceDetail = (providerID: string): Detail => ({
    label: t("widget.allowance"),
    body: () => (
      <Show when={status.providers().find(p => p.providerID === providerID)} fallback={<p class="osb-note">{t("allowance.none")}</p>}>
        {p => <AllowanceDetail provider={p()} />}
      </Show>
    ),
  })

  // ---- A widget another plugin contributes: a title, rows, a note and up to three actions, all as data.
  const contributedDetail = (id: string): Detail => ({
    label: contrib.registry.get(id)?.label ?? id,
    body: () => (
      <ErrorBoundary
        fallback={error => {
          contrib.registry.fail(id, error)
          return <p class="osb-note">{t("contrib.error")}</p>
        }}
      >
        {(() => {
          const entry = () => (contrib.version(), contrib.registry.get(id))
          const model = () => (status.now(), cleanDetail(contrib.registry.call<unknown>(id, w => w.detail?.(), undefined)))
          return (
            <>
              <h2>{model()?.title || entry()?.label || id}</h2>
              <Show when={model()?.rows?.length} fallback={<Show when={!model()?.note}><p class="osb-note">{t("contrib.nodetail")}</p></Show>}>
                <dl class="osb-dl">
                  <For each={model()!.rows}>{r => <Row k={r.label}>{r.value}</Row>}</For>
                </dl>
              </Show>
              <Show when={model()?.note}>
                <p class="osb-note">{model()!.note}</p>
              </Show>
              <p class="osb-meta">{t("contrib.from", { owner: entry()?.owner ?? "" })}</p>
              <div class="osb-actions">
                <For each={model()?.actions ?? []}>
                  {a => (
                    <ctx.ui.Button size="small" variant="ghost" onClick={() => contrib.registry.call(id, () => a.run(), undefined)}>
                      {a.label}
                    </ctx.ui.Button>
                  )}
                </For>
              </div>
            </>
          )
        })()}
      </ErrorBoundary>
    ),
  })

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
