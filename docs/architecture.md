# Architecture

```
server process                                    Desktop window
src/server.ts                                     src/gui.tsx
  http.response ─┐                                  Slot window.bottom ──> gui/bar.tsx ──> gui/popover.tsx
  ws.receive ────┼─> core/headers, core/frames        SettingsPage ───────> gui/settings.tsx
                 └─> core/tracker ── storage          Command toggle / settings
                       │                             gui/status.ts (reactive model)
                       └─ RPC status-bar ── snapshot ──┘  ├─ ServerRef.data: sessions, messages, vcs, usage, models
                          event changed                   ├─ composer model
                                                          └─ RPC antigravity-acp.getState (cooldown)
```

## Parts

- **`src/core/`** holds pure, tested logic with no host imports: header and frame parsers, the allowance tracker,
  classification, source adapters, session statistics, formatting and preference normalisation.
- **`src/server.ts`** is the server plugin. It reads response headers and WebSocket frames of model requests OpenCode
  already makes, keeps the latest window per provider in a `Tracker`, persists it in plugin storage
  (`allowances.v1`, debounced) and serves it through the `status-bar` RPC. It never reads bodies, changes a
  request or throws into the host.
- **`src/gui.tsx`** registers the bar in `window.bottom`, the settings page, two commands and the stylesheet.
- **`src/gui/status.ts`** derives everything the bar shows from data the host has already synced. Its only requests
  are listed in its header comment; none reaches a provider.

## Principles

1. **Observe, never ask.** Allowances come from traffic that already happens. A refresh of OpenCode's own usage runs
   only when the user presses the button for it.
2. **Unknown is a value.** A provider without telemetry is shown as unknown, not as zero or full.
3. **Native look.** Host components (`Tooltip`, `Button`, `Select`, `Switch`, settings layout) and `--v2-*` tokens
   only; the bar copies the debug bar's metrics (20 px cells, 10 px labels, 11 px tabular figures).
4. **Small footprint.** One clock, 15 s while closed and 1 s while a detail view is open. Antigravity is polled
   locally every 20 s only while one of its models is routed.
