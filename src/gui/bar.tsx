/**
 * The bar and its widgets. Each widget is one cell: an icon or dot, a short value, a tooltip, and a detail view on
 * click. A widget with nothing to say for the routed view (no session, no repository) is left out rather than shown
 * empty; allowances are the exception, because "unknown" is itself the information.
 */
import { For, Match, Show, Switch, createEffect, createSignal, type JSX } from "solid-js"
import type { Context, IconName } from "@opencode/plugin/gui"
import { classify, headline, ordered, type AllowanceState, type AllowanceWindow } from "../core/allowance"
import { age, clock, compact, countdown, middle, pct, usd, whole } from "../core/format"
import { side, type Prefs, type WidgetId } from "../core/prefs"
import { total, type Tokens } from "../core/session-stats"
import { ANTIGRAVITY_PROVIDER, OPENCODE_PROVIDER } from "../core/sources"
import { Popover } from "./popover"
import type { ProviderView, Status } from "./status"

type Tone = "success" | "warning" | "danger" | "muted" | undefined
type Priority = "high" | "medium" | "low"

const PRIORITY: Record<WidgetId, Priority> = {
  server: "high",
  branch: "medium",
  sessions: "medium",
  model: "high",
  context: "high",
  tokens: "low",
  allowance: "high",
}

const toneOf = (state: AllowanceState): Tone =>
  state === "exhausted" ? "danger" : state === "warning" ? "warning" : state === "stale" || state === "unknown" ? "muted" : undefined

/** "Antigravity (ACP)" → "Antigravity", trimmed to a chip-sized name. */
const shortName = (name: string) => middle(name.replace(/\s*\(.*\)\s*$/, ""), 14)

interface Open {
  readonly id: string
  readonly el: HTMLElement
}

export function Bar(props: { ctx: Context; status: Status; prefs: () => Prefs; openSettings: () => void }) {
  const { ctx, status } = props
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  const locale = () => ctx.locale.locale()
  const [open, setOpen] = createSignal<Open | undefined>()
  createEffect(() => status.setFast(open() !== undefined))

  const opts = () => ({ now: status.now(), staleAfterMs: props.prefs().staleMinutes * 60_000, warnAt: props.prefs().warnAt })
  const shown = (p: number) => (props.prefs().allowanceDisplay === "left" ? 100 - p : p)
  const shownText = (p: number) => t(props.prefs().allowanceDisplay === "left" ? "allowance.left" : "allowance.used", { value: pct(shown(p), locale()) })

  const toggle = (id: string, el: HTMLElement) => setOpen(current => (current?.id === id ? undefined : { id, el }))
  const close = (refocus: boolean) => {
    const current = open()
    setOpen(undefined)
    if (refocus) current?.el.focus()
  }

  // ---- Cell
  function Cell(c: {
    id: string
    priority: Priority
    tone?: Tone
    icon?: IconName
    dot?: Tone | "none"
    label?: string
    tip: string
    children: JSX.Element
  }) {
    let el: HTMLButtonElement | undefined
    return (
      <ctx.ui.Tooltip value={c.tip} placement="top">
        <button
          ref={el}
          type="button"
          class="osb-cell"
          data-widget={c.id}
          data-priority={c.priority}
          data-tone={c.tone}
          aria-haspopup="dialog"
          aria-expanded={open()?.id === c.id}
          aria-label={c.tip}
          onClick={() => el && toggle(c.id, el)}
        >
          <Show when={c.dot && c.dot !== "none"}>
            <span class="osb-dot" data-tone={c.dot} />
          </Show>
          <Show when={c.icon}>
            {icon => (
              <span class="osb-icon">
                <ctx.ui.Icon name={icon()} size="small" />
              </span>
            )}
          </Show>
          <Show when={props.prefs().density === "detailed" && c.label}>
            <span class="osb-label">{c.label}</span>
          </Show>
          {c.children}
        </button>
      </ctx.ui.Tooltip>
    )
  }

  const Meter = (m: { value: number; tone?: Tone }) => (
    <span class="osb-meter" data-tone={m.tone} aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%` }} />
    </span>
  )

  // ---- Widgets
  const ServerCell = () => (
    <Show when={status.connection()}>
      {c => {
        const tone = (): Tone => (!c().connected ? "danger" : !c().compatible ? "warning" : "success")
        const word = () => t(!c().connected ? "server.disconnected" : !c().compatible ? "server.incompatible" : "server.connected")
        return (
          <Cell id="server" priority={PRIORITY.server} dot={tone()} tone={tone() === "success" ? undefined : tone()} label={t("label.server")} tip={`${c().name} · ${word()}`}>
            <span class="osb-value">{middle(c().builtin ? t("server.local") : c().name, 18)}</span>
          </Cell>
        )
      }}
    </Show>
  )

  const BranchCell = () => (
    <Show when={status.session() && status.vcs()}>
      {v => {
        const name = () => v().branch.current ?? t("branch.detached")
        return (
          <Cell id="branch" priority={PRIORITY.branch} icon="branch" label={t("label.branch")} tip={`${t("branch.current")}: ${name()}`} tone={v().branch.current ? undefined : "warning"}>
            <span class="osb-value">{middle(name(), 28)}</span>
          </Cell>
        )
      }}
    </Show>
  )

  const SessionsCell = () => (
    <Show when={status.sessions()}>
      {s => (
        <Cell
          id="sessions"
          priority={PRIORITY.sessions}
          icon="sessions-stack"
          label={t("label.sessions")}
          tone={s().sessions + s().subagents === 0 ? "muted" : undefined}
          tip={t("sessions.tip", { sessions: s().sessions, subagents: s().subagents })}
        >
          <span class="osb-value">{s().sessions}</span>
          <Show when={s().subagents > 0}>
            <span class="osb-sub">+{s().subagents}</span>
          </Show>
        </Cell>
      )}
    </Show>
  )

  const ModelCell = () => (
    <Show when={status.session() && status.model()}>
      {m => {
        const variant = () => (m().observed ? m().observedVariant : m().selected?.variant)
        const tip = () => [m().provider, m().name, variant()].filter(Boolean).join(" · ")
        return (
          <Cell id="model" priority={PRIORITY.model} icon="models" label={t("label.model")} tip={tip()}>
            <span class="osb-value">{middle(m().name, 26)}</span>
            <Show when={variant()}>
              <span class="osb-sub">{variant()}</span>
            </Show>
          </Cell>
        )
      }}
    </Show>
  )

  const ContextCell = () => (
    <Show when={status.session() && status.context()}>
      {c => {
        const tone = (): Tone => (c().percent === undefined ? undefined : c().percent! >= 95 ? "danger" : c().percent! >= props.prefs().contextWarnAt ? "warning" : undefined)
        const tip = () =>
          c().limit ? `${t("widget.context")}: ${whole(c().used, locale())} / ${whole(c().limit!, locale())} (${pct(c().percent!, locale())})` : `${t("widget.context")}: ${whole(c().used, locale())}`
        return (
          <Cell id="context" priority={PRIORITY.context} label={t("label.context")} tone={tone()} tip={tip()}>
            <Show when={c().percent !== undefined} fallback={<span class="osb-value">{compact(c().used, locale())}</span>}>
              <Meter value={c().percent!} tone={tone()} />
              <span class="osb-value">{pct(c().percent!, locale())}</span>
            </Show>
          </Cell>
        )
      }}
    </Show>
  )

  const TokensCell = () => (
    <Show when={status.session() && status.tokens()}>
      {k => (
        <Cell
          id="tokens"
          priority={PRIORITY.tokens}
          label={t("label.tokens")}
          icon="window-analytics"
          tip={`${t("tokens.total")}: ${whole(total(k().tokens), locale())}${k().cost > 0 ? ` · ${usd(k().cost, locale())}` : ""}`}
        >
          <span class="osb-value">{compact(total(k().tokens), locale())}</span>
          <Show when={k().cost > 0}>
            <span class="osb-sub">{usd(k().cost, locale())}</span>
          </Show>
        </Cell>
      )}
    </Show>
  )

  const visibleProviders = () => {
    const all = status.providers()
    if (props.prefs().allowanceScope === "all") return all.filter(p => p.windows.length > 0 || p.active)
    return all.filter(p => p.active)
  }

  const AllowanceCell = (a: { provider: ProviderView }) => {
    const id = () => `allowance:${a.provider.providerID}`
    const head = () => headline(a.provider.windows, opts())
    const state = () => classify(head(), opts())
    // Up to two meters: the shortest and the longest window that report a share.
    const meters = () => {
      const withShare = ordered(a.provider.windows).filter(w => w.usedPercent !== undefined)
      if (withShare.length <= 2) return withShare
      return [withShare[0]!, withShare[withShare.length - 1]!]
    }
    const reset = () => {
      const r = head()?.resetsAt
      return r !== undefined && r > status.now() ? countdown(r - status.now()) : undefined
    }
    const value = () => {
      const h = head()
      if (!h) return t("na")
      if (h.usedPercent !== undefined) return pct(shown(h.usedPercent), locale())
      if (h.limited) return t("allowance.state.exhausted")
      return t("na")
    }
    const tip = () => {
      const h = head()
      const name = a.provider.name
      if (!h) return `${name}: ${t("allowance.unknown")}`
      const parts = [`${name} · ${windowName(h)}`]
      if (h.usedPercent !== undefined) parts.push(shownText(h.usedPercent))
      if (reset()) parts.push(t("allowance.resets", { time: reset()! }))
      if (state() === "stale") parts.push(t("allowance.state.stale"))
      return parts.join(" · ")
    }
    return (
      <Cell id={id()} priority={PRIORITY.allowance} tone={toneOf(state())} tip={tip()}>
        <span class="osb-label" style={{ opacity: 0.85 }}>
          {shortName(a.provider.name)}
        </span>
        <For each={meters()}>{w => <Meter value={shown(w.usedPercent!)} tone={toneOf(classify(w, opts())) ?? "success"} />}</For>
        <span class="osb-value" classList={{ "osb-stale": state() === "stale" }}>
          {value()}
        </span>
        <Show when={reset() && state() !== "stale"}>
          <span class="osb-sub">{reset()}</span>
        </Show>
      </Cell>
    )
  }

  const widget = (id: string): JSX.Element => {
    switch (id) {
      case "server":
        return <ServerCell />
      case "branch":
        return <BranchCell />
      case "sessions":
        return <SessionsCell />
      case "model":
        return <ModelCell />
      case "context":
        return <ContextCell />
      case "tokens":
        return <TokensCell />
      case "allowance":
        // Keyed by id: provider views are rebuilt on every change, and a cell must outlive that to keep its detail open.
        return (
          <For each={visibleProviders().map(p => p.providerID)}>
            {providerID => (
              <Show when={visibleProviders().find(p => p.providerID === providerID)}>{p => <AllowanceCell provider={p()} />}</Show>
            )}
          </For>
        )
    }
    return null
  }

  // ---- Details
  const windowName = (w: AllowanceWindow) => {
    const base = t(`kind.${w.kind}`)
    const extra = w.scope && /_(.+)$/.exec(w.scope)?.[1]
    if (extra) return `${base} · ${extra}`
    if (w.kind === "minute" && w.unit) return `${base} · ${t(`unit.${w.unit}`)}`
    return base
  }

  const Row = (r: { k: string; children: JSX.Element }) => (
    <>
      <dt>{r.k}</dt>
      <dd>{r.children}</dd>
    </>
  )

  const SettingsAction = () => (
    <div class="osb-actions">
      <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (close(false), props.openSettings())}>
        {t("detail.settings")}
      </ctx.ui.Button>
    </div>
  )

  const TokenRows = (k: { tokens: Tokens }) => (
    <dl class="osb-dl">
      <Row k={t("tokens.input")}>{whole(k.tokens.input, locale())}</Row>
      <Row k={t("tokens.output")}>{whole(k.tokens.output, locale())}</Row>
      <Row k={t("tokens.reasoning")}>{whole(k.tokens.reasoning, locale())}</Row>
      <Row k={t("tokens.cacheRead")}>{whole(k.tokens.cache.read, locale())}</Row>
      <Row k={t("tokens.cacheWrite")}>{whole(k.tokens.cache.write, locale())}</Row>
      <Row k={t("tokens.total")}>
        <b>{whole(total(k.tokens), locale())}</b>
      </Row>
    </dl>
  )

  const WindowDetail = (d: { window: AllowanceWindow }) => {
    const w = () => d.window
    const state = () => classify(w(), opts())
    const tone = () => (state() === "exhausted" ? "danger" : state() === "warning" ? "warning" : state() === "ok" ? "success" : undefined)
    return (
      <div class="osb-win" data-tone={tone()}>
        <div class="osb-win-head">
          <b>{windowName(w())}</b>
          <Show when={state() !== "ok"}>
            <span class="osb-badge" data-tone={tone()}>
              {t(`allowance.state.${state()}`)}
            </span>
          </Show>
          <span>{w().usedPercent !== undefined ? shownText(w().usedPercent!) : ""}</span>
        </div>
        <Show when={w().usedPercent !== undefined}>
          <Meter value={shown(w().usedPercent!)} tone={state() === "stale" ? "muted" : undefined} />
        </Show>
        <Show when={w().remaining !== undefined && w().limit !== undefined}>
          <span class="osb-meta">
            {t("allowance.remaining", { remaining: whole(w().remaining!, locale()), limit: whole(w().limit!, locale()), unit: w().unit ? t(`unit.${w().unit}`) : "" })}
          </span>
        </Show>
        <Show when={w().resetsAt !== undefined}>
          <span class="osb-meta">
            {w().resetsAt! > status.now()
              ? `${t("allowance.resets", { time: countdown(w().resetsAt! - status.now()) })} · ${clock(w().resetsAt!, status.now(), locale())}`
              : t("allowance.reset.passed")}
          </span>
        </Show>
        <Show when={w().source === "acp-cooldown" && w().status}>
          <span class="osb-meta">{w().status}</span>
        </Show>
        <span class="osb-meta">
          {[t(`allowance.source.${w().source}`), w().model ? t("allowance.model", { model: w().model! }) : "", t("allowance.seen", { age: age(status.now() - w().observedAt) })]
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

  const AllowanceDetail = (d: { provider: ProviderView }) => (
    <>
      <h2>{d.provider.name}</h2>
      <Show
        when={d.provider.windows.length > 0}
        fallback={
          <p class="osb-note">
            {d.provider.providerID === ANTIGRAVITY_PROVIDER ? t("allowance.acp.none") : t("allowance.unknown.detail", { provider: d.provider.name })}
          </p>
        }
      >
        <For each={ordered(d.provider.windows)}>{w => <WindowDetail window={w} />}</For>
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
      <div class="osb-actions">
        <Show when={d.provider.providerID === OPENCODE_PROVIDER}>
          <ctx.ui.Tooltip value={t("allowance.refresh.note")} placement="top">
            <ctx.ui.Button size="small" variant="ghost" icon="refresh" onClick={() => void status.refreshOpencode()}>
              {t("allowance.refresh")}
            </ctx.ui.Button>
          </ctx.ui.Tooltip>
        </Show>
        <ctx.ui.Button size="small" variant="ghost" icon="settings-gear" onClick={() => (close(false), props.openSettings())}>
          {t("detail.settings")}
        </ctx.ui.Button>
      </div>
    </>
  )

  const detail = (id: string): { label: string; body: () => JSX.Element } => {
    if (id.startsWith("allowance:")) {
      const providerID = id.slice("allowance:".length)
      const provider = () => status.providers().find(p => p.providerID === providerID)
      return {
        label: t("widget.allowance"),
        body: () => <Show when={provider()} fallback={<p class="osb-note">{t("allowance.none")}</p>}>{p => <AllowanceDetail provider={p()} />}</Show>,
      }
    }
    switch (id) {
      case "server":
        return {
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
                  </dl>
                  <SettingsAction />
                </>
              )}
            </Show>
          ),
        }
      case "branch":
        return {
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
                      <span class="osb-mono">{status.directory()}</span>
                    </Row>
                  </dl>
                  <SettingsAction />
                </>
              )}
            </Show>
          ),
        }
      case "sessions":
        return {
          label: t("widget.sessions"),
          body: () => (
            <Show when={status.sessions()}>
              {s => (
                <>
                  <h2>{t("sessions.tip", { sessions: s().sessions, subagents: s().subagents })}</h2>
                  <Show when={s().items.length > 0} fallback={<p class="osb-note">{t("sessions.idle")}</p>}>
                    <ul class="osb-list">
                      <For each={s().items.slice(0, 12)}>
                        {item => (
                          <li data-child={item.parentID ? "" : undefined}>
                            <ctx.ui.Icon name={item.parentID ? "fork" : "speech-bubble"} size="small" />
                            <span>{item.title || t("sessions.untitled")}</span>
                          </li>
                        )}
                      </For>
                    </ul>
                  </Show>
                  <Show when={s().background.length > 0}>
                    <h3>{t("sessions.background")}</h3>
                    <ul class="osb-list">
                      <For each={s().background}>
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
        }
      case "model":
        return {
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
                        <Row k={t("model.reasoning")}>{whole(m().reasoning, locale())}</Row>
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
                            <Row k={t("model.limit")}>{whole(l().context, locale())}</Row>
                            <Row k={t("model.output")}>{whole(l().output, locale())}</Row>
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
        }
      case "context":
        return {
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
                    <div class="osb-win" data-tone={c().percent! >= 95 ? "danger" : c().percent! >= props.prefs().contextWarnAt ? "warning" : "success"}>
                      <Meter value={c().percent!} />
                    </div>
                  </Show>
                  <dl class="osb-dl">
                    <Row k={t("context.used")}>{whole(c().used, locale())}</Row>
                    <Show when={c().limit} fallback={<Row k={t("context.limit")}>{t("na")}</Row>}>
                      <Row k={t("context.limit")}>{whole(c().limit!, locale())}</Row>
                      <Row k={t("context.free")}>{whole(Math.max(0, c().limit! - c().used), locale())}</Row>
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
        }
      case "tokens":
        return {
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
                  <SettingsAction />
                </>
              )}
            </Show>
          ),
        }
    }
    return { label: t("bar"), body: () => null }
  }

  // ---- Keyboard: arrow keys move between cells, as in a toolbar.
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
    const cells = [...(event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>(".osb-cell")].filter(c => c.offsetParent !== null)
    const index = cells.indexOf(document.activeElement as HTMLElement)
    if (index < 0) return
    const rtl = ctx.locale.direction() === "rtl"
    const step = (event.key === "ArrowRight") !== rtl ? 1 : -1
    cells[(index + step + cells.length) % cells.length]?.focus()
    event.preventDefault()
  }

  return (
    <Show when={props.prefs().visible}>
      <div class="osb-bar" role="toolbar" aria-label={t("bar")} onKeyDown={onKeyDown}>
        <div class="osb-group" data-side="start">
          <For each={side(props.prefs(), "start")}>{id => widget(id)}</For>
        </div>
        <div class="osb-group" data-side="end">
          <For each={side(props.prefs(), "end")}>{id => widget(id)}</For>
        </div>
      </div>
      <Show when={open()} keyed>
        {o => {
          const d = detail(o.id)
          return (
            <Popover anchor={o.el} label={d.label} onClose={close}>
              {d.body()}
            </Popover>
          )
        }}
      </Show>
    </Show>
  )
}
