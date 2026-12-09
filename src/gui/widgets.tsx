/**
 * The built-in widgets. Each is one cell: a dot or icon, a short value, a tooltip, and a detail view on click. A widget
 * with nothing to say for the routed view (no session, no repository) is left out rather than shown empty; an
 * allowance is the exception, because "unknown" is itself the information (unless the user hides unavailable ones).
 * Each widget also gives a one-line `summary`, which the overflow menu uses when the window is too narrow for the cell.
 */
import { ErrorBoundary, For, Match, Show, Switch, createMemo, type JSX } from "solid-js"
import type { IconName } from "@opencode/plugin/gui"
import { classifyBalance, hasReset, headline, ordered, type AllowanceWindow } from "../core/allowance"
import { cleanTone, clampText, LIMITS } from "../core/contrib"
import { age, compact, countdown, dateFormat, middle, money, pct, usd, whole } from "../core/format"
import { anyCentred, barScale, fontOf, paddingOf, providerShown, scaleOf, scopeOf, type ProviderStyle } from "../core/prefs"
import { globalValue } from "../core/widget-options"
import { total, type Tokens } from "../core/session-stats"
import type { Contributions } from "./contrib"
import { toneOf, type Env, type Priority, type Tone } from "./env"
import type { Stage } from "../core/layout"
import { shortProviderName } from "../core/provider-logo"
import { ProviderMark, Tick } from "./parts"
import { Gauge, GroupGauge, type Share } from "./gauges"
import { capacity, isGroup, singleOf } from "../core/gauge"
import type { ProviderView } from "./status"

export interface CellHooks {
  isOpen(id: string): boolean
  toggle(id: string, el: HTMLElement): void
  /** Whether the cell has moved to the overflow menu to fit the window. */
  overflowed(cell: string): boolean
}

export interface Widget {
  readonly id: string
  readonly priority: Priority
  readonly name: string
  /** One line for the overflow menu; undefined when the widget has nothing to show now. */
  summary(): string | undefined
  tone(): Tone
  cell(): JSX.Element
}

const BUILTIN_PRIORITY: Record<string, Priority> = {
  server: "high",
  branch: "medium",
  sessions: "medium",
  model: "high",
  context: "high",
  tokens: "low",
  requests: "high",
  mcp: "medium",
  directory: "medium",
  title: "low",
  duration: "low",
  cost: "low",
  clock: "low",
}
const ALLOWANCE_PRIORITY: Priority = "high"

/** The first letter or digit of a name, upper case: the default mark for a provider without a chosen icon. */

/** "Antigravity (ACP)" → "Antigravity", trimmed to a chip-sized name. */

export function createWidgets(env: Env, hooks: CellHooks, contrib: Contributions) {
  const { ctx, status, t, tn, locale, prefs } = env

  function Cell(c: {
    id: string
    priority: Priority
    tone?: Tone
    icon?: IconName
    dot?: Tone
    pulse?: boolean
    label?: string
    tip: string
    children: JSX.Element
  }) {
    return (
      <Show when={!hooks.overflowed(c.id)}>
        <CellBody {...c} />
      </Show>
    )
  }
  function CellBody(c: Parameters<typeof Cell>[0]) {
    let el: HTMLButtonElement | undefined
    // The widget's own font, size and padding, where they differ from the bar's (Overrides, and the largest size).
    const look = () => {
      const p = prefs()
      const style: Record<string, string> = {}
      const padding = Number(env.opt(c.id, "padding"))
      if (Number.isFinite(padding) && padding !== Number(globalValue(p, "padding"))) Object.assign(style, paddingOf(padding))
      const scale = Number(env.opt(c.id, "scale"))
      if (Number.isFinite(scale) && scale !== barScale(p)) Object.assign(style, scaleOf(scale, anyCentred(p)))
      const font = env.opt(c.id, "font")
      if (font !== undefined && font !== globalValue(p, "font")) style["--osb-font"] = fontOf(font) ?? "var(--v2-font-family-sans, system-ui, sans-serif)"
      return Object.keys(style).length > 0 ? style : undefined
    }
    // Every label gives way at once, so the bar never labels some cells and not others.
    const labelGone = env.sheddable(c.id, "label", { stage: 1, priority: c.priority, group: "label" })
    return (
        <ctx.ui.Tooltip value={c.tip} placement="top">
          <button
            ref={el}
            type="button"
            class="osb-cell"
            data-widget={c.id}
            data-priority={c.priority}
            data-tone={c.tone}
            data-case={env.opt(c.id, "labelCase") === "upper" ? "upper" : undefined}
            style={look()}
            aria-haspopup="dialog"
            aria-expanded={hooks.isOpen(c.id)}
            aria-label={c.tip}
            onClick={() => el && hooks.toggle(c.id, el)}
          >
            <Show when={c.dot}>
              <span class="osb-dot" data-tone={c.dot} data-pulse={c.pulse ? "" : undefined} />
            </Show>
            <Show when={c.icon}>
              {icon => (
                <span class="osb-icon">
                  <ctx.ui.Icon name={icon()} size="small" />
                </span>
              )}
            </Show>
            <Show when={env.detailedFor(c.id) && c.label && !labelGone()}>
              <span class="osb-label">{c.label}</span>
            </Show>
            {c.children}
          </button>
        </ctx.ui.Tooltip>
    )
  }
  /** Registers one optional part of a cell (see core/layout.ts for the stages) and returns whether it is hidden now. */
  const part = (cell: string, name: string, stage: Stage, priority: Priority, compact = false) => env.sheddable(cell, name, { stage, priority, compact })

  // ---- Server and runtime health
  const serverTone = (): Tone => {
    const c = status.connection()
    if (!c) return undefined
    if (!c.connected) return "danger"
    if (!c.compatible) return "warning"
    const m = status.mcp()
    return m && (m.failed.length > 0 || m.needsAuth.length > 0) ? "warning" : "success"
  }
  const serverWord = () => {
    const c = status.connection()
    return c ? t(!c.connected ? "server.disconnected" : !c.compatible ? "server.incompatible" : "server.connected") : ""
  }
  const server: Widget = {
    id: "server",
    priority: BUILTIN_PRIORITY.server!,
    name: t("widget.server"),
    summary: () => {
      const c = status.connection()
      return c ? `${c.builtin ? t("server.local") : c.name} · ${serverWord()}` : undefined
    },
    tone: () => (serverTone() === "success" ? undefined : serverTone()),
    cell: () => (
      <Show when={status.connection()}>
        {c => {
          const m = () => status.mcp()
          const issues = () => (m() ? m()!.failed.length + m()!.needsAuth.length : 0)
          const tip = () => `${c().name} · ${serverWord()}${issues() > 0 ? ` · ${t("server.mcp.issues", { count: issues() })}` : ""}`
          const mcpGone = part("server", "mcp", 0, server.priority)
          const kindGone = part("server", "kind", 2, server.priority)
          // With every part switched off the connection dot still shows, so the cell is never empty.
          const dot = () => (env.flag("server", "dot") || (!env.flag("server", "name") && !env.flag("server", "kind")) ? serverTone() : undefined)
          return (
            <Cell id="server" priority={server.priority} dot={dot()} tone={server.tone()} label={t("label.server")} tip={tip()}>
              <Show when={env.flag("server", "name")}>
                <span class="osb-value">{middle(c().builtin ? t("server.local") : c().name, 18)}</span>
              </Show>
              <Show when={env.flag("server", "kind") && !kindGone() && !(c().builtin && env.flag("server", "name"))}>
                <span class="osb-sub">{t(c().local ? "server.kind.local" : "server.kind.remote")}</span>
              </Show>
              <Show when={env.flag("server", "mcp") && env.detailedFor("server") && m() && m()!.total > 0 && !mcpGone()}>
                <span class="osb-sub">{t("server.mcp.short", { connected: m()!.connected, total: m()!.total })}</span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Git branch, working tree and upstream. Two different things, told apart in the cell: the working tree's
  // uncommitted changes (a mark, or files and +/− lines in the add and delete colours) and the commits ahead of and
  // behind the upstream (arrows, in the text colour).
  const dirty = () => {
    const tree = env.flag("branch", "status") ? status.tree() : undefined
    return tree && tree.files > 0 ? tree : undefined
  }
  const ahead = () => {
    const s = env.flag("branch", "sync") ? status.sync() : undefined
    return s && (s.ahead > 0 || s.behind > 0) ? s : undefined
  }
  const syncText = () => {
    const s = env.flag("branch", "sync") ? status.sync() : undefined
    if (!s) return undefined
    return s.ahead === 0 && s.behind === 0 ? t("branch.sync.even", { upstream: s.upstream ?? "" }) : t("branch.sync.value", { ahead: s.ahead, behind: s.behind, upstream: s.upstream ?? "" })
  }
  const branch: Widget = {
    id: "branch",
    priority: BUILTIN_PRIORITY.branch!,
    name: t("widget.branch"),
    summary: () => {
      const v = status.session() && status.vcs()
      if (!v) return undefined
      const name = v.branch.current ?? t("branch.detached")
      return [name, dirty() ? tn("branch.tree.files", dirty()!.files) : undefined, ahead() ? `↑${ahead()!.ahead} ↓${ahead()!.behind}` : undefined].filter(Boolean).join(" · ")
    },
    tone: () => (status.vcs()?.branch.current ? undefined : "warning"),
    cell: () => (
      <Show when={status.session() && status.vcs()}>
        {v => {
          const name = () => v().branch.current ?? t("branch.detached")
          const tip = () =>
            [
              `${t("branch.current")}: ${name()}`,
              dirty() ? `${t("branch.tree")}: ${tn("branch.tree.files", dirty()!.files)}, +${dirty()!.additions} −${dirty()!.deletions}` : undefined,
              syncText(),
            ]
              .filter(Boolean)
              .join(" · ")
          // The counts give way to a single mark; the mark itself stays while the tree has changes.
          const countsGone = part("branch", "counts", 2, branch.priority)
          const syncGone = part("branch", "sync", 2, branch.priority)
          const counts = () => env.detailedFor("branch") && !countsGone() && (env.flag("branch", "files") || env.flag("branch", "lines"))
          const Divider = () => (
            <Show when={env.flag("branch", "separators")}>
              <span class="osb-sep" aria-hidden="true" />
            </Show>
          )
          return (
            <Cell id="branch" priority={branch.priority} icon={env.flag("branch", "icon") ? "branch" : undefined} label={t("label.branch")} tip={tip()} tone={branch.tone()}>
              <Show when={env.flag("branch", "name") || (!dirty() && !ahead())}>
                <span class="osb-value">{middle(name(), 28)}</span>
              </Show>
              <Show when={dirty()}>
                {d => (
                  <>
                    <Show when={env.flag("branch", "name")}>
                      <Divider />
                    </Show>
                    <Show when={counts()} fallback={<span class="osb-sub osb-dirty" aria-hidden="true">*</span>}>
                      <span class="osb-git osb-tree" aria-hidden="true">
                        <Show when={env.flag("branch", "files")}>
                          <Tick class="osb-sub osb-dirty" value={whole(d().files, locale())} reserve />
                        </Show>
                        <Show when={env.flag("branch", "lines")}>
                          <span class="osb-add">+{compact(d().additions, locale())}</span>
                          <span class="osb-del">−{compact(d().deletions, locale())}</span>
                        </Show>
                      </span>
                    </Show>
                  </>
                )}
              </Show>
              <Show when={ahead() && !syncGone()}>
                <Show when={env.flag("branch", "name") || dirty()}>
                  <Divider />
                </Show>
                <span class="osb-git osb-sync" aria-hidden="true">
                  <Show when={ahead()!.ahead > 0}>
                    <span>↑{ahead()!.ahead}</span>
                  </Show>
                  <Show when={ahead()!.behind > 0}>
                    <span>↓{ahead()!.behind}</span>
                  </Show>
                </span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Activity: the routed session's state, its agent, and how many subagents run
  const activityWord = () => t(`activity.state.${status.activity()?.state ?? "idle"}`)
  const sessions: Widget = {
    id: "sessions",
    priority: BUILTIN_PRIORITY.sessions!,
    name: t("widget.sessions"),
    summary: () => {
      const s = status.sessions()
      if (!s) return undefined
      const a = status.activity()
      return [a ? `${activityWord()}${a.agent ? ` · ${a.agent}` : ""}` : undefined, t("sessions.tip", { sessions: s.sessions, subagents: s.subagents })].filter(Boolean).join(" · ")
    },
    tone: () => (status.activity()?.state === "waiting" ? "warning" : undefined),
    cell: () => (
      <Show when={status.sessions()}>
        {s => {
          const a = () => status.activity()
          const state = () => a()?.state ?? "idle"
          const dot = (): Tone => (state() === "running" ? "success" : state() === "waiting" ? "warning" : "muted")
          const agentShown = () => env.flag("sessions", "agent") && a()?.agent !== undefined
          const value = () => (agentShown() ? middle(a()!.agent!, 14) : env.flag("sessions", "state") ? activityWord() : undefined)
          // How long the current turn has run, from the session's own busy time.
          const elapsed = () => (env.flag("sessions", "elapsed") && sinceBusy() !== undefined ? age(sinceBusy()!) : undefined)
          const elapsedGone = part("sessions", "elapsed", 2, sessions.priority)
          const tip = () => `${activityWord()}${a()?.agent ? ` · ${a()!.agent}` : ""} · ${t("sessions.tip", { sessions: s().sessions, subagents: s().subagents })}`
          const subagentsGone = part("sessions", "subagents", 2, sessions.priority)
          const othersGone = part("sessions", "others", 0, sessions.priority)
          return (
            <Cell id="sessions" priority={sessions.priority} dot={dot()} pulse={state() !== "idle"} tone={sessions.tone()} label={t("label.sessions")} tip={tip()}>
              <Show when={value()}>
                <Tick value={value()!} />
              </Show>
              <Show when={elapsed() && !elapsedGone()}>
                <Tick class="osb-sub" value={elapsed()!} reserve />
              </Show>
              <Show when={env.flag("sessions", "subagents") && s().subagents > 0 && !subagentsGone()}>
                <span class="osb-sub">+{s().subagents}</span>
              </Show>
              <Show when={env.flag("sessions", "running") && env.detailedFor("sessions") && s().sessions > (state() === "running" ? 1 : 0) && !othersGone()}>
                <span class="osb-sub">{t("sessions.others", { count: s().sessions - (state() === "running" ? 1 : 0) })}</span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Model and reasoning variant
  const model: Widget = {
    id: "model",
    priority: BUILTIN_PRIORITY.model!,
    name: t("widget.model"),
    summary: () => {
      const m = status.session() && status.model()
      if (!m) return undefined
      const variant = m.observed ? m.observedVariant : m.selected?.variant
      return [m.name, variant].filter(Boolean).join(" · ")
    },
    tone: () => undefined,
    cell: () => (
      <Show when={status.session() && status.model()}>
        {m => {
          // Which model: the latest step's (observed), the one selected for the next prompt, or the first while there
          // is no step yet (auto).
          const shown = () => {
            const src = env.opt("model", "source")
            const sel = m().selected
            if (src === "selected" && sel) return { name: sel.name, provider: sel.provider, providerID: sel.providerID, variant: sel.variant }
            if (src === "observed" && !m().observed) return undefined
            return { name: m().name, provider: m().provider, providerID: m().providerID, variant: m().observed ? m().observedVariant : sel?.variant }
          }
          const tip = () => {
            const s = shown()
            const sel = m().selected
            const differs = m().observed && sel && (sel.id !== m().id || sel.variant !== m().observedVariant)
            return [s?.provider, s?.name, s?.variant].filter(Boolean).join(" · ") + (differs ? ` · ${t("model.next", { model: [sel!.name, sel!.variant].filter(Boolean).join(" · ") })}` : "")
          }
          const providerGone = part("model", "provider", 0, model.priority)
          const variantGone = part("model", "variant", 2, model.priority)
          const providerStyle = () => env.opt("model", "provider")
          return (
            <Show when={shown()}>
              {s => (
                <Cell id="model" priority={model.priority} icon={providerStyle() === "logo" || providerStyle() === "both" ? undefined : "models"} label={t("label.model")} tip={tip()}>
                  <Show when={providerStyle() === "logo" || providerStyle() === "both"}>
                    <Glyph providerID={s().providerID} name={s().provider} />
                  </Show>
                  <Show when={(providerStyle() === "name" || providerStyle() === "both") && env.detailedFor("model") && !providerGone()}>
                    <span class="osb-sub">{middle(s().provider, 14)}</span>
                  </Show>
                  <Show when={env.flag("model", "name")}>
                    <Tick value={middle(s().name, 26)} />
                  </Show>
                  <Show when={env.flag("model", "variant") && s().variant && !variantGone()}>
                    <span class="osb-sub">{s().variant}</span>
                  </Show>
                </Cell>
              )}
            </Show>
          )
        }}
      </Show>
    ),
  }

  // ---- Context window
  /** OpenCode's own icon for the context window (its session context tab), so the cell reads as the same thing. */
  const CONTEXT_ICON: IconName = "status"
  /**
   * What the context window's ring holds: nothing, its percentage, or its icon, which then moves from beside the gauge
   * into the ring.
   */
  const contextCentre = () => (env.opt("context", "gauge") === "ring" ? (env.opt("context", "centre") as "none" | "percent" | "icon") : "none")
  const contextIcon = () => (env.flag("context", "icon") && !(status.context()?.percent !== undefined && contextCentre() === "icon") ? CONTEXT_ICON : undefined)
  const contextTone = (): Tone => {
    const c = status.context()
    if (!c || c.percent === undefined) return undefined
    return c.percent >= Number(env.opt("context", "alertAt")) ? "danger" : c.percent >= Number(env.opt("context", "warnAt")) ? "warning" : undefined
  }
  const context: Widget = {
    id: "context",
    priority: BUILTIN_PRIORITY.context!,
    name: t("widget.context"),
    summary: () => {
      if (!status.session()) return undefined
      const c = status.context()
      if (!c) return t("na")
      return c.percent !== undefined ? pct(c.percent, locale()) : compact(c.used, locale())
    },
    tone: contextTone,
    // In a session the cell is always there, so the bar keeps its shape (the context window last, by default). Before
    // the first step with token usage it says so, rather than showing 0 %: the figure is not known yet.
    cell: () => (
      <Show when={status.session()}>
        <Show
          when={status.context()}
          fallback={
            <Cell id="context" priority={context.priority} icon={env.flag("context", "icon") ? CONTEXT_ICON : undefined} label={t("label.context")} tone="muted" tip={`${t("widget.context")}: ${t("context.none")}`}>
              <Tick value={t("na")} />
            </Cell>
          }
        >
        {c => {
          const tip = () =>
            c().limit ? `${t("widget.context")}: ${whole(c().used, locale())} / ${whole(c().limit!, locale())} (${pct(c().percent!, locale())})` : `${t("widget.context")}: ${whole(c().used, locale())}`
          const amountGone = part("context", "amount", 0, context.priority)
          const gauge = () => env.opt("context", "gauge")
          /** Tokens in the window and its size, as the options ask: "84k/200k", "84k", or "/200k". */
          const amount = () => {
            const used = env.flag("context", "used")
            const limit = env.flag("context", "limit") && c().limit ? c().limit : undefined
            if (!used && !limit) return undefined
            return `${used ? compact(c().used, locale()) : ""}${limit ? `/${compact(limit, locale())}` : ""}`
          }
          // The gauge already shows the share; its percentage is the last detail to go.
          const percentGone = part("context", "percent", 3, context.priority)
          return (
            <Cell
              id="context"
              priority={context.priority}
              icon={contextIcon()}
              label={t("label.context")}
              tone={contextTone()}
              tip={tip()}
            >
              <Show when={c().percent !== undefined} fallback={<Tick value={compact(c().used, locale())} reserve />}>
                <Show when={gauge() !== "none"}>
                  <Gauge
                    look={env.look("context")}
                    base={env.gaugeBase("context")}
                    share={{ value: c().percent!, tone: contextTone() }}
                    centre={contextCentre()}
                    icon={<ctx.ui.Icon name={CONTEXT_ICON} size="small" />}
                  />
                </Show>
                {/* Without a gauge the percentage is the figure, so it stays. */}
                <Show when={gauge() === "none" || (env.flag("context", "percent") && !percentGone())}>
                  <Tick value={pct(c().percent!, locale())} reserve />
                </Show>
              </Show>
              <Show when={env.detailedFor("context") && amount() && !amountGone()}>
                <Tick class="osb-sub" value={amount()!} reserve />
              </Show>
            </Cell>
          )
        }}
        </Show>
      </Show>
    ),
  }

  // ---- Tokens: the session and its subagents (the tree), or the routed session alone, as the widget's scope says
  const tokenFigures = () => {
    const k = status.session() ? status.tokens() : undefined
    if (!k) return undefined
    return env.opt("tokens", "scope") === "session" && k.own ? k.own : k
  }
  /** The classes the options ask for, in one short line. Input includes cache reads unless those are shown apart. */
  const tokenBreakdown = (x: Tokens) => {
    const f = (n: number) => compact(n, locale())
    const apart = env.flag("tokens", "cacheRead")
    return [
      env.flag("tokens", "input") ? t("tokens.short.input", { value: f(x.input + (apart ? 0 : x.cache.read)) }) : undefined,
      env.flag("tokens", "output") ? t("tokens.short.output", { value: f(x.output) }) : undefined,
      env.flag("tokens", "reasoning") && x.reasoning > 0 ? t("tokens.short.reasoning", { value: f(x.reasoning) }) : undefined,
      apart ? t("tokens.short.cacheRead", { value: f(x.cache.read) }) : undefined,
      env.flag("tokens", "cacheWrite") ? t("tokens.short.cacheWrite", { value: f(x.cache.write) }) : undefined,
    ]
      .filter(Boolean)
      .join(" · ")
  }
  const tokens: Widget = {
    id: "tokens",
    priority: BUILTIN_PRIORITY.tokens!,
    name: t("widget.tokens"),
    summary: () => {
      const k = tokenFigures()
      return k ? `${compact(total(k.tokens), locale())}${k.cost > 0 ? ` · ${usd(k.cost, locale())}` : ""}` : undefined
    },
    tone: () => undefined,
    cell: () => (
      <Show when={tokenFigures()}>
        {k => {
          const inoutGone = part("tokens", "inout", 2, tokens.priority)
          const costGone = part("tokens", "cost", 0, tokens.priority)
          return (
          <Cell
            id="tokens"
            priority={tokens.priority}
            label={t("label.tokens")}
            icon="window-analytics"
            tip={`${t("tokens.total")}: ${whole(total(k().tokens), locale())}${k().cost > 0 ? ` · ${usd(k().cost, locale())}` : ""}`}
          >
            <Show when={env.flag("tokens", "total") || !tokenBreakdown(k().tokens)}>
              <Tick value={compact(total(k().tokens), locale())} reserve />
            </Show>
            {/* Without the total the breakdown is the figure itself, so it stays; beside the total it is a detail. */}
            <Show when={tokenBreakdown(k().tokens) && (!env.flag("tokens", "total") || (env.detailedFor("tokens") && !inoutGone()))}>
              <span class="osb-sub">{tokenBreakdown(k().tokens)}</span>
            </Show>
            <Show when={env.flag("tokens", "cost") && env.detailedFor("tokens") && k().cost > 0 && !costGone()}>
              <span class="osb-sub">{usd(k().cost, locale())}</span>
            </Show>
          </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Extra OpenCode information: one cell each, from data the window already holds. Nothing here makes a request.
  const fact = (id: string, o: { icon?: IconName; value(): string | undefined; tip(): string; tone?(): Tone; reserve?: boolean }): Widget => ({
    id,
    priority: BUILTIN_PRIORITY[id]!,
    name: t(`widget.${id}`),
    summary: () => o.value(),
    tone: () => o.tone?.(),
    cell: () => (
      <Show when={o.value()}>
        {value => (
          <Cell id={id} priority={BUILTIN_PRIORITY[id]!} icon={env.flag(id, "icon") ? o.icon : undefined} label={t(`label.${id}`)} tone={o.tone?.()} tip={o.tip()}>
            <Tick value={value()} reserve={o.reserve} />
          </Cell>
        )}
      </Show>
    ),
  })

  /** The last folder of a path (or the last two), with either separator. */
  const tail = (path: string | undefined, count: number) => (path ? path.replace(/[\\/]+$/, "").split(/[\\/]/).slice(-count).join("/") || path : undefined)
  const asks = () => {
    const a = status.activity()
    return { waiting: a?.waiting ?? 0, queued: a?.queued ?? 0 }
  }
  const sinceBusy = () => {
    const f = status.facts()
    return f?.busy !== undefined && status.activity()?.state === "running" ? status.now() - f.busy : undefined
  }
  const cost = fact("cost", {
    icon: "credit-card",
    value: () => {
      const k = status.session() && status.tokens()
      return k ? usd(k.cost, locale()) : undefined
    },
    tip: () => `${t("tokens.cost")}: ${usd(status.tokens()?.cost ?? 0, locale())}`,
  })
  const directory = fact("directory", {
    icon: "folder",
    value: () => {
      const name = tail(status.session() ? status.directory() : undefined, env.opt("directory", "path") === "parent" ? 2 : 1)
      return name ? middle(name, env.opt("directory", "path") === "parent" ? 32 : 22) : undefined
    },
    tip: () => status.directory() ?? "",
  })
  const title = fact("title", {
    icon: "comment",
    value: () => {
      const text = status.session() ? status.facts()?.title?.trim() : undefined
      return text ? middle(text, Number(env.opt("title", "length"))) : undefined
    },
    tip: () => status.facts()?.title ?? "",
  })
  const duration = fact("duration", {
    icon: "clock",
    value: () => {
      const f = status.session() && status.facts()
      if (!f) return undefined
      const mode = env.opt("duration", "mode")
      const turn = mode === "session" ? undefined : sinceBusy()
      // "Turn" shows only while a turn runs; "auto" falls back to the session's age between turns.
      if (mode === "turn") return turn !== undefined ? t("duration.turn", { time: age(turn) }) : undefined
      return turn !== undefined ? t("duration.turn", { time: age(turn) }) : t("duration.session", { time: age(status.now() - f.created) })
    },
    tip: () => (env.opt("duration", "mode") !== "session" && sinceBusy() !== undefined ? t("duration.turn.tip") : t("duration.session.tip")),
    reserve: true,
  })
  const clockCell = fact("clock", {
    icon: "calendar",
    value: () => {
      const hours = env.opt("clock", "hours")
      const cycle = hours === "24" ? { hourCycle: "h23" as const } : hours === "12" ? { hourCycle: "h12" as const } : {}
      const time = dateFormat(locale(), { hour: "2-digit", minute: "2-digit", ...cycle }).format(status.now())
      return env.flag("clock", "date") ? `${dateFormat(locale(), { weekday: "short", day: "numeric" }).format(status.now())} ${time}` : time
    },
    reserve: true,
    tip: () => dateFormat(locale(), { dateStyle: "full", timeStyle: "short" }).format(status.now()),
  })
  const mcp = fact("mcp", {
    icon: "mcp",
    value: () => {
      const m = status.mcp()
      if (!m || m.total === 0) return undefined
      // "Issues only": the cell appears when a server failed or waits for sign-in.
      if (env.flag("mcp", "issuesOnly") && m.failed.length + m.needsAuth.length === 0) return undefined
      return t("server.mcp.short", { connected: m.connected, total: m.total })
    },
    tone: () => {
      const m = status.mcp()
      return m && (m.failed.length > 0 || m.needsAuth.length > 0) ? "warning" : undefined
    },
    tip: () => {
      const m = status.mcp()
      return m ? t("server.mcp.count", { connected: m.connected, total: m.total }) : ""
    },
  })
  const requests = fact("requests", {
    icon: "bubble-5",
    value: () => {
      const { waiting, queued } = asks()
      const parts = [waiting > 0 ? tn("requests.waiting", waiting) : undefined, queued > 0 ? tn("requests.queued", queued) : undefined].filter(Boolean)
      return parts.length > 0 ? parts.join(" · ") : undefined
    },
    tone: () => (asks().waiting > 0 ? "warning" : undefined),
    tip: () => t("requests.tip"),
  })

  const Glyph = (g: { providerID: string; name: string }) => <ProviderMark env={env} providerID={g.providerID} name={g.name} />

  // ---- Allowances: one cell per provider
  const providerList = () =>
    status.providers().filter(v => {
      const p = prefs()
      if (!providerShown(p, v.providerID)) return false
      const has = v.windows.length > 0 || v.balances.length > 0
      if (p.hideUnavailable && !has) return false
      return scopeOf(p) === "all" ? has || v.active || v.installed : v.active
    })

  const allowance = (providerID: string): Widget => {
    const id = `allowance:${providerID}`
    /** This provider's option: its own choice, then every allowance's, then the global setting. */
    const o = (key: string) => env.opt(id, key)
    const provider = (): ProviderView | undefined => providerList().find(p => p.providerID === providerID)
    const head = () => headline(provider()?.windows ?? [], env.opts(id))
    /** Shown only when the provider reports money left and no limit window, and the balance option is on. */
    const balance = () => (head() || o("balance") !== true ? undefined : provider()?.balances[0])
    const state = () => (balance() ? classifyBalance(balance(), env.opts(id)) : env.stateOf(head(), id))
    /** The cell's tone: the headline's, with the alert level; a balance's from its state. */
    const cellTone = () => (balance() ? toneOf(state()) : env.windowTone(head(), id))
    const reset = () => {
      const r = head()?.resetsAt
      return r !== undefined && r > status.now() ? countdown(r - status.now()) : undefined
    }
    const name = () => provider()?.name ?? providerID
    const value = () => {
      const h = head()
      const b = balance()
      if (!h) return b ? `${b.basis === "estimated" ? "≈" : ""}${money(b.amount, b.currency, locale())}` : t("na")
      // A window that is over has no figure for now; its last one stays in the detail view, marked as such.
      if (hasReset(h, status.now())) return t("na")
      // An estimate (only ever a contributor's) is marked, so it is never read as a reported figure.
      if (h.usedPercent !== undefined) return `${env.basisOf(h) === "estimated" ? "≈" : ""}${pct(env.shown(h.usedPercent, id), locale())}`
      if (h.limited) return t("allowance.state.exhausted")
      return t("na")
    }
    const tip = () => {
      const h = head()
      const b = balance()
      if (!h && b) return [name(), t("allowance.balance"), money(b.amount, b.currency, locale()), t(`allowance.basis.${state() === "stale" ? "stale" : b.basis}`)].join(" · ")
      if (!h) return `${name()}: ${t("allowance.unknown")}`
      const parts = [`${name()} · ${env.windowName(h)}`]
      if (hasReset(h, status.now())) return [...parts, t("allowance.reset.passed")].join(" · ")
      if (h.usedPercent !== undefined) parts.push(env.shownText(h.usedPercent, id))
      if (reset()) parts.push(t("allowance.resets", { time: reset()! }))
      parts.push(t(`allowance.basis.${state() === "stale" ? "stale" : env.basisOf(h)}`))
      // Every other window the cell shows, each with its own share (never added together).
      const others = meters().filter(w => w !== h)
      const lines = others.map(w => `${env.windowName(w)} · ${env.shownText(w.usedPercent!, id)}${env.basisOf(w) === "estimated" ? " ≈" : ""}`)
      return [parts.join(" · "), ...lines].join("; ")
    }
    // Registered when the cell renders (inside `cell`), so they leave with it.
    let resetGone = () => false
    let metersGone = () => false
    let nameGone = () => false
    /**
     * The windows drawn: the headline alone, the first and last (shortest and longest), or all, as the option says;
     * "auto" is two, and one when compact or when the bar needs the room.
     */
    const meters = () => {
      // A window that has reset since it was seen gets no gauge: its share is of a window that is over.
      const withShare = ordered(provider()?.windows ?? []).filter(w => w.usedPercent !== undefined && !hasReset(w, status.now()))
      const h = head()
      const one = h && h.usedPercent !== undefined && !hasReset(h, status.now()) ? [h] : withShare.slice(0, 1)
      const which = o("windows")
      if (which === "headline" || metersGone()) return one
      if (which === "all") return withShare.slice(0, 6)
      // A group (stacked bars, concentric rings) draws every window it has room for and counts the rest.
      if (which === "auto" && isGroup(look().style)) return withShare.slice(0, 6)
      return withShare.length <= 2 ? withShare : [withShare[0]!, withShare[withShare.length - 1]!]
    }
    /** How the provider is named in the cell: the user's own name as typed, else OpenCode's, shortened. */
    const label = () => prefs().providerNames[providerID] ?? shortProviderName(name())
    const style = () => (nameGone() ? "icon" : (o("mark") as ProviderStyle))
    const gauge = () => o("gauge")
    const look = () => env.look(id)
    const group = () => isGroup(look().style) && meters().length > 1
    /** The windows a group draws (as many as it has room for, in order) and how many it counts instead. */
    const drawn = () => (group() ? meters().slice(0, capacity(look(), env.gaugeBase(id))) : meters())
    const more = () => meters().length - drawn().length
    const shareOf = (w: AllowanceWindow): Share => ({ value: env.shown(w.usedPercent!, id), tone: env.windowTone(w, id), estimated: env.basisOf(w) === "estimated" })
    /** What a ring holds: nothing, its share, or the provider's icon (the first ring only). */
    const centre = () => o("centre") as "none" | "percent" | "icon"
    /** Where the provider's icon sits: inside the first ring when the ring holds it, else before the gauge or at the end. */
    const markAt = () => {
      if (centre() === "icon" && gauge() !== "none" && meters().length > 0 && !group() && singleOf(look().style) === "ring") return "inside"
      return o("iconAt") === "end" ? "end" : "start"
    }
    const centreOf = (i: number) => (centre() === "icon" ? (i === 0 ? "icon" : "none") : centre())
    const short = (w: AllowanceWindow) => t(`kind.short.${w.kind}`)
    return {
      id: `allowance:${providerID}`,
      priority: ALLOWANCE_PRIORITY,
      name: t("widget.allowance"),
      summary: () => {
        if (!provider()) return undefined
        const h = head()
        return [label(), h || balance() ? value() : t("allowance.unknown"), reset()].filter(Boolean).join(" · ")
      },
      tone: cellTone,
      cell: () => (
        // A provider with no windows and its balance switched off has nothing to show.
        <Show when={provider() && (provider()!.windows.length > 0 || balance() || provider()!.balances.length === 0)}>
          {(() => {
            // A countdown and the extra gauges go first (and are off in compact mode, unless the widget asks for all
            // its windows); the name gives way to the mark last.
            resetGone = part(id, "reset", 0, ALLOWANCE_PRIORITY, true)
            const metersShed = part(id, "meters", 2, ALLOWANCE_PRIORITY, true)
            // "All windows" is the user's explicit choice: compact mode leaves it, only a narrow window thins it.
            metersGone = () => (o("windows") === "all" ? env.shedKeys().has(`${id}:meters`) : metersShed())
            nameGone = part(id, "name", 3, ALLOWANCE_PRIORITY)
            return (
          <Cell id={id} priority={ALLOWANCE_PRIORITY} tone={cellTone()} tip={tip()}>
            <Show when={style() !== "name" && markAt() === "start"}>
              <Glyph providerID={providerID} name={name()} />
            </Show>
            <Show when={style() !== "icon"}>
              <span class="osb-label osb-provider">{label()}</span>
            </Show>
            <Show when={gauge() !== "none" && meters().length > 0}>
              <Show
                when={group()}
                fallback={<For each={meters()}>{(w, i) => <Gauge look={look()} base={env.gaugeBase(id)} share={shareOf(w)} centre={centreOf(i())} icon={<Glyph providerID={providerID} name={name()} />} />}</For>}
              >
                <GroupGauge look={look()} base={env.gaugeBase(id)} shares={drawn().map(shareOf)} />
                <Show when={more() > 0}>
                  <span class="osb-more">+{more()}</span>
                </Show>
              </Show>
            </Show>
            {/* The figure: optional beside a gauge, always without one (and always for a balance). */}
            <Show when={o("percent") === true || gauge() === "none" || meters().length === 0}>
              <Show
                when={env.detailedFor(id) && !metersGone() && meters().length > 1}
                fallback={<Tick value={value()} stale={state() === "stale" || state() === "expired"} reserve />}
              >
                <Tick
                  value={meters()
                    .map(w => `${o("labels") === false ? "" : `${short(w)} `}${pct(env.shown(w.usedPercent!, id), locale())}`)
                    .join(" · ")}
                  stale={state() === "stale" || state() === "expired"}
                />
              </Show>
            </Show>
            <Show when={o("reset") === true && reset() && state() !== "stale" && !resetGone()}>
              <Tick class="osb-sub" value={reset()!} reserve />
            </Show>
            <Show when={style() !== "name" && markAt() === "end"}>
              <Glyph providerID={providerID} name={name()} />
            </Show>
          </Cell>
            )
          })()}
        </Show>
      ),
    }
  }

  // ---- Widgets contributed by other plugins. Every call into them is guarded; a render error is contained by a
  // boundary and counted, so a faulty contribution is switched off without touching the bar.
  const contributed = (id: string): Widget => {
    const entry = () => (contrib.version(), contrib.registry.get(id))
    const text = (): string | undefined => {
      status.now() // Re-read on the bar's clock, for contributors that do not use Solid signals.
      contrib.version()
      const raw = contrib.registry.call<unknown>(id, w => w.text(), undefined)
      if (raw === undefined || raw === null) return undefined
      const clean = clampText(raw, LIMITS.text)
      return clean === "" ? undefined : clean
    }
    const tone = (): Tone => (status.now(), cleanTone(contrib.registry.call<unknown>(id, w => w.tone?.(), undefined)))
    const tip = () => {
      const custom = contrib.registry.call<unknown>(id, w => w.tip?.(), undefined)
      return clampText(custom ?? `${entry()?.label ?? id}: ${text() ?? ""}`, LIMITS.tip)
    }
    return {
      id,
      get priority() {
        return entry()?.priority ?? "low"
      },
      get name() {
        return entry()?.label ?? id
      },
      summary: () => {
        const value = text()
        return value === undefined ? undefined : value
      },
      tone,
      cell: () => (
        <ErrorBoundary
          fallback={error => {
            contrib.registry.fail(id, error)
            return null
          }}
        >
          <Show when={entry() && !entry()!.faulted && text() !== undefined}>
            <Cell id={id} priority={entry()?.priority ?? "low"} tone={tone()} icon={entry()?.icon as IconName | undefined} label={entry()?.label} tip={tip()}>
              <Tick value={text() ?? ""} />
            </Cell>
          </Show>
        </ErrorBoundary>
      ),
    }
  }

  const widgetFor = (id: string): Widget | undefined => {
    if (id.startsWith("allowance:")) return allowance(id.slice("allowance:".length))
    switch (id) {
      case "server":
        return server
      case "branch":
        return branch
      case "sessions":
        return sessions
      case "model":
        return model
      case "context":
        return context
      case "tokens":
        return tokens
      case "cost":
        return cost
      case "directory":
        return directory
      case "title":
        return title
      case "duration":
        return duration
      case "clock":
        return clockCell
      case "mcp":
        return mcp
      case "requests":
        return requests
    }
    return contrib.isContributed(id) && contrib.registry.get(id) ? contributed(id) : undefined
  }

  /** The cell ids a preference id stands for: one cell per provider for allowances, none for a contribution that is gone. */
  const cellIds = (prefID: string): string[] => {
    if (prefID === "allowance") return providerList().map(p => `allowance:${p.providerID}`)
    if (!contrib.isContributed(prefID)) return [prefID]
    contrib.version()
    const entry = contrib.registry.get(prefID)
    return entry && !entry.faulted ? [prefID] : []
  }

  return { widgetFor, cellIds, providerList }
}
