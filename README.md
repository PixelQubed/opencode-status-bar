# OpenCode Status Bar

A compact, configurable status bar for OpenCode V2 Desktop (2.4.5 or later). It sits in the host's `window.bottom`
slot, under the window content, and uses the host's own type and theme tokens, so it reads like the rest of OpenCode. The **Look** settings change the
type (match OpenCode or monospace), size, spacing, dividers, label style and, for ring gauges, what the ring holds
(nothing, its percentage or an icon) and how thick it is. **Compact mode** shortens the bar and shows one gauge per
provider; the bar also thins its allowances by itself when the window is too narrow. Under **Providers and
allowances** each provider can have its own display name and icon, and **Provider mark** chooses whether the bar
shows the name, the icon (the provider's own monochrome logo by default) or both. When the ChatGPT read goes
through the Codex CLI, **Codex CLI location** (under the plan-usage setting) names where it is if it is not on PATH.

> Status: candidate `0.1.0-rc.2`, for review. Not published (`"private": true`).

## Widgets

| Widget | Shows | Detail view (click) |
| --- | --- | --- |
| Server | Connection state of the routed session's server | Name, address, local or remote, compatibility |
| Branch | Current Git branch of the session's workspace | Default branch, directory, worktree |
| Sessions | Running sessions and subagents | Each running session, background tasks |
| Model | Active model and the reasoning variant observed on the last step | Selected versus observed model and variant, context and output limits |
| Context | Context use of the last step against the model's limit | Token classes of that step |
| Tokens | Tokens and cost across the session and its subagents | Input, output, reasoning, cache read and write, cost |
| Allowances | Five-hour, weekly and other allowance windows per provider, with reset countdowns | Each window: state, use, remaining and limit, reset time, source, age, raw fields |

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

Every widget can be turned on or off, placed at the start or end of the bar and reordered on the **Status bar**
Settings page. The bar hides low-priority widgets as the window narrows.

## Allowances: where the numbers come from

The bar never asks a provider for usage and never sends a model request to refresh itself. It shows only what
OpenCode already receives:

- **Response headers** of model requests OpenCode makes anyway (Anthropic unified and API rate limits, ChatGPT plan
  windows, OpenAI-style `x-ratelimit-*`), read by the server part through OpenCode's `http.response` hook.
- **WebSocket frames** carrying `rate_limits` (Responses API over WebSocket), through `experimental.ws.receive`.
- **OpenCode Go meters and Console budgets**, as OpenCode itself has synced them.
- **Antigravity cooldowns**, read from the Antigravity ACP plugin's local state while one of its models is routed.

Each window is classified as `ok`, `warning`, `exhausted`, `stale` (past its reset or older than the stale limit) or
`unknown` (no figure was reported). No percentage is derived where the provider did not report one. See
[docs/telemetry.md](docs/telemetry.md).

## Configuration

GUI preferences live in the host's global store and change at once. The server part takes one option:

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows OpenCode's own meters only.

## Development

```powershell
bun install
bun run check
```

`check` runs TypeScript, the unit tests and the Vite build of `dist/gui-experimental.cjs`.

An isolated Desktop profile for manual checks lives under the git-ignored `.qualification` folder:

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action start
```

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action stop
```

It never reads or writes the live OpenCode configuration. See [docs/qualification.md](docs/qualification.md).

## Documents

- [Roadmap](docs/roadmap.md)
- [Architecture](docs/architecture.md)
- [Telemetry sources](docs/telemetry.md)
- [Qualification](docs/qualification.md)
- [Changelog](CHANGELOG.md)

## Licence

MIT
