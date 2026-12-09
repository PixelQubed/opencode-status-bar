import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { AGY_MIN_VERSION, BRIDGE_FILE, CODEX_MIN_VERSION, CodexExchange, atLeast, claudeBridgeScript, codexWindows, parseAgyUsage, parseBridge, parseVersion } from "../src/core/cli"

const now = Date.UTC(2026, 11, 9, 12)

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
    const x = new CodexExchange({ version: "1.1.1" }, now)
    const sent = [...x.first()]
    expect(JSON.parse(sent[0]!)).toMatchObject({ id: 1, method: "initialize", params: { clientInfo: { name: "opencode-status-bar", version: "1.1.1" } } })
    expect(x.reply('{"method":"account/updated","params":{}}')).toEqual({ send: [], done: false })
    expect(x.reply("not json")).toEqual({ send: [], done: false })
    const after = x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    sent.push(...after.send)
    expect(x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", email: "a@b.c", planType: "plus" }, userId: "user-1" } })).done).toBe(false)
    const end = x.reply(JSON.stringify({ id: 3, result: { rateLimitsByLimitId: { codex: { planType: "pro", primary: { usedPercent: 3, windowDurationMins: 300, resetsAt: 1796590000 } } }, rateLimits: { primary: { usedPercent: 99 } } } }))
    expect(end.done).toBe(true)
    expect(sent.every(l => CODEX_READS.has((JSON.parse(l) as { method: string }).method))).toBe(true)
    const r = x.result()
    expect(r).toMatchObject({ reason: "ok", identity: "user-1", plan: "Pro", version: "0.174.0" })
    // The `codex` bucket wins over the backward-compatible single view.
    expect(r.windows.map(w => [w.id, w.usedPercent, w.kind, w.resetsAt])).toEqual([["codex:primary", 3, "five-hour", 1796590000_000]])
  })

  test("Codex exchange: the limits answer arriving before the account answer waits for it", () => {
    const x = new CodexExchange({ version: "1" }, now)
    x.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    expect(x.reply(JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: 88, windowDurationMins: 10080 } } } })).done).toBe(false)
    expect(x.reply(JSON.stringify({ id: 2, result: { account: { type: "chatgpt", planType: "prolite" }, workspaceRouting: { chatgptAccountId: "acct-9" } } })).done).toBe(true)
    expect(x.result()).toMatchObject({ reason: "ok", identity: "acct-9", plan: "Pro Lite" })
    // A signed-out answer after the limits still ends without figures.
    const out = new CodexExchange({ version: "1" }, now)
    out.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    out.reply(JSON.stringify({ id: 3, result: { rateLimits: { primary: { usedPercent: 1 } } } }))
    out.reply(JSON.stringify({ id: 2, result: { account: null } }))
    expect(out.result().reason).toBe("not-signed-in")
  })

  test("Codex exchange: unsupported versions, unknown methods and signed-out CLIs end without figures", () => {
    const old = new CodexExchange({ version: "1" }, now)
    expect(old.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.40.0" } }))).toEqual({ send: [], done: true })
    expect(old.result()).toMatchObject({ reason: "version", version: "0.40.0" })
    const noAgent = new CodexExchange({ version: "1" }, now)
    expect(noAgent.reply(JSON.stringify({ id: 1, result: {} })).done).toBe(true)
    expect(noAgent.result().reason).toBe("version")
    const missing = new CodexExchange({ version: "1" }, now)
    missing.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.50.0" } }))
    missing.reply(JSON.stringify({ id: 2, error: { code: -32601, message: "unknown" } }))
    expect(missing.reply(JSON.stringify({ id: 3, error: { code: -32601, message: "unknown" } })).done).toBe(true)
    expect(missing.result().reason).toBe("version")
    const out = new CodexExchange({ version: "1" }, now)
    out.reply(JSON.stringify({ id: 1, result: { userAgent: "codex_cli_rs/0.174.0" } }))
    expect(out.reply(JSON.stringify({ id: 2, result: { account: null, requiresOpenaiAuth: true } })).done).toBe(true)
    expect(out.result().reason).toBe("not-signed-in")
    expect(new CodexExchange({ version: "1" }, now).result().reason).toBe("unreadable")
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
      ["antigravity:gemini-weekly", "weekly", "weekly_gemini", 25, "calculated", Date.UTC(2026, 11, 16, 16, 11, 9)],
      ["antigravity:gemini-5h", "five-hour", "5h_gemini", 0, "calculated", Date.UTC(2026, 11, 9, 21, 11, 9)],
      ["antigravity:3p-weekly", "weekly", "weekly_claude-and-gpt", 0, "calculated", undefined],
    ])
  })

  test("agy usage --json: an answer that is not the usage command, or that took a turn, latches; junk is unreadable", () => {
    expect(parseAgyUsage(JSON.stringify({ num_turns: 1, command: { name: "usage" } }), now).reason).toBe("latched")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, command: { name: "chat" } }), now).reason).toBe("latched")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, response: "Gemini Models\tWeekly" }), now).reason).toBe("latched")
    expect(parseAgyUsage("not json", now).reason).toBe("unreadable")
    expect(parseAgyUsage(JSON.stringify({ num_turns: 0, command: { name: "usage", data: { groups: [] } } }), now).reason).toBe("no-limit")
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
    expect(parseBridge(JSON.stringify({ v: 2, at })).reason).toBe("unreadable")
    expect(parseBridge("{").reason).toBe("unreadable")
  })

  test("the bridge script keeps only rate_limits and the version, prints nothing, and passes input to --then", () => {
    const dir = mkdtempSync(join(tmpdir(), "osb-bridge-"))
    try {
      const script = join(dir, "bridge.mjs")
      writeFileSync(script, claudeBridgeScript())
      const input = JSON.stringify({ session_id: "secret-session", transcript_path: "/private/t.jsonl", cwd: "/private", model: { id: "m" }, version: "2.1.334", rate_limits: { five_hour: { used_percentage: 8, resets_at: 1796590000, extra: 1 }, seven_day: { used_percentage: 42, resets_at: 1796860800 } } })
      const plain = spawnSync(process.execPath.includes("bun") ? "node" : process.execPath, [script], { input, encoding: "utf8" })
      expect(plain.status).toBe(0)
      expect(plain.stdout).toBe("")
      const written = readFileSync(join(dir, BRIDGE_FILE), "utf8")
      expect(written).not.toContain("secret-session")
      expect(written).not.toContain("private")
      expect(JSON.parse(written)).toMatchObject({ v: 1, version: "2.1.334", rate_limits: { five_hour: { used_percentage: 8, resets_at: 1796590000 }, seven_day: { used_percentage: 42 } } })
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
