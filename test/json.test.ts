import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { json } from "../src/core/json"
import { TelemetryStore } from "../src/core/store"

const accepted = (value: unknown) => {
  try {
    Schema.decodeUnknownSync(Schema.Json)(value)
    return true
  } catch {
    return false
  }
}

describe("rpc answers", () => {
  test("a snapshot with absent optional fields is not a JSON value until it is cleaned", () => {
    const store = new TelemetryStore()
    store.observe("claude-agent", { key: "default" }, { windows: [{ id: "a:5h", kind: "five-hour", scope: "5h", windowSeconds: 18000, usedPercent: 8, observedAt: 1, source: "session-event", fields: [] }] }, 1)
    const raw = { version: 2, providers: store.list(2), settings: { endpoints: true } }
    expect(accepted(raw)).toBe(false)
    expect(accepted(json(raw))).toBe(true)
    expect(json(raw).providers).toHaveLength(1)
  })
})
