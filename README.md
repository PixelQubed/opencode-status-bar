# OpenCode Status Bar

A compact, configurable status bar for **OpenCode V2 Desktop** (2.4.5 or later). It sits under the window content and
shows what you otherwise have to go and look for: how much of each provider's plan you have used and when it resets,
how full the session's context window is, the Git branch and the server's state, with more widgets to switch on. It
uses OpenCode's own type, theme tokens and provider logos, so it reads like part of the app. Every figure comes from
telemetry OpenCode already has, or from a provider's own usage address with the key OpenCode already holds; nothing
makes a model request.

![The status bar under an OpenCode window, with an allowance detail open](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/window.png)

*The figures in the screenshots are demo values published by a test plugin in an isolated profile with no model
credentials.*

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

or add it to your OpenCode configuration and restart OpenCode Desktop:

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar" }] }
```

You can also install it from the [Extension Manager](https://github.com/PixelQubed/opencode-extension-manager)'s
Discover tab. Then open **Settings → Status bar**. The plugin needs OpenCode 2.4.5 or later and has no runtime
dependencies. It has been run on Windows Desktop; the unit tests and the package build also run on Linux.

## What the bar shows by default

From left to right:

- **Server**: whether the routed session's server is connected and compatible.
- **Branch**: the session's Git branch, with a mark when the working tree has changes.
- **Allowances**: one cell per provider that has reported figures: its logo and a ring per usage window (five-hour,
  weekly and so on) with the share used and the time to the next reset, or money left for a provider that reports a
  balance.
- **Context window**, last, after a divider: how full the model's context window is, as a ring and a percentage.

Providers that have not reported anything are left out until they do, so the bar never shows a placeholder for a
provider it cannot read. Model, tokens, activity and seven more widgets are off by default (see Widgets).

## Allowances: gauges, logos and names

An allowance is drawn as a small ring (the default), a semicircular arc, a slim bar, a segmented bar, a vertical
meter or a dot matrix, one per window; as stacked bars (a row per window) or concentric rings (a ring per window) in
one gauge; or as figures only. A group draws as many windows as its size leaves room for and counts the rest ("+1"),
which the tooltip names; shares of different windows are never added together. Each style has only the options that
apply to it (length, size, thickness, segments, spacing, rounding, colour, animation), and every provider can have its
own style over the one for every provider. A stale share is faded, an estimated one has a dotted track or a hatched
fill. Its provider is shown by its logo (the default), its name, or both, before the gauge, after the figures or
inside a ring. The logos are OpenCode's own monochrome provider marks, so a provider looks the same in the
bar as in OpenCode's provider list; a provider OpenCode has no mark for shows its initial. When a name is shown and is
too long for the cell, its plan or gateway suffix goes first ("Z.AI Coding Plan" becomes "Z.AI"), then all but its
first word; it is never cut from the middle. Settings, Providers lets you rename any provider or pick another mark.

The warning and alert colours touch the gauge only, never the text or the mark beside it, and each window's gauge
takes its own: both levels are set per widget or provider and judged on the share used, whether the gauge shows used
or left.

| | |
| --- | --- |
| ![Rings](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-rings.png) | Rings with the provider's logo beside them. |
| ![Slim bars](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-gauges.png) | Slim bars with the provider's name; the countdown follows the figure. |
| ![Rings with names](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-ring-names.png) | Rings holding a small icon, with the name. |
| ![Ring percentages](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-ring-percent.png) | Rings holding their percentage. |
| ![Detailed](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-detailed.png) | Detailed presentation: text labels and each window's figure (`5h 64% · wk 87%`). |
| ![Compact](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/bar-compact.png) | 50 % density (a shorter bar) and the allowances' compact presentation: one gauge per provider, no countdowns. |

Whatever the setting, the bar measures itself and thins the allowances step by step as the window narrows (countdowns,
then one gauge per provider, then the logo alone) before anything is clipped; low-priority widgets then move into a
"…" menu.

Click an allowance for its detail: that provider only, each window as a card with its share, when it resets, and a
graph of its current period, left to right: the share left as recorded locally (a solid line falling from 100 %), the
even pace that would use it all exactly at the reset (dotted), and where the pace so far leads (faint dashes, "At this
pace, 39 % left at the reset"). Point at the graph to read the share at that moment in the window's own figure. The
history is kept by the plugin's server part from the figures it already records; nothing extra is fetched. Where a
figure came from is in the window name's tooltip. The refresh button in the corner asks for fresh figures where the
provider can be asked (OpenCode's usage route or a documented endpoint, at most once a minute) and otherwise reads the
bar's figures again.

![An allowance detail: each window's use, reset time, basis and source](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/allowance-detail.png)

Every figure says how it was obtained: observed in OpenCode's traffic, reported by the provider or by OpenCode,
calculated from a documented schedule, configured, or estimated (only ever by another plugin, and then marked "≈").
An old figure is marked stale. A provider with nothing reliable to read is unknown, never 0 % or 100 %, and
subscription usage is never inferred from token counts.

## The context window

The context window is the session's own figure, not a provider allowance, so it sits apart: last on the bar, after a
divider. It shows the context used by the latest step against the model's limit, warns at a threshold you choose, and
shows "—" until the session's first step, because the figure is not known before then. Two switches in Settings,
Widgets, Every widget control what sits beside its gauge by default: **Context window percentage** (on) and **Context
window icon** (off; OpenCode's own context icon). The context widget's own options can override both.

While the context widget is on, OpenCode's own context ring at the top right of a session is hidden, so the figure is
not shown twice. **Hide OpenCode's context ring** in Every widget turns this off; the Context tab in the side panel
is never affected.

## Widgets

| Widget | Default | Shows | Detail view (click) |
| --- | --- | --- | --- |
| Server | On, left | Connection state of the routed session's server | Name, address, local or remote, compatibility |
| Branch | On, left | Current Git branch of the session's workspace, with changed files and added and removed lines | Default branch, directory, worktree |
| Model | Off, left after the branch | Active model and the reasoning variant observed on the last step | Selected versus observed model and variant, context and output limits |
| Allowances | On, right | Five-hour, weekly and other windows per provider, with reset countdowns | Each window: state, use, remaining and limit, reset time, and a graph of its period with a projection to the reset |
| Tokens | Off, right beside the context window | Tokens and cost across the session and its subagents | Input, output, reasoning, cache read and write, cost |
| Context window | On, right, last | Context use of the latest step against the model's limit | Token classes of that step, compaction |
| Activity | Off, left | The session's state, its agent, and running sessions and subagents | Each running session, background tasks |
| Project folder | Off | The folder of the routed session's project | Full path |
| Session title | Off | The routed session's title | |
| MCP servers | Off | Connected of enabled MCP servers; warning tone when one failed or needs sign-in | |
| Pending requests | Off | Permission requests waiting for you and prompts queued; shown only when there are any | |
| Session time | Off | How long ago the session started, or how long the current turn has run | |
| Cost | Off | The session's cost with its subagents | |
| Clock | Off | Time of day in your locale | |

Every widget can be on the left, in the centre or on the right, in any order, with dividers and spacers between them
(see Settings, Widgets). One removed from the bar keeps its options for when it is added again.
All of them use data the window already holds, with no requests of their own, except the branch's optional commits
ahead and behind, which the server part reads from the local repository (never fetching).

Each widget's box in the Widgets tab opens onto its own options, and everything about one widget is there: what
it shows (for the branch: icon, name, working-tree changes, file count, +/− lines, commits ahead and behind,
separators; for the context window: icon, gauge, percentage, tokens, limit, and whether OpenCode's own context ring
gives way), how it judges its figures (the context window's and each allowance's warning level, used or left), its
presentation (standard, compact or detailed), its gauge (style, ring centre, needle, size, thickness and the rest of its
shape), when its details give way in a narrow window, and whether it keeps its place to the last. A box lists only
the options that apply as the others stand: a ring's centre only for a ring, window names only in the detailed
presentation, and so on. Allowances have options for every provider and per provider. An existing setup is carried over
with the look it had.

Other plugins can read the bar's normalised usage figures, publish figures for a provider it cannot read, or add
widgets; neither plugin depends on the other. See [docs/interop.md](docs/interop.md).

## Settings

![The Status bar settings page](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/settings-bar.png)

**The bar itself is the preview.** Every choice applies to it at once. The settings page has no session of its own,
so while it is open the bar fills the cells it has no live figure for with sample ones (a branch, a model, a context
window, token use, and sample allowances when no provider has reported any) and shows a **Preview** tag at its start.
Live figures always win; detail views stay closed meanwhile; leaving the page returns the bar to your own figures.
When Settings opens in its own window, which has no bottom strip, the page draws the same bar at that window's
bottom edge, below the page, exactly where the main window has it.

Three tabs (arrow keys move between them; settings search opens the right tab and row):

- **Widgets**: first the bar's size, density (the room inside widgets and the bar's height) and type (OpenCode's,
  monospace, or a custom font installed on your computer); then a layout editor with three containers, Left, Centre and Right, holding the bar's widgets, dividers and
  spacers in order. Drag an item by its grip (the eight dots at its left) within a container or to another, an empty
  one included; or focus the grip and use Up and Down (one place, on into the next container), Page Up and Page Down
  (the container before or after), Home and End. Each container's **+** adds a widget, a divider, a fixed spacer (2 to
  64 px) or a flexible one that takes the room to spare; the button at an item's right removes it. Click a widget to
  open its options; every change shows on the bar at once. Dividers open to their line (strength, thickness,
  height, padding) and fixed spacers to their width and whether they give way first when room runs out. A divider
  shows only between two widgets with something to show. The first box, **Every Widget**, holds the gap between
  items and the defaults every widget takes where it has no choice of its own (presentation, label style, gauge and
  the rest); the lock beside one enforces it for every widget until released, when each widget's own choice returns.
  Its reset returns every widget's options to the defaults.
- **Providers**: which providers to show (those in use, or all with figures), whether to leave out providers that have
  not reported (on) and the stale limit; then each provider with its state (reporting, waiting, unavailable, failing
  or off) and the reason, a display name and a mark (its own logo by default, any of OpenCode's provider logos, its
  initial or a host icon); then the usage sources: provider usage addresses (on), each with its state and, when it does
  not apply, why.
- **Advanced**: whether the bar is shown; how often the working tree, the Antigravity cooldown and OpenCode's own meters are read, and
  diagnostics: what the plugin currently holds (timers, listeners, observers, channels, subscriptions). Hiding the bar
  or disabling the plugin releases all of it.

Preferences live in OpenCode's global store and apply at once. **Restore defaults** resets them. Saved preferences are
kept across updates; a widget layout that was still the previous default moves to the current one.

## Where the allowance figures come from

Install the plugin and it shows whatever reliable usage information your existing OpenCode setup can provide: no
extra accounts, no extra sign-ins, no extra keys and no model requests. One telemetry service in the plugin's server
part gathers it:

- **Response headers and WebSocket frames** of model requests OpenCode makes anyway: Anthropic unified and API rate
  limits, ChatGPT plan windows, OpenAI-style `x-ratelimit-*`, and throttles.
- **Claude subscription windows** from the Claude agent's own session events, which OpenCode records with each step.
- **OpenCode Go meters and Console budgets**, from OpenCode's own usage route, every five minutes while signed in.
- **Provider usage addresses**: for OpenRouter, DeepSeek, Moonshot, Vercel AI Gateway and OpenCode Go, when OpenCode
  holds an API key for them, the provider's own documented usage or balance address, asked with that key every 5 to
  15 minutes. A provider set to a custom address is skipped, so its key never goes elsewhere. Balances are shown as
  money, never as a percentage.
- **Antigravity cooldowns**, from the Antigravity ACP plugin's local state while one of its models is routed.
- **Other plugins**, through the telemetry contract: figures they publish are labelled with the plugin's name, never
  replace an observed figure, and lapse unless republished.

One scheduler paces every source that has to ask: one request at a time, per-source intervals, backoff after
failures, a provider's `retry-after` always honoured, a pause when no window has looked for 15 minutes, and "Read
again" at most once a minute. A failing source affects only itself.

Figures are kept per account: switching the OpenCode credential for a provider shows that account's figures and
re-reads them. **Settings → Status bar → Providers** lists every source with its state and the reason when one does
not apply. Full detail: [docs/telemetry.md](docs/telemetry.md) and the compatibility matrix in
[docs/providers.md](docs/providers.md).

## Privacy

The plugin sends nothing anywhere except the usage reads above, each to the provider whose key OpenCode already
holds. It runs no program of its own except, when the branch widget is asked for commits ahead and behind, two
read-only local Git commands. It has no analytics, no update check of its own and no remote
configuration. It reads response headers, never response bodies or prompts. It uses a provider key only in the server
part, for that provider's own usage address, and never stores, logs, exports or shows it. What other plugins can read
through the telemetry contract is normalised figures only: no credential, account id, provider response text or
settings. Its stored state (preferences and the figures it has seen) stays in OpenCode's own storage on your machine.

## Server option

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows the other sources only.

## Compatibility and limits

- OpenCode V2 Desktop 2.4.5 or later. The plugin SDK's GUI parts are experimental, so a later OpenCode can break the
  bar; `bun run check` against the pinned SDK guards this.
- Verified on a Windows Desktop in an isolated profile: the bar, its details, keyboard navigation, a narrow window,
  the light theme, the settings tabs and search, the preview, and disabling and re-enabling the plugin. Not verified
  on screen: a live session's model, tokens and context figures (the qualification profile has no model credentials),
  and reduced-motion animation timing.
- The bar sits at the bottom of the window only. OpenCode gives plugins no slot at the top of the window, and the bar
  does not move itself there by other means; a top bar will follow if OpenCode adds one
  ([docs/decisions/0002-bar-placement.md](docs/decisions/0002-bar-placement.md)).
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

It never reads or writes the live OpenCode configuration. The provider logos are regenerated from OpenCode's provider
icon sprite by `scripts/provider-icons.mjs`.

## Documents

- [Roadmap](docs/roadmap.md) · [Architecture](docs/architecture.md) · [Interoperability](docs/interop.md)
- [Telemetry sources](docs/telemetry.md) · [Performance](docs/performance.md) · [Security](docs/security.md)
- [Qualification](docs/qualification.md) · [Release](docs/release.md) · [Changelog](CHANGELOG.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

## Licence

MIT. Provider logos are trademarks of their owners; see the notices.
