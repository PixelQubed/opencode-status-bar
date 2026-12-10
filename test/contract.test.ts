import { describe, expect, test } from "bun:test"
import { CONTRIBUTION_LIMITS, opaque, toPublic, validateContribution, validateWithdrawal } from "../src/core/public"
import type { TelemetryState } from "../src/core/telemetry"
import { TelemetryRpc } from "../src/rpc"

const now = Date.UTC(2026, 11, 7, 12)
const base = { contract: 1, contributor: "acme-zai", providerID: "zai-coding-plan" }

describe("contributions", () => {
  test("are namespaced under the contributor, labelled as contributed, and keep the declared basis", () => {
    const r = validateContribution({ ...base, label: "Acme Z.ai", windows: [{ id: "5h", kind: "five-hour", usedPercent: 42.345, resetsAt: 1_765_000_000, basis: "reported" }] }, now)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.value.account).toEqual({ key: "contrib:acme-zai:!", label: undefined, unverified: true })
    expect(r.value.label).toBe("Acme Z.ai")
    expect(r.value.windows[0]).toMatchObject({ id: "acme-zai:5h", kind: "five-hour", usedPercent: 42.3, resetsAt: 1_765_000_000_000, source: "contributed", basis: "reported", observedAt: now })
    expect(r.value.expiresAt).toBe(now + CONTRIBUTION_LIMITS.ttlMs)
  })

  test("attested and source-local keys are disjoint, including the literal default", () => {
    const accepted = (account?: unknown) => {
      const result = validateContribution({ ...base, account, throttle: {} }, now)
      if (!result.ok) throw new Error(result.reason)
      return result.value.account
    }
    expect(accepted()).toMatchObject({ key: "contrib:acme-zai:!", unverified: true })
    expect(accepted({ key: "default", label: "Primary" })).toEqual({ key: "contrib:acme-zai:default", label: "Primary" })
    expect(accepted({ key: "default", label: "This process", unverified: true })).toEqual({ key: "contrib:acme-zai:!default", label: "This process", unverified: true })
    expect(validateContribution({ ...base, account: { key: "!default" }, throttle: {} }, now)).toEqual({ ok: false, reason: "account" })
  })

  test("preserves an explicit observation and the time Status Bar received it separately", () => {
    const observedAt = now - 2000
    const r = validateContribution({ ...base, observedAt, balances: [{ id: "credit", amount: 1, currency: "usd", basis: "reported" }], throttle: {} }, now)
    expect(r.ok && r.value).toMatchObject({ observedAt, reportedAt: observedAt, throttle: { at: observedAt }, balances: [{ observedAt, retrievedAt: now }], expiresAt: now + CONTRIBUTION_LIMITS.ttlMs })
  })

  test("never invent a figure: a window with no share, amount left or exhausted flag is dropped", () => {
    const r = validateContribution({ ...base, windows: [{ id: "a", kind: "daily", basis: "estimated" }, { id: "b", kind: "daily", basis: "estimated", limit: 100, remaining: 25 }, { id: "c", kind: "weekly", basis: "observed", limited: true }] }, now)
    expect(r.ok && r.value.windows.map(w => [w.id, w.usedPercent, w.limited])).toEqual([
      ["acme-zai:b", 75, undefined],
      ["acme-zai:c", undefined, true],
    ])
    expect(validateContribution({ ...base, windows: [{ id: "a", kind: "daily", basis: "estimated" }] }, now)).toEqual({ ok: false, reason: "empty" })
  })

  test("balances need an amount, a currency and a basis", () => {
    const r = validateContribution({ ...base, balances: [{ id: "credit", amount: 12.5, currency: "usd", basis: "reported" }, { id: "x", amount: 3, currency: "dollars", basis: "reported" }, { id: "y", amount: 3, currency: "credits", basis: "estimated" }] }, now)
    expect(r.ok && r.value.balances.map(b => [b.id, b.currency])).toEqual([
      ["acme-zai:credit", "USD"],
      ["acme-zai:y", "credits"],
    ])
  })

  test("reject malformed input with a reason, and clamp text and lifetimes", () => {
    expect(validateContribution({ ...base, contract: 2 }, now)).toEqual({ ok: false, reason: "contract" })
    expect(validateContribution({ ...base, contributor: "Acme Zai" }, now)).toEqual({ ok: false, reason: "contributor" })
    expect(validateContribution({ ...base, providerID: "bad id" }, now)).toEqual({ ok: false, reason: "provider" })
    expect(validateContribution({ ...base, account: { key: "has space" }, throttle: {} }, now)).toEqual({ ok: false, reason: "account" })
    expect(validateContribution({ ...base, observedAt: now + 3_600_000, throttle: {} }, now)).toEqual({ ok: false, reason: "observed-at" })
    expect(validateContribution({ ...base, windows: Array.from({ length: 17 }, (_, i) => ({ id: `w${i}`, kind: "daily", usedPercent: 1, basis: "observed" })) }, now)).toEqual({ ok: false, reason: "too-many" })
    const r = validateContribution({ ...base, label: "Acme\u0000\nZ.ai usage reader with a very long name indeed", ttlMs: 10, throttle: { retryAfterMs: 5000 } }, now)
    expect(r.ok && [r.value.label, r.value.expiresAt - now, r.value.throttle]).toEqual(["Acme Z.ai usage reader with a very long", CONTRIBUTION_LIMITS.minTtlMs, { at: now, retryAfterMs: 5000 }])
    expect(validateWithdrawal({ contract: 1, contributor: "acme-zai" })).toEqual({ ok: true, value: { contributor: "acme-zai", providerID: undefined } })
    expect(validateWithdrawal({ contract: 1, contributor: "" })).toEqual({ ok: false, reason: "contributor" })
  })
})

describe("public snapshot", () => {
  const state: TelemetryState = {
    version: 2,
    revision: 7,
    capture: true,
    providers: [
      {
        providerID: "openrouter",
        account: { integrationID: "openrouter", key: "credential:cred_abc123", label: "Personal" },
        current: true,
        windows: [{ id: "openrouter:key-limit", kind: "monthly", usedPercent: 60, observedAt: now, source: "provider-endpoint", basis: "reported", resetBasis: "calculated", fields: ["data.limit"], status: "Error: sk-or-secret leaked" }],
        balances: [],
        throttle: { at: now, status: 429, retryAfterMs: 1000, message: "provider said something private" },
        updatedAt: now,
      },
    ],
    sources: [{ id: "endpoint:openrouter", tier: "endpoint", providerID: "openrouter", state: "error", reason: "http", detail: "HTTP 500 [redacted]", at: now }],
    seen: [{ providerID: "openrouter", responses: 3, frames: 0, matched: 0, lastAt: now, hints: ["x-secret-header"] }],
    settings: { endpoints: true, cli: true, cliOff: ["codex"], bridge: 'node "C:/Users/someone/.local/state/opencode-status-bar/claude-statusline-bridge.mjs"' },
  }

  test("carries figures only: no connection id, free text, error detail, field names, settings or seen headers", () => {
    const pub = toPublic(state)
    const text = JSON.stringify(pub)
    for (const leak of ["someone", "statusline", "cred_abc123", "sk-or-secret", "private", "redacted", "data.limit", "x-secret-header", "integrationID"]) expect(text).not.toContain(leak)
    expect(pub).toMatchObject({ contract: 1, revision: 7 })
    expect(pub.providers[0]!.account).toEqual({ id: opaque("openrouter\u0001credential:cred_abc123"), label: "Personal", current: true })
    expect(pub.providers[0]!.windows[0]).toMatchObject({ usedPercent: 60, basis: "reported", resetBasis: "calculated", status: undefined })
    expect(pub.providers[0]!.throttle).toEqual({ at: now, retryAfterMs: 1000 })
    expect(pub.sources[0]).toEqual({ id: "endpoint:openrouter", tier: "endpoint", providerID: "openrouter", label: undefined, state: "error", reason: "http", at: now, okAt: undefined, nextAt: undefined })
  })

  test("a documented status word is kept", () => {
    const pub = toPublic({ ...state, providers: [{ ...state.providers[0]!, windows: [{ ...state.providers[0]!.windows[0]!, status: "allowed_warning" }] }] })
    expect(pub.providers[0]!.windows[0]!.status).toBe("allowed_warning")
  })

  test("the consumer definition is the telemetry subset of the status-bar RPC", () => {
    expect(TelemetryRpc.id).toBe("status-bar")
    expect(Object.keys(TelemetryRpc.methods).sort()).toEqual(["publish", "telemetry", "withdraw"])
  })
})
