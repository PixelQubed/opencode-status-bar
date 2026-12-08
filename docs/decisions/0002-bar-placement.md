# 0002: Bar placement: bottom only until the host has a top slot

Status: accepted for 1.1.0, 8 December 2026.

## Problem

The owner asked for a status bar at the top of the window, at the bottom, or at both, each configured on its own.
A plugin can draw only where the host gives it a slot.

## What the host offers (OpenCode Desktop 2.4.5, `@opencode/plugin` 2.4.5)

The SDK's `SlotMap` (`dist/gui/registries.d.ts`) lists every place a `Slot` can render:

| Slot | Where | Scope | Fit for a bar |
| --- | --- | --- | --- |
| `window.bottom` | Full-width strip under the window content, above toasts | The window | Yes: the bar's slot today |
| `session.header` | The timeline's title row | One session timeline; cached timelines stay mounted while hidden (`active` is false) | No (see below) |
| `session.location.menu` | Rows in the project and location menu | One session, while the menu is open | No: menu rows |
| `session.panel.end` | Actions at the end of the side region's tab strip | One session screen | No: a few icon buttons |

There is no `window.top` or other window-level slot near the header. The installed Desktop renders only
`window.bottom` at window level. A plugin cannot ask at run time which slots the host renders, and a slot the host
does not know is simply not rendered.

### `session.header` as a near-top alternative

It is the closest supported slot to the top of the window, and it is not an acceptable home for the bar:

- It belongs to one session's timeline, not the window: it is absent on screens without a timeline (home, settings),
  and every cached timeline mounts its own copy.
- It shares a row with the session title and its actions. The host sets `compact` when the title does not fit beside
  the actions and expects the content to collapse to an icon so the title keeps the room. A bar of allowances,
  context and branch would collapse there at ordinary widths.
- It is not full width, so the bar's layout (left, centre and right groups, measured fit) does not carry over.

A widget or two might suit it later as a separate feature (an allowance summary that collapses to an icon); it is not
the top bar.

## Decision

1. **The bar stays at `window.bottom`, the only supported placement.** Nothing about a top bar is shown in settings:
   no placement choice, no top layout, no bar selector in the organiser.
2. **No simulated slot.** No CSS positioning of the bottom bar to the top, no moving DOM nodes into the host's header,
   no patching the host. Each would break with any host layout change and draw over host content.
3. **The architecture is ready for more bars.** `src/core/placement.ts` names each placement and the slot it needs.
   `prefsFor` gives a bar the shared preferences with its own layout and look over them (the bottom bar's own are the
   top-level preferences every store has held, so nothing migrates). `src/gui.tsx` adds one bar per supported
   placement; every bar renders from the same status, so a second bar adds no telemetry request, timer or listener of
   its own beyond its own rendering.
4. **Capability detection is at build time.** `src/gui/placements.ts` states which placements are supported and the
   compiler checks the statement against `SlotMap`: once the SDK gains `window.top`, `top: false` stops compiling. The
   build then fails until the top bar is wired up and offered, so the new slot cannot go unnoticed. This was checked
   by adding `window.top` to `SlotMap` in a scratch type-check: it failed with `Type 'false' is not assignable to
   type 'true'` at `SUPPORTED`.
5. **Ask upstream.** Filed as [anomalyco/opencode#69210](https://github.com/anomalyco/opencode/issues/69210): a
   `window.top` slot with the same lifecycle and layout behaviour as `window.bottom`
   ([../upstream-window-top.md](../upstream-window-top.md) has the fuller draft).

## When `window.top` arrives

1. Set `top: true` in `SUPPORTED` (the build asks for it).
2. Store the top bar's own settings under a new optional key (for example `bars.top`, holding `BarOwn`), off by
   default, so existing installations keep exactly one bar until the user adds the second.
3. Add the bar selector to the organiser (Bottom, Top), with copy and move between bars, reset a bar, and show or hide
   each, as the brief describes; the organiser and settings already edit one bar's preferences at a time.
4. Give each bar's DOM ids and the overflow menu a per-placement suffix, and let only one bar own effects that act on
   the host (hiding OpenCode's own context ring).
5. Exercise both bars in the harness and in an isolated Desktop profile.

## Consequences

- 1.1.0 ships with the bottom bar only; the top-bar request does not block the release.
- The settings show only what works.
- A later SDK update fails this plugin's build at one obvious line rather than silently ignoring a new slot.
