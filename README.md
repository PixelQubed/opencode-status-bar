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

Other plugins can read the bar's normalised usage figures, publish figures for a provider it cannot read, or add
widgets; none of this makes either plugin depend on the other. See [docs/interop.md](docs/interop.md).

## Settings

![The Status bar settings page](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/settings-bar.png)

A sample of the bar sits at the top of the page and follows every choice as you make it. Below it, four tabs (arrow
keys move between them; settings search opens the right tab and row):

- **Appearance**: show or hide the bar, **compact mode**, **provider mark** (name, icon, or both), presentation
  (compact or detailed), usage gauges (bar or ring), what a ring holds, ring thickness, type, size, spacing, dividers
  and label style.
- **Widgets**: each can be switched on or off, placed at the start or end of the bar and reordered: drag it by its
  grip, or use the arrow buttons or Alt+Up and Alt+Down. The bar moves low-priority widgets into a "…" menu as the
  window narrows. Widget options: the context warning threshold, working-tree changes beside the branch, and **Hide
  OpenCode's context ring** (on by default: while the context widget is on, OpenCode's own ring at the top right of a
  session is hidden so the figure is not shown twice; the Context tab stays in the side panel).
- **Providers**: which providers to show, used or left, whether to hide allowances that have not reported yet, the
  warning threshold and the stale limit; then each provider with its state (reporting, waiting, unavailable, failing
  or off) and why, a display name and an icon (its own logo by default, any bundled logo, its initial or a host
  icon); then the usage sources: provider usage addresses (on) and local tools (off), with each source's state.
- **Advanced**: how often the working tree, the Antigravity cooldown and OpenCode's own meters are read, and
  diagnostics: what the plugin currently holds (timers, listeners, observers, channels, subscriptions). Hiding the bar
  or disabling the plugin releases all of it.

Preferences live in the host's global store and apply at once. **Restore defaults** resets them.

## Where the allowance figures come from

Install the plugin and it shows whatever reliable usage information your existing OpenCode setup can provide: no
extra accounts, no extra sign-ins, no extra keys and no model requests.

- **Response headers and WebSocket frames** of model requests OpenCode makes anyway: Anthropic unified and API rate
  limits, ChatGPT plan windows, OpenAI-style `x-ratelimit-*`, and throttles.
- **Claude subscription windows** from the Claude agent's own session events, which OpenCode records with each step.
- **OpenCode Go meters and Console budgets**, from OpenCode's own usage route, every five minutes while signed in.
- **Provider usage addresses**: for OpenRouter, DeepSeek, Moonshot, Vercel AI Gateway and OpenCode Go, when OpenCode
  holds an API key for them, the provider's own documented usage or balance address, asked with that key every 5 to
  15 minutes. The key never leaves the server part and is never stored, logged or shown. Balances are shown as money,
  never as a percentage.
- **Antigravity cooldowns**, from the Antigravity ACP plugin's local state while one of its models is routed.
- **Local tools** (off by default): the Codex and Antigravity command-line tools you have installed, for their own
  plan figures.

Figures are kept per account: switching the OpenCode credential for a provider shows that account's figures and
re-reads them. Each figure says where it came from and whether it was observed, reported, calculated or configured;
an old one is marked stale. A provider with nothing reliable to read is shown as unknown, never as 0 % or 100 %.
**Settings → Status bar → Usage sources** lists every source with its state and the reason when one does not apply.
Full detail, including what is retired and what remains unverified: [docs/telemetry.md](docs/telemetry.md) and the
compatibility matrix in [docs/providers.md](docs/providers.md).

## Privacy

The plugin sends nothing anywhere except the usage reads above, each to the provider whose key OpenCode already
holds, and it runs only the local tools you turn on. It has no analytics, no update check of its own and no remote
configuration. It reads response headers, never response bodies or prompts. It uses a provider key only in the server
part, for that provider's own usage address, and never stores, logs, exports or shows it. Its stored state
(preferences and the figures it has seen) stays in OpenCode's own storage on your machine.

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
