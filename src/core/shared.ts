/**
 * A value that several windows of the same app need, fetched by one of them. Windows of one origin elect a leader with
 * the Web Locks API; the leader fetches (on a bounded interval and when asked) and broadcasts the result, so N windows
 * cost one request, not N. A window that opens later asks for the current value first and only fetches when the leader
 * has none. When the leader's window closes, the next one in the lock queue takes over. Without Web Locks or
 * BroadcastChannel a window simply fetches for itself, with the same bounds.
 *
 * Environment access is injected so the election can be tested without a browser.
 */

export interface LockManagerLike {
  request(name: string, options: { signal?: AbortSignal }, callback: () => Promise<unknown>): Promise<unknown>
}
export interface ChannelLike {
  postMessage(message: unknown): void
  onmessage: ((event: { data: unknown }) => void) | null
  close(): void
}
export interface Env {
  readonly locks?: LockManagerLike
  channel?(name: string): ChannelLike
  now(): number
  setTimeout(run: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

export const browserEnv = (): Env => ({
  locks: typeof navigator !== "undefined" ? ((navigator as unknown as { locks?: LockManagerLike }).locks ?? undefined) : undefined,
  channel: typeof BroadcastChannel !== "undefined" ? name => new BroadcastChannel(name) as unknown as ChannelLike : undefined,
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms),
  clearTimeout: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
})

export interface SharedOptions<T> {
  /** Shared by every window that wants the same value, e.g. `git:C:/repo`. */
  readonly key: string
  fetch(signal: AbortSignal): Promise<T>
  /** Refetch this often while leading; 0 or undefined fetches only when asked. */
  readonly intervalMs?: number
  /** A value younger than this is never fetched again, however often it is asked for. */
  readonly freshMs: number
  onValue(value: T, at: number): void
  onError?(error: unknown): void
}

export interface Shared {
  /** Asks the leader for a fresh value; bursts inside `freshMs` are coalesced. */
  refresh(): void
  dispose(): void
}

type Message = { t: "value"; at: number; v: unknown } | { t: "want" } | { t: "refresh" }

const BACKOFF_MS = [30_000, 60_000, 120_000, 300_000, 900_000]

export function sharedValue<T>(options: SharedOptions<T>, env: Env = browserEnv()): Shared {
  const abort = new AbortController()
  let last: { at: number; v: T } | undefined
  let leading = false
  let wake: (() => void) | undefined
  let channel: ChannelLike | undefined
  let failures = 0
  let disposed = false

  const publish = (at: number, v: T, announce: boolean) => {
    if (last && at <= last.at) return
    last = { at, v }
    options.onValue(v, at)
    if (announce) channel?.postMessage({ t: "value", at, v } satisfies Message)
  }

  try {
    channel = env.channel?.(`osb:${options.key}`)
  } catch {
    channel = undefined
  }
  if (channel) {
    channel.onmessage = event => {
      const message = event.data as Message | undefined
      if (!message || disposed) return
      if (message.t === "value") publish(message.at, message.v as T, false)
      else if (message.t === "want" && leading && last) channel?.postMessage({ t: "value", at: last.at, v: last.v } satisfies Message)
      else if (message.t === "refresh" && leading) wake?.()
    }
    channel.postMessage({ t: "want" } satisfies Message)
  }

  const fetchOnce = async () => {
    try {
      const v = await options.fetch(abort.signal)
      failures = 0
      if (!disposed) publish(env.now(), v, true)
    } catch (error) {
      if (disposed || abort.signal.aborted) return
      failures++
      options.onError?.(error)
    }
  }

  // The leader loop: fetch if there is nothing fresh, then wait for the interval, a refresh request or disposal.
  const lead = async () => {
    leading = true
    try {
      while (!disposed) {
        const age = last ? env.now() - last.at : Infinity
        if (age >= options.freshMs) await fetchOnce()
        if (disposed) break
        const wait = failures > 0 ? BACKOFF_MS[Math.min(failures - 1, BACKOFF_MS.length - 1)]! : options.intervalMs
        await new Promise<void>(resolve => {
          let handle: unknown
          // Whichever ends the wait (the interval, a refresh or disposal) also removes this cycle's abort listener.
          const done = () => {
            if (handle !== undefined) env.clearTimeout(handle)
            abort.signal.removeEventListener("abort", done)
            wake = undefined
            resolve()
          }
          wake = done
          if (wait && wait > 0) handle = env.setTimeout(done, wait)
          abort.signal.addEventListener("abort", done, { once: true })
        })
      }
    } finally {
      leading = false
    }
  }

  if (env.locks) {
    env.locks.request(`osb:${options.key}`, { signal: abort.signal }, lead).catch(() => {
      // Aborted while queued: this window is closing or disposed.
    })
  } else {
    void lead()
  }

  return {
    refresh() {
      if (disposed) return
      if (leading) wake?.()
      else channel?.postMessage({ t: "refresh" } satisfies Message)
    },
    dispose() {
      if (disposed) return
      disposed = true
      abort.abort()
      wake?.()
      if (channel) {
        channel.onmessage = null
        channel.close()
      }
    },
  }
}
