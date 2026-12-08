/**
 * The bar's layout, as three containers (left, centre and right) holding the items on that side in order: widgets,
 * dividers and spacers. An item moves by dragging its grip (within a container or to another, an empty one included)
 * or, with the grip focused, by the arrow keys: Up and Down move it one place, crossing into the next container at
 * either end, and Page Up and Page Down move it to the container before or after. Each widget's box opens, from its
 * name, onto its options; so do dividers (their line) and spacers (their width and behaviour when room runs out). The
 * box at the top, Every Widget, holds the defaults every widget takes and the gap between items. Every change applies
 * to the bar at once, which is the preview.
 */
import { For, Show, createMemo, createSignal } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import {
  GAP_RANGE,
  GAP as GAP_DEFAULT,
  SIDES,
  SPACER_RANGE,
  SPACER_WIDTH,
  addItem,
  itemsOn,
  kindOf,
  placeAt,
  removeItem,
  setSpacer,
  showWidget,
  step,
  type Prefs,
  type Side,
  type WidgetPref,
} from "../core/prefs"
import { anyOverrides, definitionsFor, hasOverrides, resetOptions } from "../core/widget-options"
import type { ExtraWidgets } from "./settings"
import { Slider } from "./slider"
import { EveryWidgetOptions, WidgetOptions } from "./widget-settings"

type T = (key: string, params?: Record<string, string | number>) => string

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((v, i) => v === b[i])

/** Eight dots, two rows of four: the drag handle. Drawn in the text colour, on whole pixels so none is ever clipped. */
const GripDots = () => (
  <svg class="osb-grip-dots" width="14" height="6" viewBox="0 0 14 6" aria-hidden="true">
    <For each={[0, 1]}>{row => <For each={[0, 1, 2, 3]}>{col => <circle cx={1 + col * 4} cy={1 + row * 4} r="1" />}</For>}</For>
  </svg>
)

export function LayoutEditor(props: {
  ctx: Context
  t: T
  prefs: () => Prefs
  save: (patch: Partial<Prefs>) => void
  nameOf: (id: string) => string
  describe: (id: string) => string
  builtIn: (id: string) => boolean
  extra?: ExtraWidgets
  /** The providers there are, for an allowance's options per provider. */
  providers: () => readonly { id: string; name: string }[]
}) {
  const { ctx, t } = props
  const ui = ctx.ui
  const countText = (n: number) => (n === 1 ? t("layout.count.one") : t("layout.count.other", { count: n }))
  const widgets = () => props.prefs().widgets
  const setWidgets = (next: WidgetPref[]) => props.save({ widgets: next })
  const idsOn = (side: Side) => createMemo(() => itemsOn(widgets(), side).map(w => w.id), [], { equals: sameList })
  const lists: Record<Side, () => string[]> = { start: idsOn("start"), centre: idsOn("centre"), end: idsOn("end") }
  const item = (id: string) => widgets().find(w => w.id === id)
  const labelOf = (id: string) => {
    const kind = kindOf(id)
    if (kind === "divider") return t("layout.divider")
    if (kind === "spacer") return item(id)?.flex ? t("layout.spacer.flex") : t("layout.spacer")
    return props.nameOf(id)
  }
  // Which widgets' boxes are open; kept here, not in each box, so a box moved to another container stays as it was.
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setExpanded(was => {
      const next = new Set(was)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const addable = createMemo(() => widgets().filter(w => !w.on && kindOf(w.id) === "widget" && (props.builtIn(w.id) || props.extra?.registered(w.id))))
  /** The addable widgets as one string (never empty): the add menus are rebuilt when it changes. */
  const addableKey = createMemo(() => `+${addable().map(w => w.id).join(",")}`)

  // ---- What a screen reader hears after a move, and where focus goes: the moved item's grip.
  const [said, setSaid] = createSignal("")
  let root: HTMLDivElement | undefined
  const announce = (id: string) => {
    const side = item(id)?.side
    if (!side) return
    const list = itemsOn(widgets(), side)
    setSaid(t("layout.moved", { item: labelOf(id), side: t(`settings.side.${side}`), at: list.findIndex(w => w.id === id) + 1, count: list.length }))
  }
  const refocus = (id: string) => requestAnimationFrame(() => root?.querySelector<HTMLElement>(`[data-grip="${CSS.escape(id)}"]`)?.focus())
  const moveTo = (id: string, next: WidgetPref[]) => {
    if (sameList(next.map(w => `${w.id}:${w.side}`), widgets().map(w => `${w.id}:${w.side}`))) return
    setWidgets(next)
    announce(id)
    refocus(id)
  }

  // ---- Drag and drop. Only the grip starts a drag; a container takes a drop anywhere in it, an empty one included.
  const [dragged, setDragged] = createSignal<string>()
  const [drop, setDrop] = createSignal<{ side: Side; index: number }>()
  let droppedAt = 0
  /** Where a drop would land: the place among the container's other items under the pointer. */
  const dropAt = (zone: HTMLElement, side: Side, event: DragEvent) => {
    const boxes = [...zone.querySelectorAll<HTMLElement>("[data-layout-item]")].filter(el => el.dataset.layoutItem !== dragged())
    const index = boxes.findIndex(el => {
      const r = el.getBoundingClientRect()
      return event.clientY < r.top + r.height / 2
    })
    return { side, index: index < 0 ? boxes.length : index }
  }
  const onDragOver = (side: Side) => (event: DragEvent) => {
    if (!dragged()) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move"
    const next = dropAt(event.currentTarget as HTMLElement, side, event)
    const now = drop()
    if (!now || now.side !== next.side || now.index !== next.index) setDrop(next)
  }
  const onDrop = (side: Side) => (event: DragEvent) => {
    const id = dragged()
    if (!id) return
    event.preventDefault()
    const at = dropAt(event.currentTarget as HTMLElement, side, event)
    endDrag()
    moveTo(id, placeAt(widgets(), id, at.side, at.index))
  }
  const endDrag = () => {
    droppedAt = Date.now()
    setDragged(undefined)
    setDrop(undefined)
  }
  /** Whether the drop mark sits before this item (in its container, the dragged item not counted). */
  const markBefore = (side: Side, id: string) => {
    const d = drop()
    if (!d || d.side !== side || id === dragged()) return false
    return lists[side]().filter(x => x !== dragged())[d.index] === id
  }
  const markEnd = (side: Side) => {
    const d = drop()
    return d !== undefined && d.side === side && d.index >= lists[side]().filter(x => x !== dragged()).length
  }

  const onGripKey = (id: string) => (event: KeyboardEvent) => {
    const side = item(id)?.side
    if (!side) return
    let next: WidgetPref[] | undefined
    if (event.key === "ArrowUp") next = step(widgets(), id, -1)
    else if (event.key === "ArrowDown") next = step(widgets(), id, 1)
    else if (event.key === "PageUp" || event.key === "PageDown") {
      const to = SIDES[SIDES.indexOf(side) + (event.key === "PageUp" ? -1 : 1)]
      if (to) next = placeAt(widgets(), id, to, Number.MAX_SAFE_INTEGER)
    } else if (event.key === "Home") next = placeAt(widgets(), id, side, 0)
    else if (event.key === "End") next = placeAt(widgets(), id, side, Number.MAX_SAFE_INTEGER)
    else return
    event.preventDefault()
    if (next) moveTo(id, next)
  }

  const Item = (p: { id: string; side: Side }) => {
    const kind = kindOf(p.id)
    const name = () => labelOf(p.id)
    const hasOptions = () => definitionsFor(p.id).length > 0
    const own = () => hasOverrides(props.prefs(), p.id) || (p.id === "allowance" && Object.keys(props.prefs().widgetOptions).some(k => k.startsWith("allowance:")))
    const registered = () => kind !== "widget" || props.builtIn(p.id) || !props.extra || props.extra.registered(p.id)
    const note = () =>
      kind === "widget" ? props.extra?.note(p.id) || props.describe(p.id) || undefined : t(`layout.${kind === "divider" ? "divider" : item(p.id)?.flex ? "spacer.flex" : "spacer"}.description`)
    const open = () => expanded().has(p.id)
    const bodyId = `osb-li-body-${p.id.replace(/[^a-z0-9-]/gi, "-")}`
    const Text = () => (
      <span class="osb-li-text">
        <span class="osb-li-name">{name()}</span>
        <Show when={note()}>
          {text => (
            <span class="osb-li-note" title={text()}>
              {text()}
            </span>
          )}
        </Show>
      </span>
    )
    return (
      <li
        class="osb-li"
        data-layout-item={p.id}
        data-kind={kind}
        data-open={hasOptions() && open() ? "" : undefined}
        data-dragging={dragged() === p.id ? "" : undefined}
        data-drop-before={markBefore(p.side, p.id) ? "" : undefined}
      >
        <div class="osb-li-head">
          <span
            class="osb-grip"
            role="button"
            tabIndex={0}
            draggable="true"
            data-grip={p.id}
            aria-label={t("layout.grip", { item: name() })}
            aria-describedby="osb-layout-keys"
            title={t("layout.grip", { item: name() })}
            onKeyDown={onGripKey(p.id)}
            onDragStart={event => {
              setDragged(p.id)
              if (event.dataTransfer) {
                event.dataTransfer.effectAllowed = "move"
                event.dataTransfer.setData("text/plain", p.id)
                const box = (event.currentTarget as HTMLElement).closest<HTMLElement>("[data-layout-item]")
                if (box) event.dataTransfer.setDragImage(box, 16, 16)
              }
            }}
            onDragEnd={endDrag}
          >
            <GripDots />
          </span>
          <Show when={hasOptions()} fallback={<span class="osb-li-label">{Text()}</span>}>
            <button type="button" class="osb-li-label osb-li-toggle" aria-expanded={open()} aria-controls={bodyId} onClick={() => toggle(p.id)}>
              {Text()}
              <span class="osb-li-chevron" aria-hidden="true">
                <ui.Icon name="chevron-down" size="small" />
              </span>
            </button>
          </Show>
          <span class="osb-li-actions">
            <Show when={props.extra?.faulted(p.id)}>
              <ui.IconButton icon="refresh" size="small" variant="ghost" label={t("contrib.retry", { widget: name() })} onClick={() => props.extra?.retry(p.id)} />
            </Show>
            <Show when={hasOptions()}>
              <ui.IconButton
                icon="reset"
                size="small"
                variant="ghost"
                label={t("opt.resetWidgetNamed", { widget: name() })}
                disabled={!own()}
                onClick={() => {
                  let options = resetOptions(props.prefs().widgetOptions, p.id)
                  if (p.id === "allowance") for (const k of Object.keys(options)) if (k.startsWith("allowance:")) options = resetOptions(options, k)
                  props.save({ widgetOptions: options })
                }}
              />
            </Show>
            {/* At the far end and apart from the grip, so a drag can never press it; a click just after a drag is ignored. */}
            <span class="osb-li-remove">
              <ui.IconButton
                icon="trash"
                size="small"
                variant="ghost"
                label={registered() ? t("layout.remove", { item: name() }) : t("contrib.forget", { widget: name() })}
                onClick={() => {
                  if (Date.now() - droppedAt < 400) return
                  if (!registered()) return props.extra?.forget(p.id)
                  setWidgets(removeItem(widgets(), p.id))
                  setSaid(t("layout.removed", { item: name() }))
                }}
              />
            </span>
          </span>
        </div>
        <Show when={hasOptions()}>
          {/* Closed, it is hidden (out of the tab order too) once the closing animation has run. */}
          <div class="osb-li-body" id={bodyId} role="group" aria-label={name()}>
            <div class="osb-li-body-inner">
              <WidgetOptions
                ctx={ctx}
                t={t}
                prefs={props.prefs}
                save={props.save}
                id={p.id}
                name={name()}
                providers={p.id === "allowance" ? props.providers : undefined}
                exclude={key => key === "whenTight" && item(p.id)?.flex === true}
                before={kind === "spacer" ? <SpacerControls id={p.id} name={name()} /> : undefined}
              />
            </div>
          </div>
        </Show>
      </li>
    )
  }

  /** A spacer's kind and width, which the layout keeps (earlier versions read them there), as option rows. */
  const SpacerControls = (s: { id: string; name: string }) => (
    <>
      <div class="osb-opt" data-kind="choice">
        <span class="osb-opt-name">{t("layout.spacer.kindName")}</span>
        <span class="osb-opt-control">
          <ui.Select
            label={t("layout.spacer.kind", { item: s.name })}
            value={item(s.id)?.flex ? "flex" : "fixed"}
            options={[
              { value: "fixed", label: t("layout.spacer.fixed") },
              { value: "flex", label: t("layout.spacer.flexible") },
            ]}
            onChange={v => setWidgets(setSpacer(widgets(), s.id, { flex: v === "flex" }))}
          />
          <span class="osb-opt-reset" data-hidden="" aria-hidden="true" />
        </span>
      </div>
      <Show when={!item(s.id)?.flex}>
        <div class="osb-opt" data-kind="range">
          <span class="osb-opt-name">{t("layout.spacer.widthName")}</span>
          <span class="osb-opt-control">
            <Slider
              label={t("layout.spacer.width", { item: s.name })}
              value={item(s.id)?.width ?? SPACER_WIDTH}
              range={SPACER_RANGE}
              format={v => t("layout.px", { count: v })}
              onChange={width => setWidgets(setSpacer(widgets(), s.id, { flex: false, width }))}
            />
            <span class="osb-opt-reset" data-hidden="" aria-hidden="true" />
          </span>
        </div>
      </Show>
    </>
  )

  /**
   * Every Widget: the defaults widgets take, each of which can be enforced, and the gap between items. Shaped like a
   * widget's box, first in the organiser.
   */
  const Every = () => {
    const open = () => expanded().has("*")
    const name = () => t("layout.every")
    const own = () => Object.keys(props.prefs().widgetDefaults).length > 0 || props.prefs().widgetEnforced.length > 0 || anyOverrides(props.prefs())
    return (
      <div class="osb-li osb-every" data-kind="every" data-open={open() ? "" : undefined}>
        <div class="osb-li-head">
          <span class="osb-every-mark" aria-hidden="true">
            <ui.Icon name="sliders" size="small" />
          </span>
          <button type="button" class="osb-li-label osb-li-toggle" aria-expanded={open()} aria-controls="osb-li-body-every" onClick={() => toggle("*")}>
            <span class="osb-li-text">
              <span class="osb-li-name">{name()}</span>
              <span class="osb-li-note" title={t("layout.every.description")}>
                {t("layout.every.description")}
              </span>
            </span>
            <span class="osb-li-chevron" aria-hidden="true">
              <ui.Icon name="chevron-down" size="small" />
            </span>
          </button>
          <span class="osb-li-actions">
            <ui.IconButton
              icon="reset"
              size="small"
              variant="ghost"
              label={t("opt.resetAll")}
              disabled={!own()}
              onClick={() => props.save({ widgetOptions: resetOptions(props.prefs().widgetOptions), widgetDefaults: {}, widgetEnforced: [] })}
            />
          </span>
        </div>
        <div class="osb-li-body" id="osb-li-body-every" role="group" aria-label={name()}>
          <div class="osb-li-body-inner">
            <EveryWidgetOptions ctx={ctx} t={t} prefs={props.prefs} save={props.save}>
              <div class="osb-opt" data-kind="range" data-own={props.prefs().gap !== GAP_DEFAULT ? "" : undefined}>
                <span class="osb-opt-name" title={t("layout.gap.description")}>
                  {t("layout.gap")}
                </span>
                <span class="osb-opt-control">
                  <Slider label={t("layout.gap")} value={props.prefs().gap} range={GAP_RANGE} format={v => t("layout.px", { count: v })} onChange={gap => props.save({ gap })} />
                  <span class="osb-opt-reset" data-hidden="" aria-hidden="true" />
                  <span class="osb-opt-reset" data-hidden={props.prefs().gap !== GAP_DEFAULT ? undefined : ""}>
                    <ui.IconButton icon="reset" size="small" variant="ghost" label={t("opt.resetOne", { option: t("layout.gap") })} disabled={props.prefs().gap === GAP_DEFAULT} onClick={() => props.save({ gap: GAP_DEFAULT })} />
                  </span>
                </span>
              </div>
            </EveryWidgetOptions>
          </div>
        </div>
      </div>
    )
  }

  const Zone = (z: { side: Side }) => {
    const ids = lists[z.side]
    const heading = `osb-zone-${z.side}`
    return (
      <section
        class="osb-zone"
        data-side={z.side}
        aria-labelledby={heading}
        data-drop-into={drop()?.side === z.side ? "" : undefined}
        onDragOver={onDragOver(z.side)}
        onDragLeave={event => {
          if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) setDrop(undefined)
        }}
        onDrop={onDrop(z.side)}
      >
        <header class="osb-zone-head">
          <h3 id={heading}>{t(`settings.side.${z.side}`)}</h3>
          <span class="osb-zone-count">{countText(ids().filter(id => kindOf(id) === "widget").length)}</span>
          {/* Lists only widgets not in the bar (dividers and spacers always). Built afresh whenever that list changes, as
              the host's menu may read its items once. */}
          <Show when={addableKey()} keyed>
            {_key => (
              <ui.Menu
                label={t("layout.add", { side: t(`settings.side.${z.side}`) })}
                trigger="icon"
                icon="plus"
                placement="bottom-end"
                items={[
                  ...addable().map(w => ({
                    label: props.nameOf(w.id),
                    onSelect: () => {
                      if (item(w.id)?.on !== true) setWidgets(showWidget(widgets(), w.id, z.side))
                    },
                  })),
                  { label: t("layout.divider"), onSelect: () => setWidgets(addItem(widgets(), "divider", z.side).widgets) },
                  { label: t("layout.spacer"), onSelect: () => setWidgets(addItem(widgets(), "spacer", z.side).widgets) },
                  { label: t("layout.spacer.flex"), onSelect: () => setWidgets(addItem(widgets(), "flex", z.side).widgets) },
                ]}
              />
            )}
          </Show>
        </header>
        <ol class="osb-zone-list">
          <For each={ids()}>{id => <Item id={id} side={z.side} />}</For>
        </ol>
        <Show when={ids().filter(id => id !== dragged()).length === 0}>
          <div class="osb-zone-empty" data-drop-here={markEnd(z.side) ? "" : undefined}>
            {t("layout.empty")}
          </div>
        </Show>
        <Show when={ids().filter(id => id !== dragged()).length > 0 && markEnd(z.side)}>
          <div class="osb-zone-end" aria-hidden="true" />
        </Show>
      </section>
    )
  }

  return (
    <div class="osb-layout" ref={root} data-setting="widgets-add" data-dragging={dragged() ? "" : undefined}>
      <p id="osb-layout-keys" class="osb-sr">
        {t("layout.keys")}
      </p>
      <div class="osb-sr" role="status" aria-live="polite">
        {said()}
      </div>
      <Every />
      <For each={SIDES}>{side => <Zone side={side} />}</For>
    </div>
  )
}
