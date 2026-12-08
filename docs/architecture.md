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

- **`src/core/`** holds pure, tested logic with no host imports: header and frame parsers, the telemetry model and
  its validation (`telemetry.ts`), the account-aware store (`store.ts`) and usage history (`history.ts`), provider
  usage addresses (`endpoints.ts`), classification, source adapters, session statistics, formatting, preferences
  (`prefs.ts`) and each widget's options (`widget-options.ts`).
- **`src/telemetry/`** is the server part's service: `service.ts` owns every figure, keyed by provider and account,
  and `scheduler.ts` paces every source that has to ask. See [telemetry.md](telemetry.md).
- **`src/server.ts`** wires the service to the host: hooks, the event subscription, OpenCode's provider and
  integration lists, storage and the `status-bar` RPC. It never reads bodies, changes a request or throws into the
  host.
- **`src/gui.tsx`** registers a bar at every placement the host has a slot for (`window.bottom` only, in 2.4.5), the
  settings page, two commands and the stylesheet. `src/core/placement.ts` names the placements and gives each bar its
  preferences; `src/gui/placements.ts` checks the supported ones against the SDK's slots when the plugin is built. See
  [decisions/0002-bar-placement.md](decisions/0002-bar-placement.md).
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
