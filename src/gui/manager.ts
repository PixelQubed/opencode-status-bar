/**
 * The one optional link to the Extension Manager: its idle-guarded restart. Only the `restart` method is declared, so
 * this plugin needs nothing else from it. When the manager is not installed or not running the link is inactive and
 * the bar offers the command to run instead; nothing here is required.
 */
import { Ipc } from "@opencode/plugin/gui"
import { Schema } from "effect"

export const ManagerRestart = Ipc.define({
  id: "extension-manager.manager",
  methods: {
    /** `whenIdle` waits for two idle checks and never interrupts a running session; `server` also restarts the background server. */
    restart: { input: Schema.Struct({ reason: Schema.String, whenIdle: Schema.Boolean, server: Schema.Boolean }), output: Schema.Json },
  },
})
