/**
 * The built-in widgets. Each is one cell: a dot or icon, a short value, a tooltip, and a detail view on click. A widget
 * with nothing to say for the routed view (no session, no repository) is left out rather than shown empty; an
 * allowance is the exception, because "unknown" is itself the information (unless the user hides unavailable ones).
 * Each widget also gives a one-line `summary`, which the overflow menu uses when the window is too narrow for the cell.
 */
import { ErrorBoundary, For, Match, Show, Switch, createMemo, type JSX } from "solid-js"
import type { IconName } from "@opencode/plugin/gui"
import { classifyBalance, headline, ordered, type AllowanceWindow } from "../core/allowance"
import { cleanTone, clampText, LIMITS } from "../core/contrib"
import { age, compact, countdown, middle, money, pct, usd, whole } from "../core/format"
import { providerShown, scopeOf } from "../core/prefs"
import { total } from "../core/session-stats"
import type { Contributions } from "./contrib"
import { toneOf, type Env, type Priority, type Tone } from "./env"
import { choiceLogo, logoFor } from "../core/provider-logo"
import { Gauge, Logo, Tick } from "./parts"
import { hasLogo } from "./provider-logos"
import type { ProviderView } from "./status"

export interface CellHooks {
  isOpen(id: string): boolean
  toggle(id: string, el: HTMLElement): void
  overflowed(priority: Priority): boolean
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
const initialOf = (name: string) => (Array.from(name.trim()).find(c => /[\p{L}\p{N}]/u.test(c)) ?? "?").toUpperCase()

/** "Antigravity (ACP)" → "Antigravity", trimmed to a chip-sized name. */
const shortName = (name: string) => middle(name.replace(/\s*\(.*\)\s*$/, ""), 14)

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
    let el: HTMLButtonElement | undefined
    return (
      <Show when={!hooks.overflowed(c.priority)}>
        <ctx.ui.Tooltip value={c.tip} placement="top">
          <button
            ref={el}
            type="button"
            class="osb-cell"
            data-widget={c.id}
            data-priority={c.priority}
            data-tone={c.tone}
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
            <Show when={env.detailed() && c.label}>
              <span class="osb-label">{c.label}</span>
            </Show>
            {c.children}
          </button>
        </ctx.ui.Tooltip>
      </Show>
    )
  }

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
          return (
            <Cell id="server" priority={server.priority} dot={serverTone()} tone={server.tone()} label={t("label.server")} tip={tip()}>
              <span class="osb-value">{middle(c().builtin ? t("server.local") : c().name, 18)}</span>
              <Show when={env.detailed() && m() && m()!.total > 0}>
                <span class="osb-sub">{t("server.mcp.short", { connected: m()!.connected, total: m()!.total })}</span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Git branch and working tree
  const dirty = () => {
    const tree = prefs().gitStatus ? status.tree() : undefined
    return tree && tree.files > 0 ? tree : undefined
  }
  const branch: Widget = {
    id: "branch",
    priority: BUILTIN_PRIORITY.branch!,
    name: t("widget.branch"),
    summary: () => {
      const v = status.session() && status.vcs()
      if (!v) return undefined
      const name = v.branch.current ?? t("branch.detached")
      return dirty() ? `${name} · ${tn("branch.tree.files", dirty()!.files)}` : name
    },
    tone: () => (status.vcs()?.branch.current ? undefined : "warning"),
    cell: () => (
      <Show when={status.session() && status.vcs()}>
        {v => {
          const name = () => v().branch.current ?? t("branch.detached")
          const tip = () => `${t("branch.current")}: ${name()}${dirty() ? ` · ${tn("branch.tree.files", dirty()!.files)} · +${dirty()!.additions} −${dirty()!.deletions}` : ""}`
          return (
            <Cell id="branch" priority={branch.priority} icon="branch" label={t("label.branch")} tip={tip()} tone={branch.tone()}>
              <span class="osb-value">{middle(name(), 28)}</span>
              <Show when={dirty()}>
                {d => (
                  <span class="osb-sub osb-dirty" aria-hidden="true">
                    {env.detailed() ? `${d().files} +${compact(d().additions, locale())} −${compact(d().deletions, locale())}` : "*"}
                  </span>
                )}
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
          const value = () => (a()?.agent ? middle(a()!.agent!, 14) : activityWord())
          const tip = () => `${activityWord()}${a()?.agent ? ` · ${a()!.agent}` : ""} · ${t("sessions.tip", { sessions: s().sessions, subagents: s().subagents })}`
          return (
            <Cell id="sessions" priority={sessions.priority} dot={dot()} pulse={state() !== "idle"} tone={sessions.tone()} label={t("label.sessions")} tip={tip()}>
              <Tick value={value()} />
              <Show when={s().subagents > 0}>
                <span class="osb-sub">+{s().subagents}</span>
              </Show>
              <Show when={env.detailed() && s().sessions > (state() === "running" ? 1 : 0)}>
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
          const variant = () => (m().observed ? m().observedVariant : m().selected?.variant)
          const tip = () => [m().provider, m().name, variant()].filter(Boolean).join(" · ")
          return (
            <Cell id="model" priority={model.priority} icon="models" label={t("label.model")} tip={tip()}>
              <Show when={env.detailed()}>
                <span class="osb-sub">{middle(m().provider, 14)}</span>
              </Show>
              <Tick value={middle(m().name, 26)} />
              <Show when={variant()}>
                <span class="osb-sub">{variant()}</span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Context window
  const contextTone = (): Tone => {
    const c = status.context()
    if (!c || c.percent === undefined) return undefined
    return c.percent >= 95 ? "danger" : c.percent >= prefs().contextWarnAt ? "warning" : undefined
  }
  const context: Widget = {
    id: "context",
    priority: BUILTIN_PRIORITY.context!,
    name: t("widget.context"),
    summary: () => {
      const c = status.session() && status.context()
      if (!c) return undefined
      return c.percent !== undefined ? pct(c.percent, locale()) : compact(c.used, locale())
    },
    tone: contextTone,
    cell: () => (
      <Show when={status.session() && status.context()}>
        {c => {
          const tip = () =>
            c().limit ? `${t("widget.context")}: ${whole(c().used, locale())} / ${whole(c().limit!, locale())} (${pct(c().percent!, locale())})` : `${t("widget.context")}: ${whole(c().used, locale())}`
          return (
            <Cell id="context" priority={context.priority} label={t("label.context")} tone={contextTone()} tip={tip()}>
              <Show when={c().percent !== undefined} fallback={<Tick value={compact(c().used, locale())} />}>
                <Gauge kind={prefs().gauge} value={c().percent!} tone={contextTone()} center={prefs().ringCenter} icon={<ctx.ui.Icon name="brain" size="small" />} />
                <Tick value={pct(c().percent!, locale())} />
              </Show>
              <Show when={env.detailed() && c().limit}>
                <span class="osb-sub">
                  {compact(c().used, locale())}/{compact(c().limit!, locale())}
                </span>
              </Show>
            </Cell>
          )
        }}
      </Show>
    ),
  }

  // ---- Tokens
  const tokens: Widget = {
    id: "tokens",
    priority: BUILTIN_PRIORITY.tokens!,
    name: t("widget.tokens"),
    summary: () => {
      const k = status.session() && status.tokens()
      return k ? `${compact(total(k.tokens), locale())}${k.cost > 0 ? ` · ${usd(k.cost, locale())}` : ""}` : undefined
    },
    tone: () => undefined,
    cell: () => (
      <Show when={status.session() && status.tokens()}>
        {k => (
          <Cell
            id="tokens"
            priority={tokens.priority}
            label={t("label.tokens")}
            icon="window-analytics"
            tip={`${t("tokens.total")}: ${whole(total(k().tokens), locale())}${k().cost > 0 ? ` · ${usd(k().cost, locale())}` : ""}`}
          >
            <Tick value={compact(total(k().tokens), locale())} />
            <Show when={env.detailed()}>
              <span class="osb-sub">
                {t("tokens.inout", { input: compact(k().tokens.input + k().tokens.cache.read, locale()), output: compact(k().tokens.output, locale()) })}
              </span>
              <Show when={k().cost > 0}>
                <span class="osb-sub">{usd(k().cost, locale())}</span>
              </Show>
            </Show>
          </Cell>
        )}
      </Show>
    ),
  }

  // ---- Extra OpenCode information: one cell each, from data the window already holds. Nothing here makes a request.
  const fact = (id: string, o: { icon?: IconName; value(): string | undefined; tip(): string; tone?(): Tone }): Widget => ({
    id,
    priority: BUILTIN_PRIORITY[id]!,
    name: t(`widget.${id}`),
    summary: () => o.value(),
    tone: () => o.tone?.(),
    cell: () => (
      <Show when={o.value()}>
        {value => (
          <Cell id={id} priority={BUILTIN_PRIORITY[id]!} icon={o.icon} label={t(`label.${id}`)} tone={o.tone?.()} tip={o.tip()}>
            <Tick value={value()} />
          </Cell>
        )}
      </Show>
    ),
  })

  const leaf = (path: string | undefined) => (path ? (path.replace(/[\/]+$/, "").split(/[\/]/).pop() ?? path) : undefined)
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
      const name = leaf(status.session() ? status.directory() : undefined)
      return name ? middle(name, 22) : undefined
    },
    tip: () => status.directory() ?? "",
  })
  const title = fact("title", {
    icon: "comment",
    value: () => {
      const text = status.session() ? status.facts()?.title?.trim() : undefined
      return text ? middle(text, 32) : undefined
    },
    tip: () => status.facts()?.title ?? "",
  })
  const duration = fact("duration", {
    icon: "clock",
    value: () => {
      const f = status.session() && status.facts()
      if (!f) return undefined
      const turn = sinceBusy()
      return turn !== undefined ? t("duration.turn", { time: age(turn) }) : t("duration.session", { time: age(status.now() - f.created) })
    },
    tip: () => (sinceBusy() !== undefined ? t("duration.turn.tip") : t("duration.session.tip")),
  })
  const clockCell = fact("clock", {
    icon: "calendar",
    value: () => new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit" }).format(status.now()),
    tip: () => new Intl.DateTimeFormat(locale(), { dateStyle: "full", timeStyle: "short" }).format(status.now()),
  })
  const mcp = fact("mcp", {
    icon: "mcp",
    value: () => {
      const m = status.mcp()
      return m && m.total > 0 ? t("server.mcp.short", { connected: m.connected, total: m.total }) : undefined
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

  /** A provider's mark: the choice the user made, else the provider's own monochrome logo, else its initial. */
  const Glyph = (g: { providerID: string; name: string }) => {
    const mark = createMemo<{ kind: "logo"; id: string } | { kind: "icon"; name: string } | { kind: "initial" }>(() => {
      const choice = prefs().providerIcons[g.providerID]
      if (choice === "initial") return { kind: "initial" }
      const logo = choice === undefined ? logoFor(g.providerID, hasLogo) : choiceLogo(choice)
      if (logo && hasLogo(logo)) return { kind: "logo", id: logo }
      if (choice !== undefined && !choiceLogo(choice)) return { kind: "icon", name: choice }
      return { kind: "initial" }
    })
    return (
      <Switch>
        <Match when={mark().kind === "logo"}>
          <Logo id={(mark() as { id: string }).id} />
        </Match>
        <Match when={mark().kind === "icon"}>
          <span class="osb-icon osb-mark">
            <ctx.ui.Icon name={(mark() as { name: string }).name as IconName} size="small" />
          </span>
        </Match>
        <Match when={true}>
          <span class="osb-initial osb-mark">{initialOf(g.name)}</span>
        </Match>
      </Switch>
    )
  }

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
    const provider = (): ProviderView | undefined => providerList().find(p => p.providerID === providerID)
    const head = () => headline(provider()?.windows ?? [], env.opts())
    /** Shown only when the provider reports money left and no limit window. */
    const balance = () => (head() ? undefined : provider()?.balances[0])
    const state = () => (balance() ? classifyBalance(balance(), env.opts()) : env.stateOf(head()))
    const reset = () => {
      const r = head()?.resetsAt
      return r !== undefined && r > status.now() ? countdown(r - status.now()) : undefined
    }
    const name = () => provider()?.name ?? providerID
    const value = () => {
      const h = head()
      const b = balance()
      if (!h) return b ? `${b.basis === "estimated" ? "≈" : ""}${money(b.amount, b.currency, locale())}` : t("na")
      // An estimate (only ever a contributor's) is marked, so it is never read as a reported figure.
      if (h.usedPercent !== undefined) return `${env.basisOf(h) === "estimated" ? "≈" : ""}${pct(env.shown(h.usedPercent), locale())}`
      if (h.limited) return t("allowance.state.exhausted")
      return t("na")
    }
    const tip = () => {
      const h = head()
      const b = balance()
      if (!h && b) return [name(), t("allowance.balance"), money(b.amount, b.currency, locale()), t(`allowance.basis.${state() === "stale" ? "stale" : b.basis}`)].join(" · ")
      if (!h) return `${name()}: ${t("allowance.unknown")}`
      const parts = [`${name()} · ${env.windowName(h)}`]
      if (h.usedPercent !== undefined) parts.push(env.shownText(h.usedPercent))
      if (reset()) parts.push(t("allowance.resets", { time: reset()! }))
      parts.push(t(`allowance.basis.${state() === "stale" ? "stale" : env.basisOf(h)}`))
      return parts.join(" · ")
    }
    const meters = () => {
      const withShare = ordered(provider()?.windows ?? []).filter(w => w.usedPercent !== undefined)
      if (env.squeeze() >= 2) {
        const h = head()
        return h && h.usedPercent !== undefined ? [h] : withShare.slice(0, 1)
      }
      return withShare.length <= 2 ? withShare : [withShare[0]!, withShare[withShare.length - 1]!]
    }
    /** How the provider is named in the cell: the user's own name as typed, else OpenCode's, shortened. */
    const label = () => prefs().providerNames[providerID] ?? shortName(name())
    const style = () => (env.squeeze() >= 3 ? "icon" : prefs().providerStyle)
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
      tone: () => toneOf(state()),
      cell: () => (
        <Show when={provider()}>
          <Cell id={`allowance:${providerID}`} priority={ALLOWANCE_PRIORITY} tone={toneOf(state())} tip={tip()}>
            <Show when={style() !== "name"}>
              <Glyph providerID={providerID} name={name()} />
            </Show>
            <Show when={style() !== "icon"}>
              <span class="osb-label osb-provider">{label()}</span>
            </Show>
            <For each={meters()}>{w => <Gauge kind={prefs().gauge} value={env.shown(w.usedPercent!)} tone={toneOf(env.stateOf(w)) ?? "success"} center={style() !== "name" && prefs().ringCenter === "icon" ? "none" : prefs().ringCenter} icon={<Glyph providerID={providerID} name={name()} />} />}</For>
            <Show
              when={env.detailed() && env.squeeze() < 2 && meters().length > 1}
              fallback={<Tick value={value()} stale={state() === "stale"} />}
            >
              <Tick
                value={meters()
                  .map(w => `${short(w)} ${pct(env.shown(w.usedPercent!), locale())}`)
                  .join(" · ")}
                stale={state() === "stale"}
              />
            </Show>
            <Show when={reset() && state() !== "stale" && env.squeeze() < 1}>
              <span class="osb-sub">{reset()}</span>
            </Show>
          </Cell>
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
