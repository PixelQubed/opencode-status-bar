# Using the status bar

The figures in the screenshots are demonstration values published by a test plugin in an isolated profile with no model credentials.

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

An allowance is drawn as a small ring (the default) or a slim bar, and its provider is shown by its logo (the
default), its name, or both. The logos are OpenCode's own monochrome provider marks, so a provider looks the same in the
bar as in OpenCode's provider list; a provider OpenCode has no mark for shows its initial. When a name is shown and is
too long for the cell, its plan or gateway suffix goes first ("Z.AI Coding Plan" becomes "Z.AI"), then all but its
first word; it is never cut from the middle. Settings, Providers lets you rename any provider or pick another mark.

The warning colour touches the gauge only, never the text or the mark beside it.

| | |
| --- | --- |
| ![Rings](images/bar-rings.png) | Rings with the provider's logo beside them. |
| ![Slim bars](images/bar-gauges.png) | Slim bars with the provider's name; the countdown follows the figure. |
| ![Rings with names](images/bar-ring-names.png) | Rings holding a small icon, with the name. |
| ![Ring percentages](images/bar-ring-percent.png) | Rings holding their percentage. |
| ![Detailed](images/bar-detailed.png) | Detailed presentation: text labels and each window's figure (`5h 64% · wk 87%`). |
| ![Compact](images/bar-compact.png) | Compact mode: a shorter bar, tight spacing, one gauge per provider, no countdowns. |

Whatever the setting, the bar measures itself and thins the allowances step by step as the window narrows (countdowns,
then one gauge per provider, then the logo alone) before anything is clipped; low-priority widgets then move into a
"…" menu.

Click an allowance for its detail: each window as a card with its share, a meter, when it resets and where the figure
came from, then the other providers with their logos.

![An allowance detail: each window's use, reset time, basis and source](images/allowance-detail.png)

Every figure says how it was obtained: observed in OpenCode's traffic, reported by the provider or by OpenCode,
calculated from a documented schedule, configured, or estimated (only ever by another plugin, and then marked "≈").
An old figure is marked stale. A provider with nothing reliable to read is unknown, never 0 % or 100 %, and
subscription usage is never inferred from token counts.

## The context window

The context window is the session's own figure, not a provider allowance, so it sits apart: last on the bar, after a
divider. It shows the context used by the latest step against the model's limit, warns at a threshold you choose, and
shows "—" until the session's first step, because the figure is not known before then. Two switches in Settings,
Widgets, Widget options control what sits beside its gauge: **Context window percentage** (on) and **Context window
icon** (off; OpenCode's own context icon).

While the context widget is on, OpenCode's own context ring at the top right of a session is hidden, so the figure is
not shown twice. **Hide OpenCode's context ring** in Widget options turns this off; the Context tab in the side panel
is never affected.

## Widgets

| Widget | Default | Shows | Detail view (click) |
| --- | --- | --- | --- |
| Server | On, left | Connection state of the routed session's server | Name, address, local or remote, compatibility |
| Branch | On, left | Current Git branch of the session's workspace, with changed files and added and removed lines | Default branch, directory, worktree |
| Model | Off, left after the branch | Active model and the reasoning variant observed on the last step | Selected versus observed model and variant, context and output limits |
| Allowances | On, right | Five-hour, weekly and other windows per provider, with reset countdowns | Each window: state, use, remaining and limit, reset time, source, age |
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

A widget switched on keeps the place shown: the model follows the branch, tokens sit beside the context window. Every
widget can be moved to either side and reordered. All of them use data the window already holds, with no requests of
their own.

Other plugins can read the bar's normalised usage figures, publish figures for a provider it cannot read, or add
widgets; neither plugin depends on the other. See [interop.md](interop.md).

## Settings

![The Status bar settings page](images/settings-bar.png)

**The bar itself is the preview.** Every choice applies to it at once. The settings page has no session of its own,
so while it is open the bar fills the cells it has no live figure for with sample ones (a branch, a model, a context
window, token use, and sample allowances when no provider has reported any) and shows a **Preview** tag at its start.
Live figures always win; detail views stay closed meanwhile; leaving the page returns the bar to your own figures.

Four tabs (arrow keys move between them; settings search opens the right tab and row):

- **Appearance**: show or hide the bar; compact mode; provider mark (name, icon or both); presentation (compact or
  detailed); usage gauges (ring or bar); what a ring holds (nothing, its percentage or a small icon); ring thickness;
  type; size; spacing; dividers; label style.
- **Widgets**: switch each widget on or off, place it at the start or end of the bar and reorder it by dragging its
  grip, with the arrow buttons, or with Alt+Up and Alt+Down; each has a button that restores its default place. Widget
  options: the context warning threshold, the context window's percentage and icon, hiding OpenCode's context ring, and
  working-tree changes beside the branch.
- **Providers**: which providers to show (those in use, or all with figures), whether allowances show the share used
  or left, whether to leave out providers that have not reported (on), the warning threshold and the stale limit; then
  each provider with its state (reporting, waiting, unavailable, failing or off) and the reason, a display name and a
  mark (its own logo by default, any of OpenCode's provider logos, its initial or a host icon); then the usage sources:
  provider usage addresses (on) and local tools (off), each with its state and, when it does not apply, why.
- **Advanced**: how often the working tree, the Antigravity cooldown and OpenCode's own meters are read, and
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
- **Local tools** (off by default): the Codex and Antigravity command-line tools you have installed, for their own
  plan figures.
- **Other plugins**, through the telemetry contract: figures they publish are labelled with the plugin's name, never
  replace an observed figure, and lapse unless republished.

One scheduler paces every source that has to ask: one request at a time, per-source intervals, backoff after
failures, a provider's `retry-after` always honoured, a pause when no window has looked for 15 minutes, and "Read
again" at most once a minute. A failing source affects only itself.

Figures are kept per account: switching the OpenCode credential for a provider shows that account's figures and
re-reads them. **Settings → Status bar → Providers** lists every source with its state and the reason when one does
not apply. Full detail: [telemetry.md](telemetry.md) and the compatibility matrix in
[providers.md](providers.md).

## Privacy

The plugin sends nothing anywhere except the usage reads above, each to the provider whose key OpenCode already
holds, and it runs only the local tools you turn on. It has no analytics, no update check of its own and no remote
configuration. It reads response headers, never response bodies or prompts. It uses a provider key only in the server
part, for that provider's own usage address, and never stores, logs, exports or shows it. What other plugins can read
through the telemetry contract is normalised figures only: no credential, account id, provider response text or
settings. Its stored state (preferences and the figures it has seen) stays in OpenCode's own storage on your machine.

## Compatibility and limits

- OpenCode V2 Desktop 2.4.5 or later. The plugin SDK's GUI parts are experimental, so a later OpenCode can break the
  bar; `bun run check` against the pinned SDK guards this.
- Verified on a Windows Desktop in an isolated profile: the bar, its details, keyboard navigation, a narrow window,
  the light theme, the settings tabs and search, the preview, and disabling and re-enabling the plugin. Not verified
  on screen: a live session's model, tokens and context figures (the qualification profile has no model credentials),
  and reduced-motion animation timing.
- ChatGPT and Claude plan reads rely on interfaces their vendors do not publish for plugins; they may change.
- Ahead/behind counts are shown as not reported, because OpenCode does not provide them.
