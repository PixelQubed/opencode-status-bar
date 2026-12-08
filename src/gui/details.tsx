/**
 * The detail views opened by clicking a widget. Each is a short list of facts, grouped, with the basis of every figure
 * stated: observed, reported by OpenCode, configured, stale or unavailable. None of them is a dashboard.
 */
import { ErrorBoundary, For, Match, Show, Switch, createSignal, type JSX } from "solid-js"
import { classifyBalance, headline, ordered, type AllowanceWindow, type Balance } from "../core/allowance"
import { cleanDetail } from "../core/contrib"
import { age, clock, countdown, middle, money, pct, usd, whole } from "../core/format"
import { basisOf } from "../core/provenance"
import { total, type Tokens } from "../core/session-stats"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER } from "../core/sources"
import type { Contributions } from "./contrib"
import { ManagerRestart } from "./manager"
import { toneOf, type Env } from "./env"
import { Meter, ProviderMark, Row } from "./parts"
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

export function createDetails(env: Env, actions: DetailActions, contrib: Contributions) {
  const { ctx, status, t, tn, locale, prefs } = env
  const n = (value: number) => whole(value, locale())

  const SettingsAction = () => (
    <div class="osb-actions">
      <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (actions.close(false), actions.openSettings())}>
        {t("detail.settings")}
      </ctx.ui.Button>
    </div>
  )

  const TokenRows = (k: { tokens: Tokens }) => (
    <dl class="osb-dl">
      <Row k={t("tokens.input")}>{n(k.tokens.input)}</Row>
      <Row k={t("tokens.output")}>{n(k.tokens.output)}</Row>
      <Row k={t("tokens.reasoning")}>{n(k.tokens.reasoning)}</Row>
      <Row k={t("tokens.cacheRead")}>{n(k.tokens.cache.read)}</Row>
      <Row k={t("tokens.cacheWrite")}>{n(k.tokens.cache.write)}</Row>
      <Row k={t("tokens.total")}>
        <b>{n(total(k.tokens))}</b>
      </Row>
    </dl>
  )

  // ---- Allowances
  const WindowDetail = (d: { window: AllowanceWindow }) => {
    const w = () => d.window
    const state = () => env.stateOf(w())
    const tone = () => (state() === "exhausted" ? "danger" : state() === "warning" ? "warning" : state() === "ok" ? "success" : undefined)
    return (
      <div class="osb-win" data-tone={tone()}>
        <div class="osb-win-head">
          <b>{env.windowName(w())}</b>
          <Show when={basisOf(w()) === "estimated" || basisOf(w()) === "calculated"}>
            <span class="osb-tag">{t(`allowance.basis.${basisOf(w())}`)}</span>
          </Show>
          <Show when={state() !== "ok"}>
            <span class="osb-badge" data-tone={tone()}>
              {t(`allowance.state.${state()}`)}
            </span>
          </Show>
          <span>{w().usedPercent !== undefined ? env.shownText(w().usedPercent!) : ""}</span>
        </div>
        <Show when={w().usedPercent !== undefined}>
          <Meter value={env.shown(w().usedPercent!)} tone={state() === "stale" ? "muted" : undefined} />
        </Show>
        <Show when={w().remaining !== undefined && w().limit !== undefined}>
          <span class="osb-meta">
            {t("allowance.remaining", { remaining: n(w().remaining!), limit: n(w().limit!), unit: w().unit ? t(`unit.${w().unit}`) : "" })}
          </span>
        </Show>
        <Show when={w().resetsAt !== undefined}>
          <span class="osb-meta">
            {w().resetsAt! > status.now()
              ? `${t("allowance.resets", { time: countdown(w().resetsAt! - status.now()) })} · ${clock(w().resetsAt!, status.now(), locale())}${w().resetBasis === "calculated" ? ` · ${t("allowance.reset.calculated")}` : ""}`
              : t("allowance.reset.passed")}
          </span>
        </Show>
        <Show when={w().source === "acp-cooldown" && w().status}>
          <span class="osb-meta">{w().status}</span>
        </Show>
        <span class="osb-meta osb-prov">
          {[t(`allowance.basis.${basisOf(w())}`), t(`allowance.source.${w().source}`), w().model ? t("allowance.model", { model: w().model! }) : "", t("allowance.seen", { age: age(status.now() - w().observedAt) })]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <Show when={w().fields.length > 0}>
          <span class="osb-meta osb-mono" title={w().fields.join("\n")}>
            {middle(w().fields.join(", "), 90)}
          </span>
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
          <b>{t("allowance.balance")}</b>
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
        <span class="osb-meta osb-prov">{[t(`allowance.basis.${b().basis}`), t(`allowance.source.${b().source}`), t("allowance.seen", { age: age(status.now() - b().observedAt) })].join(" · ")}</span>
        <Show when={b().fields.length > 0}>
          <span class="osb-meta osb-mono" title={b().fields.join("\n")}>
            {middle(b().fields.join(", "), 90)}
          </span>
        </Show>
      </div>
    )
  }

  const others = (current: string) => status.providers().filter(p => p.providerID !== current && (p.windows.length > 0 || p.balances.length > 0) && !prefs().providerHidden.includes(p.providerID))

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
          <ProviderMark env={env} providerID={d.provider.providerID} name={d.provider.name} />
          <div class="osb-head-text">
            <h2>{d.provider.name}</h2>
            <Show when={d.provider.account || d.provider.contributor}>
              <p class="osb-meta">
                {[d.provider.account ? t("allowance.account", { account: d.provider.account }) : "", d.provider.contributor ? t("allowance.contributor", { name: d.provider.contributor }) : ""].filter(Boolean).join(" · ")}
              </p>
            </Show>
          </div>
        </div>
        <Show
          when={d.provider.windows.length > 0 || d.provider.balances.length > 0}
          fallback={d.provider.providerID === ANTIGRAVITY_PROVIDER ? <p class="osb-note">{t("allowance.acp.none")}</p> : <WhyUnknown provider={d.provider} />}
        >
          <For each={ordered(d.provider.windows)}>{w => <WindowDetail window={w} />}</For>
          <For each={d.provider.balances}>{b => <BalanceDetail balance={b} />}</For>
          <p class="osb-meta osb-refreshed">{refreshed()}</p>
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
        <Show when={others(d.provider.providerID).length > 0}>
          <h3>{t("allowance.others")}</h3>
          <ul class="osb-list osb-others">
            <For each={others(d.provider.providerID)}>
              {p => {
                const head = () => headline(p.windows, env.opts())
                const balance = () => (head() ? undefined : p.balances[0])
                return (
                  <li data-tone={toneOf(balance() ? classifyBalance(balance(), env.opts()) : env.stateOf(head()))}>
                    <span class="osb-other-name">
                      <ProviderMark env={env} providerID={p.providerID} name={p.name} />
                      <span title={p.name}>{p.name}</span>
                    </span>
                    <span>
                      {head()?.usedPercent !== undefined ? `${basisOf(head()) === "estimated" ? "≈" : ""}${pct(env.shown(head()!.usedPercent!), locale())}` : balance() ? money(balance()!.amount, balance()!.currency, locale()) : t("na")}
                      {head()?.resetsAt && head()!.resetsAt! > status.now() ? ` · ${countdown(head()!.resetsAt! - status.now())}` : ""}
                    </span>
                  </li>
                )
              }}
            </For>
          </ul>
        </Show>
        <div class="osb-actions">
          <Show when={status.serverCurrent() || d.provider.providerID === OPENCODE_PROVIDER}>
            <ctx.ui.Tooltip value={t("allowance.refresh.note")} placement="top">
              <ctx.ui.Button size="small" variant="ghost" icon="refresh" onClick={() => void status.refresh()}>
                {t("allowance.refresh")}
              </ctx.ui.Button>
            </ctx.ui.Tooltip>
          </Show>
          <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (actions.close(false), actions.openSettings())}>
            {t("detail.settings")}
          </ctx.ui.Button>
        </div>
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
            <SettingsAction />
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
            <h2 class="osb-mono">{v().branch.current ?? t("branch.detached")}</h2>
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
            </dl>
            <Show when={env.flag("branch", "status")}>
              <h3>{t("branch.tree")}</h3>
              <Show when={status.tree()} fallback={<p class="osb-note">{t("branch.tree.reading")}</p>}>
                {tree => (
                  <Show when={tree().files > 0} fallback={<p class="osb-ok">{t("branch.tree.clean")}</p>}>
                    <dl class="osb-dl">
                      <Row k={t("branch.tree.changed")}>{tn("branch.tree.files", tree().files)}</Row>
                      <Row k={t("branch.tree.lines")}>
                        <span class="osb-add">+{n(tree().additions)}</span> <span class="osb-del">−{n(tree().deletions)}</span>
                      </Row>
                      <Row k={t("branch.tree.kinds")}>{t("branch.tree.kinds.value", { modified: tree().modified, added: tree().added, deleted: tree().deleted })}</Row>
                    </dl>
                    <ul class="osb-list osb-files">
                      <For each={tree().top}>
                        {f => (
                          <li>
                            <span class="osb-mono" data-kind={f.status} title={f.file}>
                              {middle(f.file, 34)}
                            </span>
                            <span class="osb-mono">
                              <span class="osb-add">+{f.additions}</span> <span class="osb-del">−{f.deletions}</span>
                            </span>
                          </li>
                        )}
                      </For>
                    </ul>
                    <Show when={tree().files > tree().top.length}>
                      <p class="osb-note">{t("branch.tree.more", { count: tree().files - tree().top.length })}</p>
                    </Show>
                  </Show>
                )}
              </Show>
              <p class="osb-meta">{status.treeAt() !== undefined ? t("branch.tree.read", { age: age(status.now() - status.treeAt()!) }) : ""}</p>
            </Show>
            <div class="osb-actions">
              <Show when={env.flag("branch", "status") || env.flag("branch", "sync")}>
                <ctx.ui.Button size="small" variant="ghost" icon="refresh" onClick={() => status.refreshGit()}>
                  {t("branch.refresh")}
                </ctx.ui.Button>
              </Show>
              <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (actions.close(false), actions.openSettings())}>
                {t("detail.settings")}
              </ctx.ui.Button>
            </div>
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
            <SettingsAction />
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
              <SettingsAction />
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
            <Show when={c().percent !== undefined}>
              <div class="osb-win" data-tone={c().percent! >= 95 ? "danger" : c().percent! >= prefs().contextWarnAt ? "warning" : "success"}>
                <Meter value={c().percent!} />
              </div>
            </Show>
            <dl class="osb-dl">
              <Row k={t("context.used")}>{n(c().used)}</Row>
              <Show when={c().limit} fallback={<Row k={t("context.limit")}>{t("na")}</Row>}>
                <Row k={t("context.limit")}>{n(c().limit!)}</Row>
                <Row k={t("context.free")}>{n(Math.max(0, c().limit! - c().used))}</Row>
              </Show>
              <Show when={status.compaction()}>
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
            <h3>{t("tokens.last")}</h3>
            <TokenRows tokens={c().tokens} />
            <p class="osb-note">{c().limit ? t("context.note") : t("context.unknown")}</p>
            <SettingsAction />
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
            <TokenRows tokens={k().tokens} />
            <Show when={k().cost > 0}>
              <dl class="osb-dl" style={{ "margin-top": "4px" }}>
                <Row k={t("tokens.cost")}>{usd(k().cost, locale())}</Row>
              </dl>
            </Show>
            <p class="osb-note">{t("tokens.note")}</p>
            <SettingsAction />
          </>
        )}
      </Show>
    ),
  })

  // ---- Extra information: short lists of facts, all from data the window already holds.
  const stamp = (at: number) => new Intl.DateTimeFormat(locale(), { dateStyle: "medium", timeStyle: "short" }).format(at)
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
              <Row k={t("detail.now")}>{new Intl.DateTimeFormat(locale(), { dateStyle: "full", timeStyle: "medium" }).format(status.now())}</Row>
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
        <SettingsAction />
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
                <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (actions.close(false), actions.openSettings())}>
                  {t("detail.settings")}
                </ctx.ui.Button>
              </div>
            </>
          )
        })()}
      </ErrorBoundary>
    ),
  })

  return {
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
