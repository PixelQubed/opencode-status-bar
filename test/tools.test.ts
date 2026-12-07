import { describe, expect, test } from "bun:test"
import { TOOLS, codexAnswered, parseAgyUsage, parseCodexLimits } from "../src/core/tools"

const now = Date.UTC(2026, 11, 6, 12)

// A real output, captured from `agy usage --json` on 2026-12-06.
const AGY = JSON.stringify({ status: "SUCCESS", num_turns: 0, command: { name: "usage", data: { groups: [
  { name: "Gemini Models", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-13T16:11:44Z" }, { id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-12-06T21:11:44Z" }] },
  { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] },
] } } })

const CODEX = [
  '{"id":1,"result":{"userAgent":"codex/1.0"}}',
  "a log line that is not json",
  '{"id":2,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":27,"windowDurationMins":300,"resetsAt":1796590000},"secondary":{"usedPercent":61,"windowDurationMins":10080,"resetsAt":1796860800000}}}}',
].join("\n")

describe("local tools", () => {
  test("only the Codex and Antigravity CLIs; the Claude usage command is retired", () => {
    expect(TOOLS.map(t => t.id).sort()).toEqual(["antigravity", "codex"])
    expect(JSON.stringify(TOOLS)).not.toContain("/usage")
  })
  test("agy usage: remaining fractions become exact used percentages (calculated), a zero epoch is no reset", () => {
    const { windows, latch } = parseAgyUsage(AGY, now)
    expect(latch).toBeUndefined()
    expect(windows.map(w => [w.id, w.usedPercent, w.kind, w.scope, w.basis, w.source])).toEqual([
      ["antigravity:gemini-weekly", 25, "weekly", "weekly_gemini", "calculated", "local-tool"],
      ["antigravity:gemini-5h", 0, "five-hour", "5h_gemini", "calculated", "local-tool"],
      ["antigravity:3p-weekly", 0, "weekly", "weekly_claude-and-gpt", "calculated", "local-tool"],
    ])
    expect(windows[0]!.resetsAt).toBe(Date.UTC(2026, 11, 13, 16, 11, 44))
    expect(windows[2]!.resetsAt).toBeUndefined()
  })
  test("an answer that was a model turn is latched, never read as usage", () => {
    expect(parseAgyUsage(JSON.stringify({ num_turns: 2, command: { name: "usage" } }), now).latch).toBe("model-turn")
    expect(parseAgyUsage("not json", now)).toEqual({ windows: [] })
  })
  test("codex app-server: the same window ids as the headers, resets in seconds or milliseconds", () => {
    const { windows } = parseCodexLimits(CODEX, now)
    expect(windows.map(w => [w.id, w.usedPercent, w.kind, w.windowSeconds, w.basis])).toEqual([
      ["openai-codex:primary", 27, "five-hour", 18000, "reported"],
      ["openai-codex:secondary", 61, "weekly", 604800, "reported"],
    ])
    expect(windows[0]!.resetsAt).toBe(1796590000 * 1000)
    expect(windows[1]!.resetsAt).toBe(1796860800000)
  })
  test("the codex answer is recognised by its id only, and an error or silence yields nothing", () => {
    expect(codexAnswered(CODEX.split("\n")[0]!)).toBe(false)
    expect(codexAnswered(CODEX)).toBe(true)
    expect(parseCodexLimits('{"id":2,"error":{"message":"not signed in"}}', now).windows).toEqual([])
    expect(parseCodexLimits("", now).windows).toEqual([])
  })
  test("codex speaks the documented handshake", () => {
    const codex = TOOLS.find(t => t.id === "codex")!
    expect(codex.args).toEqual(["app-server", "--listen", "stdio://"])
    expect(codex.input!.map(l => JSON.parse(l).method)).toEqual(["initialize", "initialized", "account/rateLimits/read"])
  })
})
