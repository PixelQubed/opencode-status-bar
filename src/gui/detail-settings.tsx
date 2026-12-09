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

/**
 * Side by side: the options column at its narrowest (compact rows, a title beside its control), the gap to the preview,
 * in px, and the least the preview is scaled to fit beside them, so it stays readable and as the view is drawn.
 */
/** The room kept between the preview and what is stuck above it, or the foot of the scrolling area, px. */
const STICK_GAP = 12
const OPTIONS_MIN = 256
const GAP = 16
const LEAST_SCALE = 0.8

/** The option groups as the Detail View tab's sections, in this order: Appearance, Graph, Interaction, Layout. */
const SECTIONS = (t: T) => ({ show: t("settings.detail.section.show"), gauge: t("settings.detail.section.gauge"), judge: t("settings.detail.section.judge"), layout: t("settings.detail.section.layout") })

/** Built-in widgets whose view has something to configure or preview, in the order the selector lists them. */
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

  // Side by side wherever the column holds the options at their narrowest beside the preview: at the view's own width
  // (its configured width, or what its content takes), or scaled down to fit, never below LEAST_SCALE; stacked only
  // when even that does not fit. The preview is laid out as the real view is and only drawn smaller, so its graphs,
  // crosshair and tooltip read the same. Measured, not a breakpoint, so Wide Mode's wider column (when it is installed)
  // only gives the options more room. ResizeObserver answers before the frame is painted, so the layout never shows the
  // other way first.
  let grid: HTMLDivElement | undefined
  let pop: HTMLElement | undefined
  const [room, setRoom] = createSignal(0)
  const [need, setNeed] = createSignal(0)
  const fit = createMemo(() => {
    const n = need()
    if (n <= 0) return undefined
    const scale = Math.min(1, (room() - GAP - OPTIONS_MIN) / n)
    return scale >= LEAST_SCALE ? Math.floor(scale * 100) / 100 : undefined
  })
  const beside = () => fit() !== undefined
  const shown = () => fit() ?? 1
  // The preview sticks below what the page keeps stuck above it (OpenCode's settings header, whose height follows the
  // window's width): sticky elements before the view's ancestors and over its column (not a sidebar beside it), inside
  // the element that scrolls.
  const [stuck, setStuck] = createSignal(0)
  // Where it sticks: below that, or, when it is taller than the room left below it, as far up as shows its foot, so
  // every part of it can be scrolled into view (else its lower part stays out of view until the options end).
  const [top, setTop] = createSignal<number>()
  let side: HTMLDivElement | undefined
  let scroller: Element | undefined
  const watched = new Set<Element>()
  const watch = (el: Element) => {
    if (!watched.has(el)) {
      watched.add(el)
      observer?.observe(el)
    }
  }
  const stuckAbove = () => {
    if (!grid) return 0
    const own = grid.getBoundingClientRect()
    let bottom = 0
    for (let el = grid.parentElement; el && el !== document.body; el = el.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY)) {
        scroller = el
        watch(el)
        break
      }
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) {
        const css = getComputedStyle(s)
        if (css.position !== "sticky") continue
        watch(s)
        const box = s.getBoundingClientRect()
        if (box.right <= own.left || box.left >= own.right) continue
        bottom = Math.max(bottom, (parseFloat(css.top) || 0) + box.height)
      }
    }
    return Math.round(bottom)
  }
  const measure = () => {
    const above = stuckAbove()
    setStuck(above)
    const height = side?.offsetHeight ?? 0
    const view = scroller?.clientHeight ?? 0
    setTop(height > 0 && view > 0 ? Math.min(above + STICK_GAP, view - height - STICK_GAP) : undefined)
    setRoom(grid?.clientWidth ?? 0)
    // The view's own width: what it takes on screen, divided by the scale it is drawn at.
    setNeed(pop?.isConnected ? pop.getBoundingClientRect().width / shown() : 0)
  }
  const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure)
  onMount(() => {
    if (grid) observer?.observe(grid)
    if (side) observer?.observe(side)
    measure()
  })
  onCleanup(() => observer?.disconnect())
  const preview = (el: HTMLElement) => {
    if (pop) observer?.unobserve(pop)
    pop = el
    observer?.observe(el)
    el.addEventListener("click", inert, true)
  }

  return (
    <>
      {/* The header: which view, and for an allowance which set of its options. */}
      <div class="osb-dv-view">
        <ui.SettingsSection title={t("settings.section.detail")} footer={<span>{t("settings.detail.footer")}</span>}>
          <ui.SettingsRow id="detail-view" title={t("settings.detail.view")} description={t("settings.detail.view.description")}>
            <ui.Select label={t("settings.detail.view")} value={current()} options={views()} onChange={v => setView(v)} />
          </ui.SettingsRow>
          <Show when={allowance()}>
            <ui.SettingsRow id="detail-scope" title={t("opt.scope")}>
              <ui.Select
                label={t("opt.scope")}
                value={scope()}
                options={[{ value: "every", label: t("opt.scope.all") }, { value: "own", label: status.providers().find(p => `allowance:${p.providerID}` === current())?.name ?? current() }]}
                onChange={v => setScope(v === "own" ? "own" : "every")}
              />
            </ui.SettingsRow>
          </Show>
        </ui.SettingsSection>
      </div>
      {/* The options in their sections on the left, the preview in its own frame on the right (stacked when narrow). */}
      <div class="osb-dv" ref={grid} data-beside={beside() ? "" : undefined} style={{ "--osb-dv-stuck": stuck() ? `${stuck()}px` : undefined, "--osb-dv-top": top() !== undefined ? `${top()}px` : undefined }}>
        <div class="osb-dv-preview" ref={side} aria-label={t("settings.detail.preview")} role="group">
          <span class="osb-dv-tag" data-demo={demo() ? "" : undefined} title={demo() ? t("settings.detail.demo.tip") : t("settings.detail.live.tip")}>
            {demo() ? t("settings.detail.demo") : t("settings.detail.live")}
          </span>
          <Show when={detail()} fallback={<p class="osb-note">{t("settings.detail.nothing")}</p>}>
            {d => (
              <div class="osb-dv-fit" style={shown() < 1 ? { zoom: String(shown()) } : undefined} data-scale={shown() < 1 ? String(shown()) : undefined}>
                <div class="osb-pop" data-static="" data-motion={frame().motion} style={frame().style} ref={preview}>
                  <div class="osb-detail" data-colour={frame().colour} style={frame().inner as JSX.CSSProperties}>
                    <Show when={props.active?.() !== false}>{d().body()}</Show>
                  </div>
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
            target={target}
            sections={SECTIONS(t)}
            sectionOf={d => (d.key === "colour" || d.key === "motion" ? "show" : d.group)}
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
