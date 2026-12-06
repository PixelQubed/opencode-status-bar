/** Small pieces shared by the cells and the detail views. */
import { createEffect, on, type JSX } from "solid-js"
import { flash } from "./motion"
import type { Tone } from "./env"

export const Meter = (m: { value: number; tone?: Tone }) => (
  <span class="osb-meter" data-tone={m.tone} aria-hidden="true">
    <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%` }} />
  </span>
)

export const Row = (r: { k: string; children: JSX.Element }) => (
  <>
    <dt>{r.k}</dt>
    <dd>{r.children}</dd>
  </>
)

/** A value that briefly highlights when its text changes. The new text is in place at once; only the highlight fades. */
export function Tick(props: { value: string; class?: string; stale?: boolean }) {
  let el: HTMLSpanElement | undefined
  let first = true
  createEffect(
    on(
      () => props.value,
      () => {
        if (first) {
          first = false
          return
        }
        flash(el, "data-tick")
      },
    ),
  )
  return (
    <span ref={el} class={props.class ?? "osb-value"} classList={{ "osb-stale": props.stale === true }}>
      {props.value}
    </span>
  )
}
