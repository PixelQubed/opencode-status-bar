/**
 * Where a figure comes from. The bar distinguishes, and never blends:
 * - observed: read from a response, socket frame, session event or plugin state OpenCode received;
 * - reported: a usage or balance figure OpenCode's server or a provider's documented endpoint published;
 * - calculated: derived exactly from reported figures by a documented rule;
 * - configured: a limit someone set (a Console budget), shown with the spend that is reported against it;
 * - estimated: a contributing plugin's projection, labelled as such (Status Bar never estimates);
 * - stale: a figure whose window has reset or that is older than the user's limit (see `classify`);
 * - unavailable: nothing was reported.
 * Usage is never inferred from token counts.
 */
import type { AllowanceWindow, Basis } from "./allowance"

export type ShownBasis = Basis | "unavailable"

export function basisOf(window: AllowanceWindow | undefined): ShownBasis {
  if (!window) return "unavailable"
  if (window.basis) return window.basis
  // Figures stored before 0.2.0 carry no basis; their source implies it.
  if (window.source === "opencode-usage") return window.kind === "budget" ? "configured" : "reported"
  if (window.source === "provider-usage" || window.source === "provider-endpoint" || window.source === "local-tool") return "reported"
  return "observed"
}

/** The newest observation among windows, or undefined when there are none. */
export function lastObserved(windows: readonly { readonly observedAt: number }[]): number | undefined {
  let latest: number | undefined
  for (const w of windows) if (latest === undefined || w.observedAt > latest) latest = w.observedAt
  return latest
}
