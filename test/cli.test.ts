import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AGY_MIN_VERSION, BRIDGE_FILE, CODEX_MIN_VERSION, CodexExchange, atLeast, claudeBridgeScript, codexWindows, parseAgyUsage, parseBridge, parseVersion } from "../src/core/cli"

const now = Date.UTC(2026, 11, 9, 12)
const fixedClock = () => now

/** Methods a usage read may send to the Codex app-server; anything else could start a thread or a turn. */
const CODEX_READS = new Set(["initialize", "initialized", "account/read", "account/rateLimits/read"])

describe("coding-agent CLIs", () => {
  test("versions: the first x.y.z in a version string, compared numerically", () => {
    expect(parseVersion("codex_cli_rs/0.174.0 (Windows 10.0.26200; x86_64) vscode/1.2")).toBe("0.174.0")
    expect(parseVersion("1.5.27\n")).toBe("1.5.27")
    expect(parseVersion("2.1.334 (Claude Code)")).toBe("2.1.334")
    expect(parseVersion(undefined)).toBeUndefined()
    expect(atLeast("0.174.0", CODEX_MIN_VERSION)).toBe(true)
    expect(atLeast("0.47.9", CODEX_MIN_VERSION)).toBe(false)
    expect(atLeast("1.5.22", AGY_MIN_VERSION)).toBe(true)
    expect(atLeast("1.5.21", AGY_MIN_VERSION)).toBe(false)
    expect(atLeast("1.10.0", "1.5.22")).toBe(true)
    expect(atLeast(undefined, "0.0.1")).toBe(false)
  })

  test("Codex exchange: reads only, in order, the reads sent only after a supported version answers", () => {
    const x = new CodexExchange({ version: "1.1.1" }, fixedClock)
    const sent = [...x.first()]
    expect(JSON.parse(sent[0]!)).toMatchObject({ id: 1, method: "initialize", params: { clientInfo: { name: "opencode-status-bar", version: "1.1.1" } } })
    expect(x.reply('{"method":"account/updated","params":{}}')).toEqual({ send: [], done: false })
    expect(x.reply("not json")).toEqual({ send: [], done: false })
    const after = x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    sent.push(...after.send)
    expect(sent.map(line => JSON.parse(line).method)).toEqual(["initialize", "initialized", "account/read"])
    const account = x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", email: "a@b.c", planType: "plus" }, userId: "user-1", workspaceRouting: { chatgptAccountId: "workspace-1" } } }))
    expect(account.done).toBe(false)
    sent.push(...account.send)
    expect(JSON.parse(sent.at(-1)!)).toEqual({ id: 3, method: "account/rateLimits/read", params: { excludeResetCreditDetails: true } })
    const end = x.reply(JSON.stringify({ id: 3, result: { accountId: "workspace-1", rateLimitsByLimitId: { codex: { planType: "pro", primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 1796590000 } } }, rateLimits: { primary: { usedPercent: 99 } } } }))
    expect(end.done).toBe(true)
    expect(sent.every(l => CODEX_READS.has((JSON.parse(l) as { method: string }).method))).toBe(true)
    const r = x.result()
    expect(r).toMatchObject({ reason: "ok", identity: '["workspace-1","user-1"]', plan: "Pro", version: "0.174.0" })
    // The `codex` bucket wins over the backward-compatible single view.
    expect(r.windows.map(w => [w.id, w.usedPercent, w.kind, w.resetsAt])).toEqual([["codex:primary", 3, "five-hour", 1796590000_000]])
  })

  test("Codex exchange: ignores an unsolicited quota response before an eligible account is confirmed", () => {
    const x = new CodexExchange({ version: "1" }, fixedClock)
    x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    expect(x.reply(JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: 88, windowDurationMins: 10080 } } } })).done).toBe(false)
    const account = x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", planType: "prolite" }, workspaceRouting: { chatgptAccountId: "acct-9" } } }))
    expect(account.done).toBe(false)
    expect(account.send).toHaveLength(1)
    expect(x.reply(JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: 52, windowDurationMins: 10080 } } } })).done).toBe(true)
    expect(x.result()).toMatchObject({ reason: "ok", plan: "Pro Lite" })
    expect(x.result().identity).toBeUndefined()
    expect(x.result().windows[0]?.usedPercent).toBe(52)
    // A signed-out answer after the limits still ends without figures.
    const out = new CodexExchange({ version: "1" }, fixedClock)
    out.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    out.reply(JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: 1 } } } }))
    out.reply(JSON.stringify({ id: 2, result: { account: null } }))
    expect(out.result().reason).toBe("not-signed-in")
  })

  test("Codex exchange: unsupported versions, unknown methods and signed-out CLIs end without figures", () => {
    const old = new CodexExchange({ version: "1" }, fixedClock)
    expect(old.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.40.0" } }))).toEqual({ send: [], done: true })
    expect(old.result()).toMatchObject({ reason: "version", version: "0.40.0" })
    const noAgent = new CodexExchange({ version: "1" }, fixedClock)
    expect(noAgent.reply(JSON.stringify({ id: 1, result: {} })).done).toBe(true)
    expect(noAgent.result().reason).toBe("version")
    const missing = new CodexExchange({ version: "1" }, fixedClock)
    missing.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.50.0" } }))
    const baseline = missing.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt" } } }))
    expect(JSON.parse(baseline.send.at(-1)!)).toEqual({ id: 3, method: "account/rateLimits/read" })
    expect(missing.reply(JSON.stringify({ id: 3, error: { code: -32601, message: "unknown" } })).done).toBe(true)
    expect(missing.result().reason).toBe("version")
    const out = new CodexExchange({ version: "1" }, fixedClock)
    out.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    expect(out.reply(JSON.stringify({ id: 2, result: { account: null, requiresOpenaiAuth: true } })).done).toBe(true)
    expect(out.result().reason).toBe("not-signed-in")
    expect(new CodexExchange({ version: "1" }, fixedClock).result().reason).toBe("unreadable")
    expect(codexWindows({}, now)).toEqual([])
  })

  test("agy usage --json (1.5.27 output shape): fractions left become calculated shares used; no reset time, no reset", () => {
    const stdout = JSON.stringify({
      conversation_id: "",
      status: "SUCCESS",
      num_turns: 0,
      duration_seconds: 0,
      command: {
        name: "usage",
        data: {
          groups: [
            { name: "Gemini Models", buckets: [{ id: "gemini-weekly", name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-16T16:11:09Z" }, { id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-12-09T21:11:09Z" }] },
            { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1 }, { id: "3p-5h", window: "5h", remaining_fraction: 0.4, disabled: true }] },
          ],
        },
      },
    })
    const r = parseAgyUsage(stdout, now)
    expect(r.reason).toBe("ok")
    expect(r.windows.map(w => [w.id, w.kind, w.scope, w.usedPercent, w.basis, w.resetsAt])).toEqual([
      ["antigravity:gemini:gemini-weekly", "weekly", "weekly_gemini", 25, "calculated", Date.UTC(2026, 11, 16, 16, 11, 9)],
      ["antigravity:gemini:gemini-5h", "five-hour", "5h_gemini", 0, "calculated", Date.UTC(2026, 11, 9, 21, 11, 9)],
      ["antigravity:claude-and-gpt:3p-weekly", "weekly", "weekly_claude-and-gpt", 0, "calculated", undefined],
    ])
  })

  test("agy usage --json: an answer that is not the usage command, or that took a turn, latches; junk is unreadable", () => {
    expect(parseAgyUsage(JSON.stringify({ num_turns: 1, command: { name: "usage" } }), now).reason).toBe("latched")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, command: { name: "chat" } }), now).reason).toBe("latched")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, response: "Gemini Models\tWeekly" }), now).reason).toBe("latched")
    expect(parseAgyUsage("not json", now).reason).toBe("unreadable")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, command: { name: "usage", data: { groups: [] } } }), now).reason).toBe("no-limit")
  })

  test("Codex preserves each named pool and keeps the individual budget separate from consumption windows", () => {
    const result = { rateLimitsByLimitId: {
      other: { primary: { usedPercent: 4, windowDurationMins: 300 }, individualLimit: { remainingPercent: 65, limit: 1800, remaining: 740 } },
      alternative: { primary: { usedPercent: 4, windowDurationMins: 300 } },
    }, rateLimits: { primary: { usedPercent: 99 } } }
    const windows = codexWindows(result, now)
    expect(windows.map(w => [w.id, w.usedPercent, w.kind])).toEqual([
      ["codex:other:primary", 4, "five-hour"], ["codex:other:individual-budget", 35, "budget"], ["codex:alternative:primary", 4, "five-hour"],
    ])
    expect(windows[1]).toMatchObject({ basis: "calculated", retrievedAt: now })
    expect(windows[1]?.limit).toBeUndefined()
    expect(windows[1]?.remaining).toBeUndefined()
  })

  test("Codex discards a differing workspace rather than assigning a rate result to the active user", () => {
    const x = new CodexExchange({ version: "1" }, fixedClock)
    x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", planType: "pro" }, userId: "01", workspaceRouting: { chatgptAccountId: "A" } } }))
    x.reply(JSON.stringify({ id: 3, result: { accountId: "B", rateLimits: { primary: { usedPercent: 4 } } } }))
    expect(x.result()).toMatchObject({ reason: "account-mismatch", windows: [] })
  })

  test("Codex dates evidence when its structured rate response arrives, after account identification", () => {
    let clock = now
    const x = new CodexExchange({ version: "1" }, () => clock)
    x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt" }, userId: "user-1", workspaceRouting: { chatgptAccountId: "A" } } }))
    clock += 700
    x.reply(JSON.stringify({ id: 3, result: { accountId: "A", rateLimits: { primary: { usedPercent: 4 } } } }))
    clock += 100
    expect(x.result().windows[0]).toMatchObject({ observedAt: now + 700, retrievedAt: now + 700 })
  })

  test("Codex leaves the active scope unknown if its own auth changes before the usage response", () => {
    const x = new CodexExchange({ version: "1" }, fixedClock)
    x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt" }, userId: "user-1", workspaceRouting: { chatgptAccountId: "A" } } }))
    expect(x.reply(JSON.stringify({ method: "account/updated", params: { authMode: null } })).done).toBe(true)
    expect(x.result()).toMatchObject({ reason: "account-mismatch", windows: [] })
  })

  test("AGY preserves a reported count without fabricating an allowance or reset and distinguishes same bucket IDs across groups", () => {
    const stdout = JSON.stringify({ num_turns: 0, status: "SUCCESS", command: { name: "usage", data: { groups: [
      { name: "Gemini", buckets: [{ id: "shared", window: "weekly", remaining_amount: 11 }] },
      { name: "Custom", buckets: [{ id: "shared", window: "weekly", remaining_fraction: 0.8 }, { id: "bad", remaining_fraction: 1.2 }] },
    ] } } })
    const result = parseAgyUsage(stdout, now)
    expect(result.windows.map(w => [w.id, w.remaining, w.usedPercent, w.resetsAt])).toEqual([
      ["antigravity:gemini:shared", 11, undefined, undefined], ["antigravity:custom:shared", undefined, 20, undefined],
    ])
  })

  test("Claude Code bridge file: figures as of Claude Code's last status line; anything else is unreadable", () => {
    const at = now - 60_000
    const r = parseBridge(JSON.stringify({ v: 1, at, version: "2.1.334", rate_limits: { five_hour: { used_percentage: 8.4, resets_at: 1796590000 }, seven_day: { used_percentage: 42 } } }))
    expect(r).toMatchObject({ reason: "ok", at, version: "2.1.334" })
    expect(r.windows.map(w => [w.id, w.kind, w.usedPercent, w.observedAt, w.resetsAt])).toEqual([
      ["claude-code:five_hour", "five-hour", 8.4, at, 1796590000_000],
      ["claude-code:seven_day", "weekly", 42, at, undefined],
    ])
    // An API-key or Bedrock session has no rate_limits: nothing to show.
    expect(parseBridge(JSON.stringify({ v: 1, at, rate_limits: {} })).reason).toBe("no-limit")
    expect(parseBridge(JSON.stringify({ v: 3, at })).reason).toBe("unreadable")
    expect(parseBridge("{").reason).toBe("unreadable")
  })

  test("the bridge script keeps only rate_limits and the version, prints nothing, and passes input to --then", () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-bridge-"))
    try {
      const script = join(dir, "bridge.mjs")
      writeFileSync(script, claudeBridgeScript())
      const reset = Math.floor(Date.now() / 1_000) + 3_600
      const week = reset + 86_400
      const input = JSON.stringify({ session_id: "secret-session", transcript_path: "/private/t.jsonl", cwd: "/private", model: { id: "m" }, version: "2.1.334", rate_limits: { five_hour: { used_percentage: 8, resets_at: reset, extra: 1 }, seven_day: { used_percentage: 42, resets_at: week } } })
      const plain = spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [script], { input, encoding: "utf8" })
      expect(plain.status).toBe(0)
      expect(plain.stdout).toBe("")
      const written = readFileSync(join(dir, BRIDGE_FILE), "utf8")
      expect(written).not.toContain("secret-session")
      expect(written).not.toContain("private")
      expect(JSON.parse(written)).toMatchObject({ v: 2, version: "2.1.334", rate_limits: { five_hour: { used_percentage: 8, resets_at: reset }, seven_day: { used_percentage: 42 } } })
      expect(JSON.parse(written).rate_limits.five_hour.extra).toBeUndefined()
      const chained = spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [script, "--then", "node", "-e", "\"process.stdin.on('data',d=>process.stdout.write(JSON.parse(d).model.id))\""], { input, encoding: "utf8" })
      expect(chained.stdout.trim()).toBe("m")
      // A refresh without figures (before the first response) leaves the last figures in place.
      const last = readFileSync(join(dir, BRIDGE_FILE), "utf8")
      const empty = spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [script], { input: JSON.stringify({ version: "2.1.334", model: { id: "m" } }), encoding: "utf8" })
      expect(empty.status).toBe(0)
      expect(readFileSync(join(dir, BRIDGE_FILE), "utf8")).toBe(last)
      spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [script], { input: "not json", encoding: "utf8" })
      expect(readFileSync(join(dir, BRIDGE_FILE), "utf8")).toBe(last)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
