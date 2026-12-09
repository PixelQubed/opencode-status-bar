# Performance and resource audit

## Settings responsiveness, 2026-12-09, commit `bd022c8`

Isolated Desktop 2.4.5 at 1294 px, display scale 1.25: each interaction 12 times in the page itself, the time from the
input event to the end of its handler and to the next frame, and whether the change was on screen by that frame.

| Interaction | Handler median / worst (ms), `bd022c8` | To the next frame, worst (ms) | Shown by the next frame | Before the row memos |
| --- | --- | --- | --- | --- |
| Detail View slider, Graph Height | 3.3 / 4.9 | 5.1 | 12 / 12 | 10 to 13 ms median, 24.6 ms worst |
| Detail View slider, Line Thickness | 3.0 / 3.8 | 3.9 | 12 / 12 | |
| Detail View switches | 3.0 to 3.1 / 3.9 | 6.0 | 12 / 12 | |
| Detail View override lock | 3.3 / 3.9 | 6.2 | 12 / 12 | |
| Widgets slider, Size | 2.4 / 3.3 | 4.3 | 12 / 12 | |
| Widgets switch | 2.6 / 3.5 | 5.8 | 12 / 12 | |

Before either fix the handlers took about 0.1 ms because the change did not reach the page at all (see
docs/qualification.md). A dragged slider writes the store once, when it settles, instead of once per step.

Harness, `perf --baseline 851723f --reps 5` (ms per event, net, median of five; method as below):

| Event | `bd022c8` | `851723f` | Budget |
| --- | --- | --- | --- |
| The bar's countdown tick, view closed | 0.88 | 4.92 | 8 |
| New figures, view closed | 2.85 | 6.81 | 8 |
| One resize frame | 2.20 | 1.47 | 8 |
| The view's clock tick | 2.16 | 5.40 | 8 |
| New figures, view open | 4.89 | 9.59 | 8 |
| A pointer move over a graph | 1.10 | — | 8 |
| A setting changed, Widgets tab | 8.18 | 14.97 | 16.7 |
| A setting changed, Detail View tab | 12.32 | — | 16.7 |
| Opening the allowance view | 32.39 | 26.11 | — |
| Opening and closing it | 25.05 | 27.92 | — |

- Opening the view is bimodal on this build: runs of 24.5 to 25.0 ms or 32.6 to 37.4 ms (`851723f`: 23.8 to 27.7 ms),
  while opening and closing is 24.8 to 25.9 ms every time. Its cause was not isolated. It is the user's own action,
  once, and has no budget.
- The resize frame costs 0.7 ms more, as recorded below: the bar fits itself before it paints.
- The harness's settings figures include the preview's layout and are the cost of a change through the harness's
  scripted API; Desktop's own figures are in the table above.

## 1.1.0 renderer, 2026-12-09, commit `530119b`

The bar and its detail views in the browser harness (`node test/harness/checks/run.mjs perf --baseline <ref> --reps 5`,
see [test/harness/checks/README.md](../test/harness/checks/README.md)): the real components with Desktop 2.4.5's
stylesheet, in headless Chromium over CDP, at 1400 × 900, scale 1, scripted figures. Each figure is Chromium's
main-thread time per event (`Performance.getMetrics` TaskDuration), the median of five runs, net of what driving the
page costs (an empty evaluation, 0.16 ms; a pointer move, 0.25 ms). Both builds of each comparison ran in the same
browser with the same harness and scene. Not a Desktop window: the Desktop renderer was not measured (see below).

| Event | `851723f` (1.1.0 candidate) | `776314a` (before this pass) | `530119b`, run 1 | `530119b`, run 2 | Budget |
| --- | --- | --- | --- | --- | --- |
| The bar's countdown tick, view closed | 4.53 | 3.90 | 0.81 | 0.68 | 8 |
| New figures, view closed | 6.30 | 6.86 | 2.87 | 6.72 | 8 |
| One resize frame (1400 to 500 px, 15 px a frame) | 1.29 | 4.14 | 2.07 | 1.98 | 8 |
| The view's clock tick (every second while open) | 4.93 | 56.93 | 1.99 | 1.95 | 8 |
| New figures, view open | 9.24 | 112.36 | 4.58 | 4.48 | 8 |
| A pointer move over a graph | — | 2.06 | 1.04 | 1.04 | 8 |
| A setting changed, Widgets tab | 14.13 | 103.87 | 7.85 | 7.35 | 16.7 |
| A setting changed, Detail View tab | — | 131.11 | 10.25 | 9.97 | 16.7 |
| Opening the allowance view | 23.70 | 85.26 | 22.57 | 23.82 | — |
| Opening and closing it | 26.97 | 168.89 | 25.78 | 25.14 | — |

All figures in ms. A dash: the build has no such event (no graph hover or Detail View tab in `851723f`).

- Every recurring event (ticks, figures, resizing, pointing) is within 8 ms, half a 60 FPS frame, and every settings
  change within one frame. The tables' runs are in `.qualification/checks/2026-12-09T12-04-15` and `…T12-07-39`
  (git-ignored).
- New figures with the view closed are bimodal on this build: runs of 2.8 to 3.0 ms or 6.8 to 7.5 ms (the worst run
  7.46 ms), where `851723f` gives 6.3 to 6.8 ms every time. Script time is 1.8 ms against 5.1 ms; the cause of the
  slower runs was not isolated.
- A resize frame costs 0.7 ms more than in `851723f`: the bar now fits itself before it paints, so no frame shows it
  clipped (`776314a`). The cost was 4.1 ms before this pass.
- Opening a view takes about 23 ms, more than one frame, as it did in `851723f`: about 7 ms of it is style, 5 ms
  script and 1 ms layout. It is the user's own action and happens once; it was 85 ms before this pass.
- Thirty openings and closings leave no DOM node, event listener or held resource behind (`cleanup` and `perf`).

What changed in this pass:

| Change | Effect |
| --- | --- |
| Stored preferences are repaired once per stored object (`normalise` keeps its result by input), and option values once per preferences object and option (`core/option-space.ts`) | Every figure, tick and setting read every option again, up to thousands of times; now each is read once per change of settings |
| Option definitions built once per family, looked up by key | Each lookup built the family's list and searched it |
| The detail views' frame and graph look built once per preferences object and device pixel ratio; number and date formatters kept by locale and options | Each figure drawn built them again |
| The Detail View preview draws nothing while its tab is hidden; the tab's rows stay, so OpenCode's settings search, deep links and keyboard reach them | Every figure and tick redrew the hidden preview |
| One graph of every window and the compared bars keyed by window id, and the graphs' series, points, tooltip rows, bars and key updated by position | New figures rebuilt both layouts |
| The bar's fit inputs leave the detail views' options out | A detail view's option refitted the bar |

## 0.1.0-rc.2 audit, 2026-12-06

Measured where a measurement was possible; everything else is a code reading and is labelled as such.

### Measured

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
taken before the later widgets and logos. 1.1.0's bundle is 435.64 kB (132.70 kB gzip).

### Code reading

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
  Desktop. The 1.1.0 figures above are the harness's, in Chromium, not a Desktop window.
- A plugin-disabled baseline for the renderer.

These measurements remain to be made.
