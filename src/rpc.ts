/**
 * The one contract between the server part (which sees model responses) and the window (which draws the bar).
 * `snapshot` returns every provider's latest allowance windows; `changed` announces a new revision so the window
 * re-reads only when something was observed. `setActive` and `refreshActive` control the opt-in active usage reads
 * (see core/active.ts); they never carry a credential, and the server part makes the requests, never the window.
 */
import { Rpc } from "@opencode/plugin/rpc"

export const STATUS_BAR_ID = "status-bar"

export const StatusRpc = Rpc.define({
  id: STATUS_BAR_ID,
  methods: {
    snapshot: {
      input: { type: "object", properties: {}, additionalProperties: false },
      // Validated structurally in the window (src/gui/allowances.ts); kept open here so a newer server can add fields.
      output: { type: "object" },
    },
    setActive: {
      input: { type: "object", properties: { enabled: { type: "boolean" }, codexPath: { type: "string", maxLength: 400 } }, additionalProperties: false },
      output: { type: "object" },
    },
    refreshActive: {
      input: { type: "object", properties: {}, additionalProperties: false },
      output: { type: "object" },
    },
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
