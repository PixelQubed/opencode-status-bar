/**
 * A detail view anchored above a bar cell. The host offers popovers only to composer pills, so this one follows
 * their behaviour: it opens on click, takes focus, closes on Escape, on a click elsewhere or when its cell is pressed
 * again, and returns focus to the cell. It stays inside the window and follows its content's size. Its listeners and
 * observer are held in the bar's ledger and released when it closes.
 */
import { createSignal, onCleanup, onMount, type JSX } from "solid-js"
import { Portal } from "solid-js/web"
import type { Ledger } from "../core/ledger"

export function Popover(props: { anchor: HTMLElement; label: string; closing: boolean; ledger: Ledger; onClose: (refocus: boolean) => void; children: JSX.Element }) {
  let el: HTMLDivElement | undefined
  const [pos, setPos] = createSignal({ left: 8, bottom: 32 })

  const place = () => {
    if (!el || !props.anchor.isConnected) return
    const rect = props.anchor.getBoundingClientRect()
    const width = el.offsetWidth
    const rtl = getComputedStyle(props.anchor).direction === "rtl"
    const preferred = rtl ? rect.right - width : rect.left
    setPos({
      left: Math.round(Math.max(8, Math.min(preferred, window.innerWidth - width - 8))),
      bottom: Math.round(Math.max(8, window.innerHeight - rect.top + 6)),
    })
  }

  onMount(() => {
    place()
    el?.focus({ preventScroll: true })
    const outside = (event: Event) => {
      const target = (event as PointerEvent).target as Node | null
      if (!target || el?.contains(target) || props.anchor.contains(target)) return
      props.onClose(false)
    }
    const resize = new ResizeObserver(place)
    if (el) resize.observe(el)
    onCleanup(props.ledger.add("observers", () => resize.disconnect()))
    onCleanup(props.ledger.listen(document, "pointerdown", outside, true))
    onCleanup(props.ledger.listen(window, "resize", place))
  })

  return (
    <Portal>
      <div
        ref={el}
        class="osb-pop"
        role="dialog"
        aria-label={props.label}
        data-closing={props.closing ? "" : undefined}
        tabIndex={-1}
        style={{ left: `${pos().left}px`, bottom: `${pos().bottom}px` }}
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
