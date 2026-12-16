# Qualification

## Status Bar 1.3.0

See the [Windows qualification record](releases/desktop-1.3.0.md) for Desktop language switching,
charts and companion plugins, plus service and terminal checks on OpenCode 2.4.5 and 2.5.1.
The [machine-readable results](releases/windows-1.3.0.json) identify the exact candidate and captures.

## Terminal reference candidate

On 12 December 2026, the Windows candidate based on `db0f515` passed the checks below. Its source manifest
still reads 1.1.2 before release stamping. The local archive has SHA-256
`b2f1530630e47150538b5bcfb0fc2f573c5e02f0e561504e9d2bee4073d76ee5`. Identify this build by digest.

| Check | Observation |
| --- | --- |
| Clean npm lockfile install, `bun run check` | TypeScript, 445 tests with 6,091 assertions and the Vite build passed. Production and full npm audits reported zero vulnerabilities. The GUI bundle still matched SHA-256 `0eaba18e5c0cc64d1abb7568ed73acd3d6802bf6c06227976dcfe5dc18cac4a6`. All 87 packed files matched the source and an offline consumer installation. |
| Windows OpenCode 2.5.1, signed out, ConPTY | The normal package loaded the server and terminal. A second plugin contributed a synthetic weekly allowance. Home and the session composer displayed 37%, the detail showed the account, and withdrawal cleared it. Keyboard selection opened a two-sample 13% to 37% chart and hid and restored Session Cost. The prompt and quota survived resizing from 150 × 38 to 100 × 38, 70 × 22 and back. |
| Persistence and colour | The capture included foreground colour and Unicode gauges. After toggling ASCII Mode and restarting with `NO_COLOR=1` and no `COLORTERM`, the visible gauge read `##---- 37%`. This checks legibility, without asserting that the host suppresses all colour sequences. Unit tests cover grapheme clipping and cell budgets. |
| Attached service and Desktop | A separate authenticated loopback service passed the Home, session, detail, resize and removal checks. With Desktop and a terminal attached to the same service and project, the allowance appeared in both and cleared in both. Desktop retained one bar. The optional Taskbook widget could be switched off and on. The test clients exited and the owned listeners closed. |
| Retrieval | A separate signed-out `test/qualification/telemetry-host.py` run observed one Go request and one budget request across two directories, zero extra requests on reuse and two account-scoped histories. The terminal uses snapshot, change and on-demand history RPC only. |

To repeat, run the normal build and tests, pack the package, install it offline and use a new private profile
for each host. Follow the [terminal controls](guide.md#terminal) from Home and a disposable session. Exercise
both a local host and `--server` with a matching server package, then compare the same project in Desktop.
Use synthetic contributions and wait at least two seconds between readings. Verify focus after Escape, missing
readings after withdrawal, persistence after restarting and service shutdown.

These checks cover Windows 2.5.1 on one machine. Earlier terminal versions, other operating systems, physical
mouse and font behaviour, a separate network host, signed-in provider responses and paid chat remain unverified.
The Desktop minimum and previous release results below have separate evidence.

## Telemetry integrity release

The owner accepted the implementation for 1.1.2 on 10 December 2026 after testing it in live OpenCode Desktop 2.5.1. The
owner confirmed that using the agent in an OpenCode chat established the link for session-reported usage. The release
prep kept the runtime sources and GUI bundle from that build (`6366b41`). [First use](install.md#first-use)

| Release check | Result |
| --- | --- |
| Automated checks | Windows and Linux each passed TypeScript, 436 Bun tests with 5,645 assertions, and the Vite production build. Both reproduced the committed GUI bundle, SHA-256 `131c6fa1a17370b710ec13ec6f9438f272bb439d48c5296676042040b9361a4f`. |
| Clean Linux build | A disposable Debian x86-64 container cloned the candidate from a Git bundle. Node 24.23.0, npm 11.21.3 and Bun 1.3.14 installed the npm lockfile with lifecycle scripts disabled. The native esbuild transform passed. Linux Desktop rendering was outside this check. |
| Dependency audits | The npm production and full audits and the Bun audit each reported zero known vulnerabilities on Windows and Linux on 10 December 2026. The npm lockfile changed only the two root package version fields. |
| Exact package | The Windows and Linux packers produced the same 441,047-byte tarball from `0f69025`. All 81 files matched their committed bytes. The npm dry run matched the inventory, and the six declared exports resolved in an offline consumer. |
| Fresh Windows installs | The exact tarball loaded in disposable, signed-out OpenCode 2.4.5 and 2.5.1 services. Each returned two separate account graphs. Two directories shared one Go request and one Console budget request to a fictional provider, with zero additional requests on reuse. Four synthetic Claude status line invocations exercised five bridge diagnoses. Each service exited cleanly with zero model sessions. |
| Upgrade from 1.1.1 | On each Windows host the old package created an actual SQLite history row, source preferences and a legacy bridge. An offline in-place update preserved the row bytes and timestamp. The archived series stayed outside current graphs. Preferences, the bridge command and its sample survived. Repeating the explicit writer upgrade left the upgraded file intact. |
| Companion and documentation | An in-memory check with Taskbook `d773e92` exercised its optional widget across absence, registration, disable, re-enable, Status Bar reload and disposal. The branding checker verified the README and its linked Markdown. |

The release tarball is `pixelqubed-opencode-status-bar-1.1.2.tgz`. Its SHA-256 is
`64bcef689d495b36cff32466168dce8a6680608b09856bacd29852def2556d57`. The [release procedure](release.md)
uses this digest to check the artefact built by GitHub.

The automated provider replies above were synthetic. The provider-side Claude experiment exercised a real SDK with
in-memory replies. A signed-in, on-demand allowance read from OpenCode's Claude process still requires provider
cooperation. The optional Windows bridge also requires a safely quotable writer path. An initial fixture path
containing `!` triggered that check, and both host runs completed in an ordinary disposable directory.
[Claude experiment](../experiments/claude-owner/README.md)

## Telemetry integrity, 10 December 2026

The production comparison is `v1.1.1` at `5f31207`. Research commit `c36ae11` contains the original failing service/store replay. The candidate's binding, store and scope suites reproduce the account switch and repeated-cache cases with fictional accounts. They also exercise A→B→A, delayed responses, independent locations, immutable legacy records, unknown principals and reset boundaries. Phase 1 passed 385 tests with TypeScript and the GUI build.

On the existing machine, an immutable, read-only SQLite checkpoint of the two previous plugin keys found five v2 entries, three graph series with eight samples, and three unattributed entries. The earlier v1 key contained three unattributed entries. The check excluded the WAL and did not read credential tables or retain account identifiers or amounts. Those counts cannot identify a particular misassigned sample. The new store keeps both original keys available for deliberate review.

The [headless qualification](../test/qualification/telemetry-host.py) loads the actual plugin into the installed Desktop 2.5.1 service on loopback with an empty profile, offline package installation, absent CLI paths and zero sessions. Two synthetic accounts published by one contributor share a display label and window ID. The release returned one ambiguous graph. The candidate returned no unscoped graph and returned both correct scoped graphs. Both services exited zero.

| One signed-out service run on Windows | Release | Phase 1 candidate |
| --- | ---: | ---: |
| Startup through first state reply | 826 ms | 1,012 ms |
| Median of 30 telemetry RPC reads | 1.05 ms | 1.30 ms |
| 95th percentile | 11.66 ms | 11.94 ms |
| Service CPU over four idle seconds | 46.9 ms | 0.0 ms |
| Peak service working set | 296.1 MiB | 299.3 MiB |

These are single samples of the whole service, including host startup. They do not measure provider latency or establish a performance trend. The service fixture makes no inference request.

### Native Go and Console

The installed Desktop 2.5.1 service and the minimum supported 2.4.5 service each returned null with an empty profile. The fixture then created a fictional connection in that disposable profile using OpenCode's credential API, backed by a loopback HTTP server. Two project directories had different plugin instances but the same eligible connection. A waiting follower received the first directory's reading. Each directory displayed the three synthetic Go meters and one scoped USD budget with the identical retrieval time. The host issued one Go request and one budget request. Reuse issued zero. The host separately requested its Console configuration during fixture setup. The run started zero model sessions. There was no real provider authentication. [Real-service fixture](../test/qualification/native_console.py)

In a separate [production-entry replay](../test/qualification/native_usage_gui.mjs) on SDK 2.4.5 and 2.5.1, Solid's browser build and the installed SDK exercised cache access, timed revalidation, a route switch, a signed-out cache followed by an eligible sign-in, and two simultaneous windows. Opening a populated cache performed zero direct reads. The scheduled recheck confirmed unchanged usage with a new timestamp. A route change during a read produced zero stale reports.

The packaged-renderer harness passed graphs, CLI settings and account switching. The scope selector displayed two equal account labels. After switching A→B→A, the older B history reply arrived 1.72 s after the newer A reply. All 184 recorded frames retained A's graph. This used a real headless Chromium renderer with a scripted transport. Phase 2 passed the full 394-test check and GUI build.

The two-directory service fixture peaked at 340.4 MiB on 2.5.1 and 344.3 MiB on 2.4.5. Median telemetry RPC time was 0.91 ms and 1.23 ms respectively. Four idle seconds consumed 125.0 ms and 0.0 ms of service CPU respectively. These single runs include both OpenCode locations and the fictional connection.

### Installed CLI and simulated account reads

The candidate's [signed-out Codex fixture](../test/qualification/codex-signed-out.ts) ran the production subprocess exchange against installed Codex 0.174.0 in three disposable profiles. It sent only `initialize`, `initialized` and `account/read`. All three returned signed out. The refusal proxy received zero connections. Elapsed time was 167–176 ms, median 175 ms. The fixture used isolated file authentication and checked clean termination. The proxy counter measures traffic addressed to that proxy.

Account A→B→A, contradictory workspace IDs, missing member IDs, named limits, individual budgets and amount-only Antigravity buckets use synthetic replies. The previous release's authorised Codex and Antigravity reads on 9 December establish that signed-in commands returned usage. They did not exercise this candidate's attribution logic with live accounts. The Antigravity command can consult the system keyring, so candidate qualification used the isolated replay. The headless GUI showed separate Priority and Standard pools at the same five-hour duration and a model group with 137 remaining and no percentage gauge. The Phase 3 check passed 405 tests, TypeScript and the GUI build.

### Claude and provider cooperation

The research checkpoint found the existing Claude status-line command, the exact released writer and matching reader/writer roots. No sample was beside the writer. That evidence could not distinguish a missed invocation from an invocation without numerical windows. The candidate recognises that writer. An explicit upgrade in a disposable profile returned the identical command and preserved the sample and synthetic settings byte for byte. A second upgrade kept the writer's modification time. [Legacy writer replay](../test/qualification/bridge-upgrade-replay.mjs)

Desktop's installed 2.5.1 service and four synthetic invocations of the real generated Node writer returned five distinct RPC diagnoses, covering an unconfirmed invocation, missing fields, an observed figure, unchanged redisplay and a failed write. Redisplay preserved the observation time, including through a collection toggle. The unverified bridge had zero account graphs. The fixture started zero Claude processes and zero model sessions. The bridge also excludes windows from an earlier disjoint terminal delivery. On the final working source, the isolated renderer passed CLI (7 s), Settings (4 s) and cleanup (21 s). It showed invocation and delivery at one minute and the figure observed at four minutes. One explicit upgrade returned the same command. Thirty popover cycles and ten full settings cycles added zero tracked DOM nodes, listeners or other resources. [Integrated service fixture](../test/qualification/claude_bridge.py) · [Writer and recovery tests](../test/bridge-integrity.test.ts)

The provider-owner experiment exercised the pinned real Claude Agent SDK 0.3.301 with an in-memory transport on Node 26.15.0. Two concurrent eligible calls shared one control. The wire contained an `initialize` frame and two `get_usage` controls, both with behaviour scanning skipped. A simulated positive reply yielded five-hour and weekly percentages. A simulated unavailable reply yielded no windows. The timed local owner refresh took 0.68 ms in one run. This measures the adapter alone. A signed-in provider round trip, its latency and the entitlement of a real OpenCode-owned process remain unverified pending provider cooperation. [Proposal, source and reproduction](../experiments/claude-owner/README.md)

The full project check passed 436 tests, with 5,645 assertions, TypeScript and the GUI build. The service fixture with the fictional Console and synthetic Claude writer peaked at 410.8 MiB with two OpenCode locations. Thirty telemetry calls had a 0.91 ms median and four idle seconds consumed 0.0 ms of service CPU in that run.

### Packaged candidate

The local npm dry run and tarball contained the same 81 files. The 441,170-byte package excluded the experiments, tests, fixture inputs and development dependencies. SHA-256 was `cfdfca841d764995a4ddc985341decd13606113f8e23db3d9b7c96c357eab371`. It used the existing 1.1.1 manifest solely for local qualification.

An offline install in an empty consumer directory activated the real server entry on both tested hosts. Both independently passed the two-directory Console test, scoped history query and all five bridge diagnoses, with zero model sessions and clean exit.

| Packaged service, Windows | Desktop 2.5.1 service | Minimum 2.4.5 service |
| --- | ---: | ---: |
| Median of 30 telemetry RPC reads | 1.07 ms | 1.16 ms |
| 95th percentile | 10.74 ms | 11.79 ms |
| Service CPU over four idle seconds | 31.2 ms | 109.4 ms |
| Peak service working set | 338.7 MiB | 337.5 MiB |

The figures above are whole-service single runs with synthetic provider traffic. The UI checks at this stage used
isolated Chromium and the host's renderer assets. The subsequent owner test is recorded under [version 1.1.2](#telemetry-integrity-release).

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

## 1.1.1 candidate, 2026-12-09

Windows 11, OpenCode Desktop 2.5.0, isolated profile on port 28967 (`scripts/isolated-desktop.ps1`), Codex CLI 0.174.0,
Antigravity CLI 1.5.27, Claude Code 2.1.334. No account identifier, token, prompt or provider answer is recorded here.

### Why figures stopped (OpenCode 2.5.0)

| Stage | Evidence | Result |
| --- | --- | --- |
| Live history | Live log and store, read-only | Figures were last recorded on 2026-12-07 10:06 by 0.1.0-rc.2's direct reads (retired in 1.0.0); 1.0.0 (from 10:07) and 1.1.0 (from 2026-12-09 15:14, on OpenCode 2.5.0 from 15:15) recorded none |
| Delivery | One authorised ChatGPT request in the isolated profile, traced by a temporary diagnostic plugin that kept names only | The `http.response` hook fired with the response's own headers; no WebSocket was used; the step's `native` data held only a response id and service tier |
| Cause | OpenCode 2.5.0 source and the profile's connection | The OpenAI sign-in is `chatgpt-token-sharing`, whose requests go to `api.openai.com/v1/responses`. Only the legacy `chatgpt-browser` and `chatgpt-headless` sign-ins use `chatgpt.com/backend-api/codex`, the route that sent `x-codex-*` plan headers. No OpenCode handler alters OpenAI responses |
| OpenAI's position | openai/sign-in-with-chatgpt-devkit#3 (2026-10-01, closed), openai/codex#54219 (open), the Sign in with ChatGPT docs (errors and recovery, profiles and sessions, models and inference, token reference, preview limitations) | Plan usage reads are "not supported at the moment"; only `subscription_sharing_usage_limit_exceeded`, `subscription_sharing_usage_unavailable` and `subscription_sharing_user_not_eligible` are documented, with no reset fields |
| Claude | OpenCode 2.4.4 and 2.5.0 Claude Agent driver and `session.step.ended` schema | Unchanged: figures arrive only when Claude Agent runs inside OpenCode (last used 2026-12-07); Claude Code used elsewhere never reached the bar |

Conclusion: no plugin, SDK or runtime capture defect. The ChatGPT route OpenCode 2.5.0 uses by default carries no plan
usage. 1.1.1 says so, shows a reported limit, and adds the CLI sources below.

### CLI sources

| Check | How | Result |
| --- | --- | --- |
| Codex, end to end | Isolated server, `setSources { cli: true }` then `state` over RPC | PASS: `cli:codex` ok, `v0.174.0`; provider `cli-codex`, account `cli:codex:<digest>`, label "Pro Lite"; weekly window 88 %, reset 2026-12-10 07:38 UTC, the same figure the CLI's own read gave |
| Codex, answers out of order | The first isolated run recorded `cli:codex` without a digest: the limits answer came before the account answer | Fixed (the exchange waits for both) and covered by a unit test; the restarted server recorded the digest |
| Codex, reads only | The CLI's protocol schema (`codex app-server generate-json-schema`, 110 client methods); the methods sent | Only `initialize`, `initialized`, `account/read` (`refreshToken: false`) and `account/rateLimits/read`; none starts a thread or turn. `~/.codex/sessions`: 2,698 files before and after every read of the day, none new |
| Codex, version gate | `rust-v0.47.0` diverges from openai/codex#5302 and `rust-v0.48.0` contains it (GitHub compare); unit tests with 0.47.0 and 0.40.0 user agents | Older builds stop after `initialize` and report the version; an unknown method is reported the same way |
| Antigravity, end to end | The server's own runner and parser (`src/cli-host.ts`, `src/core/cli.ts`), signed in | PASS: 1.5.27; four buckets (two Gemini with resets, two Claude-and-GPT without, none assumed) |
| Antigravity, reads only | `agy conversations list` before and after; the answer's `command.name` and `num_turns` | 40 saved conversations before and after; `command.name: "usage"`, `num_turns: 0` |
| Antigravity in the isolated profile | The launcher sets `AGY_BIN` to a missing file | Reported quietly as not installed, as the ACP plugin would: the override is obeyed |
| Antigravity signed out | An empty home folder | Not reached: the CLI keeps its sign-in in the system keyring, and signing the owner out was not done. Unverified |
| Claude Code bridge, end to end | `prepareBridge` over RPC, then the bridge fed a status line input in the documented shape | PASS: script written under the profile's `~/.local/state/opencode-status-bar`; the file kept only `v`, `at`, `version` and `rate_limits` (no session id, paths or cost); the server showed `cli:claude-code` ok and provider `cli-claude-code` with 8 % and 42 % at the bridge's time, within a minute. Claude Code itself was never run, and its settings were not touched. Not run from a live Claude Code status line |
| Leftover processes | `codex.exe` and `agy.exe` processes after the reads | None of ours: the three `codex.exe` running belonged to the ChatGPT app and a Codex daemon started earlier |
| Cost per read | 5 Codex exchanges, 3 Antigravity reads, through the server's runner | Codex median 954 ms (894 to 1,808); Antigravity median 2,824 ms (2,811 to 2,956); `agy --version` 144 to 154 ms, once per build. At most one read per CLI per 5 minutes, one process at a time |
| Duplicate reads | Unit test: three refreshes at once | One run per CLI |
| Settings migration | Isolated store (1.0 `tools: false`); live store read-only | The isolated profile started with CLI usage off (kept as an opt-out); the live store has only 0.1.x `enabled: true`, so it will start on |

### Checks, commit `35af07c` (package and Linux rerun at `5cbfd74`)

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 363 tests, 0 failures; `dist/gui-experimental.cjs` 448.99 kB (gzip 136.01 kB), SHA-256 `9af22de7…`, rebuilt identically from `git archive HEAD` |
| Graph and Expired commit `7dbbe00` alone | PASS: TypeScript clean; 348 tests, 0 failures |
| Browser suite, `run.mjs --scales 1.25,1.5,1.75` | PASS: hover, flicker, fit, layout, settings, sizes, graphs (new), cli (new, Providers tab at 1,100 and 760 px), cleanup; hover at 125, 150 and 175 % |
| `markup --baseline 8762a96` | PASS: every view's markup identical to 1.1.0 in all seven scenes (16 views each) |
| `perf --baseline 8762a96 --reps 5` | PASS, every figure within budget. Median ms per event, 1.1.0 → 1.1.1: open 23.92 → 26.46, open and close 27.21 → 26.60, idle tick 2.54 → 1.01, figures closed 3.01 → 3.05, figures open 4.83 → 5.14, resize frame 2.18 → 2.38, pointer move 1.37 → 1.43, Widgets setting 8.03 → 8.77, Detail View setting 11.50 → 12.98; no nodes or listeners left after closing |
| Package, Windows | PASS: `scripts/pack.mjs HEAD`, `scripts/verify-pack.mjs`: 77 files, version 1.1.1, dist-tag `latest`. At `35af07c` SHA-256 `55709ec4…`; at `5cbfd74` (the bridge keeps the last figures when a refresh has none, a test added; 363 tests pass) SHA-256 `2aff2a8fa62ec3b55a94ba35e44217f9698aaa19e3ed3910fc4b5d34990ec538` |
| Linux, the qualify job's steps | PASS in `node:24` under Podman (Node 24.23.0, npm 11.21.3, Bun 1.3.14, git 2.39.5), cloned from a Git bundle, run at `35af07c` and again at `5cbfd74`: `npm ci`; `bun run check` 363 pass; the GUI bundle reproduced (`9af22de7…`); `npm audit --omit=dev --audit-level=low`, `npm audit --audit-level=high` and `bun audit` 0 vulnerabilities; the same tarball as Windows each time, at `5cbfd74` `2aff2a8f…` |

### Live, owner's own OpenCode, 2026-12-09

At the owner's request the live config loaded this worktree (`file://`, from 17:18 UTC); its store was read read-only.

| Source | Result |
| --- | --- |
| Settings migration | `cli: true`, `cliOff: []` (the store had only 0.1.x `enabled: true`) |
| Codex CLI | PASS: provider `cli-codex`, account `cli:codex:<digest>`, label "Pro Lite", weekly 88 %, reset 2026-12-10 07:38 UTC, read again at 18:10 |
| Antigravity CLI | PASS: joined the `antigravity-acp` provider (account `cli:antigravity`): Gemini weekly and five-hour 0 % with resets; the two other groups without a reset time, none assumed |
| Claude Code bridge | Set up on the owner's request (script written by the plugin, `statusLine` added to `~/.claude/settings.json`, which had none). No figures in the first hour: the owner's Claude Code use in that hour was in the Claude desktop app's Code tab, which did not run the status line. Not verified from a live Claude Code status line; Claude Code in a terminal is the documented host |

Not run: the Desktop on-screen pass of the Providers tab and the ChatGPT note (the harness renders the same components
with stated figures); the CLI reads on Linux or macOS (the executable resolution there is covered by unit tests only);
a live Claude Code status line feeding the bridge.

## 1.1.0 accepted, 2026-12-09, commit `71b70b8`

The owner accepted Status Bar 1.1.0 at `71b70b8` on 2026-12-09, on the qualification records below. The accepted
implementation is frozen: the release changes no source, bundle, manifest or lockfile, only documents. It is also the
configuration and UI reference for the PixelQubed ecosystem consolidation campaign.

| Frozen | Git object at `71b70b8` |
| --- | --- |
| Commit | `71b70b8b3be52a0fb93dbb90753bc287e695e55c` |
| `src/` | tree `2e4f519ec175dc01da065336b36eda6af981e881` |
| `dist/` | tree `95e920b1dda56a41c0be996594e5da48d3c1b922`; `dist/gui-experimental.cjs` SHA-256 `54c65a0b8804cb0cffa72bcabf9573c1b8982487d163aa56e54d0b48972d4273` |
| `package.json` | blob `f6e88a8a568d9676e9e797280c76f3c00b69ff02` (version 1.1.0) |
| `package-lock.json`, `bun.lock` | blobs `10828f2c38fad9bef94124f02156a9b8d9957181`, `91a62019408b3bd88015a3ee037b591243f39551` |

Any release commit must show no difference from the accepted implementation:

```powershell
git diff --exit-code 71b70b8 HEAD -- src dist package.json package-lock.json bun.lock
```

After acceptance, two commits prepare the release, neither touching the frozen paths:

- `30f0c3a` merges `main` (`117ee5a`) into the branch. The branch already carried main's README design and images
  with its 1.1.0 text, so it keeps its own `README.md`, `docs/guide.md` and `docs/development.md`, and its tree equals
  `71b70b8`'s. The branch now merges into `main` without conflicts.
- The release commits date the changelog's 1.1.0 heading and add this record, then the release notes
  (`docs/releases/1.1.0.md`) with the release package's verified hash.

`CHANGELOG.md` is in the package, so the dated heading gives a new tarball. It differs from the accepted one
(`8ba2c9f7…`) in `CHANGELOG.md` alone; the release package is recorded in docs/releases/1.1.0.md.

## 1.1.0 final candidate, 2026-12-09, commit `bd022c8`

Branch `feat/widget-configuration`, Windows 11, Node 26.14.0, npm 11.21.3, Bun 1.3.14, OpenCode Desktop 2.4.5. Source
and bundle are those of `bd022c8`; the documents were updated after it. Nothing was pushed or published. This record
replaces the candidate below (`851723f`) for the release.

What changed since `851723f`, each found and shown before it was fixed:

| Defect | Cause, as shown | Fix and regression check |
| --- | --- | --- |
| A settings change took effect late or not at all in Desktop | The host's store applies each write in place (Solid's `reconcile` on the same object), and the preferences were normalised through a cache keyed by object, so every read after the first returned the first reading. Shown in the harness with a store that behaves as the host's (`settings`: the store held 48, the slider showed 36) and in `test/read-stored.test.ts` | `readStored` reads the store afresh in a memo; `gui/prefs-store.ts` shows a change at once and writes it once changes pause for 300 ms, at once on leaving the page, hiding the window or closing it (`6c7d57d`). `settings` check |
| The settings page went blank on first opening in a newly started Desktop, and opened again on the Widgets tab | As live figures replaced the preview's demonstration, a graph read a provider or window that had gone through a `<Show>` accessor ("Stale read from <Show>"); the error failed the plugin's page, which the host draws again from scratch on the next navigation | The allowance view and its windows keep the last figures found for that moment (`cfd7fb5`). `settings` check (providers and a window going and returning) |
| Removing every provider with the Detail View tab open broke Solid's ownership tree ("Cannot read properties of null") | A graph's cleanup read the pointer's position, which brought the graphs' figures up to date in the middle of their disposal | The cleanup clears only the hover it set, without a reactive read (`cfd7fb5`). `settings` check |
| A settings change cost 10 to 13 ms (median) in Desktop | Every option row on every tab read the whole preferences and was evaluated again on each change | Rows read through their own memos (`4c30fb7`): 2.5 to 3.7 ms |
| In a window shorter than the preview, its lower part was out of view until the options ended (220 of its 569 px at 620 px) | The preview stuck below the header whatever its height | It sticks as far up as shows its foot when taller than the room below the header (`b92ce95`). `layout` check, short window |
| One widget's Size changed every widget in the bar; a widget made smaller than the rest did not change | A cell's type size was inherited from the bar, which is sized for its largest widget, and its height was resolved once on the bar | Each cell takes its type and height from its own size (`fc71010`). `sizes` check |

Formatting (`d824845`): View and Applies To in a header, the options in Appearance, Graph, Interaction and Layout
sections, aligned rows and slider values, a long value kept on its row, reset actions beneath, and a revert button
beside every option, greyed until it is changed.

Automated:

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 343 tests, 0 failures; `dist/gui-experimental.cjs` 441.89 kB (gzip 134.34 kB) |
| `npm audit --omit=dev`, `npm audit`, `bun audit` | PASS: 0 vulnerabilities each. `bun audit` reported 30 (1 critical, 23 high, 6 moderate) on the stale `bun.lock`, all in the development-only `@opencode/util` tree that `package.json`'s overrides already cover; `bun.lock` regenerated with `bun install --lockfile-only` (`554c59b`) |
| Reproducible bundle | PASS: `git archive` of `bd022c8` into an empty folder, `bun run build`: SHA-256 `54c65a0b8804cb0cffa72bcabf9573c1b8982487d163aa56e54d0b48972d4273`, the committed blob's. Two builds in the worktree give the same file. (`git archive` with `core.autocrlf=true` writes the committed bundle with CRLF line endings; its content is otherwise identical) |
| Pack and verify | PASS: `scripts/pack.mjs` at `f74c31c` (this record's commit before the line was added; `docs/` is not packed, so the commit that adds it packs the same tarball), `scripts/verify-pack.mjs` with the expected hash: 75 files, version 1.1.0, dist-tag `latest`, SHA-256 `8ba2c9f773af2c6e064ca36f486b2a3ff02a11fcfe6f16d75891922392692367`; packing twice gives the same hash; the packed bundle is the reproduced one (`54c65a0b…`) and the packed sources have LF line endings |
| Linux | PASS, below |

Linux, the steps of `publish.yml`'s `qualify` job in order, run locally because nothing was pushed: container
`docker.io/library/node:24` (digest `sha256:9a870218441ce75f25e49dff2ab2a8eefd47004b77da810b4b51986adf4cffcc`, Debian,
linux x64) under Podman in its WSL machine, Node 24.23.0, npm 11.21.3 and Bun 1.3.14 (the job's pinned versions),
git 2.39.5. The branch was cloned from a Git bundle at `aca459e`, so nothing in the container touched the Windows
checkout.

| Step | Result |
| --- | --- |
| `npm ci --ignore-scripts --no-audit --no-fund` | PASS: 301 packages; esbuild 0.28.2 runs on linux x64 |
| `bun run check` | PASS: TypeScript clean; 343 tests, 0 failures; `dist/gui-experimental.cjs` 441.89 kB (gzip 134.34 kB) |
| Committed GUI bundle reproduced | PASS: `git diff --exit-code -- dist/` clean; SHA-256 `54c65a0b…`, as on Windows |
| `npm audit --omit=dev --audit-level=low`, `npm audit --audit-level=high`, `bun audit` | PASS: 0 vulnerabilities each |
| `scripts/pack.mjs HEAD`, `scripts/verify-pack.mjs` with the expected hash | PASS: 75 files, version 1.1.0, dist-tag `latest`, SHA-256 `8ba2c9f773af2c6e064ca36f486b2a3ff02a11fcfe6f16d75891922392692367`, the same tarball as packed on Windows |

Not covered on Linux, as before: the Desktop GUI. The job's tag and npm checks (a tag naming the version on `main`, the
version not yet on npm) were not run: there is no tag, and nothing was looked up on npm.

Browser harness (`node test/harness/checks/run.mjs --scales 1.25,1.5,1.75`, run `2026-12-09T14-19-02`):

| Check | Result |
| --- | --- |
| `hover`, `flicker`, `fit`, `layout`, `cleanup` | PASS; `layout` adds the short window: at 560 px, scrolled 30, 50 and 70 %, the preview's foot 12 px above the bottom |
| `hover` at real device scales 1.25, 1.5 and 1.75 | PASS |
| `settings` | PASS: a 30-step drag shown 30 of 30 by the next frame (median 2.6 ms, worst 5.2), 0 writes while dragging and 1 once settled, the stored value the shown one, focus kept; 10 switches and 12 edits while figures arrived shown by the next frame (median 2.6 and 2.5 ms); a change pending across a tab switch written once; no errors, no remount, tab changes only the two clicked, scroll kept |
| `sizes` | PASS: Context at 130 %: 14 px type, 30 px tall, the bar 28 to 40 px, every other widget 11 px and 18 px; at 85 %: 9.5 px, 15 px, the bar 28 px |
| `perf` against `851723f`, 5 runs | PASS; see docs/performance.md |
| `markup` against `851723f` | Expected FAIL: every view's markup differs from 1.1.0's first candidate (the popovers' padding style and the Detail View preview were changed on purpose since) |

Isolated Desktop (profile `.qualification`, port 28967, display scale 1.25, the owner's Desktop and service untouched),
driven inside its own window through Wide Mode's QA harness plugin (loopback, token; no OS input):

| Check | Result |
| --- | --- |
| First opening after start, twice | PASS: the page and the preview drawn, no errors |
| Settings changes (12 each): Detail View sliders, switches and an override lock; Widgets slider and switch | PASS: shown by the next frame every time; handler median 2.4 to 3.3 ms, worst 6.2 ms to the frame; no long frames, no remount, no errors; the tab changed only on the two clicks |
| Persistence | PASS: a value set just before leaving the page was there after a restart |
| Revert buttons and long values (1294 px) | PASS: 25 rows, 25 revert buttons, 20 greyed (the 5 changed ones enabled); Reset Time ("Countdown and time") and Tooltip Values ("Usage, remaining and pace") on one line with their titles |
| A preview taller than the window (620 px) | PASS: its foot in view from 25 % through the options; at 820 and 1100 px it sticks 12 px below the header as before |
| Desktop zoom 80, 125 and 150 % | PASS: side by side at 80 and 125 %, stacked at 150 % (863 CSS px); no overlap, nothing cut short, nothing scrolls sideways |
| A widget's own size | PASS: Context set to 125 % on the Widgets tab: Context 13.5 px type and 28 px tall, the other widgets as they were (the profile's own Branch and Server sizes, ignored before, now shown), the bar 31 to 38 px; its revert button returned it |

Not checked: macOS; Wide Mode installed during this pass (the `layout` check covers its columns in the
harness); a live session's figures.

## Detail View side by side, 2026-12-09, on `0299c71`

The Detail View tab puts the options and the preview side by side in OpenCode's own settings column, with or without
Wide Mode. The options column keeps at least 240 px with compact rows; the preview keeps the view's own width, or is
drawn smaller (CSS `zoom`, never below 0.8) where that does not fit; only a narrower window stacks. Beside the preview the
list's end padding is 8 px (scoped to this list with `:has()`, as the Widgets list already is). The preview sticks below
whatever the page keeps stuck above it: OpenCode's settings header, which the harness did not have, so the preview
first stuck behind it in Desktop.

Isolated Desktop (OpenCode Desktop 2.4.5, profile `.qualification`, port 28967, display scale 1.25), driven inside its
own window only, through Wide Mode's QA harness plugin (loopback, token; `webContents` input and capture, no OS input),
first with Wide Mode (`3253b1c`, v1.0.2) installed, then with its entry removed from the profile and the Desktop
restarted (no Wide Mode stylesheet in the page). Widths are in CSS px: the window's, the settings column's (`.settings-content`), the options column's and the preview's.

| Window | Settings column, Wide Mode / without | Layout (both) | Options | Preview |
| --- | --- | --- | --- | --- |
| 1920 | not measured / 728 | Side by side | 296 (without) | 380, its own width |
| 1600 | 949 / 728 | Side by side | 517 / 296 | 380 |
| 1294 | 728 / 728 | Side by side | 296 | 380 |
| 1000 | 696 | Side by side | 264 | 380 |
| 950 | 646 | Side by side, preview at 0.93 | 241 | 353 |
| 900 | 596 | Side by side, preview at 0.8 | 240 | 304 |
| 880 | 576 | Stacked (the settings sidebar is still shown) | 528 | 380 |
| 800 | 784 (sidebar folded into a menu) | Side by side | 320 | 380 |
| 700 | 698 | Side by side | 250 | 380 |
| 650 | 648 | Side by side, preview at 0.89 | 242 | 338 |
| 600 | 598 | Stacked | 534 | 380 |

At every width, with and without Wide Mode: no option's title and control overlap, no visible text is cut short (the
switches' screen-reader labels aside), nothing leaves the options column and nothing scrolls sideways. Selects and
sliders that do not fit beside their title move to a line of their own, at full width of their value. Scrolled, the
preview's top stays 12 px below the settings header's bottom (1294: 213 to 225 px; 900: 261 to 273 px) until the
options end. Pointing at the preview's graph at 1294 (scale 1), 900 (0.8) and 600 (stacked) shows the crosshair and the
tooltip, which is drawn at full size inside the window. Screenshots in `.qualification/wide-qa/shots/` (`dv-wide-*`,
`dv-plain-*`, `dv3-wide-900`), not committed.

Harness (`node test/harness/checks/run.mjs`), with the page header made sticky as OpenCode's is:

| Check | Result |
| --- | --- |
| `layout` | PASS: OpenCode's column (Detail View grid 644 px) and a 760 px window side by side at scale 1; 680 px window at 0.85 (options 241 px); 560 px stacked; Wide Mode 780, 900, 900 with a 480 px view, 1200 and 1200 light side by side. No overlap, nothing cut short; scrolled 400 px, the preview 12 px below the header; crosshair and tooltip in every side-by-side case. Inactive tabs and other tabs as before |
| `hover`, `flicker`, `fit`, `cleanup` | PASS |
| `markup` against `0299c71` | Only the Detail View preview differs, by its new `osb-dv-fit` wrapper; the 16 views are identical in all 7 scenes (expected FAIL on the preview) |
| `perf` against `0299c71` | PASS (ms net per event, median of 3, this build / `0299c71`): a Detail View setting 11.04 / 9.75 (the layout measures again when the preview changes size; within 16.7 ms); every other event within 0.2 ms or faster (idle tick 0.70 / 0.70, resize frame 2.18 / 2.18, pointer move 1.11 / 1.11, opening 24.34 / 24.51) |
| `bun run check` | PASS: TypeScript clean; 332 tests, 0 failures; bundle 438.02 kB (gzip 133.36 kB), not committed |

Not checked: other display scales in Desktop; a window shorter than the preview; Linux.
## Performance and refactoring pass, 2026-12-09, commit `530119b`

Branch `feat/widget-configuration`, commits `8308d5b` to `530119b`: the scripted harness checks (`8308d5b`), caches
(`53a1df7`), in-place layouts and history kept to its period and account (`55ac17a`), a view reopened while closing
(`a1f7606`), the shared option core (`2170fc0`), the markup check (`1de771e`) and the detail views split by kind
(`530119b`). Windows 11, Node 26.14.0, Bun 1.3.14. Every check below is reproducible with
`node test/harness/checks/run.mjs` (see [test/harness/checks/README.md](../test/harness/checks/README.md)); the scenes are
the harness's scripted figures, and no live OpenCode, provider or configuration is read.

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 332 tests, 0 failures (new: caches 7, history period rule 4, option space 7); `dist/gui-experimental.cjs` 435.64 kB (gzip 132.70 kB), not committed |
| `hover` | PASS in all ten environments, and at real display scales 1.25, 1.5 and 1.75 (`--scales`) |
| `flicker` | PASS: cards, one graph and compared bars, in the view and the preview, through opening, new figures, a clock tick, a setting and a reset: no bar in place of a graph, nothing rebuilt. Switching account, switching back and an allowance reset: no frame draws the other account's or the ended period's history |
| `fit` | PASS at 760, 560 and 470 px: no frame paints the bar overflowing |
| `layout` | PASS: Detail View beside or stacked by the column's room; with the tab hidden the preview draws nothing while its rows (`data-setting`) remain; a search target on a Detail View row switches to the tab; arrow keys move between tabs; Wide Mode's `data-wide-mode` opt-in; other tabs inside their panel |
| `cleanup` | PASS: 30 openings, 10 settings passes and hiding the bar leave no nodes, listeners or held resources; a view opened again within the 120 ms closing animation stays open. With `bar.tsx` as it was before `a1f7606`, the check fails both ways (133 nodes, 11 listeners and 3 resources left; the reopened view closed) |
| `perf` | PASS: every recurring event within 8 ms and every settings change within 16.7 ms; against `851723f` and `776314a` in [performance.md](performance.md) |
| `markup` against `2170fc0` (the split) | PASS: 16 detail views and the Detail View preview in 7 scenes, 112 of 112 identical in HTML |
| Option rules against `a1f7606` (the shared core) | PASS: the old and new rules on 400 random stores, valid and not: 822 028 comparisons of values, sources, applicability, repaired records and definitions, no difference (a one-off script, described in the commit) |
| Built bundle | PASS: `dist/gui-experimental.cjs` evaluates in Node with the host's modules stubbed, so the new module order runs |

Not checked:

- Wide Mode in a Desktop window. The harness applies its contract's rule on `[data-wide-mode]`, not Wide Mode's own
  stylesheet; the isolated Desktop run with Wide Mode installed waits for the owner's go-ahead.
- The isolated Desktop, the pack and the reproducible bundle: not rerun for these commits.
- The Desktop renderer's CPU and memory: the timings are Chromium's in the harness.
## Graph and fit flicker, Detail View layout, 2026-12-09

Browser harness, as below. The history read was made to take 400 ms (`osb.historyDelay`), as an RPC to the server part
can, and every animation frame was recorded: whether each window card drew a graph (G), the graph's room while its
first read is on its way (W), or a bar (B), and how many cards were removed and added.

| Moment | Committed code (`ec0f669`) | After |
| --- | --- | --- |
| Opening an allowance view | 68 frames of bars (`BBB`, then `GGG`) | No bars: `WWW`, then `GGG` |
| New figures (same windows, new objects, a share a point up, a reset 2 s off) | View: cards removed and added (3 and 3). Preview: 127 frames of bars | No bars; no card removed or added |
| A setting changed, in the preview | 127 frames of bars, cards rebuilt | No bars; no card rebuilt |
| Settings reset, in the preview | 128 frames of bars, cards rebuilt | No bars; no card rebuilt |
| Clock tick | No change | No change |

The bar, recorded per frame while figures change width: at 560 px a share going from 9 % to 100 % painted 4 frames with
13 px of overflow (cells cut off at the bar's edge) before the branch moved to the overflow menu. After the fit change
(same task, before paint): 0 frames with overflow at 760, 560 and 470 px, for that change, a passed reset and a
settings reset.

Detail View layout (settings column widths as Wide Mode would set them, emulated in the harness by its contract's rule on
`[data-wide-mode]`):

| Column | Result |
| --- | --- |
| OpenCode's own (632 px) | Stacked: View, the preview (380 px, its own width), the options; no sideways scroll |
| 780 px | Stacked (380 + 24 + 380 px does not fit) |
| 900 px | Side by side: options 408 px with View and Applies To at their top, preview 380 px on the right; scrolled 600 px, the preview stays 20 px from the top; hover shows the crosshair and tooltip |
| 900 px, view width 480 px | Stacked: the preview keeps its 480 px instead of being squeezed |
| 1200 px | Side by side, options 708 px; sticky and hover as above |
| 1400 px, Widgets, Providers and Advanced | Native rows stretch with the column; nothing outside the panel, no sideways scroll |

Not checked: Wide Mode itself in a Desktop window (the harness applies the contract's rule, not Wide Mode's
stylesheet); the isolated Desktop.

`bun run check`: TypeScript clean, 314 tests (4 new for `carryPeriods`), 0 failures; bundle 433.14 kB (gzip 131.04 kB),
not committed.

## Detail views, graphs and hover, 2026-12-09, commit `f40c474`

Branch `feat/widget-configuration`, commits `52d70fc` to `f40c474` (segment geometry, detail options, graph cards and
hover, the Detail View tab). The release-candidate record below is for `851723f` and is superseded for the bundle and
package: the pack, reproducible-bundle and isolated Desktop checks have not been rerun for these commits.

Automated: `bun run check` PASS: TypeScript clean; 310 tests, 0 failures (new: `detail-options`, 9; `chart`, 12; device
pixel cells in `gauge`); `dist/gui-experimental.cjs` 431.01 kB (gzip 130.31 kB), not committed.

Browser harness (headless Chromium over CDP; the real views with Desktop 2.4.5's stylesheet, fonts and icons; scripted
figures and the harness's sample history). Hover was driven with real mouse events (`Input.dispatchMouseEvent`) at
seven points across each graph (0, 0.1 %, 25, 50, 75, 99.9 and 100 %), checking that the crosshair is drawn within a
pixel of the pointer, a tooltip shows, lies inside the window and does not cover the pointer, and leaving clears both.

| Environment | Graphs | Result |
| --- | --- | --- |
| 1400 × 900, dark, scale 1 | 3 cards | PASS, 21 of 21 |
| Light theme, reduced motion | 3 cards | PASS, 21 of 21; the view's entrance animation is `none` |
| 520 × 700 | 3 cards | PASS, 21 of 21 |
| View size 130 %, width 480 px (CSS zoom on the view) | 3 cards | PASS, 21 of 21 |
| View size 80 %, padding 50 % | 3 cards | PASS, 21 of 21 |
| One graph of every window | 1 | PASS, 7 of 7 |
| Line, snapped tracking, synchronised, time markers | 3 cards | 20 of 21 by the continuous rule; the one miss is snapping (the crosshair moved 5.5 px to the nearest observation), as intended |
| Real display scaling 1.1, 1.25, 1.5 (view 110 %), 1.75 (light, bar graph) (`--force-device-scale-factor`, not emulation) | 1 or 3 | PASS, 7 of 7 and 21 of 21 each |
| 1400 × 260 (no room above or below the graph) | 3 cards, scrolled into view | PASS after `f40c474`: the tooltip goes beside the pointer. Before it, the tooltip covered the pointer in short windows |
| Pointing across a graph, 41 moves | 3 cards | PASS: no history read (1 before and after), the graph's lines are the same elements with the same paths, no child added or removed in the plotting area but the crosshair and points, one tooltip element throughout; cleared on leave |
| Synchronised hover | 3 cards | PASS: off, only the pointed graph shows a crosshair; on, the others show the same moment (0.504 of their period against 0.7 of the 5-hour) |

Detail View tab (same harness, settings page):

| Check | Result |
| --- | --- |
| Tabs and selector | PASS: Widgets, Detail View, Providers, Advanced; the selector lists provider allowances, the built-in views and contributed widgets |
| Live and demonstration | PASS: with live figures the tag reads Live figures and the footer "graphs from local history"; with no providers and no session, two demonstration providers, the tag Demonstration figures and the footer "demonstration history, not your usage" |
| Preview accuracy | PASS: the preview is the real view's component: bar graph 153 columns, graph height 60 px and width 420 px reach it at once; locking the width at 320 px in Overrides gives 320 px |
| Preview hover | PASS: crosshair and tooltip ("09:12 · 25 % used · 75 % left · Recorded · Even pace 40 % · At this pace, 61 % at 12:12") |
| Inert preview | PASS: clicking its buttons pressed nothing (0) and started no refresh |
| Layout | PASS: Desktop's settings column is 632 px wide at 900 and 1600 px windows, so the preview (632 × 500 px) sits above the options, dark and light. The side-by-side arrangement from 720 px of container width was not observed: no settings page reaches it |

Captures read: area, line with markers, bar graph, sparkline, segments (16), one graph of every window, compared bars;
the context view with segments, accent colour, 320 px and padding 150 %; the branch view in monospace at 120 %; light
theme at scale 1 and 1.75.

Not checked:

- The tokens view's options on screen: the tokens widget is not in the harness's default layout.
- The isolated Desktop: not started for these commits, to keep the owner's screen and input free (see the window
  limits under the release candidate below). The views have not been seen in a Desktop window.
- Live provider history over a real period: the harness serves sample history; the server part's history store is
  unchanged by these commits.
- Screen readers: the graph's `role="img"` label and keyboard reading were checked in the DOM only.

## 1.1.0 release candidate, 2026-12-09, commit `851723f`

Branch `feat/widget-configuration`, Windows 11, Node 26.14.0, npm 11.21.3, Bun, OpenCode Desktop 2.4.5. The GUI
bundle is rebuilt but not committed on the branch, so the package checks ran on candidate commit `8adb6e4` (the
branch head plus the rebuilt `dist/gui-experimental.cjs`, made with `git commit-tree`; no branch or ref points at it).
The release commit needs that bundle committed.

The automated checks below ran on 2026-12-09 for `851723f`. The harness and isolated Desktop checks ran on
2026-12-08 for `6bb4c9e`; the only change since is the segmented bar's fade, checked on its own in the harness.
They replace the first candidate's record (`6bb4c9e`, candidate `96329df`, bundle `91d2065a…`, tarball `82deb4c6…`).

Automated:

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 281 tests, 0 failures; `dist/gui-experimental.cjs` 369.31 kB (gzip 114.38 kB) |
| `npm audit --omit=dev`, `npm audit` | PASS: 0 vulnerabilities each; no `audit fix`, no dependency change (see security.md) |
| Reproducible bundle | PASS: `git archive` of `8adb6e4` into an empty folder, `npm ci --ignore-scripts`, `bun run check`: the bundle's SHA-256 `35740d2b936d913049ec16284cedfe3ef38712b0f06076e44f37141bfb2d00d8` equals the candidate's |
| Pack and verify | PASS: `scripts/pack.mjs 8adb6e4`, `scripts/verify-pack.mjs` with the expected hash: 60 files, version 1.1.0, dist-tag `latest`, SHA-256 `2d33fd8313872495b52a1e4ae7f15978344dfc0331f144157a9d7a4e68c81184`; packing twice gives the same hash |
| Linux | NOT RUN: the existing mechanism is `publish.yml` run by hand (publish off) on a pushed ref, and nothing was pushed |

Browser harness (the real bar and settings page with Desktop 2.4.5's stylesheet, fonts and icons, headless Chromium
over CDP, scripted figures; not a Desktop window):

| Check | Result |
| --- | --- |
| Padding 0 and 200 % with every gauge style (bar, segments, stack, dots, ring, arc), needles and ring centres | PASS: no cell outside the bar, no part outside its cell, no text clipped; bar 26 px at 0 %, 28 px at 200 % (30 px with a centred ring) |
| Size 80 and 130 % | PASS: bar 26 and 48 px, no clipping |
| A widget's own font and size | PASS: the allowance in monospace at 120 %, the bar grows to it, the branch keeps OpenCode's type |
| Overrides | PASS: rows Font, Size, Padding, Gap Between Items, Presentation, Gauge, Ring Centre, Needle, Thickness, Corner Rounding, Colour, Animation, Details in a Narrow Window (Label Style once a widget is detailed); controls, locks and sliders in one column (one right edge, 148 px sliders) |
| Lock and unlock | PASS: locking Presentation enforces Detailed over the allowance's own Compact, kept in the store; the widget's row shows the square, a Locked tag and a disabled control; unlocking returns Compact |
| Font boundary | PASS: `Evil"; } body{display:none} x{` typed under Other… is saved as `Evil body display none x`, quoted in CSS; the page is unaffected |
| Widget box layout | PASS: 25 option rows in one column, one control column (248 px), equal slider widths and value edges, no element outside its row at 1100 or 560 px; light and dark |
| Providers | PASS: boxes with state and last update, Display Name and Icon when opened, no overflow; no Telemetry Sources or provenance lines with Developer mode off, both with it on; no empty sections |
| Developer mode | PASS: switching it changes nothing in the stored preferences but itself; Advanced gains Diagnostics (link, capture, data, bar) |
| Earlier regressions (window, each widget, editor, gauges, ring, shrink) | PASS: updated for revision 6, no overflow, clipping or errors |
| Hiding the bar | PASS: its count goes from 2 observers to 0 |
| Segmented bar fade (2026-12-09, `851723f`) | PASS: six segments, 48 px, allowances and context window: whole segments at full strength, a part-lit one drawn across its full width at 0.23 to 0.89 by how much is lit, unlit ones track only; the estimated window's hatching fades with it; no errors |

Isolated Desktop (profile `.qualification`, port 28967, the owner's Desktop and service untouched), read-only over the
service API:

| Check | Result |
| --- | --- |
| Load | PASS: `status-bar` active (server, rpc, gui; source local, this worktree) with the qualification contributor; it reloads from the worktree when files change. One "failed to load plugin" warning at 16:08 came from an intermediate tree during development; none since |
| State, history, Git sync over RPC | PASS: Anthropic three windows and OpenRouter balance from the contributor (`ok`); passive sources `waiting`, usage addresses `not-connected` (no credentials); no key-like strings in the state; history returned; the demo repository answers `no-upstream` |
| Settings page in the window | PASS (one background capture): the Desktop window, captured with `PrintWindow` while off-screen and not activated, showed the new description and the Widgets, Providers and Advanced tabs with the layout editor |
| Rendered interaction in the window (Overrides, locks, widget boxes, gauges, multi-window, narrow and wide, zoom, themes, reduced motion, preview, cleanup) | NOT CHECKED: an off-screen window stops repainting (Chromium treats it as occluded), the packaged Desktop ignores remote debugging, and driving the window on screen would interfere with the owner's desktop. Needs the owner's go-ahead for an on-screen pass or a relaunch with occlusion tracking off |
| Updater | The profile had downloaded Desktop 2.4.6 into its own updater folder; the installer (277 MB) was deleted so a restart-to-update cannot run an installer that closes every Desktop |
| Owner review (2026-12-09) | The isolated Desktop was started again with `scripts/isolated-desktop.ps1 start` and left open on screen for the owner to inspect; its log shows the plugin loaded from this worktree |
| README captures | NOT RECAPTURED: `hero.png`, `allowance-detail.png` and `settings-bar.png` show 1.0's detail and settings and need a native capture. The bar captures come from main (`882f273`, 1.0 code); 1.1.0 keeps the default look, but they were not recaptured or compared |

## 1.1.0, 2026-12-08, worktree `feat/widget-configuration`

Checked in the layout harness (`bun run harness`): the real bar, detail views and settings page mounted with the
installed Desktop 2.4.5's own stylesheet, fonts and icons, in headless Chromium driven over CDP, with scripted
figures (Anthropic 34 % five-hour, 81 % weekly, 22 % weekly Fable; OpenAI 9 % and 47 %; OpenRouter $12.48). The graphs'
history in the harness is illustrative, generated by `test/harness/scene.ts`; the recording itself is covered by unit
tests. Not run against a live Desktop window: that needs the owner's approval.

| Check | Result |
| --- | --- |
| `bun run check` | PASS: TypeScript clean; 218 tests, 0 failures; `dist/gui-experimental.cjs` 315.70 kB (gzip 97.89 kB) |
| Layout sweep | PASS: 12 presets (base, compact, detailed, compact and detailed, every widget, separators, small, large, ring percentages, tight, placed dividers, per-widget options) × 6 widths (1600, 1200, 900, 760, 600, 420 px) × 3 zoom levels (100, 125, 150 %) × dark and light: 432 runs, 0 with overflow, overlap, clipping, cut cells or vertical clipping |
| Heights and gaps | PASS: medium 28 px, compact 26, small 24, large 32, ring with percentage 30; gaps even (4 px, 2 px compact), 2 × gap + 1 px across a divider |
| Changing values | PASS: context 42 → 9 % moves no cell; 100 % widens its cell once; a countdown that passes its reset narrows once |
| Per-widget options | PASS: each row's options button opens the popover beside it; a switch saves at once (`{ branch: { sync: true } }`), marks the option "Set for this widget" and the button with a dot; Escape closes it and returns focus to the button; at 640 × 700 it opens above its row and scrolls |
| Placed dividers | PASS: "Add a divider" adds `divider:1` to the list and the bar; it shows only between two widgets with content |
| Allowance detail | PASS: only the open provider; a graph per window with the share, even pace and projection, and a line saying where the pace leads; "Weekly · Fable" capitalised; no field or source lines; the left display draws remaining share; the refresh icon turns while busy and stops after |
| Manual refresh | PASS (unit, `test/service.test.ts`): documented endpoints read again on refresh, not within a minute of the last read; a provider with only passive figures has no source to ask |
| Light theme | PASS: bar, detail graphs and settings legible |
| Reduced motion | PASS: with `prefers-reduced-motion: reduce` the refresh icon runs no animation while busy; with no preference it turns |
| Live Desktop, real provider history | See the isolated Desktop run below |

Isolated Desktop, same day, OpenCode Desktop 2.4.5, worktree profile `.qualification` on port 28967, started minimised
(the owner's Desktop and service untouched). The profile has no model credentials; a qualification-only contributor
plugin (`.qualification/projects/osb-test-contributor`, git-ignored) publishes Anthropic five-hour, weekly and weekly
Fable shares rising every 20 s, and an OpenRouter balance, through the telemetry contract.

| Check | Result |
| --- | --- |
| Load | PASS: `GET /api/plugin` lists `status-bar` (server, rpc, gui; source local) and the contributor; no plugin errors in the service or Desktop logs |
| State over RPC | PASS: `POST /api/rpc/status-bar/state` shows both providers current, the contributor `ok` |
| History over RPC | PASS: `history` for Anthropic returned the three windows with their period start and reset and one sample per publish (34.6, 35.2, 35.8, 36.4, 37 % five-hour) |
| Git sync over RPC | PASS: the demo repository without an upstream answers `no-upstream` |
| Idle, 60 s, window minimised | Service 0.26 % of one core, 386.5 MB (the contributor publishing every 20 s included); Desktop main 0.05 %, renderer 0.03 % (minimised, so throttled: not representative of a visible window) |
| Rendered bar, options popover, graphs in the real window | NOT CHECKED here: the packaged Desktop ignores remote debugging (only unpackaged and beta builds honour it), and screen control would interfere with the owner's desktop. Left running, minimised, for the owner to inspect |
| Updater | The fresh profile downloaded Desktop 2.4.6 into its own updater folder within a minute (`autoInstallOnAppQuit: false`); the downloaded installer was deleted so its restart-to-update cannot run an installer that closes every Desktop |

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
