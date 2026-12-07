/**
 * Why a provider has figures in the bar or not, from the figures it holds and the health of the sources that cover it.
 * Settings shows this beside each provider, so "unknown" in the bar always has a stated reason.
 */
import type { SourceHealth, SourceReason, SourceState, SourceTier } from "./telemetry"

export type ProviderState = "reporting" | "waiting" | "unavailable" | "error" | "off"

export interface ProviderExplanation {
  readonly state: ProviderState
  /** The source the explanation rests on, when one covers the provider. */
  readonly source?: { readonly id: string; readonly tier: SourceTier; readonly label?: string }
  readonly reason?: SourceReason
  /** A short, already scrubbed detail from that source, such as `HTTP 401`. */
  readonly detail?: string
  /** Last successful read of that source. */
  readonly okAt?: number
}

/** Which source speaks for a provider without figures: a failure first, then a switch, then not applicable, then not yet. */
const RANK: Record<SourceState, number> = { error: 0, off: 1, none: 2, idle: 3, ok: 4 }
const STATE: Record<SourceState, ProviderState> = { error: "error", off: "off", none: "unavailable", idle: "waiting", ok: "waiting" }

export function explainProvider(view: { readonly providerID: string; readonly windows: readonly unknown[]; readonly balances: readonly unknown[] }, sources: readonly SourceHealth[]): ProviderExplanation {
  const own = sources.filter(s => s.providerID === view.providerID)
  const pick = (s: SourceHealth | undefined): Omit<ProviderExplanation, "state"> =>
    s ? { source: { id: s.id, tier: s.tier, ...(s.label ? { label: s.label } : {}) }, reason: s.reason, ...(s.detail ? { detail: s.detail } : {}), ...(s.okAt !== undefined ? { okAt: s.okAt } : {}) } : {}
  if (view.windows.length > 0 || view.balances.length > 0) {
    // The source that read it most recently; passive capture has no health entry of its own per provider.
    const ok = own.filter(s => s.state === "ok").sort((a, b) => (b.okAt ?? 0) - (a.okAt ?? 0))[0]
    return { state: "reporting", ...pick(ok) }
  }
  if (own.length === 0) return { state: "waiting" }
  const best = [...own].sort((a, b) => RANK[a.state] - RANK[b.state])[0]!
  return { state: STATE[best.state], ...pick(best) }
}
