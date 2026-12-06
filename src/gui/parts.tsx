/** Small pieces shared by the cells and the detail views. */
import { Show, createEffect, on, type JSX } from "solid-js"
import { flash } from "./motion"
import type { Tone } from "./env"
import { PROVIDER_LOGOS } from "./provider-logos"

/** A provider's bundled monochrome logo; it paints with the current text colour. The markup is this package's own data. */
export const Logo = (l: { id: string }) => (
  <svg class="osb-logo osb-mark" aria-hidden="true" viewBox={PROVIDER_LOGOS[l.id]?.viewBox ?? "0 0 40 40"} innerHTML={PROVIDER_LOGOS[l.id]?.body ?? ""} />
)

export const Meter = (m: { value: number; tone?: Tone }) => (
  <span class="osb-meter" data-tone={m.tone} aria-hidden="true">
    <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%` }} />
  </span>
)

/** The same share as a small ring (12 o'clock start); the number beside it is the exact figure. */
export const Ring = (m: { value: number; tone?: Tone; center?: "none" | "percent" | "icon"; icon?: JSX.Element }) => {
  const r = 5.5
  const c = 2 * Math.PI * r
  const v = () => Math.max(0, Math.min(100, m.value))
  return (
    <span class="osb-ring" data-tone={m.tone} aria-hidden="true">
      <svg viewBox="0 0 14 14">
        <circle class="osb-ring-track" cx="7" cy="7" r={r} />
        <circle class="osb-ring-arc" cx="7" cy="7" r={r} stroke-dasharray={`${(c * v()) / 100} ${c}`} transform="rotate(-90 7 7)" />
      </svg>
      <Show when={m.center === "percent"}>
        <span class="osb-ring-centre">{Math.round(v())}</span>
      </Show>
      <Show when={m.center === "icon" && m.icon}>
        <span class="osb-ring-centre osb-ring-glyph">{m.icon}</span>
      </Show>
    </span>
  )
}

/** A meter drawn as a bar or a ring, as the user chose; a ring can hold its percentage or an icon. */
export const Gauge = (m: { value: number; tone?: Tone; kind: "bar" | "ring"; center?: "none" | "percent" | "icon"; icon?: JSX.Element }) => (
  // `Show` keeps the choice reactive: the cell is not rebuilt when the preference changes.
  <Show when={m.kind === "ring"} fallback={<Meter value={m.value} tone={m.tone} />}>
    <Ring value={m.value} tone={m.tone} center={m.center} icon={m.icon} />
  </Show>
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
