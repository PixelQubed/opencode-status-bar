# Contributing a widget to Status Bar

Any plugin can add a widget to the bar without importing or depending on this package. Status Bar never depends on a
contributor either: if the contributor is absent its widget is simply not there, and if Status Bar is absent the
contributor's events go unanswered.

## Protocol (contract 1)

All events are dispatched on `window` of the GUI page.

| Event | Sender | Detail |
| --- | --- | --- |
| `opencode-status-bar:contribute` | contributor | `{ contract: 1, widget, accept?(result) }`, adds or replaces a widget by id |
| `opencode-status-bar:remove` | contributor | `{ id }` |
| `opencode-status-bar:ready` | Status Bar, on load | `{ contract: 1 }`: send your widget again |
| `opencode-status-bar:gone` | Status Bar, on dispose | none |

Registration is idempotent by id, so a contributor registers once at load and again on every `ready`. A widget is also
removed when its optional `signal` aborts, which is the simplest way to tie it to your plugin's lifetime.

## The widget

```ts
interface ContributedWidget {
  id: string                 // lower case, namespaced: "session-guard.state"; built-in ids are refused
  owner?: string             // shown in Settings
  label: string              // Settings and overflow menu name
  description?: string
  priority?: "high" | "medium" | "low"   // low overflows first on narrow windows; default low
  side?: "start" | "end"     // first placement only; the user can move it
  icon?: string              // a host icon name
  text(): string | undefined // short value; undefined hides the widget
  tone?(): "success" | "warning" | "danger" | "muted" | undefined
  tip?(): string | undefined
  detail?(): { title?: string; rows?: { label: string; value: string }[]; note?: string; actions?: { label: string; run(): void }[] }
  signal?: AbortSignal
}
```

`text`, `tone` and `detail` are read while the bar renders, so Solid signals inside them update the cell, and the bar
also re-reads them on its 15-second clock. The detail is data, not markup: Status Bar renders it in its own popover so
every widget looks native and none can break the layout.

## Copy-paste contributor

```ts
const controller = new AbortController()
const widget = {
  id: "acme.build",
  owner: "Acme Build",
  label: "Build",
  text: () => (state.running ? "building" : undefined),
  tone: () => (state.failed ? "danger" : undefined),
  detail: () => ({ rows: [{ label: "Last build", value: state.last }] }),
  signal: controller.signal,
}
const register = () =>
  window.dispatchEvent(new CustomEvent("opencode-status-bar:contribute", { detail: { contract: 1, widget, accept: r => r.ok || console.warn(r.reason) } }))
register()
window.addEventListener("opencode-status-bar:ready", register, { signal: controller.signal })
// On dispose: controller.abort()
```

Types are available, optionally, from `@pixelqubed/opencode-status-bar/contract`.

## Safeguards

- Ids must match `^[a-z0-9][a-z0-9._:-]{0,47}$`; built-in ids, `overflow`, `allowance` and `allowance:*` are reserved.
- At most 16 contributions; strings are clamped (label 40, text 28, tip 160, row value 120, note 240) and control
  characters flattened; at most 12 rows and 3 actions.
- Every call into a contribution is guarded. A throw, or a render error caught by a boundary, is counted; three in a row
  switch the widget off. Settings shows why and offers a retry. Other widgets and the bar are unaffected.
- The user controls each contributed widget like a built-in: switch, side, order. A widget whose plugin is not loaded
  keeps its place and shows "not loaded", with a button to forget it.
- Disposing Status Bar clears every contribution and removes its listeners (visible in Settings, Diagnostics).

## Suggested uses by the sibling plugins

These are proposals for the owners of those repositories. Nothing here has been implemented in, or tested with, them.

| Plugin | Possible widget |
| --- | --- |
| Session Guard | Guard state for the routed session (clear, warned, blocked) with the reason as detail |
| Extension Manager | Pending plugin updates or restart needed, with an action that opens its page |
| Configurator | Active configuration profile |
| Wide Mode | Current width mode, with an action to toggle |
| Animate Everything | Motion preset in effect |

None of them needs to register a widget to keep working, and Status Bar needs none of them.
