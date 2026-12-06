/**
 * Where a figure comes from. The bar distinguishes, and never blends:
 * - observed: read from a response, socket frame or plugin state OpenCode received;
 * - reported: a figure OpenCode's own server computed and published;
 * - configured: a limit someone set (a Console budget), shown with the spend that is reported against it;
 * - stale: a figure whose window has reset or that is older than the user's limit (see `classify`);
 * - unavailable: nothing was reported.
 * Nothing is estimated: usage is never inferred from token counts.
 */
import type { AllowanceWindow } from "./allowance"

export type Basis = "observed" | "reported" | "configured" | "unavailable"

export function basisOf(window: AllowanceWindow | undefined): Basis {
  if (!window) return "unavailable"
  if (window.source === "opencode-usage") return window.kind === "budget" ? "configured" : "reported"
  return "observed"
}

/** The newest observation among windows, or undefined when there are none. */
export function lastObserved(windows: readonly AllowanceWindow[]): number | undefined {
  let latest: number | undefined
  for (const w of windows) if (latest === undefined || w.observedAt > latest) latest = w.observedAt
  return latest
}
