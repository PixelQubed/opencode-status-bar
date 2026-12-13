# Architecture

```
server process                                         Desktop window
src/server.ts                                          src/gui.tsx
  http.response, ws.receive ──┐                          Slot window.bottom ──> gui/bar.tsx ──> gui/popover.tsx
  retry hook ─────────────────┤                          SettingsPage ───────> gui/settings.tsx
  events (step, credential) ──┼─> telemetry/service ─┐   Command toggle / settings
  provider usage addresses <──┘     core/store       │   gui/status.ts (reactive model)
                                    telemetry/       │     ├─ ServerRef.data: sessions, vcs, usage, integrations
                                    scheduler        │     ├─ composer model
                                         │ storage   │     └─ RPC antigravity-acp.getState (cooldown)
                                         └─ RPC status-bar: state, setSources, refresh, report ── event changed
                                                       telemetry, publish, withdraw (other plugins, core/public.ts)
```

## Parts

- **`src/tui/`** is a separate OpenTUI entry. It appends one row to `home.footer` or
  `session.composer.top`. The command opens host select and alert dialogs independently of the row.
  `session.ts` reads OpenCode's session and location caches and uses the shared context calculations.
  `feed.ts` reads the existing server snapshot, coalesces change events and cancels outstanding reads on
  scope change or disposal. The history dialog requests only the selected account and checks the current
  reset period again before drawing. A local timer updates countdowns. This entry has no provider client,
  endpoint scheduler, credential store or Desktop dependency. Only presentation uses `terminal-layout`.

- **`src/core/`** holds pure, tested logic with no host imports: header and frame parsers, the telemetry model and
  its validation (`telemetry.ts`), the account-aware store (`store.ts`) and usage history (`history.ts`), provider
  usage addresses (`endpoints.ts`), classification, source adapters, session statistics, formatting, preferences
  (`prefs.ts`), and the options of each widget (`widget-options.ts`) and each detail view (`detail-options.ts`). Both
  option sets follow one set of rules, in `option-space.ts`: definitions, what a stored value must be, defaults and
  locks for every item, the order a value is resolved in, and repairing stored records. Each set keeps only its own
  definitions and what is particular to it.
- **`src/telemetry/`** is the server part's service: `service.ts` owns every figure, keyed by provider and account,
  and `scheduler.ts` paces every source that has to ask. See [telemetry.md](telemetry.md).
- **`src/server.ts`** wires the service to the host: hooks, the event subscription, OpenCode's provider and
  integration lists, storage and the `status-bar` RPC. It never reads bodies, changes a request or throws into the
  host.
- **`src/gui.tsx`** registers a bar at every placement the host has a slot for (`window.bottom` only, in 2.4.5), the
  settings page, two commands and the stylesheet. `src/core/placement.ts` names the placements and gives each bar its
  preferences; `src/gui/placements.ts` checks the supported ones against the SDK's slots when the plugin is built. See
  [decisions/0002-bar-placement.md](decisions/0002-bar-placement.md).
- **`src/gui/details.tsx`** builds the detail views a widget opens and the Detail View preview. It makes one scope
  (`details/scope.ts`: the environment, the views' look from their options in `detail-look.ts`, shared parts) and
  hands it to a module per kind of view: the allowance (`details/allowance.tsx`) and its windows as cards, one graph
  or compared bars (`details/allowance-windows.tsx`), the server and Git (`workspace.tsx`), the session, model,
  context and tokens (`session.tsx`), short facts and contributed widgets (`facts.tsx`). Graphs are in `usage-chart.tsx`.
- **`src/gui/status.ts`** derives everything the bar shows from the service's state and data the host has already
  synced, and reports the two readings only a window can make (OpenCode's usage route, the Antigravity cooldown).

## Principles

1. **Observe first, ask carefully.** Allowances come from traffic and events that already happen; a source that has
   to ask uses only an interface the credential is issued for, at a modest pace, and never makes a model request.
2. **Unknown is a value.** A provider without telemetry is shown as unknown, not as zero or full.
3. **Native look.** Host components (`Tooltip`, `Button`, `Select`, `Switch`, settings layout) and `--v2-*` tokens
   only; the bar copies the debug bar's metrics (20 px cells, 10 px labels, 11 px tabular figures).
4. **Small footprint.** One clock, 15 s while closed and 1 s while a detail view is open. Antigravity is polled
   locally every 20 s only while one of its models is routed.
5. **Work once per change.** Preferences are never changed in place, so a preferences object stands for one state of
   the settings: its repaired form, every option value and the views' look are kept by it and worked out again only
   when the settings change. Views keep their parts by id (a window, a series) and update them in place, so new
   figures and ticks redraw only what changed; a hidden preview draws nothing. See [performance.md](performance.md).
