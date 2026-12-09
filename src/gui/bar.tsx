/**
 * The bar shell: up to three groups of widget cells (start, centre and end; the centre group is centred in the bar), an overflow menu for what a narrow window cannot hold, and one detail
 * view at a time. Which widgets show, where, and how much they say is the user's preference; what a cell contains is
 * in `widgets.tsx`, what a detail view contains in `details.tsx` and `details/`.
 *
 * Narrow windows: the bar measures its own width (one ResizeObserver, no polling) and, when the cells do not fit, hides
 * their optional parts stage by stage and then moves whole cells into the "…" menu, lowest priority first (the order is
 * in core/layout.ts), so nothing overlaps, wraps or is cut. Every resource is held in a ledger and released when the
 * bar is hidden or the plugin is disabled.
 */
import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import type { Diagnostics } from "../core/ledger"
import type { Placement } from "../core/placement"
import { anyCentred, barMetrics, fontOf, hideHostContext, isLayoutItem, kindOf, side, type Prefs } from "../core/prefs"
import { globalValue } from "../core/widget-options"
import type { Contributions } from "./contrib"
import { createDetails, type Detail } from "./details"
import { fit as fitLayout, overflowRank, type Keep } from "../core/layout"
import { createEnv, toneOf, type Env, type Tone } from "./env"
import { CLOSE_MS, LEAVE_MS, reducedMotion } from "./motion"
import { Popover } from "./popover"
import { withPreview } from "./preview"
import { createWidgets } from "./widgets"
import type { Status } from "./status"

interface Open {
  readonly id: string
  readonly el: HTMLElement
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

type BarProps = {
  ctx: Context
  status: Status
  /** The preferences this bar draws with: the shared ones with its own over them (core/placement.ts prefsFor). */
  prefs: () => Prefs
  /** Where the bar sits; the bottom unless the host has another slot (gui/placements.ts). */
  placement?: Placement
  openSettings: () => void
  diag: Diagnostics
  contrib: Contributions
  previewing?: () => boolean
}

export function Bar(props: BarProps) {
  return (
    <Show when={props.prefs().visible}>
      <BarBody {...props} />
    </Show>
  )
}

function BarBody(props: BarProps) {
  const { ctx } = props
  const status = withPreview(props.status, () => props.previewing?.() === true)
  const env: Env = createEnv(ctx, status, props.prefs)
  const { t } = env
  const ledger = props.diag.ledger("bar")
  onCleanup(() => ledger.dispose())

  // ---- Width
  let bar: HTMLDivElement | undefined
  const [width, setWidth] = createSignal(Infinity)
  const overflowed = (cell: string) => env.isOut(cell)
  onMount(() => {
    if (!bar) return
    setWidth(bar.clientWidth)
    const observer = new ResizeObserver(entries => setWidth(entries[entries.length - 1]?.contentRect.width ?? bar!.clientWidth))
    observer.observe(bar)
    onCleanup(ledger.add("observers", () => observer.disconnect()))
  })

  // ---- Fit: measured, not guessed. Start from everything shown, then hide parts and move cells one step at a time
  // until neither group overflows. Solid updates the DOM synchronously, so each step is measured before the next and
  // the browser paints only the result.
  const fit = () => {
    if (!bar) return
    const groups = [...bar.querySelectorAll<HTMLElement>(".osb-group")]
    const overflow = () => groups.reduce((sum, g) => sum + Math.max(0, g.scrollWidth - g.clientWidth), 0)
    env.setOutCells(new Set<string>())
    env.setShedKeys(new Set<string>())
    const order = new Map(cellOrder().map((id, i) => [id, i]))
    // Parts sharing a key (every label) give way as one, at the earliest rank among them.
    const byKey = new Map<string, { key: string; rank: number; order: number }>()
    for (const p of env.parts()) {
      const at = order.get(p.cell) ?? 0
      const known = byKey.get(p.key)
      if (!known) byKey.set(p.key, { key: p.key, rank: p.rank, order: at })
      else byKey.set(p.key, { key: p.key, rank: Math.min(known.rank, p.rank), order: Math.max(known.order, at) })
    }
    // A fixed spacer set to give way gives up its width first, before any detail or widget. (Left to the browser it
    // would shrink only with its own side, while the other side's widgets were already giving way.)
    const slots = [...start(), ...centre(), ...end()]
    slots.forEach((id, i) => {
      const w = props.prefs().widgets.find(x => x.id === id)
      if (kindOf(id) === "spacer" && w && !w.flex && env.opt(id, "whenTight") === "shrink") byKey.set(id, { key: id, rank: 0, order: i })
    })
    const cells = cellOrder().flatMap((id, i) => {
      const w = widgets.widgetFor(id)
      // A widget's keep option: its own priority for the overflow menu, or pinned (last to go).
      return w ? [{ id, rank: overflowRank(w.priority, env.opt(id, "keep") as Keep), order: i }] : []
    })
    const shed = new Set<string>()
    const out = new Set<string>()
    const result = fitLayout({
      parts: [...byKey.values()],
      cells,
      overflow,
      shed: p => env.setShedKeys(new Set(shed.add(p.key))),
      out: c => env.setOutCells(new Set(out.add(c.id))),
    })
    setFitState({ shed: result.shed.length, out: result.out.length, overflow: Math.round(result.overflow) })
  }
  const [fitState, setFitState] = createSignal({ shed: 0, out: 0, overflow: 0 })
  // Once per task, after every change in it, and before the browser paints: a fit left for later (it was 30 ms) let
  // new figures paint a frame or more unfitted, cut off at the bar's edge, before they gave way.
  let fitQueued = false
  let disposed = false
  onCleanup(() => (disposed = true))
  const scheduleFit = () => {
    if (fitQueued) return
    fitQueued = true
    queueMicrotask(() => {
      fitQueued = false
      if (!disposed && bar?.isConnected) fit()
    })
  }
  // Refit only when something that changes the cells' widths changed (window, preferences, the providers and the number
  // of digits in their figures), not on every refresh: each fit re-renders the allowance cells.
  const fitKey = createMemo(() => {
    const widths = status
      .providers()
      .map(p => `${p.providerID}:${p.name}:${p.windows.map(w => `${w.kind}${String(Math.round(w.usedPercent ?? -1)).length}`).join(",")}`)
      .join(";")
    // The detail views' options never change a cell in the bar.
    const { detailOptions: _views, detailDefaults: _viewDefaults, detailEnforced: _viewLocks, ...barPrefs } = props.prefs()
    return `${width()}|${JSON.stringify(barPrefs)}|${widths}`
  })
  createEffect(() => {
    fitKey()
    scheduleFit()
  })

  // ---- The open detail view
  const [open, setOpen] = createSignal<Open | undefined>()
  const [closing, setClosing] = createSignal(false)
  createEffect(() => status.setFast(open() !== undefined))
  // The end of a closing view's animation. Opening a view again before then cancels it, so it never closes the view
  // opened since.
  let cancelClose: (() => void) | undefined
  const finishClose = () => {
    cancelClose?.()
    cancelClose = undefined
    setClosing(false)
    setOpen(undefined)
  }
  const close = (refocus: boolean) => {
    const current = open()
    if (!current || closing()) return
    if (refocus) current.el.focus()
    if (reducedMotion()) return finishClose()
    setClosing(true)
    cancelClose = ledger.timeout(finishClose, CLOSE_MS)
  }
  const isOpen = (id: string) => open()?.id === id && !closing()
  const toggle = (id: string, el: HTMLElement) => {
    // Sample figures have no detail to show.
    if (status.previewing()) return
    const current = open()
    if (current?.id === id && !closing()) return close(false)
    if (closing()) finishClose()
    setOpen({ id, el })
    if (id === "branch") status.refreshGit()
    if (id === "allowance:opencode") status.refreshOpencodeOnOpen()
    if (id.startsWith("allowance:")) void status.reload()
  }
  createEffect(() => {
    if (status.previewing()) finishClose()
  })
  // A refit can move the cell a detail view hangs from into the overflow menu.
  createEffect(() => {
    env.outCells()
    const current = open()
    if (current && !current.el.isConnected) finishClose()
  })

  // ---- Widgets
  const widgets = createWidgets(env, { isOpen, toggle, overflowed }, props.contrib)
  const details = createDetails(env, { close, openSettings: props.openSettings }, props.contrib)

  /** The widgets in the bar, left to right; placed dividers and spacers are not cells. */
  const enabledIds = createMemo(() => [...side(props.prefs(), "start"), ...side(props.prefs(), "centre"), ...side(props.prefs(), "end")].filter(id => !isLayoutItem(id)), [], { equals: sameList })
  /** Every cell in the bar, left to right. */
  const cellOrder = () => enabledIds().flatMap(id => widgets.cellIds(id))
  const overflowItems = createMemo(() => {
    if (env.outCells().size === 0) return []
    const items: { id: string; name: string; summary: string; tone: Tone }[] = []
    for (const prefID of enabledIds()) {
      for (const cid of widgets.cellIds(prefID)) {
        const w = widgets.widgetFor(cid)
        if (!w || !overflowed(cid)) continue
        const summary = w.summary()
        if (summary !== undefined) items.push({ id: cid, name: w.name, summary, tone: w.tone() })
      }
    }
    return items
  })

  // What the cells say, digits flattened: it changes when a cell appears or goes or its text changes length (a routed
  // session's branch and model arriving), not on every tick, and each change refits. Without it, a bar fitted before
  // those cells arrived, or before its styles applied, kept that fit until the window was resized.
  const cellKey = createMemo(() =>
    enabledIds()
      .flatMap(id => widgets.cellIds(id).map(cid => widgets.widgetFor(cid)?.summary() ?? ""))
      .join("|")
      .replace(/\d/g, "0"),
  )
  createEffect(() => {
    cellKey()
    scheduleFit()
  })
  // Once more after the first paint with the bar's styles and fonts in place.
  onMount(() => {
    ledger.timeout(scheduleFit, 300)
    void document.fonts?.ready.then(() => bar?.isConnected && scheduleFit())
  })

  // A widget the user switches off leaves with a short fade; one whose data is gone leaves at once.
  const [leaving, setLeaving] = createSignal<ReadonlySet<string>>(new Set())
  let previous = new Map(props.prefs().widgets.map(w => [w.id, w]))
  createEffect(() => {
    const now = new Map(props.prefs().widgets.map(w => [w.id, w]))
    const off = [...previous].filter(([id, w]) => w.on && now.get(id)?.on === false).map(([id]) => id)
    previous = now
    if (off.length === 0 || reducedMotion()) return
    setLeaving(set => new Set([...set, ...off]))
    ledger.timeout(() => setLeaving(set => new Set([...set].filter(id => !off.includes(id)))), LEAVE_MS)
  })
  const idsOf = (which: "start" | "centre" | "end") =>
    createMemo(() => props.prefs().widgets.filter(w => w.side === which && (w.on || leaving().has(w.id))).map(w => w.id), [], { equals: sameList })
  const start = idsOf("start")
  const centre = idsOf("centre")
  const end = idsOf("end")
  /** A centre group: some widget is in the centre (dividers and spacers alone make none). */
  const centred = () => centre().some(id => !isLayoutItem(id))

  // ---- Placed dividers and spacers. A divider shows only between two shown widgets on its side (a widget with
  // nothing to show leaves an empty slot), and once between the same two: as the dividers the bar used to draw.
  const markDividers = () => {
    if (!bar) return
    let changed = false
    for (const group of bar.querySelectorAll<HTMLElement>(".osb-group")) {
      const items = [...group.children] as HTMLElement[]
      const shownWidget = (el: HTMLElement) => el.classList.contains("osb-slot") && el.childElementCount > 0
      let widgetBefore = false
      for (let i = 0; i < items.length; i++) {
        const el = items[i]!
        if (shownWidget(el)) widgetBefore = true
        if (!el.classList.contains("osb-divider")) continue
        const show = widgetBefore && items.slice(i + 1).some(shownWidget)
        if (show) widgetBefore = false
        if (el.hasAttribute("data-off") === show) {
          el.toggleAttribute("data-off", !show)
          changed = true
        }
      }
    }
    if (changed) scheduleFit()
  }
  let markFrame = 0
  onMount(() => {
    if (!bar) return
    markDividers()
    const observer = new MutationObserver(() => {
      if (markFrame) return
      markFrame = requestAnimationFrame(() => {
        markFrame = 0
        markDividers()
      })
    })
    observer.observe(bar, { childList: true, subtree: true })
    onCleanup(
      ledger.add("observers", () => {
        observer.disconnect()
        if (markFrame) cancelAnimationFrame(markFrame)
      }),
    )
  })

  const Slot = (s: { id: string }) => {
    const item = () => props.prefs().widgets.find(w => w.id === s.id)
    // A divider's line and a spacer's behaviour are their own options; the defaults draw what they always drew.
    const o = (key: string) => Number(env.opt(s.id, key))
    if (kindOf(s.id) === "divider")
      return (
        <span
          class="osb-divider"
          data-item={s.id}
          data-off=""
          aria-hidden="true"
          style={{ "--osb-line-o": String(o("lineOpacity") / 100), "--osb-line-w": `${o("lineWeight")}px`, "--osb-line-h": `${o("lineHeight")}px`, "--osb-line-m": `${o("lineMargin")}px` }}
        />
      )
    if (kindOf(s.id) === "spacer")
      return (
        <span
          class="osb-spacer"
          data-item={s.id}
          data-flex={item()?.flex ? "" : undefined}
          data-shed={!item()?.flex && env.shedKeys().has(s.id) ? "" : undefined}
          style={item()?.flex ? undefined : { "--osb-spacer": `${Math.round(((item()?.width ?? 12) * Number(globalValue(props.prefs(), "scale"))) / 100)}px` }}
          aria-hidden="true"
        />
      )
    const on = () => item()?.on === true
    return (
      <span class="osb-slot" data-slot={s.id} data-leaving={leaving().has(s.id) && !on() ? "" : undefined}>
        <For each={widgets.cellIds(s.id)}>
          {cid => {
            const w = widgets.widgetFor(cid)
            return w ? w.cell() : null
          }}
        </For>
      </span>
    )
  }

  // ---- Overflow menu
  let overflowButton: HTMLButtonElement | undefined
  const overflowDetail = (): Detail => ({
    label: t("overflow"),
    body: () => (
      <ul class="osb-menu" role="menu">
        <For each={overflowItems()}>
          {item => (
            <li role="none">
              <button type="button" role="menuitem" class="osb-item" data-tone={item.tone} onClick={() => overflowButton && setOpen({ id: item.id, el: overflowButton })}>
                <span class="osb-item-name">{item.name}</span>
                <span class="osb-item-value">{item.summary}</span>
              </button>
            </li>
          )}
        </For>
      </ul>
    ),
  })

  const detailFor = (id: string): Detail => (id === "overflow" ? overflowDetail() : (details.detail(id) ?? { label: t("bar"), body: () => null }))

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

  // The font every widget has unless it has its own (Overrides); the app's own type when that is OpenCode's.
  const font = () => fontOf(globalValue(props.prefs(), "font"))

  return (
    <>
      <div
        ref={bar}
        class="osb-bar"
        data-placement={props.placement ?? "bottom"}
        role="toolbar"
        aria-label={t("bar")}
        data-shed={fitState().shed || undefined}
        data-out={fitState().out || undefined}
        // Size, padding and gap are computed (core/prefs.ts barMetrics): the bar is as tall as its largest widget needs.
        // A named font replaces the bar's type, with the app's own after it.
        style={{ ...barMetrics(props.prefs(), anyCentred(props.prefs())), ...(font() ? { "--osb-font": font()! } : {}) }}
        data-centred={centred() ? "" : undefined}
        data-host-context={hideHostContext(props.prefs()) ? "hide" : undefined}
        data-preview={status.previewing() ? "" : undefined}
        onKeyDown={onKeyDown}
        // A slot that animates in or out changes width over 160 ms; fit again once it has its final size.
        onAnimationEnd={e => (e.target as HTMLElement).classList?.contains("osb-slot") && scheduleFit()}
        onTransitionEnd={e => (e.target as HTMLElement).classList?.contains("osb-slot") && e.propertyName === "max-width" && scheduleFit()}
      >
        <div class="osb-group" data-side="start">
          <Show when={status.previewing()}>
            <ctx.ui.Tooltip value={t("preview.tip")} placement="top">
              <span class="osb-preview-tag" tabIndex={0} aria-label={t("preview.tip")}>
                {t("preview.tag")}
              </span>
            </ctx.ui.Tooltip>
          </Show>
          <For each={start()}>{id => <Slot id={id} />}</For>
        </div>
        <Show when={centred()}>
          <div class="osb-group" data-side="centre">
            <For each={centre()}>{id => <Slot id={id} />}</For>
          </div>
        </Show>
        <div class="osb-group" data-side="end">
          <For each={end()}>{id => <Slot id={id} />}</For>
          <Show when={overflowItems().length > 0}>
            <ctx.ui.Tooltip value={t("overflow.tip", { count: overflowItems().length })} placement="top">
              <button
                ref={overflowButton}
                type="button"
                class="osb-cell osb-overflow"
                data-widget="overflow"
                data-tone={overflowItems().some(i => i.tone === "danger") ? "danger" : overflowItems().some(i => i.tone === "warning") ? "warning" : undefined}
                aria-haspopup="menu"
                aria-expanded={isOpen("overflow") || (open() !== undefined && !closing() && open()!.el === overflowButton)}
                aria-label={t("overflow.tip", { count: overflowItems().length })}
                onClick={() => overflowButton && toggle("overflow", overflowButton)}
              >
                <span class="osb-icon">
                  <ctx.ui.Icon name="outline-dots" size="small" />
                </span>
              </button>
            </ctx.ui.Tooltip>
          </Show>
        </div>
      </div>
      <Show when={open()} keyed>
        {o => {
          const d = detailFor(o.id)
          // A widget's view takes its own width, room, type, size, colour and motion (Detail View settings).
          const frame = () => (o.id === "overflow" ? undefined : details.frame(o.id))
          return (
            <Popover anchor={o.el} label={d.label} closing={closing()} ledger={ledger} onClose={close} style={frame()?.style} motion={frame()?.motion}>
              <div class="osb-detail" data-colour={frame()?.colour} style={frame()?.inner}>
                {d.body()}
              </div>
            </Popover>
          )
        }}
      </Show>
    </>
  )
}

export { toneOf }
