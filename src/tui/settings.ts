// OpenCode TUI Settings v1. The reference copy lives in Configurator.
// This transport carries only an optional, renderer-local discovery list.
// Consumers may implement the protocol directly without importing this file.
export type Value = string | number | boolean
export type Action = () => void | Promise<void>
export interface Field {
  id: string
  title: string
  help: string
  kind: "boolean" | "choice" | "number" | "text" | "action" | "info"
  value?: Value
  default?: Value
  options?: readonly { label: string; value: Value }[]
  validate?: (value: Value) => string | undefined
  set?: (value: Value) => void | Promise<void>
  run?: Action
  confirm?: boolean
  reset?: Action
}
export interface Section {
  id: string
  title: string
  description?: string
  preview?: string
  fields: readonly Field[]
  reset?: Action
}
export interface SettingsPage {
  id: string
  title: string
  sections(): readonly Section[]
  /** Optional single full-width row, mounted only while this page is visible. */
  renderPreview?(selectSection: (id: string) => void): import("@opentui/solid").JSX.Element
}

export interface Directory {
  version: 1
  pages: Map<string, SettingsPage>
  host?: { open(page: SettingsPage, section?: string): boolean; changed(): void }
}

const key = Symbol.for("opencode.tui.settings.v1")
export function directory(renderer: object): Directory | undefined {
  try {
    const root = globalThis as typeof globalThis & { [key]?: WeakMap<object, Directory> }
    const registry = root[key] ??= new WeakMap()
    if (!(registry instanceof WeakMap)) return
    if (!registry.has(renderer)) registry.set(renderer, { version: 1, pages: new Map() })
    const value = registry.get(renderer)
    if (value?.version === 1 && value.pages instanceof Map) return value
  } catch { /* An incompatible registry must never block independent use. */ }
}

export function contribute(renderer: object, page: SettingsPage) {
  const registry = directory(renderer)
  let active = true
  const notify = () => {
    try { registry?.host?.changed() } catch { /* The host can be reloading. */ }
  }
  registry?.pages.set(page.id, page)
  notify()
  return {
    open(section?: string) {
      try {
        return active && registry?.version === 1 && registry.pages.get(page.id) === page &&
          registry.host?.open(page, section) === true
      } catch { return false }
    },
    dispose() {
      active = false
      if (registry?.pages.get(page.id) === page) {
        registry.pages.delete(page.id)
        notify()
      }
    },
  }
}
