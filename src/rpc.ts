/**
 * The contract between the server part (which owns all telemetry) and the window (which draws the bar).
 * - `state`: the telemetry service's normalised figures per provider and account, the health of every source and the
 *   source settings (version 2; validated by the window in core/telemetry.ts);
 * - `setSources`, `refresh`: the source switches and a manual refresh;
 * - `report`: the two readings only a window can make (OpenCode's usage route, the Antigravity plugin's cooldown);
 * - `changed`: a new revision exists, so windows re-read only when something changed.
 * `snapshot`, `setActive` and `refreshActive` are the 0.1.x methods, kept for a window that has not reloaded since
 * the update. Nothing here ever carries a credential: the server part makes every provider request itself.
 */
import { Rpc } from "@opencode/plugin/rpc"

export const STATUS_BAR_ID = "status-bar"

const empty = { type: "object", properties: {}, additionalProperties: false } as const

export const StatusRpc = Rpc.define({
  id: STATUS_BAR_ID,
  methods: {
    state: { input: empty, output: { type: "object" } },
    setSources: {
      input: {
        type: "object",
        properties: { endpoints: { type: "boolean" }, tools: { type: "boolean" }, codexPath: { type: "string", maxLength: 400 } },
        additionalProperties: false,
      },
      output: { type: "object" },
    },
    refresh: { input: empty, output: { type: "object" } },
    report: {
      input: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["opencode-usage", "acp-cooldown", "legacy"] },
          observedAt: { type: "number" },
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
  },
  events: {
    changed: {
      schema: {
        type: "object",
        properties: { revision: { type: "number" } },
        required: ["revision"],
      },
    },
  },
})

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
