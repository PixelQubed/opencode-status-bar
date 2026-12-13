/** @jsxImportSource @opentui/solid */
import { Plugin } from "@opencode/plugin/tui"
import { createEffect, createMemo, createRoot, createSignal, For, onCleanup, Show } from "solid-js"
import { STATUS_BAR_ID, StatusRpc } from "../rpc"
import type { TelemetryState } from "../core/telemetry"
import { observe } from "./feed"
import { layout, updateLayout, widgetPrefs, type Layout, type StoredLayout } from "./layout"
import { openMenu } from "./menu"
import { sessionView } from "./session"
import { groups, type View } from "./widgets"

function luminance(colour: Plugin.Context["theme"]["text"]["base"]) {
  const [r, g, b] = colour.toInts()
  const linear = (v: number) => v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
}

export default Plugin.define({
  id: STATUS_BAR_ID,
  setup(ctx) {
    const barPlugin = createRoot(dispose => {
      const [stored, persist] = ctx.storage.store<StoredLayout>("terminal-layout", { initial: {} })
      const save = (change: (draft: Layout) => void) => persist(draft => updateLayout(draft, change))
      const prefs = createMemo(() => layout(stored))
      const shared = createMemo(() => widgetPrefs(prefs()))
      const order = createMemo(() => prefs().widgets.filter(w => w.on).map(w => w.id))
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
        prefs: shared(), gaugeCells: prefs().gaugeCells,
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
        const [hover, setHover] = createSignal(false)
        const [pressed, setPressed] = createSignal(false)
        const shown = createMemo(() => {
          const page = ctx.ui.router.current().type
          return order().length > 0 && (prefs().placement === "app" || page === "session" ||
            (prefs().placement === "chat" && page === "home"))
        })
        const inset = () => {
          const padding = prefs().padding
          const auto = width() < 24 ? 0 : width() < 70 || prefs().spacing === "tight" ? 1 : 2
          return padding === "auto" ? auto : Math.min(padding, Math.max(0, Math.floor((width() - 1) / 2)))
        }
        const surface = () => pressed() ? ctx.theme.background.action.primary.pressed
          : hover() ? ctx.theme.background.raised.high : ctx.theme.background.raised.base
        const secondary = createMemo(() => {
          const bg = luminance(surface())
          const fg = luminance(ctx.theme.text.muted)
          const ratio = (Math.max(bg, fg) + 0.05) / (Math.min(bg, fg) + 0.05)
          return !hover() && ratio >= 4.5 ? ctx.theme.text.muted : ctx.theme.text.base
        })
        createEffect(() => {
          if (!shown() || !order().includes("allowance") || !state()?.providers.length) return
          const clock = setInterval(() => setNow(Date.now()), 1000)
          onCleanup(() => clearInterval(clock))
        })
        const placed = createMemo(() => {
          let edge = 0
          return groups(view(), prefs().widgets, width() - 2 * inset(), prefs()).map(group => {
            const margin = group.start - edge
            edge = group.start + group.width
            return { ...group, margin }
          })
        }, [], {
          equals: (a, b) => a.length === b.length && a.every((g, i) => {
            const other = b[i]!
            return g.start === other.start && g.side === other.side && g.width === other.width &&
              g.parts.length === other.parts.length && g.parts.every((p, j) => p.text === other.parts[j]?.text && p.tone === other.parts[j]?.tone)
          }),
        })
        return <Show when={shown()}>
          <box id="status-bar.terminal" width="100%" height={1} flexShrink={0} overflow="hidden"
            flexDirection="row" paddingLeft={inset()} paddingRight={inset()} backgroundColor={surface()}
            onSizeChange={function () { setWidth(this.width) }}
            onMouseOver={() => setHover(true)}
            onMouseOut={() => { setHover(false); setPressed(false) }}
            onMouseDrag={() => setPressed(false)}
            onMouseDown={event => {
              if (event.button !== 0) return
              event.stopPropagation()
              event.preventDefault()
              setPressed(true)
            }}
            onMouseUp={event => {
              // OpenTUI hit-tests up independently. Mounting a dialog on down
              // would put its dismissible backdrop under this same release.
              if (event.button !== 0 || !pressed()) return
              event.stopPropagation()
              event.preventDefault()
              setPressed(false)
              if (!event.isDragging) void open()
            }}>
            <For each={placed()}>{group =>
              <text id={"status-bar." + group.side} width={group.width} flexShrink={0} wrapMode="none" selectable={false}
                marginLeft={group.margin}>
                <For each={group.parts}>{part =>
                <span style={{ fg: pressed() ? ctx.theme.text.action.primary.pressed
                  : !part.tone ? ctx.theme.text.base : part.tone === "textMuted"
                  ? secondary() : ctx.theme.text.feedback[part.tone].base }}>{part.text}</span>
                }</For>
              </text>
            }</For>
          </box>
        </Show>
      }
      const unmount = ctx.ui.slot({ append: "app", render: bar })
      onCleanup(() => { closed = true; pending?.abort(); unmount() })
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
