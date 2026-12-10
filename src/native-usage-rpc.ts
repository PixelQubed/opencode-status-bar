import { Rpc } from "@opencode/plugin/rpc"

const generation = { type: "string", minLength: 1, maxLength: 160 } as const
const key = { type: "string", minLength: 32, maxLength: 64 } as const

// `binding` is location-scoped. GUI callers omit the location on acquire/complete so one server-default
// Status Bar service coordinates every window and directory on that ServerRef.
export const NativeUsageRpc = Rpc.define({
  id: "status-bar.native-usage",
  methods: {
    binding: {
      input: { type: "object", properties: { generation }, required: ["generation"], additionalProperties: false },
      output: { type: "object" },
    },
    acquire: {
      input: {
        type: "object", properties: { key, intent: { type: "string", enum: ["explicit", "due"] } },
        required: ["key", "intent"], additionalProperties: false,
      },
      output: { type: "object" },
    },
    complete: {
      input: {
        type: "object",
        properties: {
          key,
          permit: { type: "string", minLength: 1, maxLength: 160 },
          kind: { type: "string", enum: ["refreshed", "abandoned", "error"] },
          limits: {},
        },
        required: ["key", "permit", "kind"], additionalProperties: false,
      },
      output: { type: "object" },
    },
  },
  events: {},
})
