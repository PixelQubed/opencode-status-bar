/// <reference types="vite/client" />
/**
 * Layout harness: mounts the real bar and settings page outside OpenCode, with the installed Desktop's own stylesheet,
 * fonts and icon artwork (copied locally by extract-host.mjs) and small stand-ins for the host components the bar
 * uses. The stand-ins copy the host's DOM where it affects layout: `Tooltip` wraps its child in
 * `<div data-component="tooltip-v2-trigger">` (display: flex in the host stylesheet) and `Icon` draws a 14/16/20 px
 * `svg[data-slot=icon-svg]`. Everything else (status, preferences, the clock) is driven from `window.osb` so a
 * headless browser can set a scene and measure it. Not part of the plugin; never bundled into dist/.
 */
import { For, Show, createRoot, createSignal, type JSX } from "solid-js"
import { createStore, reconcile, unwrap } from "solid-js/store"
import { render } from "solid-js/web"
import { Diagnostics } from "../../src/core/ledger"
import { DEFAULT_PREFS, normalise, stored as toStored, type Prefs } from "../../src/core/prefs"
import { i18n } from "../../src/i18n"
import { Bar } from "../../src/gui/bar"
import { createContributions } from "../../src/gui/contrib"
import { SettingsView } from "../../src/gui/settings"
import { styles } from "../../src/gui/styles"
import type { Status } from "../../src/gui/status"
import { historyCalls, scene, sourceCalls, type Scene } from "./scene"
import { measure } from "./measure"

declare global {
  interface Window {
    osb: unknown
    __icons?: { icons: Record<string, { viewBox: string; body: string }>; aliases: Record<string, string> }
  }
}

const catalogue = i18n.en as Record<string, string>
const t = (key: string, params?: Record<string, string | number>) =>
  (catalogue[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_, k) => (params && k in params ? String(params[k]) : `{{${k}}}`))

const [locale, setLocale] = createSignal("en-GB")
const [dir, setDir] = createSignal<"ltr" | "rtl">("ltr")

const icon = (name: string) => {
  const table = window.__icons
  if (!table) return undefined
  return table.icons[name] ?? table.icons[table.aliases[name] ?? ""] ?? table.icons.plus
}
const Icon = (p: { name: string; size?: "small" | "normal" | "large"; class?: string }) => {
  const px = () => (p.size === "large" ? 20 : p.size === "small" ? 14 : 16)
  return <svg data-slot="icon-svg" class={p.class} width={px()} height={px()} viewBox={icon(p.name)?.viewBox ?? "0 0 16 16"} fill="none" aria-hidden="true" innerHTML={icon(p.name)?.body ?? ""} />
}
const Tooltip = (p: { value: JSX.Element; children: JSX.Element; placement?: string }) => (
  <div data-closed="" data-component="tooltip-v2-trigger" title={typeof p.value === "string" ? p.value : undefined}>
    {p.children}
  </div>
)
const Button = (p: { children: JSX.Element; onClick?: (e: MouseEvent) => void; icon?: string; disabled?: boolean; variant?: string; size?: string }) => (
  <button type="button" data-component="button-v2" data-variant={p.variant ?? "neutral"} data-size={p.size ?? "normal"} disabled={p.disabled} onClick={e => p.onClick?.(e)}>
    <Show when={p.icon}>{n => <Icon name={n()} size="small" />}</Show>
    {p.children}
  </button>
)
const IconButton = (p: { icon: string; label: string; onClick?: (e: MouseEvent) => void; disabled?: boolean; pressed?: boolean; variant?: string; size?: string }) => (
  <button type="button" data-component="icon-button-v2" data-size={p.size ?? "normal"} data-variant={p.variant ?? "ghost-muted"} aria-label={p.label} aria-pressed={p.pressed} disabled={p.disabled} onClick={e => p.onClick?.(e)}>
    <Icon name={p.icon} size={p.size === "small" ? "small" : "normal"} />
  </button>
)
const Select = (p: { options: readonly { value: string; label: string }[]; value: string | undefined; onChange: (v: string) => void; label: string; disabled?: boolean; class?: string }) => (
  <select class={`osb-h-select ${p.class ?? ""}`} aria-label={p.label} disabled={p.disabled} value={p.value} onChange={e => p.onChange(e.currentTarget.value)}>
    <For each={p.options}>{o => <option value={o.value} selected={o.value === p.value}>{o.label}</option>}</For>
  </select>
)
const Switch = (p: { checked: boolean; onChange: (v: boolean) => void; label: string; hideLabel?: boolean; disabled?: boolean }) => (
  <label class="osb-h-switch">
    <input type="checkbox" role="switch" checked={p.checked} disabled={p.disabled} aria-label={p.label} onChange={e => p.onChange(e.currentTarget.checked)} />
    <Show when={!p.hideLabel}>{p.label}</Show>
  </label>
)
const TextInput = (p: { value: string; onInput: (v: string) => void; label: string; placeholder?: string; onSubmit?: (v: string) => void; class?: string; invalid?: boolean }) => (
  <input class={`osb-h-input ${p.class ?? ""}`} aria-label={p.label} placeholder={p.placeholder} value={p.value} aria-invalid={p.invalid} onInput={e => p.onInput(e.currentTarget.value)} onKeyDown={e => e.key === "Enter" && p.onSubmit?.(e.currentTarget.value)} />
)
/** The host menu: a button and, while open, a list of actions (enough to choose from it in a headless browser). */
const Menu = (p: { label: string; items: readonly { label: string; onSelect: () => void; disabled?: boolean }[]; trigger?: string; icon?: string; disabled?: boolean }) => {
  const [open, setOpen] = createSignal(false)
  return (
    <span class="osb-h-menu">
      <Button icon={p.icon} disabled={p.disabled} onClick={() => setOpen(o => !o)}>
        {p.label}
      </Button>
      <Show when={open()}>
        <div role="menu" class="osb-h-menu-list">
          <For each={p.items}>
            {item => (
              <button type="button" role="menuitem" disabled={item.disabled} onClick={() => (setOpen(false), item.onSelect())}>
                {item.label}
              </button>
            )}
          </For>
        </div>
      </Show>
    </span>
  )
}
const SettingsLayout = (p: { title: string; description?: string; actions?: JSX.Element; children: JSX.Element }) => (
  <div class="osb-h-page" data-component="settings-layout">
    <div class="osb-h-head">
      <div>
        <h1>{p.title}</h1>
        <p>{p.description}</p>
      </div>
      {p.actions}
    </div>
    <div class="osb-h-sections">{p.children}</div>
  </div>
)
const SettingsSection = (p: { title?: string; children: JSX.Element; footer?: JSX.Element }) => (
  <section class="osb-h-section">
    <Show when={p.title}>
      <h2>{p.title}</h2>
    </Show>
    <div class="osb-h-list" data-component="settings-list">{p.children}</div>
    <Show when={p.footer}>
      <div class="osb-h-footer">{p.footer}</div>
    </Show>
  </section>
)
const SettingsRow = (p: { title: JSX.Element; description?: JSX.Element; id?: string; children?: JSX.Element }) => (
  <div data-component="settings-row" data-setting={p.id}>
    <div class="osb-h-text">
      <div class="osb-h-title">{p.title}</div>
      <Show when={p.description}>
        <div class="osb-h-desc">{p.description}</div>
      </Show>
    </div>
    <div class="osb-h-control">{p.children}</div>
  </div>
)

const ui = { Icon, Tooltip, Button, IconButton, Select, Switch, TextInput, Menu, SettingsLayout, SettingsSection, SettingsRow }

// ---- Preferences, persisted only in memory, in a store that behaves as the host's does: each write is applied in place
// (Solid's `reconcile` on the same object), and the plugin reads and changes it through gui/prefs-store.ts as in Desktop.
const [hostValue, setHostValue] = createStore<Record<string, unknown>>(toStored(DEFAULT_PREFS) as never)
let hostWrites = 0
const host = {
  get value() {
    return hostValue
  },
  set: (next: Record<string, unknown>) => {
    hostWrites++
    setHostValue(reconcile(next))
  },
}
// A baseline run (checks/run.mjs --baseline) serves an earlier version's source with this harness: one from before
// gui/prefs-store.ts reads and writes the store directly, as that version's plugin did, through a store replaced on
// each write (an earlier version's plugin read the host's in-place store through a cache that kept its first reading).
type PrefsStoreModule = typeof import("../../src/gui/prefs-store")
const prefsStoreModule = Object.values(import.meta.glob<PrefsStoreModule>("../../src/gui/prefs-store.ts", { eager: true }))[0]
const { prefs, store: prefsStore, flush, saved } = createRoot(() => {
  if (prefsStoreModule) return { ...prefsStoreModule.createPrefsStore(host), saved: () => unwrap(hostValue) }
  const [saved, setSaved] = createSignal(toStored(DEFAULT_PREFS) as Record<string, unknown>)
  const read = () => normalise(saved() as never)
  const write = (next: Prefs) => {
    hostWrites++
    setSaved(toStored(next) as never)
  }
  host.set = next => {
    hostWrites++
    setSaved(next)
  }
  return { prefs: read, store: { get value() { return read() }, set: write }, flush: () => {}, saved }
})
// The harness API sets up scenes: its changes are written at once, as a page that closed would write them.
const save = (next: Prefs) => {
  prefsStore.set(next)
  flush()
}

const ctx = {
  id: "status-bar",
  t,
  locale: { locale, direction: dir },
  ui,
  layout: { settings: () => setPage("settings") },
  dialogs: { open: () => ({ close() {} }), active: () => false },
  // The Extension Manager link is inactive here, as when the manager is not installed.
  use: () => () => ({ status: "inactive" }),
} as never

const diagnostics = new Diagnostics()
const data = scene()
const status = data.status as unknown as Status
// The host creates contributions inside the plugin's root; so does the harness, so their cleanups are owned.
const contrib = createRoot(() => createContributions(diagnostics, t))

const [page, setPage] = createSignal<"session" | "settings" | "window">("session")
const [previewing, setPreviewing] = createSignal(false)

const style = document.createElement("style")
style.textContent = styles
document.head.append(style)

// "window" is Desktop's settings window: the page alone in its own shell, with no bottom strip, so the page draws the bar.
const barHere = () => <Bar ctx={ctx} status={status} prefs={prefs} openSettings={() => setPage("settings")} diag={diagnostics} contrib={contrib} previewing={() => true} />

render(
  () => (
    <Show
      when={page() !== "window"}
      fallback={
        <div class="osb-h-window" data-slot="settings-window-shell">
          <main class="osb-h-main">
            <SettingsView ctx={ctx} prefs={prefsStore} status={status} diag={diagnostics} extra={contrib.extra(() => undefined)} contrib={contrib} onPreview={setPreviewing} preview={barHere} />
          </main>
        </div>
      }
    >
    <div class="osb-h-window">
      <main class="osb-h-main">
        <Show when={page() === "settings"} fallback={<div class="osb-h-session" />}>
          <SettingsView ctx={ctx} prefs={prefsStore} status={status} diag={diagnostics} extra={contrib.extra(() => undefined)} contrib={contrib} onPreview={setPreviewing} />
        </Show>
      </main>
      <div class="osb-h-bottom" data-slot="window.bottom">
        <Bar ctx={ctx} status={status} prefs={prefs} openSettings={() => setPage("settings")} diag={diagnostics} contrib={contrib} previewing={previewing} />
      </div>
    </div>
    </Show>
  ),
  document.getElementById("root")!,
)

window.osb = {
  prefs: () => prefs(),
  setPrefs: (patch: Partial<Prefs>) => save(normalise({ ...prefs(), ...patch })),
  /** Loads a store as an earlier version wrote it (for migration checks). */
  load: (raw: unknown) => {
    flush()
    host.set(raw as Record<string, unknown>)
  },
  stored: () => structuredClone(saved()),
  /** Writes made to the store so far: a settled change is one write, however many steps it took. */
  writes: () => hostWrites,
  /** Writes a change that is still settling now. */
  flush: () => flush(),
  /** Restores the defaults, with `patch` over them in the same save. */
  resetPrefs: (patch: Partial<Prefs> = {}) => save(normalise({ ...DEFAULT_PREFS, ...patch })),
  set: (patch: Partial<Scene>) => data.set(patch),
  /** Sets the clock (ms since the epoch); `time()` reads it. */
  now: (ms: number) => data.setNow(ms),
  time: () => status.now(),
  page: (p: "session" | "settings" | "window") => setPage(p),
  locale: (l: string, d: "ltr" | "rtl" = "ltr") => (setLocale(l), setDir(d), (document.documentElement.dir = d)),
  measure,
  historyCalls: () => historyCalls.n,
  /** Makes each history read take this long, as an RPC to the server part can. */
  historyDelay: (ms: number) => void (historyCalls.delay = ms),
  /** Window ids whose history the server part returns nothing for (an empty list: every window has history). */
  withoutHistory: (ids: string[]) => void (historyCalls.without = new Set(ids)),
  /** What the Providers tab asked the server part for: source switch changes and bridge commands. */
  sourceCalls: () => structuredClone(sourceCalls),
  /** What each part of the plugin holds now (timers, listeners, observers, channels, subscriptions), by ledger. */
  diagnostics: () => diagnostics.snapshot(),
  /** Emulates Wide Mode widening a page that opted in: the settings column's width, or undefined for the app's own. */
  wide: (px?: number) => (px === undefined ? document.documentElement.style.removeProperty("--osb-h-wide") : document.documentElement.style.setProperty("--osb-h-wide", `${px}px`)),
  /** The scene's providers as the views read them, to send them back changed (new figures arriving). */
  providers: () => status.providers(),
}
