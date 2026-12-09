/**
 * A detail view anchored above a bar cell, or (`placement: "auto"`, in settings) beside a control: below it when there
 * is room above the bar, else above it, aligned to its end. The host offers popovers only to composer pills, so this one follows
 * their behaviour: it opens on click, takes focus, closes on Escape, on a click elsewhere or when its cell is pressed
 * again, and returns focus to the cell. It stays inside the window and follows its content's size. Its listeners and
 * observer are held in the bar's ledger and released when it closes.
 */
import { createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import type { Ledger } from "../core/ledger"

/** Elements the host portals out of a popover (a Select's list): a click there is still inside. */
const HOST_LAYERS = "[data-popper-positioner],[data-kb-top-layer],[role=listbox]"
/** Room kept free above the window's bottom edge for the bar, so a popover in settings never covers it. */
const BAR_ROOM = 48

type Pos = { left: number; bottom?: number; top?: number; maxHeight?: number }

export function Popover(props: {
  anchor: HTMLElement
  label: string
  closing: boolean
  ledger: Ledger
  onClose: (refocus: boolean) => void
  placement?: "above" | "auto"
  class?: string
  /** The view's own width and room (a detail view's options). */
  style?: JSX.CSSProperties
  /** "off": no transitions or animations inside the view. */
  motion?: "off"
  children: JSX.Element
}) {
  let el: HTMLDivElement | undefined
  const [pos, setPos] = createSignal<Pos>({ left: 8, bottom: 32 })

  const place = () => {
    if (!el || !props.anchor.isConnected) return
    const rect = props.anchor.getBoundingClientRect()
    const width = el.offsetWidth
    const rtl = getComputedStyle(props.anchor).direction === "rtl"
    const left = (preferred: number) => Math.round(Math.max(8, Math.min(preferred, window.innerWidth - width - 8)))
    if (props.placement !== "auto") {
      setPos({ left: left(rtl ? rect.right - width : rect.left), bottom: Math.round(Math.max(8, window.innerHeight - rect.top + 6)) })
      return
    }
    // Aligned to the control's end (start in right-to-left), below it if it fits above the bar, else above it.
    const below = window.innerHeight - BAR_ROOM - rect.bottom - 6
    const above = rect.top - 14
    const need = Math.min(el.scrollHeight, 520)
    const x = left(rtl ? rect.left : rect.right - width)
    if (below >= need || below >= above) setPos({ left: x, top: Math.round(rect.bottom + 6), maxHeight: Math.max(160, Math.round(below)) })
    else setPos({ left: x, bottom: Math.round(window.innerHeight - rect.top + 6), maxHeight: Math.round(above) })
  }

  onMount(() => {
    place()
    el?.focus({ preventScroll: true })
    const outside = (event: Event) => {
      const target = (event as PointerEvent).target as Node | null
      if (!target || el?.contains(target) || props.anchor.contains(target)) return
      if (target instanceof Element && target.closest(HOST_LAYERS)) return
      props.onClose(false)
    }
    const resize = new ResizeObserver(place)
    if (el) resize.observe(el)
    onCleanup(props.ledger.add("observers", () => resize.disconnect()))
    onCleanup(props.ledger.listen(document, "pointerdown", outside, true))
    onCleanup(props.ledger.listen(window, "resize", place))
    // In settings the page scrolls under the popover; it follows its control.
    if (props.placement === "auto") onCleanup(props.ledger.listen(document, "scroll", place, true))
  })

  return (
    <Portal>
      <div
        ref={el}
        class={`osb-pop ${props.class ?? ""}`}
        role="dialog"
        aria-label={props.label}
        data-closing={props.closing ? "" : undefined}
        data-motion={props.motion}
        tabIndex={-1}
        style={{
          ...props.style,
          left: `${pos().left}px`,
          bottom: pos().bottom !== undefined ? `${pos().bottom}px` : undefined,
          top: pos().top !== undefined ? `${pos().top}px` : undefined,
          "max-height": pos().maxHeight !== undefined ? `${pos().maxHeight}px` : undefined,
        }}
        onKeyDown={event => {
          if (event.key !== "Escape") return
          event.preventDefault()
          event.stopPropagation()
          props.onClose(true)
        }}
      >
        {props.children}
      </div>
    </Portal>
  )
}
