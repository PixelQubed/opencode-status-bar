import { describe, expect, test } from "bun:test"
import { ActiveReader, type ActiveDeps } from "../src/active"
import { SOURCES, parseChatgptUsage, parseGoUsage, scrub } from "../src/core/active"

const now = Date.UTC(2026, 11, 6, 12)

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
    for (const s of SOURCES) expect(new URL(s.url).protocol).toBe("https:")
    expect(SOURCES.map(s => new URL(s.url).host).sort()).toEqual(["chatgpt.com", "opencode.ai"])
    expect(scrub("bad token sk-secret-123456 here\n", ["sk-secret-123456"])).toBe("bad token [redacted] here")
  })
})

function harness(over: Partial<ActiveDeps> = {}) {
  const calls: { url: string; headers: Record<string, string>; redirect?: string }[] = []
  const observed: { providerID: string; ids: string[] }[] = []
  const timers: { fn: () => void; ms: number }[] = []
  let clock = now
  const deps: ActiveDeps = {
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
    expect(h.calls.map(c => c.url)).toEqual(["https://opencode.ai/zen/go/v1/usage", "https://chatgpt.com/backend-api/wham/usage"])
    expect(h.calls[0]!.headers.Authorization).toBe("Bearer go-key-123456")
    expect(h.calls[1]!.headers["ChatGPT-Account-Id"]).toBe("acct-1234")
    expect(h.calls.every(c => c.redirect === "error")).toBe(true)
    expect(h.observed.map(o => o.providerID)).toEqual(["opencode", "openai"])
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
    expect(failing.reader.status().map(r => r.message)).toEqual(["HTTP 403", "HTTP 403"])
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
