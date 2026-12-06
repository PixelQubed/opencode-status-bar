import { describe, expect, test } from "bun:test"
import { SeenCounter } from "../src/core/seen"
import { parseSnapshot } from "../src/core/sources"

describe("seen counter", () => {
  test("counts responses and keeps only names of rate-limit-looking headers from unmatched ones", () => {
    const c = new SeenCounter()
    c.response("openai", ["content-type", "x-ratelimit-remaining-requests", "authorization", "set-cookie"], false, 1)
    c.response("openai", ["x-ratelimit-remaining-requests", "retry-after"], false, 2)
    c.response("anthropic", ["anthropic-ratelimit-unified-5h-utilization"], true, 3)
    const list = c.list()
    const openai = list.find(s => s.providerID === "openai")!
    expect(openai).toMatchObject({ responses: 2, matched: 0, lastAt: 2 })
    expect([...openai.hints].sort()).toEqual(["retry-after", "x-ratelimit-remaining-requests"])
    expect(list.find(s => s.providerID === "anthropic")).toMatchObject({ responses: 1, matched: 1, hints: [] })
  })
  test("frames are counted and the hint list is bounded", () => {
    const c = new SeenCounter()
    c.frame("openai", false, 1)
    c.response("p", Array.from({ length: 50 }, (_, i) => `x-limit-${i}`), false, 1)
    expect(c.list().find(s => s.providerID === "openai")!.frames).toBe(1)
    expect(c.list().find(s => s.providerID === "p")!.hints).toHaveLength(20)
  })
  test("the client parses the counters and an older snapshot without them as not reporting", () => {
    const withSeen = parseSnapshot({ version: 1, revision: 1, capture: true, providers: [], seen: [{ providerID: "openai", responses: 3, frames: 0, matched: 0, lastAt: 5, hints: ["x-ratelimit-limit"] }, { bad: 1 }] })
    expect(withSeen?.seen).toHaveLength(1)
    expect(parseSnapshot({ version: 1, revision: 1, capture: true, providers: [] })?.seen).toBeUndefined()
  })
})
