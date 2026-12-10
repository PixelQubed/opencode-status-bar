/** A provider's allowance in a detail view: its windows and balances, how fresh they are, and why there are none. */
import { For, Match, Show, Switch, createEffect, createMemo, createSignal, on, untrack } from "solid-js"
import { classifyBalance, type AllowanceWindow, type Balance } from "../../core/allowance"
import { age, countdown, money } from "../../core/format"
import { TIME_STYLES } from "../../core/detail-options"
import { carryPeriods, periodFits, type Period } from "../../core/history"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER, family } from "../../core/sources"
import { ManagerRestart } from "../manager"
import { ProviderMark } from "../parts"
import type { ProviderView } from "../status"
import { GraphKey, createHover } from "../usage-chart"
import { EachWindow, createWindowViews } from "./allowance-windows"
import type { Detail, DetailScope } from "./scope"

/** One provider's history as a view read it: whose it is (provider and accounts), for which figures, and the periods. */
interface HistoryRead {
  readonly key: string
  readonly observedAt?: number
  readonly periods: Readonly<Record<string, Period>>
}

const samePeriods = (a: Readonly<Record<string, Period>>, b: Readonly<Record<string, Period>>) => {
  const keys = Object.keys(a)
  return keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
}

export function createAllowanceViews(scope: DetailScope) {
  const { env, look, demo } = scope
  const { ctx, status, t, tn, locale } = env
  const { Refresh } = scope.parts
  const { StateBadge, timelineOf, WindowCard, CombinedGraph, Compared } = createWindowViews(scope)
  /**
   * The history each provider's view last read, by provider and account, kept while these views live: a view opened
   * again starts from it, and reads again only when there are new figures.
   */
  const historyRead = new Map<string, HistoryRead>()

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
          <StateBadge state={state()} tone={tone()} />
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
        <Match when={family(d.provider.providerID) === "openai" && seen() && seen()!.responses + seen()!.frames > 0 && seen()!.matched === 0}>
          {/* Sign in with ChatGPT (OpenCode's default OpenAI sign-in) carries no plan usage: OpenAI does not offer it to apps. */}
          <p class="osb-note">{t("allowance.openai.notReported")}</p>
          <p class="osb-meta">{t("allowance.openai.notReported.where")}</p>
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
    const whose = () => JSON.stringify([status.routeEpoch(), providerID, d.provider.accountKey])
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
          const n = ++asked
          const had = untrack(mine)
          if (untrack(read) !== had) setRead(had)
          // Read already for these figures (the view opened again, its tab shown again): nothing new to read. A read
          // that found nothing is tried again, in case the server part was not answering.
          if (had && observedAt !== undefined && had.observedAt === observedAt && Object.keys(had.periods).length > 0) {
            setReading(false)
            return
          }
          setReading(true)
          void status.history(providerID, d.provider.accountKey).then(next => {
            // An answer to an earlier read that arrives after a later one is not drawn.
            if (n !== asked || whose() !== key) return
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
    const graphed = () => layout() === "cards" && TIME_STYLES.includes(String(look.dopt(display, "graph")))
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
            <Show when={d.provider.unverified}><p class="osb-meta">{t("allowance.unverified")}</p></Show>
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
        <Show when={!demo() && d.provider.providerID === OPENCODE_PROVIDER && !d.provider.windows.length && status.nativeUsageHint()}>
          {hint => (
            <div class="osb-note">
              <p>{t("allowance.cache.workspace", { workspace: hint().workspace })}</p>
              <For each={hint().meters}>{meter => (
                <p>{t(`kind.${meter.kind}`)} · {t("allowance.used", { value: new Intl.NumberFormat(locale(), { style: "percent", maximumFractionDigits: 1 }).format(meter.usedPercent / 100) })}</p>
              )}</For>
              <For each={hint().budgets}>{budget => (
                <p>{t("kind.budget")} · {budget.label} · {t("allowance.cache.budget", { spent: money(budget.spent, "usd", locale()), limit: money(budget.limit, "usd", locale()) })}</p>
              )}</For>
            </div>
          )}
        </Show>
        <Show when={!demo() && d.provider.providerID === OPENCODE_PROVIDER && status.nativeUsageUnavailable()}>
          {reason => <p class="osb-note">{t(`allowance.native.${reason()}`)}</p>}
        </Show>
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
            <span>{demo() ? t("allowance.demo") : charted() && drawsHistory() ? `${refreshed()} · ${t("chart.local")}` : refreshed()}</span>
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
              {th().planLimit
                ? t("allowance.throttle.plan", { age: age(status.now() - th().at), provider: d.provider.name })
                : th().retryAfterMs !== undefined && th().at + th().retryAfterMs! > status.now()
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

  const allowanceDetail = (providerID: string): Detail => ({
    label: t("widget.allowance"),
    body: () => {
      const found = createMemo(() => status.providers().find(p => p.providerID === providerID))
      // The provider as last found. When the providers change (on the first figures, say), the graphs inside can update
      // before this <Show> drops a provider that has gone; they then read the last figures, not a stale accessor (which
      // fails the whole settings page). The <Show> still turns to the fallback once the provider has gone.
      const choices = createMemo(() => {
        const first = found()
        return first ? [first, ...(first.otherScopes ?? [])] : []
      })
      const [selected, select] = createSignal<string>()
      const active = () => choices().find(p => p.accountKey === selected()) ?? choices()[0]
      let last: ProviderView | undefined
      const held = createMemo(() => (last = active() ?? last))
      return (
        <Show when={active()} fallback={<p class="osb-note">{t("allowance.none")}</p>}>
          <Show when={choices().length > 1}>
            <ctx.ui.Select<string> label={t("allowance.scopeSelector")} value={active()!.accountKey}
              options={choices().map((p, index) => ({ value: p.accountKey, label: [p.account ?? p.contributor, t("allowance.scopeNumber", { count: index + 1 })].filter(Boolean).join(" · ") }))}
              onChange={select} />
          </Show>
          <AllowanceDetail provider={held()!} />
        </Show>
      )
    },
  })

  return { allowanceDetail }
}
