import { describe, expect, test } from "bun:test"
import { ActiveReader, type ActiveDeps } from "../src/active"
import { SOURCES, parseAgyUsage, parseChatgptUsage, parseClaudeUsage, parseCodexLimits, codexAnswered, parseGoUsage, resetFromText, scrub, type HttpSource } from "../src/core/active"

const now = Date.UTC(2026, 11, 6, 12)

// Real outputs, captured from `agy usage --json` and `claude -p /usage --output-format json` on 2026-12-06.
const AGY = JSON.stringify({ status: "SUCCESS", num_turns: 0, command: { name: "usage", data: { groups: [
  { name: "Gemini Models", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-13T16:11:44Z" }, { id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-12-06T21:11:44Z" }] },
  { name: "Claude and GPT models", buckets: [{ id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" }] },
] } } })
const CLAUDE = JSON.stringify({ type: "result", local_command: "usage", num_turns: 0, result: "You are currently using your subscription to power your Claude Code usage\n\nCurrent session: 6% used · resets Dec 6, 8:29pm (Europe/London)\nCurrent week (all models): 14% used · resets Dec 9, 11:59pm (Europe/London)\nCurrent week (Fable): 0% used · resets Dec 9, 11:59pm (Europe/London)\n\nWhat's contributing to your usage?" })

describe("parsing", () => {
  test("Go usage becomes rolling, weekly and monthly windows with the provider's own percentages", () => {
    const w = parseGoUsage({ usage: { rolling: { percent: 12, status: "ok", resetsAt: "2026-12-06T17:00:00Z" }, weekly: { percent: 100, status: "rate-limited" }, junk: 1 } }, now)
    expect(w.map(x => x.id)).toEqual(["opencode-go:rolling", "opencode-go:weekly"])
    expect(w[0]).toMatchObject({ usedPercent: 12, kind: "rolling", resetsAt: Date.UTC(2026, 11, 6, 17), source: "provider-usage" })
    expect(w[1]).toMatchObject({ usedPercent: 100, limited: true })
    expect(parseGoUsage({}, now)).toEqual([])
    expect(parseGoUsage(null, now)).toEqual([])
  })
  test("ChatGPT usage reuses the header window ids so a read and a response replace each other", () => {
    const w = parseChatgptUsage({ rate_limit: { primary_window: { used_percent: 31, limit_window_seconds: 18000, reset_after_seconds: 600 }, secondary_window: { used_percent: 8, limit_window_seconds: 604800, reset_at: Math.floor(now / 1000) + 3600 } } }, now)
    expect(w.map(x => x.id)).toEqual(["openai-codex:primary", "openai-codex:secondary"])
    expect(w[0]).toMatchObject({ kind: "five-hour", usedPercent: 31, resetsAt: now + 600_000 })
    expect(w[1]).toMatchObject({ kind: "weekly", usedPercent: 8 })
  })
  test("every source is https on a fixed host, and scrubbing removes a secret", () => {
    const http = SOURCES.filter((s): s is HttpSource => s.kind === "http")
    for (const s of http) expect(new URL(s.url).protocol).toBe("https:")
    expect(http.map(s => new URL(s.url).host).sort()).toEqual(["chatgpt.com", "opencode.ai"])
    expect(SOURCES.filter(s => s.kind === "command").map(s => s.id).sort()).toEqual(["antigravity", "claude", "codex"])
    expect(scrub("bad token sk-secret-123456 here\n", ["sk-secret-123456"])).toBe("bad token [redacted] here")
  })
})

function harness(over: Partial<ActiveDeps> = {}) {
  const calls: { url: string; headers: Record<string, string>; redirect?: string }[] = []
  const observed: { providerID: string; ids: string[] }[] = []
  const timers: { fn: () => void; ms: number }[] = []
  let clock = now
  const deps: ActiveDeps = {
    present: async () => ({}),
    binary: () => "tool",
    run: async (_file, args) => (args[0] === "--version" ? "2.1.334 (Claude Code)" : args[0] === "usage" ? AGY : CLAUDE),
    credential: async id => (id === "opencode-go" ? { type: "key", secret: "go-key-123456" } : id === "openai" ? { type: "oauth", secret: "oauth-access-123456", expires: now + 3_600_000, metadata: { accountId: "acct-1234" } } : undefined),
    fetch: async (url, init) => {
      calls.push({ url, headers: init.headers as Record<string, string>, redirect: init.redirect })
      const body = url.includes("zen/go") ? { usage: { rolling: { percent: 5 } } } : { rate_limit: { primary_window: { used_percent: 9, limit_window_seconds: 18000 } } }
      return new Response(JSON.stringify(body), { status: 200 })
    },
    now: () => clock,
    observe: (providerID, windows) => void observed.push({ providerID, ids: windows.map(w => w.id) }),
    changed: () => undefined,
    setTimeout: (fn, ms) => (timers.push({ fn, ms }), timers.length),
    clearTimeout: () => undefined,
    ...over,
  }
  return { reader: new ActiveReader(deps), calls, observed, timers, advance: (ms: number) => (clock += ms) }
}

describe("command parsers", () => {
  test("agy usage: remaining fractions become exact used percentages, a zero epoch is no reset", () => {
    const { windows, latch } = parseAgyUsage(AGY, now)
    expect(latch).toBeUndefined()
    expect(windows.map(w => [w.id, w.usedPercent, w.kind, w.scope])).toEqual([
      ["antigravity:gemini-weekly", 25, "weekly", "weekly_gemini"],
      ["antigravity:gemini-5h", 0, "five-hour", "5h_gemini"],
      ["antigravity:3p-weekly", 0, "weekly", "weekly_claude-and-gpt"],
    ])
    expect(windows[0]!.resetsAt).toBe(Date.UTC(2026, 11, 13, 16, 11, 44))
    expect(windows[2]!.resetsAt).toBeUndefined()
  })
  test("claude /usage: session, week and a model's week, with header-compatible ids", () => {
    const { windows, latch } = parseClaudeUsage(CLAUDE, now)
    expect(latch).toBeUndefined()
    expect(windows.map(w => [w.id, w.usedPercent, w.kind])).toEqual([
      ["anthropic-unified:5h", 6, "five-hour"],
      ["anthropic-unified:7d", 14, "weekly"],
      ["anthropic-unified:7d_fable", 0, "weekly"],
    ])
    // London is UTC+0 in December: 8:29pm on 6 December.
    expect(windows[0]!.resetsAt).toBe(Date.UTC(2026, 11, 6, 20, 29))
    expect(windows[1]!.resetsAt).toBe(Date.UTC(2026, 11, 9, 23, 59))
  })
  test("an answer that was a model turn is latched, never read as usage", () => {
    expect(parseClaudeUsage(JSON.stringify({ type: "result", num_turns: 1, result: "hello" }), now).latch).toBeDefined()
    expect(parseClaudeUsage(JSON.stringify({ local_command: "usage", num_turns: 1, result: "x" }), now).latch).toBeDefined()
    expect(parseAgyUsage(JSON.stringify({ num_turns: 2, command: { name: "usage" } }), now).latch).toBeDefined()
    expect(parseAgyUsage("not json", now)).toEqual({ windows: [] })
  })
  test("reset text forms", () => {
    expect(resetFromText("Dec 6, 8:29pm (Europe/London)", now)).toBe(Date.UTC(2026, 11, 6, 20, 29))
    expect(resetFromText("8:29pm (UTC)", now)).toBe(Date.UTC(2026, 11, 6, 20, 29))
    expect(resetFromText("1:00am (UTC)", now)).toBe(Date.UTC(2026, 11, 7, 1, 0))
    expect(resetFromText("Dec 6 at 1:30pm (Europe/Rome)", now)).toBe(Date.UTC(2026, 11, 6, 12, 30))
    expect(resetFromText("Feb 1, 9am (UTC)", now)).toBeUndefined()
    expect(resetFromText("soon", now)).toBeUndefined()
  })
})

const CODEX = [
  '{"id":1,"result":{"userAgent":"codex/1.0"}}',
  "a log line that is not json",
  '{"id":2,"result":{"rateLimits":{"limitId":"codex","primary":{"usedPercent":27,"windowDurationMins":300,"resetsAt":1796590000},"secondary":{"usedPercent":61,"windowDurationMins":10080,"resetsAt":1796860800000}}}}',
].join("\n")

describe("codex app-server", () => {
  test("rate limits become the same window ids as the headers, with resets in seconds or milliseconds", () => {
    const { windows } = parseCodexLimits(CODEX, now)
    expect(windows.map(w => [w.id, w.usedPercent, w.kind, w.windowSeconds])).toEqual([
      ["openai-codex:primary", 27, "five-hour", 18000],
      ["openai-codex:secondary", 61, "weekly", 604800],
    ])
    expect(windows[0]!.resetsAt).toBe(1796590000 * 1000)
    expect(windows[1]!.resetsAt).toBe(1796860800000)
  })
  test("the answer is recognised by its id only, and an error or silence yields nothing", () => {
    expect(codexAnswered(CODEX.split("\n")[0]!)).toBe(false)
    expect(codexAnswered(CODEX)).toBe(true)
    expect(parseCodexLimits('{"id":2,"error":{"message":"not signed in"}}', now).windows).toEqual([])
    expect(parseCodexLimits("", now).windows).toEqual([])
  })
  test("it runs only as a fallback, speaks the documented handshake, and ignores the provider's own key setting", async () => {
    const seen: { args: string[]; input?: readonly string[] }[] = []
    const make = (chatgpt: () => Response) =>
      harness({
        fetch: async () => chatgpt(),
        present: async () => ({ settings: { apiKey: "x" } }),
        run: async (_f, args, _e, io) => (seen.push({ args: [...args], input: io?.input }), io?.input ? CODEX : args[0] === "--version" ? "2.1.334" : args[0] === "usage" ? AGY : CLAUDE),
      })
    const failing = make(() => new Response("no", { status: 401 }))
    failing.reader.setEnabled(true)
    failing.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 5))
    const call = seen.find(c => c.input)!
    expect(call.args).toEqual(["app-server", "--listen", "stdio://"])
    expect(call.input!.map(l => JSON.parse(l).method)).toEqual(["initialize", "initialized", "account/rateLimits/read"])
    expect(failing.reader.status().find(r => r.id === "codex")).toMatchObject({ state: "ok" })
    expect(failing.observed.some(o => o.providerID === "openai")).toBe(true)
    seen.length = 0
    const working = make(() => new Response(JSON.stringify({ rate_limit: { primary_window: { used_percent: 5, limit_window_seconds: 18000, reset_at: 1796590000 } } })))
    working.reader.setEnabled(true)
    working.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 5))
    expect(seen.some(c => c.input)).toBe(false)
    expect(working.reader.status().find(r => r.id === "codex")).toMatchObject({ state: "none" })
  })
  test("a failed direct read is enough to try the CLI, even when the provider lookup finds nothing", async () => {
    const h = harness({
      fetch: async () => new Response("no", { status: 401 }),
      present: async () => undefined,
      run: async (_f, args, _e, io) => (io?.input ? CODEX : args[0] === "--version" ? "2.1.334" : args[0] === "usage" ? AGY : CLAUDE),
    })
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 5))
    expect(h.reader.status().find(r => r.id === "codex")).toMatchObject({ state: "ok" })
  })
})

describe("command reader", () => {
  test("runs each command source once with no shell, records windows under the provider and checks the version", async () => {
    const runs: string[][] = []
    const h = harness({ run: async (_f, args) => (runs.push([...args]), args[0] === "--version" ? "2.1.334 (Claude Code)" : args[0] === "usage" ? AGY : CLAUDE) })
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(runs[0]).toEqual(["--version"])
    expect(runs.some(a => a[0] === "-p" && a[1] === "/usage")).toBe(true)
    expect(runs.some(a => a[0] === "usage" && a[1] === "--json")).toBe(true)
    expect(h.observed.map(o => o.providerID).sort()).toEqual(["antigravity-acp", "claude-agent", "openai", "opencode"])
    expect(h.reader.status().filter(r => r.state === "ok")).toHaveLength(4)
  })
  test("skips a provider that is not in use, a missing tool, an old version, and a provider with its own key", async () => {
    const absent = harness({ present: async () => undefined })
    absent.reader.setEnabled(true)
    absent.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(absent.reader.status().find(r => r.id === "claude")).toMatchObject({ state: "none", message: "Provider not in use" })
    const missing = harness({ binary: () => undefined })
    missing.reader.setEnabled(true)
    missing.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(missing.reader.status().find(r => r.id === "antigravity")).toMatchObject({ state: "none" })
    const old = harness({ run: async (_f, args) => (args[0] === "--version" ? "2.0.9" : AGY) })
    old.reader.setEnabled(true)
    old.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(old.reader.status().find(r => r.id === "claude")!.message).toContain("too old")
    const own = harness({ present: async id => (id === "claude-agent" ? { settings: { apiKey: "x" } } : {}) })
    own.reader.setEnabled(true)
    own.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(own.reader.status().find(r => r.id === "claude")!.state).toBe("none")
  })
  test("a command that answers with a model turn is latched off for good and never run again", async () => {
    let claudeRuns = 0
    const h = harness({
      run: async (_f, args) => {
        if (args[0] === "--version") return "2.1.334"
        if (args[0] === "-p") {
          claudeRuns++
          return JSON.stringify({ type: "result", num_turns: 1, result: "a model said this" })
        }
        return AGY
      },
    })
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(h.reader.status().find(r => r.id === "claude")!.message).toContain("model turn")
    h.advance(61_000)
    await h.reader.refresh()
    expect(claudeRuns).toBe(1)
  })
})

describe("active reader", () => {
  test("does nothing until switched on", async () => {
    const h = harness()
    await h.reader.refresh()
    expect(h.calls).toHaveLength(0)
    expect(h.timers).toHaveLength(0)
  })
  test("reads each source once with its own credential, refusing redirects, then schedules five minutes ahead", async () => {
    const h = harness()
    h.reader.setEnabled(true)
    expect(h.timers[0]!.ms).toBe(2_000)
    h.timers[0]!.fn()
    await h.reader.refresh()
    await new Promise(r => setTimeout(r, 0))
    expect(h.calls.map(c => c.url).sort()).toEqual(["https://chatgpt.com/backend-api/wham/usage", "https://opencode.ai/zen/go/v1/usage"])
    expect(h.calls[0]!.headers.Authorization).toBe("Bearer go-key-123456")
    expect(h.calls[1]!.headers["ChatGPT-Account-Id"]).toBe("acct-1234")
    expect(h.calls.every(c => c.redirect === "error")).toBe(true)
    expect(h.observed.map(o => o.providerID)).toEqual(expect.arrayContaining(["opencode", "openai"]))
    expect(h.timers.at(-1)!.ms).toBe(5 * 60_000)
    expect(JSON.stringify(h.reader.status())).not.toContain("go-key-123456")
  })
  test("a wrong credential type, an expired sign-in and an HTTP error are reported, never guessed around", async () => {
    const h = harness({
      credential: async id => (id === "opencode-go" ? { type: "oauth", secret: "x-secret-123456" } : { type: "oauth", secret: "old-secret-123456", expires: now - 1 }),
    })
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    const s = h.reader.status()
    expect(s.find(r => r.id === "opencode-go")).toMatchObject({ state: "none" })
    expect(s.find(r => r.id === "chatgpt")).toMatchObject({ state: "error" })
    expect(h.calls).toHaveLength(0)
    const failing = harness({ fetch: async () => new Response("no", { status: 403 }) })
    failing.reader.setEnabled(true)
    failing.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(failing.reader.status().filter(r => r.id === "opencode-go" || r.id === "chatgpt").map(r => r.message)).toEqual(["HTTP 403", "HTTP 403"])
  })
  test("a thrown error never leaks the secret, and switching off clears results and stops the timer", async () => {
    const h = harness({ fetch: async (_url, init) => { throw new Error(`connect failed for ${(init.headers as Record<string, string>).Authorization}`) } })
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    expect(JSON.stringify(h.reader.status())).not.toContain("go-key-123456")
    expect(JSON.stringify(h.reader.status())).not.toContain("oauth-access-123456")
    h.reader.setEnabled(false)
    expect(h.reader.status()).toEqual([])
  })
  test("manual refresh is limited to once a minute", async () => {
    const h = harness()
    h.reader.setEnabled(true)
    h.timers[0]!.fn()
    await new Promise(r => setTimeout(r, 0))
    const first = h.calls.length
    await h.reader.refresh()
    expect(h.calls.length).toBe(first)
    h.advance(61_000)
    await h.reader.refresh()
    expect(h.calls.length).toBe(first * 2)
  })
})
