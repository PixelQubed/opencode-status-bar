/**
 * The bar's settings, on its own Settings page built from the host's settings components, so it looks and searches
 * like the app's own pages. A sample of the bar sits above four tabs (Appearance, Widgets, Providers, Advanced). Every
 * change applies at once; nothing needs a restart. Widgets reorder by dragging their grip, or by buttons and Alt+Arrow
 * keys, so reordering also works from the keyboard and with a screen reader.
 */
import { For, Show, createMemo, createSignal, onCleanup, onMount, type JSX } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { Diagnostics } from "../core/ledger"
import { age } from "../core/format"
import { explainProvider, type ProviderState } from "../core/explain"
import { LOGO_NAMES, logoChoice } from "../core/provider-logo"
import { hasLogo } from "./provider-logos"
import { MAX_CODEX_PATH, cleanCodexPath, isAbsolutePath } from "../core/codex-path"
import {
  ACP_REFRESH,
  CONTEXT_WARN_CHOICES,
  DEFAULT_PREFS,
  GAUGES,
  LABEL_CASES,
  MAX_PROVIDER_NAME,
  PROVIDER_ICONS,
  PROVIDER_STYLES,
  type ProviderStyle,
  RING_CENTERS,
  RING_WEIGHTS,
  SIZES,
  SPACINGS,
  TYPEFACES,
  type LabelCase,
  type RingCenter,
  type RingWeight,
  type Size,
  type Spacing,
  type Typeface,
  GIT_REFRESH,
  STALE_CHOICES,
  USAGE_REFRESH,
  WARN_CHOICES,
  WIDGETS,
  move,
  moveTo,
  normalise,
  resetWidget,
  addDivider,
  isDivider,
  removeWidget,
  MAX_DIVIDERS,
  scopeOf,
  type AcpRefresh,
  type Density,
  type Gauge,
  type GitRefresh,
  type Prefs,
  type Side,
  type UsageRefresh,
  type WidgetPref,
} from "../core/prefs"
import type { Status } from "./status"
import type { SourceHealth } from "../core/telemetry"
import { anyOverrides, hasOverrides, resetOptions } from "../core/widget-options"
import { Popover } from "./popover"
import { WidgetOptions } from "./widget-settings"

export const PAGE = "status-bar"

export const TABS = ["appearance", "widgets", "providers", "advanced"] as const
export type Tab = (typeof TABS)[number]

export interface PrefsStore {
  readonly value: Prefs
  set(next: Prefs): void
}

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

const same = (a: WidgetPref | undefined, b: WidgetPref | undefined) => a !== undefined && b !== undefined && a.on === b.on && a.side === b.side

export function SettingsView(props: { ctx: Context; prefs: PrefsStore; status: Status; diag: Diagnostics; extra?: ExtraWidgets; onPreview?: (on: boolean) => void }) {
  const { ctx } = props
  // The bar is this page's preview: while the page is open it shows sample figures where it has no live ones.
  onMount(() => props.onPreview?.(true))
  onCleanup(() => props.onPreview?.(false))
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  const tn = (key: string, count: number) => t(`${key}.${count === 1 ? "one" : "other"}`, { count })
  const p = () => normalise(props.prefs.value)
  const save = (patch: Partial<Prefs>) => props.prefs.set(normalise({ ...p(), ...patch }))
  const setWidget = (id: string, patch: Partial<WidgetPref>) => save({ widgets: p().widgets.map(w => (w.id === id ? { ...w, ...patch } : w)) })
  const builtIn = (id: string) => (WIDGETS as readonly string[]).includes(id)
  const nameOf = (id: string) => (isDivider(id) ? t("widget.divider") : builtIn(id) ? t(`widget.${id}`) : (props.extra?.label(id) ?? id))
  const describe = (id: string) => (isDivider(id) ? t("widget.divider.description") : builtIn(id) ? t(`widget.${id}.description`) : (props.extra?.description(id) ?? ""))

  // ---- One widget's options, in a popover beside its row (widget-settings.tsx). One at a time.
  const ledger = props.diag.ledger("settings")
  onCleanup(() => ledger.dispose())
  const [optionsFor, setOptionsFor] = createSignal<string | undefined>()
  let optionsAnchor: HTMLElement | undefined
  const openOptions = (id: string, anchor: HTMLElement) => {
    optionsAnchor = anchor
    setOptionsFor(id)
  }
  const closeOptions = (refocus = false) => {
    setOptionsFor(undefined)
    if (refocus) optionsAnchor?.querySelector<HTMLElement>("button")?.focus()
  }
  /** Whether a widget has options of its own; for allowances, any provider's set counts too. */
  const ownOptions = (id: string) => hasOverrides(p(), id) || (id === "allowance" && Object.keys(p().widgetOptions).some(k => k.startsWith("allowance:")))
  const isDefault = (id: string) => {
    const list = p().widgets
    const reset = resetWidget(list, id)
    return list.findIndex(w => w.id === id) === reset.findIndex(w => w.id === id) && same(list.find(w => w.id === id), reset.find(w => w.id === id))
  }

  const captureNote = () =>
    props.status.link() === "unavailable" ? t("settings.capture.unavailable") : props.status.capture() ? t("settings.capture.on") : t("settings.capture.off")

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
  // The Codex CLI location as typed; sent to the server part when applied (Enter or the button), not on every key.
  const [codexDraft, setCodexDraft] = createSignal<string | undefined>()
  const applyCodex = () => {
    const value = codexDraft()
    if (value === undefined) return
    setCodexDraft(undefined)
    void props.status.setSources({ codexPath: value })
  }
  /** Why a source is in its state, what it last said (already scrubbed by the server part) and when it was read. */
  const sourceLine = (source: SourceHealth) => {
    const parts = [t(`source.reason.${source.reason}`)]
    if (source.detail) parts.push(source.tier === "contributed" ? t(`source.reject.${source.detail}`) : source.detail)
    const now = props.status.now()
    if (source.okAt !== undefined) parts.push(t("settings.sources.read", { age: age(now - source.okAt) }))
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
  const [tab, setTab] = createSignal<Tab>("appearance")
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

  // ---- Drag to reorder: a grip on each widget row. Buttons and Alt+Arrow keep working for keyboard and screen readers.
  const [dragged, setDragged] = createSignal<string | undefined>()
  const rowOfEl = (el: Element | null) => el?.closest<HTMLElement>('[data-component="settings-row"]') ?? undefined
  const clearDrop = () => panels?.querySelectorAll("[data-osb-drop]").forEach(el => el.removeAttribute("data-osb-drop"))
  const dropSide = (row: HTMLElement, event: DragEvent) => {
    const box = row.getBoundingClientRect()
    return event.clientY > box.top + box.height / 2
  }
  const dragTarget = (event: DragEvent) => {
    const row = rowOfEl(event.target as Element)
    const id = row?.querySelector<HTMLElement>("[data-osb-widget]")?.dataset.osbWidget
    return row && id ? { row, id } : undefined
  }
  const onDragOver = (event: DragEvent) => {
    const from = dragged()
    const target = dragTarget(event)
    if (!from || !target || target.id === from) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
    clearDrop()
    target.row.setAttribute("data-osb-drop", dropSide(target.row, event) ? "after" : "before")
  }
  const onDrop = (event: DragEvent) => {
    const from = dragged()
    const target = dragTarget(event)
    clearDrop()
    setDragged(undefined)
    if (!from || !target || target.id === from) return
    event.preventDefault()
    save({ widgets: moveTo(p().widgets, from, target.id, dropSide(target.row, event)) })
  }
  const endDrag = () => {
    clearDrop()
    setDragged(undefined)
  }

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

      <div class="osb-panels" ref={panels}>
        <Panel id="appearance">
          <ctx.ui.SettingsSection title={t("settings.section.bar")}>
            <ctx.ui.SettingsRow id="visible" title={t("settings.visible")} description={t("settings.visible.description")}>
              <ctx.ui.Switch checked={p().visible} label={t("settings.visible")} hideLabel onChange={visible => save({ visible })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="compact" title={t("settings.compact")} description={t("settings.compact.description")}>
              <ctx.ui.Switch checked={p().compact} label={t("settings.compact")} hideLabel onChange={compact => save({ compact })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="provider-style" title={t("settings.providerStyle")} description={t("settings.providerStyle.description")}>
              <ctx.ui.Select<ProviderStyle> label={t("settings.providerStyle")} value={p().providerStyle} options={choice(PROVIDER_STYLES, v => `settings.providerStyle.${v}`)} onChange={providerStyle => save({ providerStyle })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="density" title={t("settings.density")} description={t("settings.density.description")}>
              <ctx.ui.Select<Density> label={t("settings.density")} value={p().density} options={choice(["compact", "detailed"] as const, v => `settings.density.${v}`)} onChange={density => save({ density })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="gauge" title={t("settings.gauge")} description={t("settings.gauge.description")}>
              <ctx.ui.Select<Gauge> label={t("settings.gauge")} value={p().gauge} options={choice(GAUGES, v => `settings.gauge.${v}`)} onChange={gauge => save({ gauge })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="ring-center" title={t("settings.ringCenter")} description={t("settings.ringCenter.description")}>
              <ctx.ui.Select<RingCenter>
                label={t("settings.ringCenter")}
                value={p().ringCenter}
                options={choice(RING_CENTERS, v => `settings.ringCenter.${v}`)}
                disabled={p().gauge !== "ring"}
                onChange={ringCenter => save({ ringCenter })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="ring-weight" title={t("settings.ringWeight")} description={t("settings.ringWeight.description")}>
              <ctx.ui.Select<RingWeight>
                label={t("settings.ringWeight")}
                value={p().ringWeight}
                options={choice(RING_WEIGHTS, v => `settings.ringWeight.${v}`)}
                disabled={p().gauge !== "ring"}
                onChange={ringWeight => save({ ringWeight })}
              />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={t("settings.section.look")}>
            <ctx.ui.SettingsRow id="typeface" title={t("settings.typeface")} description={t("settings.typeface.description")}>
              <ctx.ui.Select<Typeface> label={t("settings.typeface")} value={p().typeface} options={choice(TYPEFACES, v => `settings.typeface.${v}`)} onChange={typeface => save({ typeface })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="size" title={t("settings.size")} description={t("settings.size.description")}>
              <ctx.ui.Select<Size> label={t("settings.size")} value={p().size} options={choice(SIZES, v => `settings.size.${v}`)} onChange={size => save({ size })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="spacing" title={t("settings.spacing")} description={t("settings.spacing.description")}>
              <ctx.ui.Select<Spacing> label={t("settings.spacing")} value={p().spacing} options={choice(SPACINGS, v => `settings.spacing.${v}`)} onChange={spacing => save({ spacing })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="separators" title={t("settings.separators")} description={t("settings.separators.description")}>
              <ctx.ui.Switch checked={p().separators} label={t("settings.separators")} hideLabel onChange={separators => save({ separators })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="label-case" title={t("settings.labelCase")} description={t("settings.labelCase.description")}>
              <ctx.ui.Select<LabelCase> label={t("settings.labelCase")} value={p().labelCase} options={choice(LABEL_CASES, v => `settings.labelCase.${v}`)} onChange={labelCase => save({ labelCase })} />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
        </Panel>

        <Panel id="widgets">
          <ctx.ui.SettingsSection title={t("settings.section.widgets")} footer={<span>{t("settings.widgets.footer")}</span>}>
            <For each={p().widgets}>
              {(w, index) => {
                const name = () => nameOf(w.id)
                const moveBy = (by: -1 | 1) => save({ widgets: move(p().widgets, w.id, by) })
                let grip: HTMLSpanElement | undefined
                onMount(() => {
                  const row = rowOfEl(grip ?? null)
                  if (!row) return
                  row.addEventListener("dragover", onDragOver)
                  row.addEventListener("drop", onDrop)
                  onCleanup(() => {
                    row.removeEventListener("dragover", onDragOver)
                    row.removeEventListener("drop", onDrop)
                  })
                })
                let configure: HTMLSpanElement | undefined
                return (
                  <ctx.ui.SettingsRow id={`widget-${w.id}`} title={name()} description={props.extra?.note(w.id) ?? describe(w.id)}>
                    <div
                      class="osb-order"
                      data-osb-widget={w.id}
                      data-dragging={dragged() === w.id ? "" : undefined}
                      onKeyDown={event => {
                        if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return
                        event.preventDefault()
                        moveBy(event.key === "ArrowUp" ? -1 : 1)
                      }}
                    >
                      <span
                        ref={grip}
                        class="osb-grip"
                        draggable="true"
                        title={t("settings.drag", { widget: name() })}
                        aria-hidden="true"
                        onDragStart={event => {
                          setDragged(w.id)
                          if (event.dataTransfer) {
                            event.dataTransfer.effectAllowed = "move"
                            event.dataTransfer.setData("text/plain", w.id)
                            const row = rowOfEl(grip ?? null)
                            if (row) event.dataTransfer.setDragImage(row, 16, row.offsetHeight / 2)
                          }
                        }}
                        onDragEnd={endDrag}
                      />
                      <ctx.ui.IconButton icon="arrow-up" size="small" variant="ghost" label={t("settings.up", { widget: name() })} disabled={index() === 0} onClick={() => moveBy(-1)} />
                      <ctx.ui.IconButton
                        icon="chevron-down"
                        size="small"
                        variant="ghost"
                        label={t("settings.down", { widget: name() })}
                        disabled={index() === p().widgets.length - 1}
                        onClick={() => moveBy(1)}
                      />
                      <ctx.ui.Select<Side>
                        label={t("settings.side", { widget: name() })}
                        value={w.side}
                        options={[
                          { value: "start", label: t("settings.side.start") },
                          { value: "end", label: t("settings.side.end") },
                        ]}
                        onChange={side => setWidget(w.id, { side })}
                      />
                      <Show when={props.extra?.faulted(w.id)}>
                        <ctx.ui.IconButton icon="refresh" size="small" variant="ghost" label={t("contrib.retry", { widget: name() })} onClick={() => props.extra?.retry(w.id)} />
                      </Show>
                      <Show when={!builtIn(w.id) && !isDivider(w.id) && props.extra && !props.extra.registered(w.id)}>
                        <ctx.ui.IconButton icon="trash" size="small" variant="ghost" label={t("contrib.forget", { widget: name() })} onClick={() => props.extra?.forget(w.id)} />
                      </Show>
                      <Show
                        when={!isDivider(w.id)}
                        fallback={
                          <ctx.ui.IconButton icon="trash" size="small" variant="ghost" label={t("settings.removeDivider")} onClick={() => save({ widgets: removeWidget(p().widgets, w.id) })} />
                        }
                      >
                        {/* Its options. A dot on the button says the widget has options of its own. */}
                        <span ref={configure} class="osb-configure" data-own={ownOptions(w.id) ? "" : undefined}>
                          <ctx.ui.IconButton
                            icon="sliders"
                            size="small"
                            variant="ghost"
                            label={t("opt.configure", { widget: name() })}
                            pressed={optionsFor() === w.id}
                            onClick={() => (optionsFor() === w.id ? closeOptions() : openOptions(w.id, configure!))}
                          />
                        </span>
                        <ctx.ui.IconButton
                          icon="reset"
                          size="small"
                          variant="ghost"
                          label={t("settings.resetWidget", { widget: name() })}
                          disabled={isDefault(w.id)}
                          onClick={() => save({ widgets: resetWidget(p().widgets, w.id) })}
                        />
                      </Show>
                      <ctx.ui.Switch checked={w.on} label={name()} hideLabel onChange={on => setWidget(w.id, { on })} />
                    </div>
                  </ctx.ui.SettingsRow>
                )
              }}
            </For>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={t("settings.section.widgetOptions")} footer={<span>{t("settings.widgetOptions.footer")}</span>}>
            <ctx.ui.SettingsRow id="add-divider" title={t("settings.addDivider")} description={t("settings.addDivider.description")}>
              <ctx.ui.Button
                size="small"
                icon="plus"
                disabled={p().widgets.filter(w => isDivider(w.id)).length >= MAX_DIVIDERS}
                onClick={() => save({ widgets: addDivider(p().widgets) })}
              >
                {t("settings.addDivider.action")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="reset-options" title={t("opt.resetAll")} description={t("opt.resetAll.description")}>
              <ctx.ui.Button
                size="small"
                icon="reset"
                disabled={!anyOverrides(p())}
                onClick={() => {
                  closeOptions()
                  save({ widgetOptions: resetOptions(p().widgetOptions) })
                }}
              >
                {t("opt.resetAll.action")}
              </ctx.ui.Button>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="context-warn" title={t("settings.contextWarn")} description={t("settings.contextWarn.description")}>
              <ctx.ui.Select
                label={t("settings.contextWarn")}
                value={String(p().contextWarnAt)}
                options={CONTEXT_WARN_CHOICES.map(v => ({ value: String(v), label: `${v} %` }))}
                onChange={value => save({ contextWarnAt: Number(value) })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="context-icon" title={t("settings.contextIcon")} description={t("settings.contextIcon.description")}>
              <ctx.ui.Switch checked={p().contextIcon} label={t("settings.contextIcon")} hideLabel onChange={contextIcon => save({ contextIcon })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="context-percent" title={t("settings.contextPercent")} description={t("settings.contextPercent.description")}>
              <ctx.ui.Switch checked={p().contextPercent} label={t("settings.contextPercent")} hideLabel onChange={contextPercent => save({ contextPercent })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="hide-host-context" title={t("settings.hideHostContext")} description={t("settings.hideHostContext.description")}>
              <ctx.ui.Switch checked={p().hideHostContext} label={t("settings.hideHostContext")} hideLabel onChange={hideHostContext => save({ hideHostContext })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="git-status" title={t("settings.gitStatus")} description={t("settings.gitStatus.description")}>
              <ctx.ui.Switch checked={p().gitStatus} label={t("settings.gitStatus")} hideLabel onChange={gitStatus => save({ gitStatus })} />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
          <Show when={tab() === "widgets" && optionsFor()}>
            {id => (
              <Popover anchor={optionsAnchor!} label={t("opt.title", { widget: nameOf(id()) })} closing={false} ledger={ledger} onClose={closeOptions} placement="auto" class="osb-pop-opts">
                <WidgetOptions
                  ctx={ctx}
                  t={t}
                  prefs={p}
                  save={save}
                  id={id()}
                  name={nameOf(id())}
                  providers={id() === "allowance" ? () => providerIds().map(pid => ({ id: pid, name: rowOf(pid).name })) : undefined}
                />
              </Popover>
            )}
          </Show>
        </Panel>

        <Panel id="providers">
          <ctx.ui.SettingsSection title={t("settings.section.allowances")}>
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
            <ctx.ui.SettingsRow id="display" title={t("settings.display")} description={t("settings.display.description")}>
              <ctx.ui.Select<Prefs["allowanceDisplay"]>
                label={t("settings.display")}
                value={p().allowanceDisplay}
                options={[
                  { value: "used", label: t("settings.display.used") },
                  { value: "left", label: t("settings.display.left") },
                ]}
                onChange={allowanceDisplay => save({ allowanceDisplay })}
              />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="hide-unavailable" title={t("settings.hideUnavailable")} description={t("settings.hideUnavailable.description")}>
              <ctx.ui.Switch checked={p().hideUnavailable} label={t("settings.hideUnavailable")} hideLabel onChange={hideUnavailable => save({ hideUnavailable })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="warn" title={t("settings.warn")} description={t("settings.warn.description")}>
              <ctx.ui.Select label={t("settings.warn")} value={String(p().warnAt)} options={WARN_CHOICES.map(v => ({ value: String(v), label: `${v} %` }))} onChange={value => save({ warnAt: Number(value) })} />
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

          <ctx.ui.SettingsSection title={t("settings.section.providers")} footer={<span>{captureNote()}</span>}>
            <For each={providerIds()}>
              {id => {
                const row = {
                  id,
                  get name() {
                    return rowOf(id).name
                  },
                }
                const state = () => explain(id).state
                return (
                  <ctx.ui.SettingsRow id={`provider-${row.id}`} title={row.name} description={providerLine(row.id)}>
                    <div class="osb-order osb-provider-controls">
                      <span class={`osb-source-state osb-source-${tagOf[state()]}`}>{t(`settings.provider.state.${state()}`)}</span>
                      <ctx.ui.TextInput
                        class="osb-name-input"
                        label={t("settings.provider.name", { provider: row.name })}
                        placeholder={row.name}
                        value={draft()[row.id] ?? p().providerNames[row.id] ?? ""}
                        onInput={value => setName(row.id, value.slice(0, MAX_PROVIDER_NAME))}
                      />
                      <ctx.ui.Select<string> label={t("settings.provider.icon", { provider: row.name })} value={p().providerIcons[row.id] ?? "auto"} options={iconOptions} onChange={value => setIcon(row.id, value)} />
                      <ctx.ui.Switch checked={!p().providerHidden.includes(row.id)} label={row.name} hideLabel onChange={shown => setProvider(row.id, shown)} />
                    </div>
                  </ctx.ui.SettingsRow>
                )
              }}
            </For>
            <Show when={providerRows().length === 0}>
              <ctx.ui.SettingsRow id="providers-none" title={t("settings.provider.empty")} description={t("settings.provider.empty.description")}>
                <span />
              </ctx.ui.SettingsRow>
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
                    <div style={{ display: "flex", "align-items": "center", gap: "8px" }}>
                      <ctx.ui.Button size="small" variant="ghost" icon="refresh" onClick={() => void props.status.refresh()}>
                        {t("settings.sources.now")}
                      </ctx.ui.Button>
                      <ctx.ui.Switch checked={settings().endpoints} label={t("settings.sources")} hideLabel onChange={endpoints => void props.status.setSources({ endpoints })} />
                    </div>
                  </ctx.ui.SettingsRow>
                  <ctx.ui.SettingsRow id="tools" title={t("settings.tools")} description={t("settings.tools.description")}>
                    <ctx.ui.Switch checked={settings().tools} label={t("settings.tools")} hideLabel onChange={tools => void props.status.setSources({ tools })} />
                  </ctx.ui.SettingsRow>
                  <Show when={settings().tools}>
                    <ctx.ui.SettingsRow
                      id="codex-path"
                      title={t("settings.codex")}
                      description={`${t("settings.codex.description")} ${settings().codexFound ? t("settings.codex.found") : t("settings.codex.missing")}`}
                    >
                      <div class="osb-order osb-codex-controls">
                        <ctx.ui.TextInput
                          label={t("settings.codex")}
                          placeholder={t("settings.codex.placeholder")}
                          value={codexDraft() ?? settings().codexPath}
                          invalid={codexDraft() !== undefined && cleanCodexPath(codexDraft()) !== "" && !isAbsolutePath(cleanCodexPath(codexDraft()))}
                          onInput={value => setCodexDraft(value.slice(0, MAX_CODEX_PATH))}
                          onSubmit={() => applyCodex()}
                        />
                        <ctx.ui.Button size="small" variant="ghost" disabled={codexDraft() === undefined} onClick={() => applyCodex()}>
                          {t("settings.codex.apply")}
                        </ctx.ui.Button>
                      </div>
                    </ctx.ui.SettingsRow>
                  </Show>
                  <For each={props.status.sources()}>
                    {source => (
                      <ctx.ui.SettingsRow id={`source-${source.id}`} title={source.label ?? t(`source.name.${source.id}`)} description={sourceLine(source)}>
                        <span class={`osb-source-state osb-source-${source.state}`}>{t(`source.state.${source.state}`)}</span>
                      </ctx.ui.SettingsRow>
                    )}
                  </For>
                </>
              )}
            </Show>
          </ctx.ui.SettingsSection>
        </Panel>

        <Panel id="advanced">
          <ctx.ui.SettingsSection title={t("settings.section.refresh")} footer={<span>{t("settings.refresh.footer")}</span>}>
            <ctx.ui.SettingsRow id="git-refresh" title={t("settings.gitRefresh")} description={t("settings.gitRefresh.description")}>
              <ctx.ui.Select<GitRefresh> label={t("settings.gitRefresh")} value={p().gitRefresh} options={choice(GIT_REFRESH, v => `settings.gitRefresh.${v}`)} onChange={gitRefresh => save({ gitRefresh })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="acp-refresh" title={t("settings.acpRefresh")} description={t("settings.acpRefresh.description")}>
              <ctx.ui.Select<AcpRefresh> label={t("settings.acpRefresh")} value={p().acpRefresh} options={choice(ACP_REFRESH, v => `settings.acpRefresh.${v}`)} onChange={acpRefresh => save({ acpRefresh })} />
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="usage-refresh" title={t("settings.usageRefresh")} description={t("settings.usageRefresh.description")}>
              <ctx.ui.Select<UsageRefresh> label={t("settings.usageRefresh")} value={p().usageRefresh} options={choice(USAGE_REFRESH, v => `settings.usageRefresh.${v}`)} onChange={usageRefresh => save({ usageRefresh })} />
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>

          <ctx.ui.SettingsSection title={t("settings.section.diagnostics")} footer={<span>{t("settings.diagnostics.footer")}</span>}>
            <ctx.ui.SettingsRow id="diag-link" title={t("diag.server")} description={t(`diag.link.${props.status.link()}`)}>
              <span class="osb-diag">{props.status.snapshotAt() !== undefined ? t("diag.read", { age: age(props.status.now() - props.status.snapshotAt()!) }) : t("na")}</span>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="diag-status" title={t("diag.status")} description={t("diag.status.description")}>
              <span class="osb-diag">{heldText("status")}</span>
            </ctx.ui.SettingsRow>
            <ctx.ui.SettingsRow id="diag-bar" title={t("diag.bar")} description={t("diag.bar.description")}>
              <span class="osb-diag">{heldText("bar")}</span>
            </ctx.ui.SettingsRow>
          </ctx.ui.SettingsSection>
        </Panel>
      </div>
    </ctx.ui.SettingsLayout>
  )
}
