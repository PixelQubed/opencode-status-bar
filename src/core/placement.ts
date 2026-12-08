/**
 * Where a status bar can sit, and what each bar draws with.
 *
 * Every placement names the host slot it needs. A placement is offered only where this build's host API has its slot:
 * `gui/placements.ts` checks the SDK's `SlotMap` when the plugin is built (a plugin cannot list the host's slots while
 * it runs), and fails the build once the SDK gains a slot this table marks unavailable, so it is wired up rather than
 * missed. OpenCode 2.4.5 has one window-level slot, `window.bottom`; there is no `window.top`, so the bar is at the
 * bottom only and nothing about a top bar is shown (docs/placement.md).
 *
 * Each bar draws with the shared preferences, its own layout and look over them (`prefsFor`). The bottom bar's own are
 * the top-level preferences every store has held so far, so for it `prefsFor` is the identity. A bar at another
 * placement would keep its own under that placement, store the same way, and draw from the same telemetry as the
 * bottom bar: one status (gui/status.ts) serves every bar, so a second bar makes no request of its own.
 */
import type { Prefs } from "./prefs"

export const PLACEMENTS = ["bottom", "top"] as const
export type Placement = (typeof PLACEMENTS)[number]

/** The host slot each placement needs. */
export const SLOT_OF = { bottom: "window.bottom", top: "window.top" } as const satisfies Record<Placement, string>

/** What one bar can have of its own: whether it shows, its layout, its gap and its overrides. Everything else is shared. */
export type BarOwn = Partial<Pick<Prefs, "visible" | "widgets" | "gap" | "widgetDefaults" | "widgetEnforced">>

/** The preferences one bar draws with: the shared ones, with the bar's own over them. */
export function prefsFor(prefs: Prefs, placement: Placement, own: Partial<Record<Placement, BarOwn>> = {}): Prefs {
  const mine = own[placement]
  return mine ? { ...prefs, ...mine } : prefs
}

/** The placements offered, in order: those whose slot the host has. */
export function offered(supported: Readonly<Record<Placement, boolean>>): Placement[] {
  return PLACEMENTS.filter(p => supported[p])
}
