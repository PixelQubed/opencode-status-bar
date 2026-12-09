/**
 * The Detail View tab: how the view a widget opens is laid out and drawn, separately from how the widget looks in the
 * bar. Choose a view; its options are listed (only those that apply as the others stand) beside a live preview drawn
 * by the same components as the real view, so what it shows is what the view will show. Overrides for every view are
 * beneath, with a lock each, as on the Widgets tab.
 *
 * The preview draws the live figures where there are any and demonstration figures where there are none, and says
 * which (detail-preview.ts). Its buttons do nothing; pointing at its graphs works as in the real view. Nothing here
 * makes a request: it reads the status the bar already holds.
 */
import { For, Show, createMemo, createSignal, on, onCleanup, onMount, type JSX } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { anyDetailChoices, hasDetailChoices } from "../core/detail-options"
import { WIDGETS, type Prefs } from "../core/prefs"
import { resetOptions } from "../core/widget-options"
import type { Contributions } from "./contrib"
import { withDemo } from "./detail-preview"
import { createDetails } from "./details"
import { createEnv } from "./env"
import type { Status } from "./status"
import { DETAIL_SPACE, Overrides, WidgetOptions } from "./widget-settings"

type T = (key: string, params?: Record<string, string | number>) => string

/** Built-in widgets whose view has something to configure or preview, in the order the selector lists them. */
/** The options column at its narrowest (a row's title beside its control column), and the gap to the preview, in px. */
const OPTIONS_MIN = 380
const GAP = 24

const VIEWS = ["context","tokens", "branch", "model", "sessions", "server", "cost", "mcp", "requests", "duration", "title", "directory", "clock"] as const

export function DetailSettings(props: {
  ctx: Context
  t: T
  prefs: () => Prefs
  save: (patch: Partial<Prefs>) => void
  status: Status
  contrib?: Contributions
  nameOf: (id: string) => string
  /** Whether the tab is shown. Its rows stay for the host's settings search; the preview draws only while shown. */
  active?: () => boolean
}) {
  const { ctx, t } = props
  const ui = ctx.ui
  const status = withDemo(props.status)
  const env = createEnv(ctx, status, props.prefs)
  const none = { isContributed: () => false, version: () => 0, registry: { get: () => undefined } } as unknown as Contributions
  const [view, setView] = createSignal<string | undefined>()
  const details = createDetails(env, { close: () => undefined, openSettings: () => undefined }, props.contrib ?? none, { demo: () => status.isDemo(current()) })

  /** Every view there is to choose: each provider's allowance, the built-in widgets', and contributed widgets in the layout. */
  const views = createMemo(() => {
    const allowances = status.providers().filter(p => p.windows.length > 0 || p.balances.length > 0).map(p => ({ value: `allowance:${p.providerID}`, label: `${t("widget.allowance")} · ${p.name}` }))
    const builtIn = VIEWS.filter(id => (WIDGETS as readonly string[]).includes(id)).map(id => ({ value: id, label: t(`widget.${id}`) }))
    const contributed = props.contrib
      ? props.prefs().widgets.filter(w => props.contrib!.isContributed(w.id) && props.contrib!.registry.get(w.id)).map(w => ({ value: w.id, label: props.nameOf(w.id) }))
      : []
    return [...allowances, ...builtIn, ...contributed]
  }, [], { equals: (a, b) => a.length === b.length && a.every((v, i) => v.value === b[i]!.value && v.label === b[i]!.label) })
  const current = () => {
    const chosen = view()
    return chosen && views().some(v => v.value === chosen) ? chosen : (views()[0]?.value ?? "context")
  }
  const allowance = () => current().startsWith("allowance:")
  // Which set of options an allowance's view edits: every provider's (the default) or this provider's.
  const [scope, setScope] = createSignal<"every" | "own">("every")
  const target = () => (allowance() ? (scope() === "own" ? current() : "allowance") : current())
  // Built once per chosen view: new figures or a changed setting update the view in place rather than building it
  // again (which would read its history afresh and draw bars meanwhile).
  const detail = createMemo(on(current, id => details.detail(id)))
  const frame = () => details.frame(current())
  const demo = () => status.isDemo(current())

  const resetView = () => props.save({ detailOptions: resetOptions(resetOptions(props.prefs().detailOptions, target()), allowance() ? current() : target()) })
  const resetAll = () => props.save({ detailOptions: {}, detailDefaults: {}, detailEnforced: [] })

  // The preview's buttons do nothing; its graphs still answer the pointer and the keyboard.
  const inert = (event: MouseEvent) => {
    const target = event.target as Element | null
    if (target?.closest("button, a, [role=button]")) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  // Side by side when the column holds the options at their narrowest beside the preview at the view's own width (its
  // configured width, or what its content takes); else stacked. Measured, so the preview is never squeezed below the
  // size the real view has. ResizeObserver answers before the frame is painted, so the layout never shows the other way first.
  let grid: HTMLDivElement | undefined
  let pop: HTMLElement | undefined
  const [room, setRoom] = createSignal(0)
  const [need, setNeed] = createSignal(0)
  const measure = () => {
    setRoom(grid?.clientWidth ?? 0)
    setNeed(pop?.isConnected ? pop.offsetWidth : 0)
  }
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
  onMount(() => {
    if (grid) observer?.observe(grid)
    measure()
  })
  onCleanup(() => observer?.disconnect())
  const preview = (el: HTMLElement) => {
    if (pop) observer?.unobserve(pop)
    pop = el
    observer?.observe(el)
    el.addEventListener("click", inert, true)
  }
  const beside = () => need() > 0 && room() >= OPTIONS_MIN + GAP + need()

  return (
    <>
      <ui.SettingsSection title={t("settings.section.detail")} footer={<span>{t("settings.detail.footer")}</span>}>
        <div class="osb-dv" ref={grid} data-beside={beside() ? "" : undefined}>
          <div class="osb-dv-view">
            <ui.SettingsRow id="detail-view" title={t("settings.detail.view")} description={t("settings.detail.view.description")}>
              <ui.Select label={t("settings.detail.view")} value={current()} options={views()} onChange={v => setView(v)} />
            </ui.SettingsRow>
          </div>
          <div class="osb-dv-preview" aria-label={t("settings.detail.preview")} role="group">
            <span class="osb-dv-tag" data-demo={demo() ? "" : undefined} title={demo() ? t("settings.detail.demo.tip") : t("settings.detail.live.tip")}>
              {demo() ? t("settings.detail.demo") : t("settings.detail.live")}
            </span>
            <Show when={detail()} fallback={<p class="osb-note">{t("settings.detail.nothing")}</p>}>
              {d => (
                <div class="osb-pop" data-static="" data-motion={frame().motion} style={frame().style} ref={preview}>
                  <div class="osb-detail" data-colour={frame().colour} style={frame().inner as JSX.CSSProperties}>
                    <Show when={props.active?.() !== false}>{d().body()}</Show>
                  </div>
                </div>
              )}
            </Show>
          </div>
          <div class="osb-dv-opts">
            <WidgetOptions
              ctx={ctx}
              t={t}
              prefs={props.prefs}
              save={props.save}
              space={DETAIL_SPACE}
              id={allowance() ? "allowance" : current()}
              name={props.nameOf(current())}
              providers={allowance() ? () => status.providers().filter(p => `allowance:${p.providerID}` === current()).map(p => ({ id: p.providerID, name: p.name })) : undefined}
              target={target}
              onTarget={id => setScope(id === "allowance" ? "every" : "own")}
            />
            <div class="osb-dv-actions">
              <ui.Button size="small" variant="ghost" icon="reset" disabled={!hasDetailChoices(props.prefs(), target()) && !(allowance() && hasDetailChoices(props.prefs(), current()))} onClick={resetView}>
                {t("settings.detail.resetView")}
              </ui.Button>
              <ui.Button size="small" variant="ghost" icon="reset" disabled={!anyDetailChoices(props.prefs())} onClick={resetAll}>
                {t("settings.detail.resetAll")}
              </ui.Button>
            </div>
          </div>
        </div>
      </ui.SettingsSection>
      <Overrides ctx={ctx} t={t} prefs={props.prefs} save={props.save} space={DETAIL_SPACE} title={t("settings.section.detailOverrides")} footer={t("settings.detailOverrides.footer")} idPrefix="detail-override" />
      <Show when={props.prefs().developer}>
        <ui.SettingsSection title={t("settings.section.detailDiag")} footer={<span>{t("settings.detailDiag.footer")}</span>}>
          <ui.SettingsRow id="detail-diag-figures" title={t("settings.detailDiag.figures")} description={t(demo() ? "settings.detailDiag.figures.demo" : "settings.detailDiag.figures.live")}>
            <span class="osb-diag">{current()}</span>
          </ui.SettingsRow>
          <ui.SettingsRow id="detail-diag-options" title={t("settings.detailDiag.options")} description={t("settings.detailDiag.options.description")}>
            <span class="osb-diag">
              <For each={Object.entries(props.prefs().detailOptions[target()] ?? {})}>{([k, v]) => <span>{`${k}=${String(v)} `}</span>}</For>
            </span>
          </ui.SettingsRow>
        </ui.SettingsSection>
      </Show>
    </>
  )
}
