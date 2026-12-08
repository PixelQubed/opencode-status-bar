# Feature request: a `window.top` slot for GUI plugins

Filed 8 December 2026 as [anomalyco/opencode#69210](https://github.com/anomalyco/opencode/issues/69210), shortened to
fit the repository's feature-request template (which asks for brief issues). The fuller draft it was condensed from
follows.

---

**Title:** GUI plugins: add a `window.top` slot, the counterpart of `window.bottom`

### Summary

GUI plugins can draw a full-width strip at the bottom of the window through the `window.bottom` slot. There is no
equivalent at the top. Please add `window.top`: a full-width strip between the window's title area and its content,
with the same lifecycle and layout behaviour as `window.bottom`.

### Motivation

Status and information bars (usage and allowance meters, context-window fill, Git state, clocks) are a common
plugin. Some users want them at the top, next to where they read session titles and tabs, or want two bars, one at
each edge. Today the only window-level slot is `window.bottom`. The nearest slot to the top, `session.header`, is the
timeline's title row: it is per session, absent on screens without a timeline, shared with the title and its actions,
and asks content to collapse (`compact`) whenever the title needs room, so it cannot hold a bar.

Without a slot, a plugin would have to position its bottom content at the top with CSS, move nodes into the host's
header, or patch the app. All three break with host layout changes and can cover host controls. A supported slot
avoids that.

### Proposal

Add to `SlotMap` in `@opencode/plugin/gui`:

```ts
/** Full-width strip over the window content, under the title bar (or the window's top edge). */
readonly "window.top": Record<string, never>
```

Equivalent behaviour to `window.bottom`:

- **Scope:** one per window, rendered on every screen of the window (home, sessions, settings), not per session.
- **Lifecycle:** mounted once when the plugin's slot is added and kept mounted across navigation; unmounted when the
  plugin is disabled or the slot is withdrawn; a render that throws renders nothing and records the error, as for
  other slots.
- **Layout:** full window width; its height is the content's own (zero when the content renders nothing), and the
  window content shrinks to make room rather than being overlapped; `order` sorts several plugins' contents, as for
  other slots.
- **Stacking:** below the host's title bar and window controls, above the content; it does not cover the host's own
  header controls, dialogs or toasts.
- **Windows:** present in every window that has `window.bottom` (and, ideally, in the separate Settings window too,
  which has neither today).

### Compatibility

Additive: a new key in `SlotMap`. Plugins built against an SDK without it are unaffected. A plugin can check for it
at build time (`"window.top" extends keyof SlotMap`). A run-time way to ask which slots the host renders would also
help plugins that support several app versions.

### Alternatives considered

- `session.header`: per session and collapses with the title; see Motivation.
- CSS repositioning, DOM reparenting or patching the host: fragile, and not something a plugin should do.

### Example use

```ts
ctx.add(Slot, { at: "window.top", render: () => <StatusBar placement="top" /> })
```
