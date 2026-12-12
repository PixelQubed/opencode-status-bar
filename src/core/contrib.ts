/**
 * The contract other plugins use to contribute a widget to the status bar, and the registry that holds contributions.
 * No host imports, so it can be copied into or typed against by a contributor, and tested in isolation.
 *
 * Protocol (all events on `window`; contributors need no import from this package and may load before or after it):
 * - `opencode-status-bar:contribute`  detail `{ contract: 1, widget, accept?(result) }`: add or replace a widget by id.
 * - `opencode-status-bar:remove`      detail `{ id }`: remove a widget the same plugin added.
 * - `opencode-status-bar:ready`       dispatched by the status bar when it loads: contributors that loaded first send
 *   their widget again. Registration is idempotent by id.
 * - `opencode-status-bar:gone`        dispatched when the status bar is disposed.
 * A widget is also removed when its `signal` aborts.
 *
 * A contribution supplies accessor functions the bar calls while rendering. Each call is guarded: a throw counts as an
 * error, three in a row switch the widget off (visible in Settings, with a retry), and nothing a contribution does can
 * stop the bar or another widget. Text is clamped, the number of contributions is limited, and built-in ids are reserved.
 */
import { CONTRIBUTED_ID, WIDGETS } from "./prefs"

export const CONTRACT = 1
export const EVENTS = {
  contribute: "opencode-status-bar:contribute",
  remove: "opencode-status-bar:remove",
  ready: "opencode-status-bar:ready",
  gone: "opencode-status-bar:gone",
} as const

export type ContribTone = "success" | "warning" | "danger" | "muted"
export type ContribPriority = "high" | "medium" | "low"

export interface DetailModel {
  readonly title?: string
  readonly rows?: readonly { readonly label: string; readonly value: string }[]
  readonly note?: string
  readonly actions?: readonly { readonly label: string; run(): void }[]
}

export interface ContributedWidget {
  /** Lower case, namespaced by the contributor, e.g. `session-guard.state`. Not a built-in id. */
  readonly id: string
  /** The contributing plugin's name, shown in Settings. */
  readonly owner?: string
  /** The widget's name in Settings and the overflow menu. */
  readonly label: string
  readonly description?: string
  readonly priority?: ContribPriority
  /** Where the widget is first placed. The user can move it. */
  readonly side?: "start" | "end"
  /** A host icon name. */
  readonly icon?: string
  /** The short value; undefined hides the widget. Read reactively (Solid signals) and on the bar's 15-second clock. */
  text(): string | undefined
  tone?(): ContribTone | undefined
  tip?(): string | undefined
  /** The detail view on click. Without it the cell is still clickable and shows only its tip. */
  detail?(): DetailModel | undefined
  readonly signal?: AbortSignal
}

export interface Contribution {
  readonly id: string
  readonly owner: string
  readonly label: string
  readonly description: string
  readonly priority: ContribPriority
  readonly side: "start" | "end"
  readonly icon?: string
  readonly widget: ContributedWidget
  /** Consecutive errors; three switch the widget off. */
  readonly errors: number
  readonly faulted: boolean
  readonly lastError?: string
}

export type Registration = { readonly ok: true; readonly id: string } | { readonly ok: false; readonly reason: string }

export const LIMITS = { contributions: 16, label: 40, description: 160, text: 28, tip: 160, rowLabel: 60, rowValue: 120, rows: 12, note: 240, actions: 3, action: 28, title: 60, owner: 40 } as const
export const FAULT_AFTER = 3
const RESERVED_PREFIXES = ["allowance:", "divider:", "spacer:"] as const
const RESERVED = new Set<string>([...WIDGETS, "overflow", "allowance"])

const clamp = (value: unknown, max: number): string => {
  const text = typeof value === "string" ? value : value === undefined || value === null ? "" : String(value)
  const single = text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim()
  return single.length > max ? `${single.slice(0, max - 1)}…` : single
}
export const clampText = clamp

export class ContribRegistry {
  private readonly entries = new Map<string, Contribution>()
  private readonly aborts = new Map<string, () => void>()
  private readonly listeners = new Set<() => void>()

  register(input: unknown): Registration {
    const widget = input as Partial<ContributedWidget> | null
    if (!widget || typeof widget !== "object") return { ok: false, reason: "not an object" }
    const id = widget.id
    if (typeof id !== "string" || !CONTRIBUTED_ID.test(id)) return { ok: false, reason: "invalid id" }
    if (RESERVED.has(id)) return { ok: false, reason: "reserved id" }
    const prefix = RESERVED_PREFIXES.find(prefix => id.startsWith(prefix))
    if (prefix) return { ok: false, reason: `reserved id prefix ${prefix}` }
    if (typeof widget.label !== "string" || clamp(widget.label, LIMITS.label) === "") return { ok: false, reason: "missing label" }
    if (typeof widget.text !== "function") return { ok: false, reason: "missing text()" }
    if (!this.entries.has(id) && this.entries.size >= LIMITS.contributions) return { ok: false, reason: "too many contributions" }
    if (widget.signal?.aborted) return { ok: false, reason: "already aborted" }

    this.release(id)
    const priority: ContribPriority = widget.priority === "high" || widget.priority === "medium" ? widget.priority : "low"
    this.entries.set(id, {
      id,
      owner: clamp(widget.owner ?? id.split(/[.:]/)[0], LIMITS.owner),
      label: clamp(widget.label, LIMITS.label),
      description: clamp(widget.description, LIMITS.description),
      priority,
      side: widget.side === "start" ? "start" : "end",
      icon: typeof widget.icon === "string" && /^[a-z0-9-]{1,40}$/.test(widget.icon) ? widget.icon : undefined,
      widget: widget as ContributedWidget,
      errors: 0,
      faulted: false,
    })
    if (widget.signal) {
      const abort = () => this.remove(id)
      widget.signal.addEventListener("abort", abort, { once: true })
      this.aborts.set(id, () => widget.signal!.removeEventListener("abort", abort))
    }
    this.notify()
    return { ok: true, id }
  }

  remove(id: string): boolean {
    const had = this.release(id)
    if (had) this.notify()
    return had
  }

  clear() {
    for (const id of [...this.entries.keys()]) this.release(id)
    this.notify()
  }

  get(id: string): Contribution | undefined {
    return this.entries.get(id)
  }

  list(): Contribution[] {
    return [...this.entries.values()]
  }

  /** Runs a contribution's function; a throw is recorded and yields `fallback`. */
  call<T>(id: string, run: (widget: ContributedWidget) => T, fallback: T): T {
    const entry = this.entries.get(id)
    if (!entry || entry.faulted) return fallback
    try {
      const value = run(entry.widget)
      if (entry.errors > 0) this.update(id, { errors: 0 })
      return value
    } catch (error) {
      this.fail(id, error)
      return fallback
    }
  }

  /** Records an error from outside `call`, such as a render error caught by a boundary. */
  fail(id: string, error: unknown) {
    const entry = this.entries.get(id)
    if (!entry) return
    const errors = entry.errors + 1
    this.update(id, { errors, faulted: errors >= FAULT_AFTER, lastError: clamp(error instanceof Error ? error.message : error, 120) })
  }

  /** Gives a switched-off widget another chance. */
  retry(id: string) {
    if (this.entries.has(id)) this.update(id, { errors: 0, faulted: false, lastError: undefined })
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private update(id: string, patch: Partial<Contribution>) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.entries.set(id, { ...entry, ...patch })
    this.notify()
  }

  private release(id: string): boolean {
    this.aborts.get(id)?.()
    this.aborts.delete(id)
    return this.entries.delete(id)
  }

  private notify() {
    for (const listener of [...this.listeners]) {
      try {
        listener()
      } catch {
        // A listener must not break registration.
      }
    }
  }
}

/** A detail model with every string clamped and every list limited; anything malformed is dropped. */
export function cleanDetail(raw: unknown): DetailModel | undefined {
  if (!raw || typeof raw !== "object") return undefined
  const d = raw as Partial<DetailModel>
  const rows = Array.isArray(d.rows)
    ? d.rows
        .filter(r => r && typeof r === "object")
        .slice(0, LIMITS.rows)
        .map(r => ({ label: clamp(r.label, LIMITS.rowLabel), value: clamp(r.value, LIMITS.rowValue) }))
        .filter(r => r.label !== "")
    : undefined
  const actions = Array.isArray(d.actions)
    ? d.actions
        .filter(a => a && typeof a === "object" && typeof a.run === "function")
        .slice(0, LIMITS.actions)
        .map(a => ({ label: clamp(a.label, LIMITS.action), run: a.run }))
        .filter(a => a.label !== "")
    : undefined
  return {
    title: d.title !== undefined ? clamp(d.title, LIMITS.title) : undefined,
    rows,
    note: d.note !== undefined ? clamp(d.note, LIMITS.note) : undefined,
    actions,
  }
}

export const cleanTone = (tone: unknown): ContribTone | undefined => (tone === "success" || tone === "warning" || tone === "danger" || tone === "muted" ? tone : undefined)
