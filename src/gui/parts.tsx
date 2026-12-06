/** Small pieces shared by the cells and the detail views. */
import { createEffect, on, type JSX } from "solid-js"
import { flash } from "./motion"
import type { Tone } from "./env"

export const Meter = (m: { value: number; tone?: Tone }) => (
  <span class="osb-meter" data-tone={m.tone} aria-hidden="true">
    <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%` }} />
  </span>
)

/** The same share as a small ring (12 o'clock start); the number beside it is the exact figure. */
export const Ring = (m: { value: number; tone?: Tone }) => {
  const r = 5.5
  const c = 2 * Math.PI * r
  const v = () => Math.max(0, Math.min(100, m.value))
  return (
    <svg class="osb-ring" data-tone={m.tone} viewBox="0 0 14 14" aria-hidden="true">
      <circle class="osb-ring-track" cx="7" cy="7" r={r} />
      <circle class="osb-ring-arc" cx="7" cy="7" r={r} stroke-dasharray={`${(c * v()) / 100} ${c}`} transform="rotate(-90 7 7)" />
    </svg>
  )
}

/** A meter drawn as a bar or a ring, as the user chose. */
export const Gauge = (m: { value: number; tone?: Tone; kind: "bar" | "ring" }) => (m.kind === "ring" ? <Ring value={m.value} tone={m.tone} /> : <Meter value={m.value} tone={m.tone} />)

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
