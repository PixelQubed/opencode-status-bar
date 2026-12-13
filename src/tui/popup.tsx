/** @jsxImportSource @opentui/solid */
import type { Plugin } from "@opencode/plugin/tui"
import { useKeyboard, useTerminalDimensions } from "@opentui/solid"
import { createEffect, createMemo, createSignal, For, onCleanup, Show } from "solid-js"
import { detailLines } from "./detail"
import { currentProviders, displayedAllowance, fitText, titles, type WidgetID } from "./widgets"

interface Popup {
  ctx: Plugin.Context
  id: WidgetID
  anchor: () => { x: number; width: number; room: number }
  view: () => Parameters<typeof detailLines>[0]
  history: (providerID: string, accountKey: string, signal: AbortSignal) => Promise<unknown>
  close: () => void
  settings: () => void
}

export function Popup(props: Popup) {
  const { ctx, id, close, settings } = props
  const renderer = ctx.renderer
  const previous = renderer.currentFocusedRenderable
  const release = ctx.keymap.mode.push("status-bar.detail")
  previous?.blur()
  onCleanup(() => {
    release()
    if (previous && !previous.isDestroyed && !renderer.currentFocusedRenderable) previous.focus()
  })
  const dimensions = useTerminalDimensions()
  const [scroll, setScroll] = createSignal(0)
  const [owner, setOwner] = createSignal<string>()
  const [history, setHistory] = createSignal<unknown>()
  const snapshot = createMemo(props.view)
  const accounts = createMemo(() => id === "allowance" ? currentProviders(snapshot()) : [])
  const key = (p: ReturnType<typeof currentProviders>[number]) => JSON.stringify([p.providerID, p.account.key])
  const current = createMemo(() => id !== "allowance" ? undefined :
    accounts().find(p => key(p) === owner()) ?? displayedAllowance(snapshot())?.provider ?? accounts()[0])
  const next = () => {
    const list = accounts()
    if (list.length <= 1) return
    setOwner(key(list[(list.indexOf(current()!) + 1) % list.length]!))
    setScroll(0)
  }
  // A countdown tick repaints the popup but never requests another account history.
  const reading = createMemo(() => {
    const p = current()
    return p && !p.account.unverified ? { provider: p.providerID, account: p.account.key, revision: snapshot().state?.revision } : undefined
  }, undefined, { equals: (a, b) => a?.provider === b?.provider && a?.account === b?.account && a?.revision === b?.revision })
  createEffect(() => {
    const target = reading()
    setHistory(undefined)
    if (!target) return
    const abort = new AbortController()
    onCleanup(() => abort.abort())
    void props.history(target.provider, target.account, abort.signal).then(data => {
      if (!abort.signal.aborted) setHistory(() => data)
    }).catch(() => { /* The current snapshot remains usable. */ })
  })
  const width = () => Math.max(1, Math.min(props.anchor().room, dimensions().width, id === "allowance" ? 64 : id === "context" ? 48 : 44))
  const left = () => {
    const a = props.anchor()
    return Math.max(0, Math.min(a.room - width(), Math.floor(a.x + (a.width - width()) / 2)))
  }
  const lines = createMemo(() => {
    const data = snapshot()
    const p = current()
    const state = p && data.state ? { ...data.state, providers: [p] } : data.state
    return detailLines({ ...data, state }, id, width() - 4, history())
  })
  const rows = () => Math.max(1, Math.min(lines().length, dimensions().height - 6, 21))
  const limit = () => Math.max(0, lines().length - rows())
  const offset = () => Math.min(scroll(), limit())
  const move = (delta: number) => setScroll(Math.max(0, Math.min(limit(), offset() + delta)))
  useKeyboard(e => {
    if (e.name === "escape" || (e.ctrl && e.name === "c")) close()
    else if (e.name === "s" && !e.ctrl && !e.meta) settings()
    else if (e.name === "tab") next()
    else if (e.name === "up" || e.name === "down") move(e.name === "up" ? -1 : 1)
    else if (e.name === "pageup" || e.name === "pagedown") move(e.name === "pageup" ? -rows() : rows())
    else return
    e.preventDefault(); e.stopPropagation()
  })
  let outside = false
  return <box position="absolute" left={0} top={0} bottom={1} width="100%" zIndex={2000}
    onMouseDown={e => { outside = e.button === 0; e.stopPropagation(); e.preventDefault() }}
    onMouseUp={e => { if (outside && e.button === 0 && !e.isDragging) close(); outside = false; e.stopPropagation() }}>
    <box position="absolute" bottom={0} left={left()} width={width()} height={rows() + 4}
      backgroundColor={ctx.theme.background.raised.high} paddingLeft={1} paddingRight={1}
      border={true} borderColor={ctx.theme.border.base} overflow="hidden"
      onMouseDown={e => { outside = false; e.stopPropagation() }}
      onMouseUp={e => e.stopPropagation()}
      onMouseScroll={e => { move(e.scroll?.direction === "up" ? -2 : 2); e.stopPropagation() }}>
      <box flexDirection="row" height={1} justifyContent="space-between">
        <text selectable={false} fg={ctx.theme.text.action.primary.base}>{fitText(titles[id], Math.max(1, width() - 10), snapshot().ascii)}</text>
        <text selectable={false} fg={ctx.theme.text.muted} onMouseUp={close}>Esc</text>
      </box>
      <box height={rows()}>
        <For each={lines().slice(offset(), offset() + rows())}>{line =>
          <text height={1} wrapMode="none" fg={ctx.theme.text.base}>{line || " "}</text>
        }</For>
      </box>
      <box height={1} flexDirection="row" justifyContent="space-between">
        <text selectable={false} fg={ctx.theme.text.action.primary.base} onMouseUp={settings}>S Settings</text>
        <Show when={accounts().length > 1}><text selectable={false} onMouseUp={next}>Tab Account</text></Show>
        <Show when={limit()}><text fg={ctx.theme.text.muted}>{offset() + 1}-{offset() + rows()}/{lines().length}</text></Show>
      </box>
    </box>
  </box>
}
