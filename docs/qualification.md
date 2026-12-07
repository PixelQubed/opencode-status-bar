# Qualification

## Isolated profile

`scripts/isolated-desktop.ps1` runs the installed Desktop against `<repo>\.qualification` (git-ignored):

- `OPENCODE_DESKTOP_TEST_ROOT`, `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` and `XDG_*` all point inside it,
  and inherited `OPENCODE_*` variables are removed.
- Its own `config\opencode\opencode.json` lists only this checkout (this checkout as a `file://` URL).
- Its own `service.json` uses a loopback port (28961 from the primary checkout, 28963 from the `telemetry-ux`
  worktree, chosen with `-Port`) and a random password that is never printed.
- `AGY_BIN` points at a missing file, so no Antigravity CLI can start from it.
- `stop` ends only an `OpenCode.exe` whose every child carries the profile path, and services whose command line
  carries it.

The Desktop binary and updater are shared with every other profile. An update installer closes every Desktop, so
updates are never started from the isolated window.

## Results, 2026-12-05, commit `0cc5681`

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 45 tests, 0 failures; Vite build `dist/gui-experimental.cjs` 56.78 kB (gzip 15.88 kB), identical to the committed file. |
| Isolation | PASS: Desktop 48004 and its children ran with `--user-data-dir=…\.qualification\desktop`; the service was staged at `…\.qualification\desktop\cli\2.4.5-x64\opencode-cli.exe` and listened on 127.0.0.1:28961. The live service and other profiles' services were not touched. |
| Updater | PASS: the isolated Desktop logged `autoInstallOnAppQuit: false` and "Update for version 2.4.5 is not available". Nothing was downloaded. |
| Load | PASS: `GET /api/plugin` on the isolated service listed `status-bar`, source `local` (this checkout), features `server`, `rpc`, `gui`, status `active`. |
| Rendered bar, detail views, settings, commands, themes, narrow window, keyboard | PENDING: needs screen access to the isolated window. |
| Live provider headers and frames | NOT RUN: the isolated profile has no model credentials, and the bar must not cause model requests (milestone M2). |

## Idle measurement, 2026-12-06, commit `9705ab8`

`scripts/measure-idle.ps1 -Seconds 60` against the isolated profile. Only the service was running (no Desktop, so no
GUI part of the bar was loaded).

| Process | Window | CPU (% of one core) | Working set |
| --- | --- | --- | --- |
| `opencode-cli` 20500 (service, server part active) | 60 s | 0.08 | 187.7 MB |

Not measured: the Desktop renderer with the bar, behaviour during an active session, and a plugin-disabled baseline.
Screen access was not granted, so these remain open.

## On-screen check, 2026-12-06, commit `7f7277d`

Isolated Desktop 36084 (window rectangle matched before any click; the owner's Desktop 40500 was not touched). The
profile has no model, session or Git project, so only the widgets that need none were visible.

| Check | Result |
| --- | --- |
| Bar renders under the window content | PASS: "Local" and "Idle" cells |
| Server detail popover | PASS: state Connected, kind, address 127.0.0.1:28961, "nothing is probed" note, settings button |
| Settings page in the native settings list | PASS: opened from the popover; sections render in the host style |
| Presentation Detailed applies immediately | PASS: cells became "SRV Local" and "ACT Idle" |
| Restore defaults | PASS: returned to Compact |
| Context, tokens, allowance, branch widgets and popovers | NOT CHECKED: need a session, model and project |
| Overflow menu, narrow width, light theme, reduced motion, keyboard navigation | NOT CHECKED |
| A contributed widget in a live window | NOT CHECKED (unit tests only) |
| Desktop renderer idle and active-session resource use | NOT MEASURED |

Stopped afterwards: only the isolated Desktop and service.

## 1.0.0, 2026-12-07

The owner accepted the release and set the version to 1.0.0. The code is 0.2.0-rc.2's, qualified below, with only the
version changed: `package.json`, the lockfile, the client version the Codex app-server read announces, and the docs.
`bun run check` passed again on Windows; the publish workflow qualifies the tagged commit on Linux before it publishes.

## Linux qualification, 2026-12-07, `0.2.0-rc.2`

GitHub Actions, `publish.yml` run by hand on `feat/telemetry-ux` (commit `0692938`, the release commit merged to main
unchanged), publish off, job `qualify` on `ubuntu-latest`, Node 24, npm 11.21.3, Bun 1.3.14. Run:
<https://github.com/PixelQubed/opencode-status-bar/actions/runs/47791595014>.

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts` and `bun run check` | PASS: TypeScript clean; 178 tests, 0 failures; `dist/gui-experimental.cjs` 276.16 kB (gzip 85.68 kB) |
| Committed GUI bundle reproduced | PASS |
| `npm audit --omit=dev` and `npm audit` | PASS: 0 vulnerabilities |
| Pack and verify | PASS: 49 files, dist-tag `next`, SHA-256 `1fa95ba19bd810a816cb05571322ea07b6dbb2cd48566ac989a0bb93eb36e942`, the same as the tarball packed on Windows from the same commit and the hash the run was given to enforce |
| Publish job | Skipped (manual run, publish off) |

## 0.2.0 qualification, 2026-12-07, OpenCode Desktop 2.4.5

Worktree `feat/telemetry-ux`, isolated profile on port 28963 (Desktop 62912; the owner's Desktop and service were not
touched). The profile has no model credentials, so figures came from the telemetry contract: a test contributor
published Claude (34 % five-hour, 81 % weekly), OpenRouter ($12.48 balance) and Z.AI (≈12 %, estimated).

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 173 tests, 0 failures; `dist/gui-experimental.cjs` 202.92 kB (gzip 57.49 kB) |
| Contract over RPC | PASS: `publish` accepted, `telemetry` read back the normalised figures, an immediate republish refused as `too-frequent`; every endpoint source `none/not-connected`, so no provider request was made |
| Bar and details | PASS: warning tone at 81 %, balance as money with no meter, "≈" on the estimate, readable provider names, contributor named in the detail |
| Keyboard | PASS: Escape closes a detail and returns focus to its cell; Left and Right move between cells; Enter opens the focused cell's detail with a visible focus ring |
| Narrow window (760 px) | PASS: cells thin to icons and the lowest-priority widget moves into the "…" menu; names return when widened |
| Light theme | PASS: bar, tabs and warning text legible; the selected tab keeps its contrast |
| Reduced motion | PASS (code path): the host sets `data-motion="reduce"` on the root, which the bar's styles and `reducedMotion()` read. Animation timing was not filmed |
| Settings tabs, search | PASS: four tabs with arrow-key navigation; searching "divider" from the Providers tab opened Appearance at the Dividers row |
| Drag to reorder | PASS: dragging Server's grip below Activity showed a drop line, moved it in the bar; its reset button restored it |
| Provider explanations | PASS: three providers "Reporting" with count, contributor and age; OpenCode "Unavailable: OpenCode is not signed in to this provider" |
| OpenCode's context ring | PASS: hidden while the context widget is on; shown again with the setting off, and when the plugin's UI is switched off |
| Disable and re-enable | PASS: switching the plugin's UI off in Extensions removed the bar and its styles at once; switching it on restored both. Found and fixed: a bar re-enabled from Settings kept an icon-only fit until the window was resized (the fit now also follows the cells' content) |
| Active session | NOT RUN: no model credentials in the isolated profile, and the bar must not cause model requests |

Defaults, preview and detail view revision (`0.2.0-rc.2`), same day and profile, after **Restore defaults**:

| Check | Result |
| --- | --- |
| `bun test`, `bun run check` | PASS: 178 tests, 0 failures; TypeScript clean; `dist/gui-experimental.cjs` 276.16 kB (gzip 85.68 kB), the increase being the 76 bundled provider marks |
| Settings | PASS: no separate sample; tabs directly under the page description; defaults read Provider mark "Icon", Usage gauges "Ring"; Widgets lists Model and Tokens off, Tokens between Allowances and Context |
| Bar as preview | PASS: on the Status bar settings page the bar showed a "Preview" tag, a sample branch and model and the context window (42 %) last; the demo allowances stayed live; clicking a cell opened nothing; leaving the page ended the preview |
| Default bar in a session | PASS: Local and the branch at the start; three allowances, each a logo and ring with no name, then a divider and the context window last, showing "—" with no step yet; no model or tokens cell |
| Context window switches | PASS: percentage off left the ring alone; icon on put OpenCode's context icon beside the ring (never inside it); Tokens switched on appeared beside the context window, inside the divider |
| Allowance detail | PASS: soft border, logo and name header, windows as cards with rounded meters, provenance in quieter text, "Last observed" with room above and below, other providers with logos and full names |
| A live context figure | NOT SEEN: needs a model step, which this profile cannot make; the sample in the preview uses the same cell |

Idle resource use, `scripts/measure-idle.ps1 -Seconds 60`, session page open, nothing running:

| State | Renderer CPU (% of one core) | Renderer working set | Service CPU | Service working set |
| --- | --- | --- | --- | --- |
| Bar on (first, just after publishing) | 0.26 | 201.3 MB | 0.60 | 312.0 MB |
| Plugin UI off | 0.18 | 207.0 MB | 0.10 | 305.4 MB |
| Bar on (repeat) | 0.23 | 206.6 MB | 0.21 | 307.8 MB |

The bar's steady cost is within a few hundredths of a percent of one core in the renderer and about 0.1 % in the
service; memory differences are within run-to-run noise. The first service reading includes the start-up reads after
publishing. One 60-second window per state, so treat these as indicative.

## Linux qualification and release audit, 2026-12-06, `0.1.0-rc.2`

GitHub Actions, `publish.yml` run by hand on `main` (commit `8fa021a`), job `qualify` on `ubuntu-latest`, Node 24, npm
11.21.3, Bun 1.3.14. Run: <https://github.com/PixelQubed/opencode-status-bar/actions/runs/47678568219>.

| Check | Result |
| --- | --- |
| `npm ci --ignore-scripts` from `package-lock.json` | PASS; esbuild 0.28.2 runs on linux x64 |
| `bun run check` | PASS: TypeScript clean; 125 tests, 0 failures; Vite build `dist/gui-experimental.cjs` 168.16 kB (gzip 48.31 kB) |
| Committed GUI bundle reproduced | PASS: `git diff --exit-code -- dist/` clean after the Linux build |
| `npm audit --omit=dev` and `npm audit` | PASS: 0 vulnerabilities (see docs/security.md) |
| Pack and verify | PASS: 42 files, SHA-256 `cdd5f0e4424cd79e672968950ebc42b3966f67ea64eaeed4c6b8794cec21ef44`, the same hash as the tarball packed on Windows from the same sources |
| Publish job | Not run (manual run, publish off) |

Not covered by the Linux run: the Desktop GUI, which exists only for Windows and macOS here; the bar was shown on
Windows (isolated profile, demo values) for the README screenshots.
