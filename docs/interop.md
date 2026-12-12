# Working with Status Bar from another plugin

Two independent interfaces, neither of which makes either plugin depend on the other:

- [Telemetry contract](#telemetry-contract-contract-1): read Status Bar's normalised usage figures, or publish
  figures for a provider it cannot read itself. Server or window side, over the `status-bar` RPC.
- [Widget contract](#contributing-a-widget-contract-1): add a widget to the bar. Window side, over window events.

## Telemetry contract (contract 1)

Status Bar's server part owns every allowance, balance and throttle it shows (docs/telemetry.md). Other plugins can
read them and add their own through three methods of the `status-bar` RPC. Call them with `ctx.rpc(TelemetryRpc)` in
a server plugin or `ctx.client.rpc(TelemetryRpc)` in a window. `TelemetryRpc` and the types are exported, optionally,
from `@pixelqubed/opencode-status-bar/telemetry`; the definition is plain data, so a plugin can copy it from
`src/rpc.ts` instead of importing the package. If Status Bar is not installed the call fails; treat that as "no
figures" and carry on.

| Method | Input | Answer |
| --- | --- | --- |
| `telemetry` | `{}` | `PublicTelemetry`: every provider and account with its windows, balances and throttle, and every source's state |
| `publish` | `Contribution` | `{ accepted: true }` or `{ accepted: false, reason }` |
| `withdraw` | `{ contract: 1, contributor, providerID? }` | `{ removed }` |
| event `changed` | | `{ revision }`: read `telemetry` again when you need the figures |

### Reading

```ts
import { TelemetryRpc, type PublicTelemetry } from "@pixelqubed/opencode-status-bar/telemetry"

const status = ctx.rpc(TelemetryRpc)
const read = async () => {
  const snapshot = (await status.telemetry({}).catch(() => undefined)) as PublicTelemetry | undefined
  const claude = snapshot?.providers.find(p => p.providerID === "claude-agent" && p.account.current)
  const week = claude?.windows.find(w => w.kind === "weekly")
  // week?.usedPercent is undefined when the share is not known: never treat that as 0 or 100.
}
status.events.on("changed", read, { signal })
```

The snapshot carries normalised figures only. It has no credential, no connection id (an account is an opaque,
stable `id`, OpenCode's `label` and whether it is `current`), no provider's free text, no error detail, no field
names and no settings. Every figure has a `source` and a `basis` (`observed`, `reported`, `calculated`, `configured`,
`estimated`) and an `observedAt`; decide staleness yourself from that time and `resetsAt`. A balance is an amount in
its `currency`, never a percentage. Reading keeps Status Bar's sources awake, so prefer the `changed` event to polling.

A source-local account may carry `unverified: true`. The optional `providerObservedAt` and `retrievedAt` fields distinguish a provider timestamp from the source's retrieval time. Unknown timestamps are omitted. Reading a cached snapshot preserves its observation time. For retained observations, use the selected server, the optional 256-bit location-scoped `account.scopeID`, the provider and the window. The existing short `account.id` remains available to contract 1 clients. Unverified snapshots omit the durable scope ID.

### Publishing

```ts
await status.publish({
  contract: 1,
  contributor: "acme-zai",            // your plugin, lower case: ^[a-z0-9][a-z0-9._-]{0,39}$
  label: "Acme Z.ai usage",           // shown to the user
  providerID: "zai-coding-plan",      // OpenCode's provider id
  account: { key: "team-1", label: "Team" },   // optional; never a secret
  windows: [{ id: "5h", kind: "five-hour", usedPercent: 42, resetsAt: Date.now() + 3_600_000, basis: "reported" }],
  balances: [{ id: "credit", amount: 12.5, currency: "USD", basis: "reported" }],
  ttlMs: 30 * 60_000,                 // how long the figures stay without a new publish
})
```

An omitted account is a source-local, unverified snapshot. A contributor may also mark a named scope `account.unverified: true`. Those scopes carry no account graph. Supply an opaque account key only when the source can attest it. An explicitly reported account keyed `default` remains distinct from an omitted account.

Send the source’s original `observedAt` when forwarding a cached reading. A new publication can renew the publication lifetime. Each contributor may have 16 live provider/account scopes. A live scope whose retained evidence was evicted requires an explicitly dated observation to recover. An equal value without an explicit timestamp keeps its per-figure evidence time, including when another window changes. An explicitly newer observation can confirm equal figures.

Rules Status Bar enforces:

- Figures are stored as `<contributor>:<id>` under an account of your own, so they never replace a figure Status Bar
  observed. They are always shown as contributed, with your label and the basis you declare. Declare `estimated` for
  anything you work out.
- A window must carry a share (`usedPercent`), a `limit` with `remaining`, or `limited: true`; anything else is
  dropped, and a contribution with no figure is refused (`empty`). Balances need an `amount`, a three-letter currency
  (or `credits`) and a basis.
- Contributions are held in memory only, never persisted; they lapse after `ttlMs` (default one hour, one minute to
  one day) unless published again, and disappear when OpenCode restarts. Withdraw them when your plugin stops.
- At most 16 windows and 8 balances per contribution, 8 providers per contributor, 16 contributors, and one publish
  per provider and account every 2 seconds (`too-frequent`). Text is clamped and control characters removed.
- Never send credentials, raw provider answers or personal data. A provider's detail view names the plugin that
  supplied its figures, and with Developer mode on, Settings, Providers, Telemetry Sources lists each contributor
  with its last result.

Refusal reasons: `contract`, `contributor`, `provider`, `account`, `observed-at` (more than a day old or in the
future), `empty`, `too-many`, `too-frequent`.

## Contributing a widget (contract 1)

Any plugin can add a widget to the bar without importing or depending on this package. Status Bar never depends on a
contributor either: if the contributor is absent its widget is simply not there, and if Status Bar is absent the
contributor's events go unanswered.

### Protocol

All events are dispatched on `window` of the GUI page.

| Event | Sender | Detail |
| --- | --- | --- |
| `opencode-status-bar:contribute` | contributor | `{ contract: 1, widget, accept?(result) }`, adds or replaces a widget by id |
| `opencode-status-bar:remove` | contributor | `{ id }` |
| `opencode-status-bar:ready` | Status Bar, on load | `{ contract: 1 }`: send your widget again |
| `opencode-status-bar:gone` | Status Bar, on dispose | none |

Registration is idempotent by id, so a contributor registers once at load and again on every `ready`. A widget is also
removed when its optional `signal` aborts, which is the simplest way to tie it to your plugin's lifetime.

### The widget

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

### Copy-paste contributor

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

### Safeguards

- Ids must match `^[a-z0-9][a-z0-9._:-]{0,47}$`. Built-in ids, `overflow` and `allowance` are reserved.
  The prefixes `allowance:`, `divider:` and `spacer:` belong to the layout. Registration reports the reserved prefix.
- At most 16 contributions; strings are clamped (label 40, text 28, tip 160, row value 120, note 240) and control
  characters flattened; at most 12 rows and 3 actions.
- Every call into a contribution is guarded. A throw, or a render error caught by a boundary, is counted; three in a row
  switch the widget off. Settings shows why and offers a retry. Other widgets and the bar are unaffected.
- The user controls each contributed widget like a built-in: switch, side, order. A widget whose plugin is not loaded
  keeps its place and shows "not loaded", with a button to forget it.
- Disposing Status Bar clears every contribution and removes its listeners (visible in Settings, Diagnostics).

### Suggested uses by the sibling plugins

These are proposals for the owners of those repositories. Nothing here has been implemented in, or tested with, them.

| Plugin | Possible widget |
| --- | --- |
| Session Guard | Guard state for the routed session (clear, warned, blocked) with the reason as detail |
| Extension Manager | Pending plugin updates or restart needed, with an action that opens its page |
| Configurator | Active configuration profile |
| Wide Mode | Current width mode, with an action to toggle |
| Animate Everything | Motion preset in effect |

None of them needs to register a widget to keep working, and Status Bar needs none of them.
