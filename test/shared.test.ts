import { describe, expect, test } from "bun:test"
import { sharedValue, type ChannelLike, type Env, type LockManagerLike } from "../src/core/shared"

/** A browser in memory: windows share one lock manager (FIFO per name) and one channel hub. */
function world() {
  let clock = 1_000_000
  const timers: { at: number; run: () => void; id: number }[] = []
  let timerId = 0
  const queues = new Map<string, { run: () => Promise<unknown>; signal?: AbortSignal; resolve: () => void }[]>()
  const held = new Set<string>()
  const channels = new Map<string, Set<ChannelLike>>()

  const grant = (name: string) => {
    if (held.has(name)) return
    const queue = queues.get(name)
    const next = queue?.shift()
    if (!next) return
    held.add(name)
    void next.run().finally(() => {
      held.delete(name)
      next.resolve()
      grant(name)
    })
  }
  const locks: LockManagerLike = {
    request: (name, options, run) =>
      new Promise((resolve, reject) => {
        const entry = { run, signal: options.signal, resolve: () => resolve(undefined) }
        const queue = queues.get(name) ?? []
        queues.set(name, queue)
        queue.push(entry)
        options.signal?.addEventListener("abort", () => {
          const i = queue.indexOf(entry)
          if (i >= 0) {
            queue.splice(i, 1)
            reject(new DOMException("aborted", "AbortError"))
          }
        })
        grant(name)
      }),
  }
  const env: Env = {
    locks,
    channel(name) {
      const peers = channels.get(name) ?? new Set()
      channels.set(name, peers)
      const channel: ChannelLike = {
        onmessage: null,
        postMessage(message) {
          for (const peer of peers) if (peer !== channel) queueMicrotask(() => peer.onmessage?.({ data: structuredClone(message) }))
        },
        close() {
          peers.delete(channel)
        },
      }
      peers.add(channel)
      return channel
    },
    now: () => clock,
    setTimeout(run, ms) {
      const id = ++timerId
      timers.push({ at: clock + ms, run, id })
      return id
    },
    clearTimeout(handle) {
      const i = timers.findIndex(t => t.id === handle)
      if (i >= 0) timers.splice(i, 1)
    },
  }
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }
  const advance = async (ms: number) => {
    clock += ms
    for (const t of timers.filter(t => t.at <= clock)) {
      timers.splice(timers.indexOf(t), 1)
      t.run()
    }
    await settle()
  }
  return { env, settle, advance, timers: () => timers.length }
}

const options = (fetches: { n: number }, seen: number[], extra: object = {}) => ({
  key: "git:/repo",
  freshMs: 5_000,
  intervalMs: 60_000,
  fetch: async () => ++fetches.n,
  onValue: (v: number) => seen.push(v),
  ...extra,
})

describe("shared value", () => {
  test("two windows cost one fetch and both see the value", async () => {
    const w = world()
    const fetches = { n: 0 }
    const a: number[] = []
    const b: number[] = []
    const one = sharedValue(options(fetches, a), w.env)
    await w.settle()
    const two = sharedValue(options(fetches, b), w.env)
    await w.settle()
    expect(fetches.n).toBe(1)
    expect(a).toEqual([1])
    expect(b).toEqual([1])
    one.dispose()
    two.dispose()
  })

  test("the leader refetches on the interval, followers receive it", async () => {
    const w = world()
    const fetches = { n: 0 }
    const a: number[] = []
    const b: number[] = []
    const one = sharedValue(options(fetches, a), w.env)
    const two = sharedValue(options(fetches, b), w.env)
    await w.settle()
    await w.advance(60_000)
    expect(fetches.n).toBe(2)
    expect(b).toEqual([1, 2])
    one.dispose()
    two.dispose()
  })

  test("a refresh from a follower is coalesced inside the freshness window", async () => {
    const w = world()
    const fetches = { n: 0 }
    const one = sharedValue(options(fetches, []), w.env)
    const two = sharedValue(options(fetches, []), w.env)
    await w.settle()
    two.refresh()
    two.refresh()
    await w.settle()
    expect(fetches.n).toBe(1)
    await w.advance(6_000)
    two.refresh()
    await w.settle()
    expect(fetches.n).toBe(2)
    one.dispose()
    two.dispose()
  })

  test("when the leader goes away the next window takes over without a gap in data", async () => {
    const w = world()
    const fetches = { n: 0 }
    const b: number[] = []
    const one = sharedValue(options(fetches, []), w.env)
    await w.settle()
    const two = sharedValue(options(fetches, b), w.env)
    await w.settle()
    one.dispose()
    await w.settle()
    await w.advance(60_000)
    expect(fetches.n).toBe(2)
    expect(b).toEqual([1, 2])
    two.dispose()
  })

  test("a failing fetch backs off and reports, then recovers", async () => {
    const w = world()
    let calls = 0
    const errors: unknown[] = []
    const seen: number[] = []
    const s = sharedValue(
      {
        key: "x",
        freshMs: 1_000,
        intervalMs: 60_000,
        fetch: async () => {
          if (++calls === 1) throw new Error("down")
          return calls
        },
        onValue: v => seen.push(v),
        onError: e => errors.push(e),
      },
      w.env,
    )
    await w.settle()
    expect(errors).toHaveLength(1)
    await w.advance(29_000)
    expect(calls).toBe(1)
    await w.advance(1_000)
    expect(seen).toEqual([2])
    s.dispose()
  })

  test("the leader's wait adds no lasting listener: fifty cycles hold at most one abort listener", async () => {
    const w = world()
    const held = new Map<EventTarget, Set<unknown>>()
    const add = AbortSignal.prototype.addEventListener
    const remove = AbortSignal.prototype.removeEventListener
    AbortSignal.prototype.addEventListener = function (this: AbortSignal, type: string, listener: unknown, ...rest: unknown[]) {
      if (type === "abort") held.set(this, (held.get(this) ?? new Set()).add(listener))
      return (add as (...a: unknown[]) => void).call(this, type, listener, ...rest)
    } as typeof add
    AbortSignal.prototype.removeEventListener = function (this: AbortSignal, type: string, listener: unknown, ...rest: unknown[]) {
      if (type === "abort") held.get(this)?.delete(listener)
      return (remove as (...a: unknown[]) => void).call(this, type, listener, ...rest)
    } as typeof remove
    try {
      let signal: AbortSignal | undefined
      const s = sharedValue(
        {
          key: "cycles",
          freshMs: 1_000,
          intervalMs: 30_000,
          fetch: async given => {
            signal = given
            return 1
          },
          onValue: () => undefined,
        },
        { ...w.env, locks: undefined },
      )
      await w.settle()
      for (let i = 0; i < 50; i++) await w.advance(30_000)
      expect(signal).toBeDefined()
      expect(held.get(signal!)?.size ?? 0).toBeLessThanOrEqual(1)
      s.dispose()
    } finally {
      AbortSignal.prototype.addEventListener = add
      AbortSignal.prototype.removeEventListener = remove
    }
  })

  test("dispose leaves no timers, and works without Web Locks", async () => {
    const w = world()
    const fetches = { n: 0 }
    const s = sharedValue(options(fetches, []), { ...w.env, locks: undefined })
    await w.settle()
    expect(fetches.n).toBe(1)
    expect(w.timers()).toBe(1)
    s.dispose()
    await w.settle()
    expect(w.timers()).toBe(0)
  })
})
