import { describe, expect, test } from "bun:test"
import { Schema } from "effect"
import { json } from "../src/core/json"
import { Tracker } from "../src/core/tracker"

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
    const tracker = new Tracker()
    tracker.observe("claude-agent", { windows: [{ id: "a:5h", kind: "five-hour", scope: "5h", windowSeconds: 18000, usedPercent: 8, observedAt: 1, source: "provider-usage", fields: [] }] }, 1)
    const raw = { ...tracker.snapshot(true, 2), active: { enabled: true, results: [] } }
    expect(accepted(raw)).toBe(false)
    expect(accepted(json(raw))).toBe(true)
    expect(json(raw).providers).toHaveLength(1)
  })
})
