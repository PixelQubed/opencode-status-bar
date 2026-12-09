/**
 * The preferences as the bar and the settings page read and change them, over the plugin's store in the host.
 *
 * Reading: the host applies each write to its store in place (Solid's `reconcile` on the same object), so the stored
 * value is never a new object. It is read afresh with `readStored` in a memo, which reruns once each time the store
 * changes (core/prefs.ts).
 *
 * Changing: a change shows at once, being from that moment the value every reader sees. The store is written once
 * changes settle (a dragged slider writes once, not at every step), and at once by `flush`: when the settings page
 * closes, the window is hidden or the page goes. The newest change is the one written, over whatever the store holds
 * by then, so no change is lost and no older value replaces a newer one.
 */
import { batch, createMemo, createSignal, getOwner, onCleanup, untrack } from "solid-js"
import { normalise, readStored, stored, type Prefs } from "../core/prefs"

/** How long changes must pause before they are written to the store, ms. */
export const SETTLE_MS = 300

export interface PrefsStore {
  readonly value: Prefs
  set(next: Prefs): void
  /** Writes a change that is waiting to the store now. */
  flush?(): void
}

/** The host's store, as `ctx.stores.prefs` is. */
export interface HostStore<S> {
  readonly value: S | undefined
  set(next: S): void
}

/** Call it under an owner (the plugin's setup): its memo and listeners end with it, a waiting change written first. */
export function createPrefsStore<S>(host: HostStore<S>, settle = SETTLE_MS) {
  const saved = createMemo(() => readStored(host.value as Parameters<typeof readStored>[0]))
  const [pending, setPending] = createSignal<Prefs>()
  let timer: ReturnType<typeof setTimeout> | undefined
  let writes = 0

  const flush = () => {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    const next = untrack(pending)
    if (!next) return
    writes++
    // One batch: readers move from the change to the stored value it became in one step.
    batch(() => {
      host.set(stored(next) as S)
      setPending(undefined)
    })
  }
  const prefs = (): Prefs => pending() ?? saved()
  const set = (next: Prefs) => {
    setPending(() => normalise(next))
    if (timer !== undefined) clearTimeout(timer)
    timer = setTimeout(flush, settle)
  }

  if (typeof window !== "undefined") {
    const hidden = () => {
      if (document.visibilityState === "hidden") flush()
    }
    window.addEventListener("pagehide", flush)
    document.addEventListener("visibilitychange", hidden)
    if (getOwner())
      onCleanup(() => {
        window.removeEventListener("pagehide", flush)
        document.removeEventListener("visibilitychange", hidden)
      })
  }
  if (getOwner()) onCleanup(flush)

  const store: PrefsStore = {
    get value() {
      return prefs()
    },
    set,
    flush,
  }
  return { prefs, store, flush, writes: () => writes }
}
