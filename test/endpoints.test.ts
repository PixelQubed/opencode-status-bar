import { describe, expect, test } from "bun:test"
import { ENDPOINTS, openRouterReset, parseDeepSeekBalance, parseGoUsage, parseMoonshotBalance, parseOpenRouterKey, parseVercelCredits, sameHost, scrub } from "../src/core/endpoints"

// Saturday 5 December 2026, 12:00 UTC.
const now = Date.UTC(2026, 11, 5, 12)

describe("documented endpoints", () => {
  test("every endpoint is a fixed HTTPS address on its provider's own host", () => {
    for (const e of ENDPOINTS) {
      const url = new URL(e.url)
      expect(url.protocol).toBe("https:")
      expect(e.hosts).toContain(url.hostname)
    }
    expect(ENDPOINTS.map(e => new URL(e.url).hostname).sort()).toEqual(["ai-gateway.vercel.sh", "api.deepseek.com", "api.moonshot.ai", "opencode.ai", "openrouter.ai"])
    // The retired private ChatGPT endpoint is gone.
    expect(JSON.stringify(ENDPOINTS)).not.toContain("chatgpt.com")
  })

  test("Go usage keeps OpenCode's own window ids and percentages, reported", () => {
    const { windows } = parseGoUsage({ usage: { rolling: { percent: 12, status: "ok", resetsAt: "2026-12-06T17:00:00Z" }, weekly: { percent: 100, status: "rate-limited" }, junk: 1 } }, now)
    expect(windows.map(x => x.id)).toEqual(["opencode-go:rolling", "opencode-go:weekly"])
    expect(windows[0]).toMatchObject({ usedPercent: 12, kind: "rolling", resetsAt: Date.UTC(2026, 11, 6, 17), source: "provider-endpoint", basis: "reported" })
    expect(windows[1]).toMatchObject({ usedPercent: 100, limited: true })
    expect(parseGoUsage(null, now).windows).toEqual([])
  })

  test("OpenRouter: a key limit with its documented reset; an unlimited key has nothing to show", () => {
    const { windows } = parseOpenRouterKey({ data: { label: "x", limit: 20, limit_remaining: 5, limit_reset: "weekly", usage: 15 } }, now)
    expect(windows[0]).toMatchObject({ id: "openrouter:key-limit", kind: "weekly", limit: 20, remaining: 5, usedPercent: 75, unit: "usd", basis: "reported", resetBasis: "calculated" })
    // Weeks run Monday to Sunday, resetting at midnight UTC: Monday 7 December.
    expect(windows[0]!.resetsAt).toBe(Date.UTC(2026, 11, 7))
    expect(parseOpenRouterKey({ data: { limit: null, usage: 3 } }, now)).toEqual({ windows: [], balances: [], empty: "no-limit" })
    const spent = parseOpenRouterKey({ data: { limit: 10, limit_remaining: -1, limit_reset: null } }, now).windows[0]!
    expect(spent).toMatchObject({ kind: "budget", remaining: 0, limited: true, usedPercent: 100 })
    expect(spent.resetsAt).toBeUndefined()
  })

  test("OpenRouter resets: midnight UTC daily, Monday weekly, the first monthly", () => {
    expect(openRouterReset("daily", now)).toBe(Date.UTC(2026, 11, 6))
    expect(openRouterReset("weekly", Date.UTC(2026, 11, 7, 0, 0, 1))).toBe(Date.UTC(2026, 11, 14))
    expect(openRouterReset("monthly", now)).toBe(Date.UTC(2027, 0, 1))
    expect(openRouterReset("yearly", now)).toBeUndefined()
  })

  test("balances are money, never a percentage", () => {
    const deepseek = parseDeepSeekBalance({ is_available: true, balance_infos: [{ currency: "CNY", total_balance: "110.00", granted_balance: "10.00", topped_up_balance: "100.00" }, { currency: "usd", total_balance: "1" }] }, now)
    expect(deepseek.windows).toEqual([])
    expect(deepseek.balances.map(b => [b.id, b.amount, b.currency, b.exhausted])).toEqual([["deepseek:CNY", 110, "CNY", undefined]])
    expect(parseDeepSeekBalance({ is_available: false, balance_infos: [{ currency: "USD", total_balance: "0.00" }] }, now).balances[0]!.exhausted).toBe(true)
    expect(parseMoonshotBalance({ code: 0, data: { available_balance: 49.58894, voucher_balance: 46.58893, cash_balance: 3.00001 } }, now).balances[0]).toMatchObject({ amount: 49.58894, currency: "USD" })
    expect(parseVercelCredits({ balance: "95.50", total_used: "4.50" }, now).balances[0]).toMatchObject({ id: "vercel:credits", amount: 95.5, currency: "USD", basis: "reported" })
    expect(parseVercelCredits({}, now).balances).toEqual([])
  })

  test("a provider configured for another host is not read with this endpoint", () => {
    expect(sameHost(undefined, ["api.moonshot.ai"])).toBe(true)
    expect(sameHost("https://api.moonshot.ai/v1", ["api.moonshot.ai"])).toBe(true)
    expect(sameHost("https://api.moonshot.cn/v1", ["api.moonshot.ai"])).toBe(false)
    expect(sameHost("http://api.moonshot.ai/v1", ["api.moonshot.ai"])).toBe(false)
    expect(sameHost("not a url", ["api.moonshot.ai"])).toBe(false)
  })

  test("scrubbing removes the secret and anything that looks like a bearer token", () => {
    expect(scrub("bad token sk-secret-123456 here\n", ["sk-secret-123456"])).toBe("bad token [redacted] here")
    expect(scrub("Authorization: abcdefghijklmnop failed", [])).toBe("Authorization [redacted] failed")
  })
})
