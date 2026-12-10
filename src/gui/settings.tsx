/**
 * The bar's settings, on its own Settings page built from the host's settings components, so it looks and searches
 * like the app's own pages, in three tabs (Widgets, Providers, Advanced). Every change applies at once; nothing needs
 * a restart.
 *
 * - Widgets: the arrangement (layout-editor.tsx), the left, centre and right containers with their widgets, dividers
 *   and spacers, each with its options in its box; then Overrides (widget-settings.tsx), the defaults every widget
 *   takes, each of which can be locked.
 * - Providers: which providers the bar lists, each provider in a box (whether it is shown, its state and last update,
 *   its name and icon), and how usage is read.
 * - Advanced: whether the bar is shown, refresh intervals and Developer mode.
 *
 * Developer mode shows technical detail (every telemetry source, its schedule and retries, contributors, the server
 * part's link and the resources held). It only shows things: it changes no collection, refresh or widget behaviour.
 */
import { For, Show, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import type { Context } from "@opencode/plugin/gui"
import type { Diagnostics } from "../core/ledger"
import { age } from "../core/format"
import { explainProvider, type ProviderState } from "../core/explain"
import { LOGO_NAMES, logoChoice } from "../core/provider-logo"
import { hasLogo } from "./provider-logos"
import {
  ACP_REFRESH,
  DEFAULT_PREFS,
  MAX_PROVIDER_NAME,
  PROVIDER_ICONS,
  GIT_REFRESH,
  STALE_CHOICES,
  USAGE_REFRESH,
  WIDGETS,
  normalise,
  scopeOf,
  type AcpRefresh,
  type GitRefresh,
  type Prefs,
  type UsageRefresh,
} from "../core/prefs"
import type { Status } from "./status"
import type { SourceHealth } from "../core/telemetry"
import { LayoutEditor } from "./layout-editor"
import { NoReset, Overrides } from "./widget-settings"
import { DetailSettings } from "./detail-settings"
import type { Contributions } from "./contrib"

export const PAGE = "status-bar"

export const TABS = ["widgets", "detail", "providers", "advanced"] as const
export type Tab = (typeof TABS)[number]

import type { PrefsStore } from "./prefs-store"
export type { PrefsStore }

/** What the page needs to know about widgets other plugins contribute. */
export interface ExtraWidgets {
  label(id: string): string | undefined
  description(id: string): string | undefined
  /** Set when the widget was switched off after repeated errors, or its plugin is not loaded. */
  note(id: string): string | undefined
  registered(id: string): boolean
  faulted(id: string): boolean
  retry(id: string): void
  /** Removes a widget's saved place; only offered for a contributed widget whose plugin is not loaded. */
  forget(id: string): void
}


/** The settings window's shell, when the page is open in its own window: it has no bottom strip and so no bar. */
export const SETTINGS_WINDOW_SHELL = "[data-slot=settings-window-shell]"

export function SettingsView(props: {
  ctx: Context
  prefs: PrefsStore
  status: Status
  diag: Diagnostics
  extra?: ExtraWidgets
  /** Contributed widgets, so the Detail View tab can preview their views. */
  contrib?: Contributions
  onPreview?: (on: boolean) => void
  /** The bar itself, for a settings window, which has no bar of its own to preview the page's changes in. */
  preview?: () => JSX.Element
}) {
  const { ctx } = props
  // The bar is this page's preview: while the page is open it shows sample figures where it has no live ones.
  onMount(() => props.onPreview?.(true))
  onCleanup(() => props.onPreview?.(false))
  // A change still settling is written as the page closes, not left to the timer.
  onCleanup(() => props.prefs.flush?.())
  // In a settings window the bar is drawn where the main window draws it: the last thing in the window's shell, below
  // the page and outside it, full width, so what the preview shows is what the bar will look like.
  const [shell, setShell] = createSignal<HTMLElement>()
  onMount(() => setShell(document.querySelector<HTMLElement>(SETTINGS_WINDOW_SHELL) ?? undefined))
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  const tn = (key: string, count: number) => t(`${key}.${count === 1 ? "one" : "other"}`, { count })
  const p = () => normalise(props.prefs.value)
  const save = (patch: Partial<Prefs>) => props.prefs.set(normalise({ ...p(), ...patch }))

  const builtIn = (id: string) => (WIDGETS as readonly string[]).includes(id)
  const nameOf = (id: string) => (builtIn(id) ? t(`widget.${id}`) : (props.extra?.label(id) ?? id))
  const describe = (id: string) => (builtIn(id) ? t(`widget.${id}.description`) : (props.extra?.description(id) ?? ""))


  // Said only when something is wrong that the user can act on: the server part not answering, or capture switched off.
  const captureNote = () => (props.status.link() === "unavailable" ? t("settings.capture.unavailable") : !props.status.capture() ? t("settings.capture.off") : undefined)

  // Providers the user can switch: every one seen, plus any already switched off whose telemetry has not returned.
  const providerRows = createMemo(() => {
    const seen = props.status.providers()
    const rows = seen.map(v => ({ id: v.providerID, name: v.defaultName, windows: v.windows.length }))
    for (const id of p().providerHidden) if (!rows.some(r => r.id === id)) rows.push({ id, name: id, windows: 0 })
    return rows
  })
  // Icon choices: automatic (the provider's own logo, else its initial), any bundled logo, the initial, a host icon.
  const iconOptions = [
    { value: "auto", label: t("settings.provider.icon.auto") },
    ...Object.entries(LOGO_NAMES)
      .filter(([id]) => hasLogo(id))
      .sort(([, a], [, b]) => a.localeCompare(b))
      .map(([id, label]) => ({ value: logoChoice(id), label })),
    { value: "initial", label: t("settings.provider.icon.initial") },
    ...PROVIDER_ICONS.map(icon => ({ value: icon as string, label: t(`icon.${icon}`) })),
  ]
  // Rows are keyed by provider id, so saving a name does not rebuild the row (and the field) being typed in.
  const providerIds = createMemo(() => providerRows().map(r => r.id), [], { equals: (a, b) => a.length === b.length && a.every((v, i) => v === b[i]) })
  const rowOf = (id: string) => providerRows().find(r => r.id === id) ?? { id, name: id, windows: 0 }
  const bridgeTimes = (source: SourceHealth) => {
    const now = props.status.now()
    const parts = []
    const receipt = source.bridge
    if (receipt?.invokedAt !== undefined) {
      const together = receipt.deliveredAt !== undefined && Math.abs(receipt.deliveredAt - receipt.invokedAt) < 1_000
      parts.push(t(together ? "settings.bridge.invokedDelivered" : "settings.bridge.invoked", { age: age(now - receipt.invokedAt) }))
      if (!together && receipt.deliveredAt !== undefined) parts.push(t("settings.bridge.delivered", { age: age(now - receipt.deliveredAt) }))
    }
    if (source.bridge?.observedAt !== undefined) parts.push(t("settings.bridge.observed", { age: age(now - source.bridge.observedAt) }))
    return parts
  }
  /** Why a source is in its state, what it last said (already scrubbed by the server part) and when it was read. */
  const sourceLine = (source: SourceHealth) => {
    const parts = [t(`source.reason.${source.reason}`)]
    if (source.detail) parts.push(source.tier === "contributed" ? t(`source.reject.${source.detail}`) : source.detail)
    const now = props.status.now()
    if (source.id === "cli:claude-code") parts.push(...bridgeTimes(source))
    else if (source.okAt !== undefined) parts.push(t("settings.sources.read", { age: age(now - source.okAt) }))
    if (source.nextAt !== undefined && source.nextAt > now && source.state !== "off") parts.push(t("settings.sources.next", { age: age(source.nextAt - now) }))
    return parts.join(" · ")
  }
  // What the user is typing in a name field, kept as typed (a trailing space is lost once the name is cleaned).
  const [draft, setDraft] = createSignal<Record<string, string>>({})
  const setName = (id: string, value: string) => {
    setDraft(d => ({ ...d, [id]: value }))
    save({ providerNames: { ...p().providerNames, [id]: value } })
  }
  const setIcon = (id: string, value: string) => {
    const icons = { ...p().providerIcons } as Record<string, string>
    if (value === "auto") delete icons[id]
    else icons[id] = value
    save({ providerIcons: icons as Prefs["providerIcons"] })
  }
  const setProvider = (id: string, shown: boolean) => save({ providerHidden: shown ? p().providerHidden.filter(h => h !== id) : [...p().providerHidden, id] })

  // Diagnostics: what the plugin holds right now.
  const [tick, setTick] = createSignal(0)
  onCleanup(props.diag.subscribe(() => setTick(n => n + 1)))
  const held = createMemo(() => {
    tick()
    return props.diag.snapshot()
  })
  const heldText = (name: string) => {
    const c = held()[name]
    return c ? t("diag.counts", { timers: c.timers, listeners: c.listeners, observers: c.observers, channels: c.channels, subscriptions: c.subscriptions }) : t("diag.released")
  }

  const choice = <T extends string>(values: readonly T[], key: (v: T) => string) => values.map(value => ({ value, label: t(key(value)) }))

  // ---- Tabs. Every panel stays laid out (inactive ones clipped and inert), so the host's settings search can still
  // find a row on another tab; when it marks one, the page switches to that tab and brings the row into view.
  const [tab, setTab] = createSignal<Tab>("widgets")
  const tabButtons: Partial<Record<Tab, HTMLButtonElement>> = {}
  const select = (next: Tab, focus = false) => {
    setTab(next)
    if (focus) tabButtons[next]?.focus()
  }
  const onTabKey = (event: KeyboardEvent) => {
    const index = TABS.indexOf(tab())
    const rtl = ctx.locale.direction() === "rtl"
    let next: number | undefined
    if (event.key === "ArrowRight") next = index + (rtl ? -1 : 1)
    else if (event.key === "ArrowLeft") next = index + (rtl ? 1 : -1)
    else if (event.key === "Home") next = 0
    else if (event.key === "End") next = TABS.length - 1
    if (next === undefined) return
    event.preventDefault()
    select(TABS[(next + TABS.length) % TABS.length]!, true)
  }
  let panels: HTMLDivElement | undefined
  onMount(() => {
    if (!panels) return
    const host = panels.parentElement ? getComputedStyle(panels.parentElement).rowGap : ""
    if (/^\d+(\.\d+)?px$/.test(host) && host !== "0px") panels.style.setProperty("--osb-host-gap", host)
    const observer = new MutationObserver(records => {
      for (const record of records) {
        const row = record.target as HTMLElement
        if (!row.hasAttribute?.("data-search-target")) continue
        const owner = row.closest<HTMLElement>("[data-osb-tab]")?.dataset.osbTab as Tab | undefined
        if (!owner || owner === tab()) continue
        setTab(owner)
        requestAnimationFrame(() => row.scrollIntoView({ block: "center", inline: "nearest" }))
      }
    })
    observer.observe(panels, { subtree: true, attributes: true, attributeFilter: ["data-search-target"] })
    onCleanup(() => observer.disconnect())
  })
  const Panel = (props2: { id: Tab; children: JSX.Element }) => (
    <div
      role="tabpanel"
      id={`osb-panel-${props2.id}`}
      aria-labelledby={`osb-tab-${props2.id}`}
      class="osb-panel"
      data-osb-tab={props2.id}
      data-active={tab() === props2.id ? "" : undefined}
      inert={tab() === props2.id ? undefined : true}
    >
      {props2.children}
    </div>
  )

  // ---- Providers: what each one reports, or why it does not.
  const explain = (id: string) => {
    const view = props.status.providers().find(v => v.providerID === id)
    return explainProvider(view ?? { providerID: id, windows: [], balances: [] }, props.status.sources())
  }
  const providerLine = (id: string) => {
    const view = props.status.providers().find(v => v.providerID === id)
    const e = explain(id)
    const parts: string[] = []
    if (e.state === "reporting") {
      const windows = view?.windows.length ?? 0
      const balances = view?.balances.length ?? 0
      if (windows > 0) parts.push(tn("settings.provider.reported", windows))
      if (balances > 0) parts.push(tn("settings.provider.balances", balances))
      if (view?.contributor) parts.push(t("allowance.contributor", { name: view.contributor }))
      else if (e.source) parts.push(t("settings.provider.via", { source: e.source.label ?? t(`source.name.${e.source.id}`) }))
      if (view?.observedAt !== undefined) parts.push(t("settings.sources.read", { age: age(props.status.now() - view.observedAt) }))
      return parts.join(" · ")
    }
    if (!e.source) return t("settings.provider.uncovered")
    parts.push(`${e.source.label ?? t(`source.name.${e.source.id}`)}: ${t(`source.reason.${e.reason}`)}`)
    if (e.detail) parts.push(e.source.tier === "contributed" ? t(`source.reject.${e.detail}`) : e.detail)
    return parts.join(" · ")
  }
  const tagOf: Record<ProviderState, string> = { reporting: "ok", waiting: "idle", unavailable: "none", error: "error", off: "off" }

  /** A source in plain words: what it last did and when, without the schedule (Developer mode has that). */
  const plainSource = (source: SourceHealth) => {
    const parts = [t(`source.reason.${source.reason}`)]
    if (source.id === "cli:claude-code") parts.push(...bridgeTimes(source))
    else if (source.okAt !== undefined) parts.push(t("settings.provider.updated", { age: age(props.status.now() - source.okAt) }))
    return parts.join(" · ")
  }
  /**
   * The coding-agent CLIs found here, each with its own switch. A CLI that is not installed is not listed (Developer
   * mode lists it); one switched off stays listed so it can be switched on again.
   */
  const cliSources = () => props.status.sources().filter(s => s.id.startsWith("cli:") && !(s.state === "none" && s.reason === "not-installed"))
  const cliID = (source: SourceHealth) => source.id.slice("cli:".length)
  const claudeSource = () => cliSources().find(s => s.id === "cli:claude-code")
  const bridgeAction = () => {
    switch (claudeSource()?.reason) {
      case "bridge-legacy": return "settings.bridge.update"
      case "bridge-writer-missing": return "settings.bridge.restore"
      case "bridge-lock-recoverable": return "settings.bridge.recover"
    }
  }
  const [bridgeCommand, setBridgeCommand] = createSignal<string | undefined>()
  const [bridgeNote, setBridgeNote] = createSignal<string | undefined>()
  const [bridgeBusy, setBridgeBusy] = createSignal(false)
  const showBridge = async () => {
    if (bridgeBusy()) return
    const saved = props.status.sourceSettings()?.bridge
    if (saved) {
      setBridgeCommand(saved)
      setBridgeNote(undefined)
      return
    }
    await prepareBridgeWriter(false)
  }
  const prepareBridgeWriter = async (showReceipt = true) => {
    if (bridgeBusy()) return
    setBridgeBusy(true)
    try {
      const command = await props.status.prepareBridge()
      if (command) setBridgeCommand(command)
      setBridgeNote(command ? (showReceipt ? t("settings.bridge.prepared") : undefined) : t("settings.bridge.failed"))
    } catch {
      setBridgeNote(t("settings.bridge.failed"))
    } finally {
      setBridgeBusy(false)
    }
  }
  const copyBridge = async () => {
    const command = bridgeCommand()
    if (!command) return
    try {
      await navigator.clipboard.writeText(command)
      setBridgeNote(t("settings.bridge.copied"))
    } catch {
      setBridgeNote(undefined)
    }
  }
  // The local integrations shown to everyone, once they apply.
  const localSources = () => props.status.sources().filter(s => s.id === "acp-cooldown" && s.state !== "none" && (s.state !== "idle" || providerRows().some(r => r.id === s.providerID)))

  /** What a provider's box says under its name: when it last reported, or why it does not. */
  const providerNote = (id: string) => {
    const view = props.status.providers().find(v => v.providerID === id)
    const e = explain(id)
    if (p().providerHidden.includes(id)) return t("settings.provider.hidden")
    if (e.state === "reporting") return view?.observedAt !== undefined ? t("settings.provider.updated", { age: age(props.status.now() - view.observedAt) }) : t("settings.provider.state.reporting")
    if (e.state === "waiting") return t("settings.provider.waiting")
    if (!e.source) return t("settings.provider.uncovered")
    return t(`source.reason.${e.reason}`)
  }

  const [openProviders, setOpenProviders] = createSignal<ReadonlySet<string>>(new Set())
  const toggleProvider = (id: string) =>
    setOpenProviders(was => {
      const next = new Set(was)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  /**
   * One provider: its name, its state and when it last reported (or why not), and whether the bar shows it; opened,
   * its display name and icon, and (Developer mode) where its figures come from.
   */
  const ProviderBox = (b: { id: string }) => {
    const name = () => rowOf(b.id).name
    const shownName = () => p().providerNames[b.id] ?? name()
    const state = () => explain(b.id).state
    const open = () => openProviders().has(b.id)
    const own = () => p().providerNames[b.id] !== undefined || p().providerIcons[b.id] !== undefined
    const body = `osb-provider-${b.id.replace(/[^a-z0-9-]/gi, "_")}`
    return (
      <div class="osb-li osb-pbox" data-open={open() ? "" : undefined} data-hidden-provider={p().providerHidden.includes(b.id) ? "" : undefined}>
        <div class="osb-li-head">
          <button type="button" class="osb-li-label osb-li-toggle" aria-expanded={open()} aria-controls={body} onClick={() => toggleProvider(b.id)}>
            <span class="osb-li-text">
              <span class="osb-li-name">{shownName()}</span>
              <span class="osb-li-note" title={providerNote(b.id)}>
                {providerNote(b.id)}
              </span>
            </span>
            <span class="osb-li-chevron" aria-hidden="true">
              <ctx.ui.Icon name="chevron-down" size="small" />
            </span>
          </button>
          <span class="osb-li-actions osb-provider-actions">
            <span class={`osb-source-state osb-source-${tagOf[state()]}`}>{t(`settings.provider.state.${state()}`)}</span>
            <ctx.ui.Switch checked={!p().providerHidden.includes(b.id)} label={t("settings.provider.shown", { provider: shownName() })} hideLabel onChange={shown => setProvider(b.id, shown)} />
          </span>
        </div>
        <div class="osb-li-body" id={body} role="group" aria-label={shownName()}>
          <div class="osb-li-body-inner">
            <div class="osb-opts" data-inline="">
              <div class="osb-opts-list">
                <div class="osb-opt" data-kind="text" data-own={p().providerNames[b.id] !== undefined ? "" : undefined}>
                  <span class="osb-opt-name" title={t("settings.provider.nameTitle.description")}>
                    {t("settings.provider.nameTitle")}
                  </span>
                  <span class="osb-opt-control">
                    <ctx.ui.TextInput
                      class="osb-name-input"
                      label={t("settings.provider.name", { provider: name() })}
                      placeholder={name()}
                      value={draft()[b.id] ?? p().providerNames[b.id] ?? ""}
                      onInput={value => setName(b.id, value.slice(0, MAX_PROVIDER_NAME))}
                    />
                    <NoReset ctx={ctx} />
                  </span>
                </div>
                <div class="osb-opt" data-kind="choice" data-own={p().providerIcons[b.id] !== undefined ? "" : undefined}>
                  <span class="osb-opt-name" title={t("settings.provider.iconTitle.description")}>
                    {t("settings.provider.iconTitle")}
                  </span>
                  <span class="osb-opt-control">
                    <ctx.ui.Select<string> label={t("settings.provider.icon", { provider: name() })} value={p().providerIcons[b.id] ?? "auto"} options={iconOptions} onChange={value => setIcon(b.id, value)} />
                    <span class="osb-opt-reset">
                      <ctx.ui.IconButton
                        icon="reset"
                        size="small"
                        variant="ghost"
                        label={t("settings.provider.reset", { provider: name() })}
                        disabled={!own()}
                        onClick={() => {
                          setDraft(d => ({ ...d, [b.id]: "" }))
                          const names = { ...p().providerNames }
                          delete names[b.id]
                          const icons = { ...p().providerIcons } as Record<string, string>
                          delete icons[b.id]
                          save({ providerNames: names, providerIcons: icons as Prefs["providerIcons"] })
                        }}
                      />
                    </span>
                  </span>
                </div>
                <Show when={p().developer}>
                  <div class="osb-opt" data-kind="text" data-starts="">
                    <span class="osb-opt-name">{t("settings.provider.source")}</span>
                    <span class="osb-opt-control osb-diag osb-provider-source">{providerLine(b.id)}</span>
                  </div>
                </Show>
              </div>
            </div>
          </div>
        </div>
      </div>
    )
  }

  return (
    <ctx.ui.SettingsLayout
      title={t("title")}
      description={t("settings.description")}
      actions={
        <ctx.ui.Button size="small" variant="ghost" icon="reset" onClick={() => props.prefs.set(DEFAULT_PREFS)}>
          {t("settings.reset")}
        </ctx.ui.Button>
      }
    >
      <div class="osb-tabs" role="tablist" aria-label={t("settings.tabs")} onKeyDown={onTabKey}>
        <For each={TABS}>
          {id => (
            <button
              ref={el => (tabButtons[id] = el)}
              type="button"
              role="tab"
              id={`osb-tab-${id}`}
              class="osb-tab"
              aria-selected={tab() === id}
              aria-controls={`osb-panel-${id}`}
              tabIndex={tab() === id ? 0 : -1}
              onClick={() => select(id)}
            >
              {t(`settings.tab.${id}`)}
            </button>
          )}
        </For>
      </div>

      {/* Wide Mode's layout contract: this page copes with a column wider than the app's own, so Wide Mode (when
          installed, and on for plugin pages) may widen it. Without Wide Mode the attribute does nothing. */}
      <div class="osb-panels" ref={panels} data-wide-mode="">
        <Panel id="widgets">
          <ctx.ui.SettingsSection footer={<span>{t("settings.widgets.footer")}</span>}>
            <LayoutEditor
              ctx={ctx}
              t={t}
              prefs={p}
              save={save}
              nameOf={nameOf}
              describe={describe}
              builtIn={builtIn}
              extra={props.extra}
              providers={() => providerIds().map(pid => ({ id: pid, name: rowOf(pid).name }))}
            />
          </ctx.ui.SettingsSection>
          <Overrides ctx={ctx} t={t} prefs={p} save={save} />
        </Panel>
        <Panel id="detail">
          <DetailSettings ctx={ctx} t={t} prefs={p} save={save} status={props.status} contrib={props.contrib} nameOf={nameOf} active={() => tab() === "detail"} />
        </Panel>
        <Panel id="providers">
          <ctx.ui.SettingsSection>
            <ctx.ui.SettingsRow id="scope" title={t("settings.scope")} description={t("settings.scope.description")}>
              <ctx.ui.Select<Prefs["allowanceScope"]>
                label={t("settings.scope")}
                value={scopeOf(p())}
                options={[
                  { value: "active", label: t("settings.scope.active") },
                  { value: "all", label: t("settings.scope.all") },
                ]}
                onChange={allowanceScope => save({ allowanceScope })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="hide-unavailable" title={t("settings.hideUnavailable")} description={t("settings.hideUnavailable.description")}>
              <ctx.ui.Switch checked={p().hideUnavailable} label={t("settings.hideUnavailable")} hideLabel onChange={hideUnavailable => save({ hideUnavailable })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="stale" title={t("settings.stale")} description={t("settings.stale.description")}>
              <ctx.ui.Select
                label={t("settings.stale")}
                value={String(p().staleMinutes)}
                options={STALE_CHOICES.map(v => ({ value: String(v), label: v < 60 ? t("settings.minutes", { count: v }) : t("settings.hours", { count: v / 60 }) }))}
                onChange={value => save({ staleMinutes: Number(value) })}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={t("settings.section.providers")} footer={<span>{t("settings.providers.footer")}</span>}>
            <Show
              when={providerRows().length > 0}
              fallback={
                <ctx.ui.SettingsRow id="providers-none" title={t("settings.provider.empty")} description={t("settings.provider.empty.description")}>
                  <span />
                </ctx.ui.SettingsRow>
              }
            >
              <div class="osb-providers">
                <For each={providerIds()}>{id => <ProviderBox id={id} />}</For>
              </div>
            </Show>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={t("settings.section.sources")} footer={<span>{t("settings.sources.footer")}</span>}>
            <Show
              when={props.status.sourceSettings()}
              fallback={
                <ctx.ui.SettingsRow id="sources" title={t("settings.sources")} description={t("settings.sources.restart")}>
                  <span />
                </ctx.ui.SettingsRow>
              }
            >
              {settings => (
                <>
                  <ctx.ui.SettingsRow id="sources" title={t("settings.sources")} description={t("settings.sources.description")}>
                    <ctx.ui.Switch checked={settings().endpoints} label={t("settings.sources")} hideLabel onChange={endpoints => void props.status.setSources({ endpoints })} />
                  </ctx.ui.SettingsRow>
                  <ctx.ui.SettingsRow id="sources-now" title={t("settings.sources.now")} description={t("settings.sources.now.description")}>
                    <ctx.ui.Button size="small" variant="neutral" icon="refresh" onClick={() => void props.status.refresh()}>
                      {t("settings.sources.nowAction")}
                    </ctx.ui.Button>
                  </ctx.ui.SettingsRow>
                  <ctx.ui.SettingsRow id="cli" title={t("settings.cli")} description={t("settings.cli.description")}>
                    <ctx.ui.Switch checked={settings().cli} label={t("settings.cli")} hideLabel onChange={cli => void props.status.setSources({ cli })} />
                  </ctx.ui.SettingsRow>
                  <Show when={settings().cli}>
                    <For each={cliSources()}>
                      {source => (
                        <ctx.ui.SettingsRow id={`source-${source.id}`} title={t(`source.name.${source.id}`)} description={plainSource(source)}>
                          <ctx.ui.Switch
                            checked={!settings().cliOff.includes(cliID(source))}
                            label={t(`source.name.${source.id}`)}
                            hideLabel
                            onChange={on => void props.status.setSources({ cliOff: on ? settings().cliOff.filter(id => id !== cliID(source)) : [...settings().cliOff, cliID(source)] })}
                          />
                        </ctx.ui.SettingsRow>
                      )}
                    </For>
                    {/* Claude Code reports usage only to its status line: the bridge is the user's to add, never written into Claude Code's settings. */}
                    <Show when={claudeSource()?.reason === "bridge-off" || bridgeAction() || settings().bridge}>
                      <ctx.ui.SettingsRow id="bridge" title={t("settings.bridge")} description={t(settings().bridge ? "settings.bridge.configured" : claudeSource()?.reason === "bridge-off" ? "settings.bridge.description" : "settings.bridge.writerOnly")}>
                        <Show
                          when={bridgeCommand()}
                          fallback={
                            <ctx.ui.Button size="small" variant="neutral" disabled={bridgeBusy()} onClick={() => void showBridge()}>
                              {t("settings.bridge.show")}
                            </ctx.ui.Button>
                          }
                        >
                          {command => (
                            <span class="osb-bridge">
                              <code class="osb-diag osb-bridge-command">{command()}</code>
                              <ctx.ui.Button size="small" variant="neutral" onClick={() => void copyBridge()}>
                                {t("settings.bridge.copy")}
                              </ctx.ui.Button>
                            </span>
                          )}
                        </Show>
                      </ctx.ui.SettingsRow>
                      <Show when={bridgeAction()}>
                        {action => (
                          <ctx.ui.SettingsRow id="bridge-writer" title={t("settings.bridge.writer")}>
                            <ctx.ui.Button size="small" variant="neutral" disabled={bridgeBusy()} onClick={() => void prepareBridgeWriter()}>
                              {t(bridgeBusy() ? "settings.bridge.updating" : action())}
                            </ctx.ui.Button>
                          </ctx.ui.SettingsRow>
                        )}
                      </Show>
                      <Show when={bridgeNote()}>{note => <p class="osb-meta">{note()}</p>}</Show>
                    </Show>
                  </Show>
                  {/* A local integration, only once it applies: the Antigravity plugin's cooldown. */}
                  <For each={localSources()}>
                    {source => (
                      <ctx.ui.SettingsRow id={`source-${source.id}`} title={t(`source.name.${source.id}`)} description={plainSource(source)}>
                        <span class={`osb-source-state osb-source-${source.state}`}>{t(`source.state.${source.state}`)}</span>
                      </ctx.ui.SettingsRow>
                    )}
                  </For>
                </>
              )}
            </Show>
            {/* Something the user can act on stays visible: capture switched off, or the server part not answering. */}
            <Show when={captureNote()}>
              {note => (
                <ctx.ui.SettingsRow id="capture" title={t("settings.capture")} description={note()}>
                  <span class="osb-source-state osb-source-off">{t(props.status.link() === "unavailable" ? "settings.capture.state.unavailable" : "settings.capture.state.off")}</span>
                </ctx.ui.SettingsRow>
              )}
            </Show>
          </ctx.ui.SettingsSection>

          <Show when={p().developer}>
            <ctx.ui.SettingsSection title={t("settings.section.telemetry")} footer={<span>{t("settings.telemetry.footer")}</span>}>
              <For each={props.status.sources()}>
                {source => (
                  <ctx.ui.SettingsRow id={`source-dev-${source.id}`} title={source.label ?? t(`source.name.${source.id}`)} description={sourceLine(source)}>
                    <span class={`osb-source-state osb-source-${source.state}`}>{t(`source.state.${source.state}`)}</span>
                  </ctx.ui.SettingsRow>
                )}
              </For>
            </ctx.ui.SettingsSection>
          </Show>
        </Panel>

        <Panel id="advanced">
          <ctx.ui.SettingsSection>
            <ctx.ui.SettingsRow id="visible" title={t("settings.visible")} description={t("settings.visible.description")}>
              <ctx.ui.Switch checked={p().visible} label={t("settings.visible")} hideLabel onChange={visible => save({ visible })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="git-refresh" title={t("settings.gitRefresh")} description={t("settings.gitRefresh.description")}>
              <ctx.ui.Select<GitRefresh> label={t("settings.gitRefresh")} value={p().gitRefresh} options={choice(GIT_REFRESH, v => `settings.gitRefresh.${v}`)} onChange={gitRefresh => save({ gitRefresh })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="usage-refresh" title={t("settings.usageRefresh")} description={t("settings.usageRefresh.description")}>
              <ctx.ui.Select<UsageRefresh> label={t("settings.usageRefresh")} value={p().usageRefresh} options={choice(USAGE_REFRESH, v => `settings.usageRefresh.${v}`)} onChange={usageRefresh => save({ usageRefresh })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="acp-refresh" title={t("settings.acpRefresh")} description={t("settings.acpRefresh.description")}>
              <ctx.ui.Select<AcpRefresh> label={t("settings.acpRefresh")} value={p().acpRefresh} options={choice(ACP_REFRESH, v => `settings.acpRefresh.${v}`)} onChange={acpRefresh => save({ acpRefresh })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="developer" title={t("settings.developer")} description={t("settings.developer.description")}>
              <ctx.ui.Switch checked={p().developer} label={t("settings.developer")} hideLabel onChange={developer => save({ developer })} />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <Show when={p().developer}>
            <ctx.ui.SettingsSection title={t("settings.section.diagnostics")} footer={<span>{t("settings.diagnostics.footer")}</span>}>
              <Show when={props.status.legacyHistory()}>
                {archive => <ctx.ui.SettingsRow id="diag-history" title={t("diag.archive")} description={t("diag.archive.description", { entries: archive().entries, series: archive().series })}><span /></ctx.ui.SettingsRow>}
              </Show>
              <ctx.ui.SettingsRow id="diag-link" title={t("diag.server")} description={t(`diag.link.${props.status.link()}`)}>
                <span class="osb-diag">{props.status.snapshotAt() !== undefined ? t("diag.read", { age: age(props.status.now() - props.status.snapshotAt()!) }) : t("na")}</span>
              </ctx.ui.SettingsRow>
              <ctx.ui.SettingsRow id="diag-capture" title={t("diag.capture")} description={t(props.status.capture() ? "diag.capture.on" : "diag.capture.off")}>
                <span />
              </ctx.ui.SettingsRow>
              <ctx.ui.SettingsRow id="diag-status" title={t("diag.status")} description={t("diag.status.description")}>
                <span class="osb-diag">{heldText("status")}</span>
              </ctx.ui.SettingsRow>
              <ctx.ui.SettingsRow id="diag-bar" title={t("diag.bar")} description={t("diag.bar.description")}>
                <span class="osb-diag">{heldText("bar")}</span>
              </ctx.ui.SettingsRow>
            </ctx.ui.SettingsSection>
          </Show>
        </Panel>
      </div>
      <Show when={props.preview && shell()}>
        {mount => (
          <Portal mount={mount()} ref={el => (el.className = "osb-preview-strip")}>
            {props.preview!()}
          </Portal>
        )}
      </Show>
    </ctx.ui.SettingsLayout>
  )
}
