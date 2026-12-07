/** A manual clock and timer queue for tests: nothing runs until `advance` passes its due time. */
export function fakeClock(start: number) {
  let now = start
  let next = 1
  const timers = new Map<number, { at: number; run: () => void }>()
  return {
    now: () => now,
    setTimeout: (run: () => void, ms: number) => {
      const id = next++
      timers.set(id, { at: now + Math.max(0, ms), run })
      return id
    },
    clearTimeout: (handle: unknown) => void timers.delete(handle as number),
    pending: () => [...timers.values()].map(t => t.at - now).sort((a, b) => a - b),
    /** Moves time forward, running each timer as it falls due, and lets promises settle between them. */
    async advance(ms: number) {
      const end = now + ms
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = Math.max(now, due[1].at)
        due[1].run()
        await settle()
      }
      now = end
      await settle()
    },
    set(value: number) {
      now = value
    },
  }
}

export async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i++) await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 0))
}
