/**
 * The contract between the server part (which owns all telemetry) and the window (which draws the bar).
 * - `state`: the telemetry service's normalised figures per provider and account, the health of every source and the
 *   source settings (version 2; validated by the window in core/telemetry.ts);
 * - `setSources`, `refresh`: the source switches and a manual refresh; `prepareBridge`, the Claude Code status line
 *   bridge's command (1.1.1);
 * - `gitSync`: commits ahead of and behind the branch's upstream, read locally where the repository is (1.1.0);
 * - `history`: one provider's windows over their current period, from figures already recorded (1.1.0);
 * - `report`: the two readings only a window can make (OpenCode's usage route, the Antigravity plugin's cooldown);
 * - `changed`: a new revision exists, so windows re-read only when something changed.
 * For other plugins (telemetry contract 1, src/core/public.ts and docs/interop.md): `telemetry`, a read-only,
 * normalised snapshot, and `publish` / `withdraw` for a plugin that contributes figures; `TelemetryRpc` below is that
 * subset alone, for a consumer to import or copy.
 * `snapshot`, `setActive` and `refreshActive` are the 0.1.x methods, kept for a window that has not reloaded since
 * the update. Nothing here ever carries a credential: the server part makes every provider request itself.
 */
import { Rpc } from "@opencode/plugin/rpc"

export const STATUS_BAR_ID = "status-bar"

const empty = { type: "object", properties: {}, additionalProperties: false } as const

const telemetryMethods = {
  telemetry: { input: empty, output: { type: "object" } },
  publish: {
    input: {
      type: "object",
      properties: {
        contract: { type: "number" },
        contributor: { type: "string", maxLength: 40 },
        label: { type: "string", maxLength: 200 },
        providerID: { type: "string", maxLength: 64 },
        account: { type: "object", properties: { key: { type: "string", maxLength: 64 }, label: { type: "string", maxLength: 200 } }, required: ["key"], additionalProperties: false },
        windows: { type: "array", maxItems: 16, items: { type: "object" } },
        balances: { type: "array", maxItems: 8, items: { type: "object" } },
        throttle: { type: "object", properties: { retryAfterMs: { type: "number" } }, additionalProperties: false },
        observedAt: { type: "number" },
        ttlMs: { type: "number" },
      },
      required: ["contract", "contributor", "providerID"],
      additionalProperties: false,
    },
    output: { type: "object", properties: { accepted: { type: "boolean" }, reason: { type: "string" } } },
  },
  withdraw: {
    input: {
      type: "object",
      properties: { contract: { type: "number" }, contributor: { type: "string", maxLength: 40 }, providerID: { type: "string", maxLength: 64 } },
      required: ["contract", "contributor"],
      additionalProperties: false,
    },
    output: { type: "object", properties: { removed: { type: "boolean" }, reason: { type: "string" } } },
  },
} as const

const changedEvent = {
  changed: {
    schema: {
      type: "object",
      properties: { revision: { type: "number" } },
      required: ["revision"],
    },
  },
} as const

export const StatusRpc = Rpc.define({
  id: STATUS_BAR_ID,
  methods: {
    state: { input: empty, output: { type: "object" } },
    setSources: {
      input: {
        type: "object",
        // `tools` and `codexPath` are what a 1.0 window sends; they are accepted and have no effect.
        properties: {
          endpoints: { type: "boolean" },
          cli: { type: "boolean" },
          cliOff: { type: "array", maxItems: 8, items: { type: "string", maxLength: 40 } },
          tools: { type: "boolean" },
          codexPath: { type: "string", maxLength: 400 },
        },
        additionalProperties: false,
      },
      output: { type: "object" },
    },
    refresh: { input: empty, output: { type: "object" } },
    // 1.1.1: writes the Claude Code status line bridge and returns the command the user adds to Claude Code (core/cli.ts).
    prepareBridge: { input: empty, output: { type: "object" } },
    // 1.1.0: commits ahead of and behind the upstream, for the branch widget's opt-in option (core/git-sync.ts).
    gitSync: {
      input: { type: "object", properties: { directory: { type: "string", maxLength: 1000 } }, required: ["directory"], additionalProperties: false },
      output: { type: "object" },
    },
    // 1.1.0: one provider's windows over their current period, for the detail view's graph (core/history.ts).
    history: {
      input: { type: "object", properties: { providerID: { type: "string", minLength: 1, maxLength: 200 }, accountKey: { type: "string", minLength: 1, maxLength: 256 } }, required: ["providerID"], additionalProperties: false },
      output: { type: "object" },
    },
    report: {
      input: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["opencode-usage", "acp-cooldown", "legacy"] },
          observedAt: { type: "number" },
          freshness: { type: "string", enum: ["cached", "refreshed"] },
          generation: { type: "string", minLength: 1, maxLength: 160 },
          nativeKey: { type: "string", minLength: 64, maxLength: 64 },
          sessionID: { type: "string", minLength: 1, maxLength: 160 },
          limits: {},
          state: { type: "object" },
          providers: { type: "array", maxItems: 8 },
        },
        required: ["kind"],
        additionalProperties: false,
      },
      output: { type: "object", properties: { accepted: { type: "boolean" } } },
    },
    // 0.1.x
    snapshot: { input: empty, output: { type: "object" } },
    setActive: {
      input: { type: "object", properties: { enabled: { type: "boolean" }, codexPath: { type: "string", maxLength: 400 } }, additionalProperties: false },
      output: { type: "object" },
    },
    refreshActive: { input: empty, output: { type: "object" } },
    ...telemetryMethods,
  },
  events: changedEvent,
})

/** The telemetry contract alone: what another plugin calls (`ctx.rpc(TelemetryRpc)` on a server, `ctx.client.rpc` in a window). */
export const TelemetryRpc = Rpc.define({ id: STATUS_BAR_ID, methods: telemetryMethods, events: changedEvent })

/**
 * The read-only part of the Antigravity ACP plugin's own contract (opencode-antigravity-acp 0.2.x, `antigravity-acp`).
 * Only `getState` is used, to read its quota cooldown for the routed session.
 */
export const AntigravityRpc = Rpc.define({
  id: "antigravity-acp",
  methods: {
    getState: {
      input: {
        type: "object",
        properties: { sessionID: { type: "string" } },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: { type: "object" },
    },
  },
  events: {},
})
