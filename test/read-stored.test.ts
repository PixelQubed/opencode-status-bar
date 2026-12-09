// The host's store applies each write in place (Solid's reconcile on the same object), so the stored value is the same
// object before and after a change. Reading it must show the change: a settings change that never showed was this.
import { describe, expect, test } from "bun:test"
import { DEFAULT_PREFS, normalise, readStored, stored } from "../src/core/prefs"

/** A stored value changed in place, as the host's store changes it. */
const inPlace = (target: Record<string, unknown>, next: Record<string, unknown>) => {
  for (const key of Object.keys(target)) if (!(key in next)) delete target[key]
  Object.assign(target, next)
  return target
}

describe("reading the host's store", () => {
  test("a value changed in place reads as changed", () => {
    const value = stored(DEFAULT_PREFS) as Record<string, unknown>
    expect(readStored(value as never).visible).toBe(true)
    inPlace(value, stored({ ...DEFAULT_PREFS, visible: false, staleMinutes: 60 }) as Record<string, unknown>)
    const after = readStored(value as never)
    expect(after.visible).toBe(false)
    expect(after.staleMinutes).toBe(60)
  })

  test("a detail view's option changed in place reads as changed", () => {
    const value = stored(DEFAULT_PREFS) as Record<string, unknown>
    readStored(value as never)
    inPlace(value, stored({ ...DEFAULT_PREFS, detailOptions: { "allowance:anthropic": { chartHeight: 64 } } }) as Record<string, unknown>)
    expect(readStored(value as never).detailOptions["allowance:anthropic"]?.chartHeight).toBe(64)
  })

  test("normalise, which caches by object, is not for such a value: it keeps the first reading", () => {
    // Why the store is read with readStored: this is the stale reading it avoids.
    const value = stored(DEFAULT_PREFS) as Record<string, unknown>
    expect(normalise(value as never).visible).toBe(true)
    inPlace(value, stored({ ...DEFAULT_PREFS, visible: false }) as Record<string, unknown>)
    expect(normalise(value as never).visible).toBe(true)
  })

  test("a reading is cached by itself, so normalising it again is a lookup", () => {
    const read = readStored(stored(DEFAULT_PREFS) as never)
    expect(normalise(read)).toBe(read)
  })
})
