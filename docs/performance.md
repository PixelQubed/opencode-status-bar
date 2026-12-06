# Performance and resource audit

Audit of `0.1.0-rc.2`, 2026-12-06. Measured where a measurement was possible; everything else is a code reading and is
labelled as such.

## Measured

| Item | Result | How |
| --- | --- | --- |
| GUI bundle | 168 100 bytes, 48.3 kB gzip (minified, one CommonJS file) | `vite build` |
| Of which provider logos | 21.6 kB source, 8.1 kB gzip (22 monochrome symbols) | size of `src/gui/provider-logos.ts` before minification |
| Server: read the headers of a response (13 headers, two families) | 3.6 µs | Bun 1.3.14, 100 000 runs after warm-up, Windows 11 |
| Server: read a `rate_limits` frame | 0.6 µs | same |
| Server: normalise stored preferences | 0.7 µs | same |
| Unit tests | 125 tests in 0.24 s | `bun test` |
| Service idle, server part active | 0.08 % of one core, 187.7 MB working set (whole service) | `scripts/measure-idle.ps1 -Seconds 60`, commit `9705ab8`, isolated profile |

The server work per model response is microseconds, so passive capture cannot be felt in a stream. The idle figure was
taken before the later widgets and logos; the renderer was not measured (see below).

## Code reading

| Area | Finding | Action |
| --- | --- | --- |
| Timers | One GUI interval: every 15 s for countdowns, every 1 s only while a detail view is open. The server has an announce debounce (at most one per second), a save debounce (2 s) and one refresh timer for the opt-in reads. All timers, listeners, observers, channels and subscriptions are acquired through a ledger and released on dispose; Settings → Diagnostics shows the counts. | none |
| Observers | One `ResizeObserver` for the bar, one per open popover; no polling for layout. | none |
| Fit loop | Refitting thins the bar step by step and re-measures. It is now gated by a memo of the inputs that can change widths (window width, size tier, preferences, provider names and the digit count of values), so a value change that does not alter a width no longer triggers it. Before this change every refresh could start a measure pass and a visible flash. | done in `34a535a` |
| Value updates | Values are plain text nodes; the highlight animation that caused the flash was removed. | done in `34a535a` |
| Network | Opt-in only: one GET per source about every five minutes, made only by the server part, so shared by every window (the working-tree and cooldown reads in the windows share one fetch through a Web Locks leader); a manual read at most once a minute; 12 s timeout, 256 KB cap. Commands: 10 s timeout, 256 KB cap. | none |
| Frames | Only frames up to 64 KiB that mention rate limits are parsed; a cheap pattern test (`rate_limit`, `usage_limit`) runs before any JSON parsing. | none |
| Logos | Bundled as strings and inserted with `innerHTML` once per mark. 8 kB gzip is 17 % of the bundle. A lazy chunk is not possible in a single-file GUI bundle. | accepted; the generator keeps only the 22 listed providers |
| Persistence | Allowance windows are saved with a 2 s debounce, however many responses arrive. | none |

## Not measured

- The Desktop renderer's CPU and memory with the bar, idle and during a streaming session. The isolated profile has no
  model credentials and the bar must never cause model requests, so an active-session measurement needs the owner's
  Desktop.
- A plugin-disabled baseline for the renderer.

These are the next measurements to make before a stable `1.0.0`.
