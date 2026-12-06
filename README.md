# OpenCode Status Bar

A compact, configurable status bar for **OpenCode V2 Desktop** (2.4.5 or later). It sits under the window content and
shows the things you otherwise have to go and look for: how much of each provider's plan you have used and when it
resets, how full the context is, which model and reasoning variant answered, the Git branch, running sessions and the
server's state. It uses OpenCode's own type and theme tokens, so it reads like part of the app, and every figure comes
from telemetry OpenCode already has. Nothing makes a model request to refresh itself.

![The status bar under an OpenCode window, with an allowance detail open](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/window.png)

*The figures in every screenshot are illustrative demo values taken in an isolated profile with no model credentials,
so session widgets (model, context, tokens, branch) are absent.*

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

or add it to your OpenCode configuration and restart OpenCode Desktop:

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar" }] }
```

(You can also install it from the [Plugin manager](https://github.com/PixelQubed/opencode-extension-manager)'s
Discover tab.) Then open **Settings → Status bar**. The plugin needs OpenCode 2.4.5 or later and has no runtime
dependencies. It has only been run on Windows Desktop; the unit tests and the package build also run on Linux in CI.

## Gauges, names and icons

Each provider's allowance can be drawn as a slim bar or a small ring, with the provider shown by its name, by its own
monochrome logo, or both. The warning colour touches the gauge only, never the text or the mark beside it.

| | |
| --- | --- |
| ![Slim bars](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-gauges.png) | Slim bars with the provider's name; the countdown follows the figure. |
| ![Rings](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-rings.png) | Rings with the provider's logo. The ring centre stays empty when the logo already sits beside it. |
| ![Rings with names](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-ring-names.png) | Rings holding a small icon, with the name. |
| ![Ring percentages](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-ring-percent.png) | Rings holding their percentage. |
| ![Detailed](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-detailed.png) | Detailed presentation: text labels and each window's figure (`5h 64% · wk 87%`). |
| ![Compact](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-compact.png) | Compact mode: a shorter bar, tight spacing, one gauge per provider, no countdowns. |

Whatever the setting, the bar measures itself and thins the allowances step by step as the window narrows
(countdowns, then one gauge per provider, then the logo alone) before anything is clipped. Click an allowance for its
detail:

![An allowance detail: each window's use, reset time, basis and source](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/allowance-detail.png)

Every window states where its figure came from (observed, reported by OpenCode, configured limit, stale or
unavailable). Nothing is estimated, and subscription usage is never inferred from token counts.

## Widgets

| Widget | Shows | Detail view (click) |
| --- | --- | --- |
| Server | Connection state of the routed session's server | Name, address, local or remote, compatibility |
| Branch | Current Git branch of the session's workspace, with changed files and added and removed lines | Default branch, directory, worktree |
| Sessions | Running sessions and subagents | Each running session, background tasks |
| Model | Active model and the reasoning variant observed on the last step | Selected versus observed model and variant, context and output limits |
| Context | Context use of the last step against the model's limit | Token classes of that step, compaction |
| Tokens | Tokens and cost across the session and its subagents | Input, output, reasoning, cache read and write, cost |
| Allowances | Five-hour, weekly and other windows per provider, with reset countdowns | Each window: state, use, remaining and limit, reset time, source, age, raw fields |

Extra OpenCode information, all off by default and all taken from data the window already holds (no requests):

| Widget | Shows |
| --- | --- |
| Project folder | The folder of the routed session's project (full path in the tooltip and detail) |
| Session title | The routed session's title |
| MCP servers | Connected of enabled MCP servers; warning tone when one failed or needs sign-in |
| Pending requests | Permission requests waiting for you and prompts queued; shown only when there are any |
| Session time | How long ago the session started, or how long the current turn has run |
| Cost | The session's cost with its subagents |
| Clock | Time of day in your locale |

Other plugins can add widgets through a small window-event protocol, see [docs/interop.md](docs/interop.md).

## Settings

![The Status bar settings page](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/settings-bar.png)

- **Bar**: show or hide the bar, **compact mode**, **provider mark** (name, icon, or both), presentation (compact or
  detailed), usage gauges (bar or ring), what a ring holds (nothing, its percentage or an icon), ring thickness, and
  whether to hide allowances that have not reported yet.
- **Look**: type (match OpenCode or monospace), size, spacing (tight, normal, loose), dividers and label style.
- **Widgets**: each can be switched on or off, placed at the start or end of the bar and reordered, by buttons or with
  Alt+Arrow. The bar moves low-priority widgets into a "…" menu as the window narrows.
- **Providers and allowances**: a display name and an icon per provider (the provider's own logo by default, any
  bundled logo, its initial or a host icon), which providers to show, global usage monitoring, separate warning
  thresholds for allowances and context, and the stale limit.
- **Refresh**: how often the working tree and the Antigravity cooldown are read, and the opt-in plan-usage reads below.
- **Diagnostics**: what the plugin currently holds (timers, listeners, observers, channels, subscriptions). Hiding the
  bar or disabling the plugin releases all of it.

Preferences live in the host's global store and apply at once. **Restore defaults** resets them.

## Where the allowance figures come from

By default the bar only reads what OpenCode already receives:

- **Response headers** of model requests OpenCode makes anyway (Anthropic unified and API rate limits, ChatGPT plan
  windows, OpenAI-style `x-ratelimit-*`), through OpenCode's `http.response` hook.
- **WebSocket frames** carrying `rate_limits` (Responses API over WebSocket), through `experimental.ws.receive`.
- **OpenCode Go meters and Console budgets**, as OpenCode itself has synced them.
- **Antigravity cooldowns**, from the Antigravity ACP plugin's local state while one of its models is routed.

A provider that reports nothing is shown as unknown, never guessed.

### Opt-in: read plan usage directly

Passive capture cannot see a plan's usage until a response carries it, and some providers never send it. **Settings →
Status bar → Refresh → Read plan usage directly** (off by default) lets the server part ask for it, at most every five
minutes and shared by every window:

| Source | How | Credential |
| --- | --- | --- |
| OpenCode Go | `GET https://opencode.ai/zen/go/v1/usage` | The API key OpenCode already holds for it |
| ChatGPT plan | `GET https://chatgpt.com/backend-api/wham/usage`, else the Codex CLI's own `codex app-server` | OpenCode's OpenAI sign-in, or the Codex CLI's own |
| Claude subscription | The local command `claude -p /usage` | None; the command uses its own sign-in |
| Antigravity | The local command `agy usage --json` | None |

The endpoints are a fixed allowlist, HTTPS only, with redirects refused, a timeout and a size cap. The credential goes
only to its own endpoint and is never stored, logged, sent to a window or shown. Commands run without a shell, with
fixed arguments, in a temporary folder, and one whose answer is not provably free of a model turn is switched off.
Settings lists each source's last attempt. If the Codex CLI is not on `PATH`, type its location under **Codex CLI
location** (the executable, its folder or your npm global folder). Full detail, including what remains unverified:
[docs/telemetry.md](docs/telemetry.md).

## Privacy

The plugin sends nothing anywhere except the opt-in reads above, each to the provider the credential belongs to. It
has no analytics, no update check of its own and no remote configuration. It reads response headers only, never
response bodies, prompts or keys, and its stored state (preferences, and the allowance windows it has seen) stays in
OpenCode's own storage on your machine.

## Server option

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows OpenCode's own meters only.

## Compatibility and limits

- OpenCode V2 Desktop 2.4.5 or later (the plugin SDK's GUI parts are experimental, so a later OpenCode can break the
  bar; the check that guards this is `bun run check` against the pinned SDK).
- Verified on a Windows Desktop. Not verified on screen: the light theme, reduced motion, keyboard navigation and six
  of the seven optional widgets with a live session.
- ChatGPT and Claude plan reads rely on interfaces their vendors do not publish for plugins; they may change.
- Ahead/behind counts are shown as not reported, because OpenCode does not provide them.

## Development

```powershell
bun install
bun run check
```

`check` runs TypeScript, the unit tests and the Vite build of `dist/gui-experimental.cjs`, which is committed and is
what the package ships. Releases are built from the lockfile with `npm ci` on Linux; see
[docs/release.md](docs/release.md). An isolated Desktop profile for manual checks lives under the git-ignored
`.qualification` folder:

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action start
```

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action stop
```

It never reads or writes the live OpenCode configuration. Provider marks are regenerated by
`scripts/provider-icons.mjs`.

## Documents

- [Roadmap](docs/roadmap.md) · [Architecture](docs/architecture.md) · [Interoperability](docs/interop.md)
- [Telemetry sources](docs/telemetry.md) · [Performance](docs/performance.md) · [Security](docs/security.md)
- [Qualification](docs/qualification.md) · [Release](docs/release.md) · [Changelog](CHANGELOG.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## Licence

MIT. Provider marks are trademarks of their owners; see the notices.
