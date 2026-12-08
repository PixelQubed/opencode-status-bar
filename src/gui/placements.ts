/**
 * Which placements this build's host API supports, decided against the SDK's own list of slots (`SlotMap`) when the
 * plugin is built. A running plugin cannot ask the host which slots it renders, and a slot the host does not know is
 * not rendered, so the check is the compiler's: `SUPPORTED` must say exactly what `SlotMap` has. When the SDK gains
 * `window.top`, `top: false` no longer satisfies the check and the build fails here, so the top bar is wired up (its
 * settings and its slot) and offered instead of the new slot going unnoticed. Nothing here patches or imitates a slot.
 */
import type { SlotMap } from "@opencode/plugin/gui"
import { SLOT_OF, offered, type Placement } from "../core/placement"

/** Whether the SDK has a slot, as a type: `true` or `false`. */
type Has<K extends string> = K extends keyof SlotMap ? true : false

export const SUPPORTED = { bottom: true, top: false } as const satisfies { readonly [P in Placement]: Has<(typeof SLOT_OF)[P]> }

/** The SDK's window-level slots (`window.bottom` in 2.4.5): a bar's slot is one of them. */
type WindowSlot = Extract<keyof SlotMap, `window.${string}`>

/**
 * The placements a bar is drawn at, each with its host slot. Only supported placements are listed, and `SUPPORTED`
 * holds only where the SDK has the slot, so each one here is a window slot the host renders.
 */
export const HOST_PLACEMENTS: readonly { placement: Placement; at: WindowSlot }[] = offered(SUPPORTED).map(placement => ({ placement, at: SLOT_OF[placement] as WindowSlot }))
