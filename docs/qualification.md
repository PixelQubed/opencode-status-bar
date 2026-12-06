# Qualification

## Isolated profile

`scripts/isolated-desktop.ps1` runs the installed Desktop against `<repo>\.qualification` (git-ignored):

- `OPENCODE_DESKTOP_TEST_ROOT`, `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` and `XDG_*` all point inside it,
  and inherited `OPENCODE_*` variables are removed.
- Its own `config\opencode\opencode.json` lists only this checkout (`file:///P:/Git/tools/opencode-status-bar`).
- Its own `service.json` uses loopback port 28961 and a random password that is never printed.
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
| Load | PASS: `GET /api/plugin` on the isolated service listed `status-bar`, source `local` (`P:\Git\tools\opencode-status-bar`), features `server`, `rpc`, `gui`, status `active`. |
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
