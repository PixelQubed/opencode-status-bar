/** Small pieces shared by the cells and the detail views. */
import { Match, Show, Switch, createMemo, type JSX } from "solid-js"
import type { IconName } from "@opencode/plugin/gui"
import { ghostOf } from "../core/layout"
import { choiceLogo, logoFor } from "../core/provider-logo"
import type { Env, Tone } from "./env"
import { hasLogo, PROVIDER_LOGOS, resolveLogo } from "./provider-logos"

/** A provider's bundled monochrome logo; it paints with the current text colour. The markup is this package's own data. */
export const Logo = (l: { id: string }) => {
  const logo = () => PROVIDER_LOGOS[resolveLogo(l.id) ?? ""]
  return <svg class="osb-logo osb-mark" aria-hidden="true" viewBox={logo()?.viewBox ?? "0 0 40 40"} innerHTML={logo()?.body ?? ""} />
}

/** A slim meter; `radius` (0–100 % of half its height) rounds it, as a detail view's rounding option asks. */
export const Meter = (m: { value: number; tone?: Tone; radius?: number }) => {
  const r = () => (m.radius === undefined ? undefined : `calc(${m.radius / 100} * var(--osb-meter-h, 6px) / 2)`)
  return (
    <span class="osb-meter" data-tone={m.tone} aria-hidden="true" style={r() ? { "border-radius": r() } : undefined}>
      <span style={{ width: `${Math.max(0, Math.min(100, m.value))}%`, ...(r() ? { "border-radius": r() } : {}) }} />
    </span>
  )
}

export const Row = (r: { k: string; children: JSX.Element }) => (
  <>
    <dt>{r.k}</dt>
    <dd>{r.children}</dd>
  </>
)

/**
 * A cell value. It changes in place with no highlight: a box flashing on every refresh read as noise. A figure that
 * ticks (`reserve`) keeps the room of its widest likely value, drawn invisibly beneath it, so its neighbours never move.
 */
export function Tick(props: { value: string; class?: string; stale?: boolean; reserve?: boolean }) {
  return (
    <span class={props.class ?? "osb-value"} classList={{ "osb-stale": props.stale === true }} data-reserve={props.reserve ? "" : undefined}>
      <Show when={props.reserve} fallback={props.value}>
        <span class="osb-ghost" aria-hidden="true">
          {ghostOf(props.value)}
        </span>
        <span>{props.value}</span>
      </Show>
    </span>
  )
}

const initialOf = (name: string) => (Array.from(name.trim()).find(c => /[\p{L}\p{N}]/u.test(c)) ?? "?").toUpperCase()

/** A provider's mark: the choice the user made, else the provider's own monochrome logo, else its initial. */
export const ProviderMark = (g: { env: Env; providerID: string; name: string }) => {
  const mark = createMemo<{ kind: "logo"; id: string } | { kind: "icon"; name: string } | { kind: "initial" }>(() => {
    const choice = g.env.prefs().providerIcons[g.providerID]
    if (choice === "initial") return { kind: "initial" }
    const logo = choice === undefined ? logoFor(g.providerID, hasLogo) : choiceLogo(choice)
    if (logo && hasLogo(logo)) return { kind: "logo", id: logo }
    if (choice !== undefined && !choiceLogo(choice)) return { kind: "icon", name: choice }
    return { kind: "initial" }
  })
  return (
    <Switch>
      <Match when={mark().kind === "logo"}>
        <Logo id={(mark() as { id: string }).id} />
      </Match>
      <Match when={mark().kind === "icon"}>
        <span class="osb-icon osb-mark">
          <g.env.ctx.ui.Icon name={(mark() as { name: string }).name as IconName} size="small" />
        </span>
      </Match>
      <Match when={true}>
        <span class="osb-initial osb-mark">{initialOf(g.name)}</span>
      </Match>
    </Switch>
  )
}
