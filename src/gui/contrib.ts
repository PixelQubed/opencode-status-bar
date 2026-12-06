/**
 * Binds the contribution registry (core/contrib.ts) to the window: it listens for contribution and removal events,
 * announces itself so contributors that loaded first register again, and turns registry changes into a Solid signal.
 * Everything it holds is in the ledger and released on dispose, which also clears every contribution and tells
 * contributors the bar is gone.
 */
import { createSignal, onCleanup, type Accessor } from "solid-js"
import { CONTRACT, ContribRegistry, EVENTS, type Registration } from "../core/contrib"
import type { Diagnostics } from "../core/ledger"
import { WIDGETS, type Prefs } from "../core/prefs"
import type { ExtraWidgets } from "./settings"

export function createContributions(diag: Diagnostics, t: (key: string, params?: Record<string, string | number>) => string) {
  const ledger = diag.ledger("contributions")
  const registry = new ContribRegistry()
  const [version, setVersion] = createSignal(0)
  ledger.add(
    "subscriptions",
    registry.subscribe(() => setVersion(v => v + 1)),
  )

  const onContribute = (event: Event) => {
    const detail = (event as CustomEvent).detail as { contract?: unknown; widget?: unknown; accept?: (result: Registration) => void } | null
    let result: Registration
    try {
      result = detail?.contract === CONTRACT ? registry.register(detail.widget) : { ok: false, reason: "unsupported contract" }
    } catch {
      result = { ok: false, reason: "error" }
    }
    try {
      detail?.accept?.(result)
    } catch {
      // A contributor's callback must not break registration.
    }
  }
  const onRemove = (event: Event) => {
    const id = ((event as CustomEvent).detail as { id?: unknown } | null)?.id
    if (typeof id === "string") registry.remove(id)
  }
  ledger.listen(window, EVENTS.contribute, onContribute)
  ledger.listen(window, EVENTS.remove, onRemove)
  window.dispatchEvent(new CustomEvent(EVENTS.ready, { detail: { contract: CONTRACT } }))

  onCleanup(() => {
    ledger.dispose()
    registry.clear()
    window.dispatchEvent(new CustomEvent(EVENTS.gone))
  })

  const isContributed = (id: string) => !(WIDGETS as readonly string[]).includes(id)

  const extra = (forget: (id: string) => void): ExtraWidgets => ({
    label: id => (version(), registry.get(id)?.label),
    description: id => {
      version()
      const c = registry.get(id)
      return c ? [c.owner, c.description].filter(Boolean).join(" · ") : undefined
    },
    note: id => {
      version()
      if (!isContributed(id)) return undefined
      const c = registry.get(id)
      if (!c) return t("contrib.absent")
      return c.faulted ? t("contrib.faulted", { error: c.lastError ?? "" }) : undefined
    },
    registered: id => (version(), registry.get(id) !== undefined),
    faulted: id => (version(), registry.get(id)?.faulted === true),
    retry: id => registry.retry(id),
    forget,
  })

  /** Widgets registered since the preferences last listed them, ready to append (visible, on their requested side). */
  const fresh = (prefs: Accessor<Prefs>) => {
    version()
    const known = new Set(prefs().widgets.map(w => w.id))
    return registry.list().filter(c => !known.has(c.id))
  }

  return { registry, version, extra, fresh, isContributed }
}

export type Contributions = ReturnType<typeof createContributions>
