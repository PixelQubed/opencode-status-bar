/**
 * The font choice for a widget or for every widget: OpenCode's own type, its code font, a font installed on this
 * computer, or any other by name. Installed fonts are found by measuring text in a few common families on a canvas
 * (a family that is not installed measures like the fallback); nothing asks for a permission or leaves the computer.
 * A name typed under "Other" is cleaned (core/prefs.ts cleanFont) before it is saved or reaches CSS.
 */
import { Show, createSignal } from "solid-js"
import type { Context } from "@opencode/plugin/gui"
import { MAX_FONT, cleanFont } from "../core/prefs"

type T = (key: string, params?: Record<string, string | number>) => string

/** Common families on Windows, macOS and Linux; only those installed are offered. */
const CANDIDATES = [
  "Segoe UI",
  "Arial",
  "Helvetica Neue",
  "Verdana",
  "Tahoma",
  "Trebuchet MS",
  "Georgia",
  "Inter",
  "Roboto",
  "Noto Sans",
  "Open Sans",
  "Ubuntu",
  "Cantarell",
  "IBM Plex Sans",
  "Cascadia Code",
  "Cascadia Mono",
  "Consolas",
  "JetBrains Mono",
  "Fira Code",
  "Source Code Pro",
  "IBM Plex Mono",
  "Menlo",
  "Monaco",
  "Courier New",
] as const

let found: string[] | undefined
/** The candidate families installed here, measured once per window. */
export function installedFonts(): string[] {
  if (found) return found
  const context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")
  if (!context) return (found = [])
  const sample = "mmmmmmmmmmlliWW@#0123456789"
  const generic = ["monospace", "serif", "sans-serif"] as const
  const width = (font: string) => {
    context.font = font
    return context.measureText(sample).width
  }
  const base = generic.map(g => width(`72px ${g}`))
  found = CANDIDATES.filter(name => generic.some((g, i) => width(`72px "${name}", ${g}`) !== base[i]))
  return found
}

const OTHER = "\u0000other"

export function FontSelect(props: { ctx: Context; t: T; label: string; value: string; disabled?: boolean; onChange: (value: string) => void }) {
  const ui = props.ctx.ui
  const installed = installedFonts()
  const named = () => props.value !== "host" && props.value !== "mono"
  // "Other" is chosen for any font the list does not offer (also one that came from Overrides), and stays open while
  // the user types, before the name is one the list knows.
  const [picked, setPicked] = createSignal(false)
  const other = () => picked() || (named() && !installed.includes(props.value))
  const setOther = (on: boolean) => setPicked(on)
  const [draft, setDraft] = createSignal<string>()
  const options = () => [
    { value: "host", label: props.t("font.host") },
    { value: "mono", label: props.t("font.mono") },
    ...installed.map(name => ({ value: name, label: name })),
    { value: OTHER, label: props.t("font.other") },
  ]
  const selected = () => (other() ? OTHER : props.value)
  return (
    <span class="osb-font">
      <ui.Select
        label={props.label}
        value={selected()}
        disabled={props.disabled}
        options={options()}
        onChange={v => {
          if (v === OTHER) {
            setOther(true)
            return
          }
          setOther(false)
          setDraft(undefined)
          props.onChange(v)
        }}
      />
      <Show when={other()}>
        <ui.TextInput
          class="osb-font-input"
          label={props.t("font.name", { option: props.label })}
          placeholder={props.t("font.placeholder")}
          disabled={props.disabled}
          value={draft() ?? (named() ? props.value : "")}
          onInput={value => {
            const typed = value.slice(0, MAX_FONT)
            setDraft(typed)
            const clean = cleanFont(typed)
            if (clean) props.onChange(clean)
          }}
        />
      </Show>
    </span>
  )
}
