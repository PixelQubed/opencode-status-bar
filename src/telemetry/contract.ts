/**
 * The telemetry contract for other plugins (contract 1), as `@pixelqubed/opencode-status-bar/telemetry`: the types of
 * the read-only snapshot and of a contribution, and the RPC definition to call. Importing it is optional; the
 * definition is plain data that a plugin can copy instead. See docs/interop.md.
 */
export { TELEMETRY_CONTRACT, CONTRIBUTION_LIMITS } from "../core/public"
export type { Accepted, ContributedBalance, ContributedWindow, Contribution, PublicBalance, PublicProvider, PublicSource, PublicTelemetry, PublicWindow, RejectReason, Withdrawal } from "../core/public"
export { STATUS_BAR_ID, TelemetryRpc } from "../rpc"
