import { expect, test } from "bun:test"
import { createOwnedClaudeUsage, type OwnedClaudeQuery } from "./claude-owned-query"

const first = {}
const second = {}
const start = Date.UTC(2026, 11, 10, 12)
const reset = new Date(start + 18_000_000).toISOString()
const one = { five_hour: { utilization: 0, resets_at: reset } }
const other = { seven_day: { utilization: 26, resets_at: reset } }
const reply = (rate_limits: unknown) => ({ rate_limits_available: true, rate_limits, session: { account: "fixture-private", total_cost_usd: 12 }, behaviors: { raw: "fixture-private" } })

test("peek and unavailable owners never launch a Query, send a prompt or spend a usage control", async () => {
  const calls = { peek: 0, control: 0, launch: 0, prompt: 0 }
  const adapter = {
    current: undefined as OwnedClaudeQuery | undefined,
    peek() { calls.peek++; return this.current },
    launch() { calls.launch++; throw new Error("must not launch") },
    prompt() { calls.prompt++; throw new Error("must not prompt") },
  }
  const read = createOwnedClaudeUsage(() => adapter.peek(), () => start)
  expect(read.peek(first)).toBeUndefined()
  expect(await read.refresh(first)).toEqual({ status: "unavailable" })
  adapter.current = { binding: second, query: {}, state: "idle" }
  expect(await read.refresh(first)).toEqual({ status: "unavailable" })
  expect(await read.refresh(second)).toEqual({ status: "unavailable" })
  adapter.current = { binding: first, query: { async usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET() { calls.control++; return reply(one) } }, state: "busy" }
  expect(await read.refresh(first)).toEqual({ status: "unavailable" })
  expect(calls).toEqual({ peek: 5, control: 0, launch: 0, prompt: 0 })
})

test("an eligible owner gives one skipBehaviors control and repeated disjoint fields stay independently dated", async () => {
  const raw = [
    reply({ ...one, model_scoped: [{ display_name: "Fable", utilization: 34, resets_at: reset }, { display_name: "fixture-private", utilization: 30, resets_at: reset }], extra_usage: { is_enabled: true, monthly_limit: 5_000, used_credits: 250, utilization: 5, currency: "USD" } }),
    reply(other),
    reply(one),
    { rate_limits_available: false, rate_limits: null },
  ]
  const controls: unknown[] = []
  let now = start
  const owner: OwnedClaudeQuery = {
    binding: first, state: "idle", query: {
      async usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET(opts) {
        controls.push(opts)
        return raw.shift()
      },
    },
  }
  const read = createOwnedClaudeUsage(() => owner, () => now)
  const initial = await read.refresh(first)
  expect(initial).toMatchObject({ status: "ok", snapshot: {
    retrievedAt: start, windows: [{ id: "five_hour", usedPercent: 0, observedAt: start }, { id: "weekly:fable", usedPercent: 34, observedAt: start }],
    overage: { enabled: true, limitMinor: 5_000, usedMinor: 250, currency: "USD", observedAt: start },
  } })
  expect(JSON.stringify(initial)).not.toContain("fixture-private")
  now += 5_000
  expect(await read.refresh(first)).toMatchObject({ status: "ok", snapshot: {
    retrievedAt: now, windows: [{ id: "five_hour", observedAt: start }, { id: "weekly:fable", observedAt: start }, { id: "seven_day", usedPercent: 26, observedAt: now }],
  } })
  now += 5_000
  expect(await read.refresh(first)).toMatchObject({ status: "ok", snapshot: { retrievedAt: now } })
  expect(read.peek(first)?.windows.map(w => w.observedAt)).toEqual([start, start, start + 5_000])
  expect(await read.refresh(first)).toEqual({ status: "unavailable" })
  expect(read.peek(first)?.retrievedAt).toBe(now)
  expect(controls).toEqual(Array(4).fill({ skipBehaviors: true }))
})

test("concurrent readers share a control and changed binding or owner lifecycle rejects its answer", async () => {
  let complete!: (raw: unknown) => void
  let calls = 0
  const query = {
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET() {
      calls++
      return new Promise<unknown>(resolve => { complete = resolve })
    },
  }
  let owner: OwnedClaudeQuery | undefined = { query, binding: first, state: "idle" }
  const read = createOwnedClaudeUsage(() => owner, () => start)
  const initial = read.refresh(first)
  expect(read.refresh(first)).toBe(initial)
  await Promise.resolve()
  expect(calls).toBe(1)
  owner = { query, binding: second, state: "idle" }
  complete(reply(one))
  expect(await initial).toEqual({ status: "unavailable" })
  expect(read.peek(first)).toBeUndefined()
  expect(read.peek(second)).toBeUndefined()

  const closing = read.refresh(second)
  await Promise.resolve()
  owner = { query, binding: second, state: "retired" }
  complete(reply(other))
  expect(await closing).toEqual({ status: "unavailable" })
  expect(read.peek(second)).toBeUndefined()
  expect(calls).toBe(2)
})

test("a timeout never closes the live Query, doubles the request or admits its late payload", async () => {
  let complete!: (raw: unknown) => void
  const calls = { control: 0, close: 0 }
  const query = {
    usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET() {
      calls.control++
      return new Promise<unknown>(resolve => { complete = resolve })
    },
    close() { calls.close++ },
  }
  const owner: OwnedClaudeQuery = { query, binding: first, state: "idle" }
  const read = createOwnedClaudeUsage(() => owner, () => start, 5)
  const waiting = read.refresh(first)
  expect(await waiting).toEqual({ status: "timed-out" })
  expect(read.refresh(first)).toBe(waiting)
  complete(reply(one))
  await Promise.resolve()
  expect(read.peek(first)).toBeUndefined()
  expect(calls).toEqual({ control: 1, close: 0 })
})

test("owner failure is reported without raw SDK errors", async () => {
  const owner: OwnedClaudeQuery = {
    binding: first, state: "idle", query: {
      async usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET() { throw new Error("fixture-private") },
    },
  }
  const read = createOwnedClaudeUsage(() => owner, () => start)
  expect(await read.refresh(first)).toEqual({ status: "failed" })
  expect(read.peek(first)).toBeUndefined()
})
