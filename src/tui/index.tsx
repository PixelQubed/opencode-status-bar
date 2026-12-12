/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createRoot, createSignal, For, onCleanup, Show } from "solid-js"
import { STATUS_BAR_ID, StatusRpc } from "../rpc"
import type { TelemetryState } from "../core/telemetry"
import { observe } from "./feed"
import { layout } from "./layout"
import { openMenu } from "./menu"
import { sessionView } from "./session"
import { row, type View } from "./widgets"

export default Plugin.define({
  id: STATUS_BAR_ID,
  setup(ctx) {
    const barPlugin = createRoot(dispose => {
      const [stored, save] = ctx.storage.store("terminal-layout", { initial: layout() })
      const prefs = createMemo(() => layout(stored))
      const order = createMemo(() => prefs().order.filter(id => !prefs().hidden.includes(id)))
      const route = createMemo(() => {
        const page = ctx.ui.router.current()
        return page.type === "session" ? page.sessionID : undefined
      })
      const session = createMemo(() => sessionView(ctx, route()))
      const [state, setState] = createSignal<TelemetryState>()
      const [unavailable, setUnavailable] = createSignal(false)
      const [now, setNow] = createSignal(Date.now())
      const view = (): View => ({
        ...session(), state: state(), unavailable: unavailable(), now: now(), ascii: prefs().ascii,
      })
      const target = createMemo(() => {
        const location = ctx.location ?? ctx.data.location.default()
        return { client: ctx.client, directory: location.directory, workspaceID: location.workspaceID }
      }, undefined, { equals: (a, b) => a?.client === b.client && a.directory === b.directory && a.workspaceID === b.workspaceID })
      let feed: ReturnType<typeof observe> | undefined
      let pending: AbortController | undefined
      let closed = false
      createEffect(() => {
        const { client, ...location } = target()
        const rpc = client.rpc(StatusRpc)
        setState(undefined)
        setUnavailable(false)
        const subscription = observe(
          signal => rpc.state({}, { location, signal }),
          invalidate => {
            const off = rpc.events.on("changed", event => {
              if (event.location?.directory === location.directory)
                invalidate(typeof event.data.revision === "number" ? event.data.revision : undefined)
            })
            const reconnect = ctx.data.on("server.connected", () => invalidate())
            return () => { off(); reconnect() }
          },
          next => { setNow(Date.now()); setState(next); setUnavailable(!next) },
        )
        feed = subscription
        onCleanup(() => { subscription.dispose(); pending?.abort() })
      })

      async function open() {
        if (closed || pending) return
        const request = pending = new AbortController()
        const scope = target()
        const sessionID = route()
        const active = () => !request.signal.aborted && scope === target() && sessionID === route()
        try {
          await openMenu({
            ctx, prefs, save, active, view: () => ({ ...view(), now: Date.now() }),
            retry: () => feed?.retry(),
            history: (providerID, accountKey) => {
              const { client, ...location } = scope
              const signal = AbortSignal.any([request.signal, AbortSignal.timeout(10_000)])
              return client.rpc(StatusRpc).history({ providerID, accountKey }, { location, signal })
            },
          })
        } catch {
          if (active()) ctx.ui.toast.show({ title: "Status Bar", message: "Could not complete the action. Try again.", variant: "error" })
        } finally {
          pending = undefined
        }
      }
      function bar() {
        const [width, setWidth] = createSignal(0)
        createEffect(() => {
          if (!order().includes("allowance") || !state()?.providers.length) return
          const clock = setInterval(() => setNow(Date.now()), 1000)
          onCleanup(() => clearInterval(clock))
        })
        const segments = createMemo(() => row(view(), order(), width()), [], {
          equals: (a, b) => a.length === b.length && a.every((s, i) => s.text === b[i]?.text && s.tone === b[i]?.tone),
        })
        return <Show when={order().length}>
          <box width="100%" height={1} overflow="hidden"
            onSizeChange={function () { setWidth(this.width) }}
            onMouseDown={event => { if (event.button === 0) void open() }}>
            <text wrapMode="none">
              <For each={segments()}>{part =>
                <span style={{ fg: !part.tone ? ctx.theme.text.base : part.tone === "textMuted"
                  ? ctx.theme.text.muted : ctx.theme.text.feedback[part.tone].base }}>{part.text}</span>
              }</For>
            </text>
          </box>
        </Show>
      }
      const home = ctx.ui.slot({ append: "home.footer", render: bar })
      const composer = ctx.ui.slot({ append: "session.composer.top", render: bar })
      onCleanup(() => { closed = true; pending?.abort(); home(); composer() })
      return { open, dispose }
    })
    // The 2.5.1 keymap resolves its provider through the caller's Solid owner.
    // Register at setup scope so the host supplies its owner, outside our private root.
    try {
      // Slash completion has its own input mode. No default global shortcut.
      ctx.keymap.layer(() => ({ mode: "global", commands: [{
        id: "status-bar.open", title: "Status Bar", group: "Status Bar", palette: true,
        description: "View usage and configure terminal widgets", slash: { name: "status-bar" }, run: barPlugin.open,
      }] }))
    } catch (error) {
      barPlugin.dispose()
      throw error
    }
    return barPlugin.dispose
  },
})
