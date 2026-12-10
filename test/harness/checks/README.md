# Harness checks

Scripted qualification of the real bar, detail views and settings page in the layout harness (`test/harness`): the
plugin's own components with OpenCode Desktop's stylesheet, fonts and icons, driven in a headless Chromium over the
Chrome DevTools Protocol. Every figure comes from the harness's scripted scene (`test/harness/scene.ts`); nothing is
read from a live OpenCode, a provider, a credential or the user's configuration.

## Running

```powershell
node test/harness/checks/run.mjs                      # every check but perf and markup
node test/harness/checks/run.mjs hover flicker         # named checks
node test/harness/checks/run.mjs perf --baseline 851723f --reps 3
node test/harness/checks/run.mjs markup --baseline HEAD   # a refactor: the views' markup must not change
node test/harness/checks/run.mjs hover --scales 1.25,1.5,1.75
```

| Option | Meaning |
| --- | --- |
| `--reps <n>` | Repetitions of each performance scenario; the median is reported (default 3) |
| `--baseline <ref>` | Also run a git ref (perf and markup): its source with this checkout's harness, in a temporary worktree under the primary checkout's `.worktrees/qual-baseline`, removed afterwards |
| `--scales <list>` | Also run the hover check in a Chromium started at each real device scale factor (not emulation) |
| `--url <url>` | The harness to check (default `http://127.0.0.1:28968/`) |
| `--cdp <port>` | Use a Chromium already listening on this debugging port instead of starting one |

The runner starts what it needs and is not already running, and stops what it started:

- the harness's Vite server (`bun run harness` does the same by hand), after extracting the Desktop's stylesheet,
  fonts and icons into `.qualification/harness` if that was never done. This needs OpenCode Desktop installed;
  `OPENCODE_ASAR` names another install;
- a headless Chromium with its own profile in `.qualification/checks`: `CHROME_PATH`, else a Playwright Chromium
  (`npx playwright install chromium`), else an installed Chrome or Edge. The browser's own profile is never used.

Results go to `.qualification/checks/<time>/`: one JSON file per check, `summary.json` and the captures. The folder is
git-ignored. The exit code is 1 when a check fails.

## Checks

| Check | What passes |
| --- | --- |
| `hover` | In ten environments (dark, light with reduced motion, 520 px, a 260 px tall window, the view at 130 % and 480 px, at 80 % with 50 % padding, line with time markers, bar graph, one graph, snapped tracking): real pointer moves at seven points across every graph draw the crosshair within 1 px of the pointer (snapped tracking excepted), a tooltip inside the window that does not cover the pointer, and leaving clears both. Pointing reads no history, redraws no line and keeps one tooltip element; synchronised hover shows the moment on every card |
| `flicker` | Every layout keeps its graph or reserved graph space in the bar's view and the Detail View preview. With 400 ms history reads, opening, new figures, a clock tick, settings changes and a reset preserve the expected view. Switching account, switching back and an allowance reset never draw another account's or an ended period's history. The actual bar popover also distinguishes two scopes with the same account label. During a rapid A → B → A switch, the recorded B response arrives after the new A graph renders and cannot change its recorded line |
| `fit` | At 760, 560 and 470 px, while shares change width and settings reset, no frame paints the bar overflowing |
| `layout` | In OpenCode's own column, in narrower windows and in Wide Mode's wider columns, the Detail View tab is side by side, scaled to fit or stacked as each case expects; side by side, the options keep at least 240 px and the preview at least 80 % of its size, to the right; no option's title and control overlap and no text is cut short; scrolled, the preview stays just below the page's sticky header (as OpenCode's) and answers the pointer; in a 560 px tall window, shorter than the preview, its foot stays in view scrolled 30, 50 and 70 % through the options; a fixed view width is kept; the page carries Wide Mode's `data-wide-mode` and nothing scrolls sideways. In a 1400 px column, the other tabs keep everything inside their panel |
| `settings` | In the store as the host keeps it (each write applied in place): a slider dragged through 30 steps shows each step by the next frame, writes nothing while moving and once when it settles, with the stored value the shown one, keeping focus; switches, and edits while new figures arrive, show by the next frame (median within 16.7 ms); a change left pending across a tab switch is written once and stays shown; the preview's providers going and returning, and one window going and returning, leave the page drawing. No errors, no remount, the tab changes only when clicked, and the scroll position is kept |
| `sizes` | One widget made larger (130 %) and then smaller (85 %): only that widget's type size and height change, every other widget keeps its own, the bar grows to fit the larger one and keeps its height for the smaller, and no cell is cut off by the bar |
| `cleanup` | Thirty view openings, ten passes through settings and every tab, and hiding the bar leave no DOM nodes, event listeners or ledger resources (timers, listeners, observers, channels, subscriptions) behind; a view opened again while it is still closing stays open |
| `perf` | Main-thread time per event, net of what driving the page costs, for: the bar's countdown tick, new figures, a resize frame, opening the view, the view's clock tick, new figures with the view open, a pointer move, opening and closing the view, and a setting changed on the Widgets and Detail View tabs. Work that recurs while the user does something else (ticks, figures, pointing, resizing) must stay within 8 ms, half a 60 FPS frame; a settings change, the user's own action, within one frame (16.7 ms) |
| `markup` | With `--baseline`: in seven scenes (defaults, Developer mode, one graph, compared bars, sparklines, segments, options turned off), with every widget on, each of the 16 detail views the bar opens and the Detail View preview render the same HTML as the baseline's, generated ids aside. Without a baseline it records each view's markup and hash. The markup is in `markup-views.json` |

Wide Mode is emulated by its layout contract's own rule (a page carrying `data-wide-mode` takes the width the check
sets, `test/harness/index.html`). Wide Mode's real stylesheet in a Desktop window is a manual check: see
`docs/qualification.md`.

## Method notes

- The performance figures are Chromium's thread-time counters (`Performance.getMetrics`), not wall time, so another
  load on the machine affects them little. They are a headless renderer's, comparable between runs and builds on one
  machine, not a prediction of a particular Desktop's frame times.
- The scoped flicker case captures the synthetic period at request dispatch using the provider and account key.
  It checks the rendered recorded line and records when the delayed response actually arrives. The checks use the
  harness's native select stand-in and establish behaviour of the plugin's
  Solid popover. OpenCode Desktop's own select, transport and authenticated accounts require separate qualification.
- A baseline run copies this checkout's harness into the baseline worktree, so both builds answer the same scene and
  controls. A ref whose source the harness cannot mount (a much older one) is not supported.
- Add a check as `<name>.mjs` default-exporting `{ name, description, run(page, ctx) }` returning
  `{ pass, results, failures }`, and list it in `run.mjs`.
