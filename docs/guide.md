# Using the status bar

The figures in the screenshots are demonstration values published by a test plugin in an isolated profile with no model credentials.

## Terminal

The footer spans the window below the composer and sidebar. Click a reading to open its live details.
Click another to switch. Click the same widget, click outside or press Esc to dismiss.
Use `/status-details` to choose a widget by keyboard, including one hidden for lack of space.
Scroll with the wheel, arrows or Page Up and Page Down. Press S or click **Settings** to edit that widget.

**Provider Allowances** shows the provider, windows, remaining share, reset times and sources where available.
Tab switches accounts. History uses recorded readings in the current period. A projection requires sufficient
suitable samples. **Context Window** shows capacity and the latest step. **Session Tokens** and **Session Cost**
use the session totals. **Model** distinguishes the last observed model from a different current selection.
**Session Activity**, **Git Branch** and **Telemetry Status** use the client's available workspace data.

Open **Status Bar** in the command palette or enter `/status-bar` for settings, even with every widget hidden.
The command ID is `status-bar.open`. In Configurator, the **Status Bar** tab shows a full-width live
preview above the shortcut row. It shares the current screen's readings and follows changes to layout,
visibility and terminal size. Click a preview widget to open its section or use the left and right arrows.
Hidden widgets remain available through the section tabs. Without Configurator, choose
**Widget Layout** to show, hide, move or configure individual widgets. Settings save in the same client-local
`terminal-layout` store for `status-bar`. Moving to another anchor appends to that group. Hidden widgets keep
their positions. **Restore Default Layout** leaves appearance unchanged. A widget reset keeps its position
and visibility.

Model and Session Cost start hidden. Telemetry Status stays quiet while connected. The three groups shorten
labels or omit widgets as space runs out. **ASCII Mode** uses plain text for gauges and readings.
**Developer Mode** adds safe diagnostic information. Both start off.

The terminal uses the latest observed model when available and the current session's recorded tokens and cost.
The branch and session values come from OpenCode's cache. **Reconnect to Telemetry** retries a failed snapshot
read. The terminal never starts provider reads. Desktop-only usage and cooldown reports can be missing when
Desktop is closed. The [server's existing capture and source settings](telemetry.md) still apply. The terminal
does not change those settings or load Desktop widgets.

For an attached service, the client must be able to resolve the terminal package locally and the service needs
the matching server part for allowances. A remote filesystem path may be unavailable on this computer. Independent
servers have separate readings. Use the same service and project for a shared view.

## Desktop language

From Status Bar 1.3.0, open **Settings → Preferences → Language** in OpenCode Desktop and choose **简体中文**
to see the widget labels, settings and chart tooltips in Chinese. You can switch back to English in the same place.
Desktop remembers your choice after a restart. If you select a language that Status Bar does not supply,
such as Traditional Chinese, the plugin uses English. The terminal footer keeps its existing language.

![Simplified Chinese chart settings and a tooltip showing a sample reading of 21% used and 79% remaining](screenshots/desktop-zh.png)

In an allowance chart, **已记录** (recorded) means Status Bar saved the reading at that point in time.
The value can still be an estimate (**估算**). **已观测** (observed) describes how the source obtained
the value. A dashed line shows a projection. When usage reaches 100%, the card says the allowance is
already exhausted.

While you edit the layout, **预览** (Preview) keeps available provider readings and fills gaps with
sample data. Leave settings to clear the samples.

## What the Desktop bar shows by default

From left to right:

- **Server**: whether the routed session's server is connected and compatible.
- **Branch**: the session's Git branch, with a mark when the working tree has changes.
- **Allowances**: one cell per provider that has reported figures: its logo and a ring per usage window (five-hour,
  weekly and so on) with the share used and the time to the next reset, or money left for a provider that reports a
  balance.
- **Context window**, last, after a divider: how full the model's context window is, as a ring and a percentage.

An allowance appears once its provider reports it. If an agent's gauge is missing on first use, see
[how to establish the usage link in OpenCode](install.md#first-use).

Model, tokens, activity and seven more widgets are off by default (see Widgets).

## Allowances: gauges, logos and names

An allowance is drawn as a small ring (the default), a semicircular arc, a slim bar, a segmented bar, a vertical meter
or a dot matrix, one per window; as stacked bars (a row per window) or concentric rings (a ring per window) in one
gauge; or as figures only. A group draws as many windows as its size leaves room for and counts the rest ("+1"), which
the tooltip names; shares of different windows are never added together. Each style lists only the options that apply
to it (length, size, thickness, segments, spacing, rounding, colour, animation, a needle, what a ring holds), and every
provider can have its own style over the one for every provider. A stale share is faded, an estimated one has a dotted
track or a hatched fill.

The provider is shown by its logo (the default), its name, or both, before the gauge, after the figures or inside a
ring. The logos are OpenCode's own monochrome provider marks, so a provider looks the same in the bar as in OpenCode's
provider list; a provider OpenCode has no mark for shows its initial. When a name is shown and is too long for the
cell, its plan or gateway suffix goes first ("Z.AI Coding Plan" becomes "Z.AI"), then all but its first word; it is
never cut from the middle. Settings, Providers lets you rename any provider or pick another mark.

The warning and alert colours touch the gauge only, never the text or the mark beside it, and each window's gauge
takes its own. Both levels are set per widget or provider and judged on the share used, whether the gauge shows used
or left.

Rings with the provider's logo beside them.

![Rings](images/bar-rings.png)

Slim bars with the provider's name; the countdown follows the figure.

![Slim bars](images/bar-gauges.png)

Rings holding a small icon, with the name.

![Rings with names](images/bar-ring-names.png)

Rings holding their percentage.

![Ring percentages](images/bar-ring-percent.png)

Detailed presentation: text labels and each window's figure (`5h 64% · wk 87%`).

![Detailed](images/bar-detailed.png)

Padding at 50 % (a shorter bar) and the compact presentation: one gauge per provider, no countdowns. This is what
compact mode became.

![Compact](images/bar-compact.png)

Whatever the settings, the bar measures what fits instead of switching at fixed window widths. When the cells do not
fit it gives way one step at a time, measuring after each: countdowns and tertiary figures first, then every label at
once, then secondary figures and second gauges; then low-priority widgets move into a "…" menu; then provider names
give way to their marks and a percentage to its gauge. A wide window shows everything again. Values are never cut with
an ellipsis, and a figure that ticks keeps the room of its widest likely value, so the widgets beside it do not move.

Click an allowance for its detail: that provider only, each window as a card with its share, its state ("Near limit"),
when it resets, and a graph of its current period: the share as recorded locally (a solid line, filled below by
default), the even pace that would use it all exactly at the reset (dotted), and where the pace so far leads (faint
dashes). Under the graph the pace is put in words and labelled **Projected**: "At this pace, 39 % left at the reset",
or "At this pace, runs out in 17h 28m". The graph rises with the share used or falls with the share left, as the
figure beside it reads. The history is kept by the plugin's server part from the figures it already records; nothing
extra is fetched, and nothing is filled in: a window with no history yet shows its share now, its reset and, under it,
why there is no graph (not recorded yet, no reset time reported, or a server part from before 1.1.0). Where a figure
came from is in the window name's tooltip. The refresh button asks for fresh figures where the provider can be asked
(at most once a minute) and otherwise reads the bar's figures again.

Point at a graph (or focus it and use the arrow keys) to read it at any moment: a crosshair, a point on each line and
a tooltip with the time, the share used and left, and what the reading is. A reading is **recorded** (an observation
was made then), **last recorded** at an earlier time (between observations the last one stands; nothing is
interpolated), **projected** from the pace so far (after now), or there is **no observation yet**. The tooltip sits
above the graph, below it or beside the pointer, wherever the window has room; it never covers the pointer, and
leaving the graph clears it. Pointing reads only what the view already holds.

The view can also show one graph of every window (each across the width from its own start to its own reset, so their
pace compares directly, the even pace one line for all) or the windows' shares compared as bars, with a mark at the
even pace and a fainter extension to where the pace leads. See [Detail View](#detail-view) below.

![An allowance detail: each window's use, reset time and the graph of its period](images/allowance-detail.png)

Every figure says how it was obtained: observed in OpenCode's traffic, reported by the provider or by OpenCode,
calculated from a documented schedule, configured, or estimated (only ever by another plugin, and then marked "≈").
An old figure is marked stale, and a window that has reset since its figure was seen no longer leads its provider's
cell. A provider with nothing reliable to read is unknown, never 0 % or 100 %, and subscription usage is never inferred
from token counts.

## The context window

The context window is the session's own figure, not a provider allowance, so it sits apart: last on the bar, after a
divider. It shows the context used by the latest step against the model's limit, with warning and alert levels you
choose, and shows "—" until the session's first step, because the figure is not known before then. Its options (open
it in Settings, Widgets) control what sits beside the gauge: **Percentage** (on), **Icon** (off; OpenCode's own context
icon), **Tokens Used** and **Context Limit**.

While the context widget is on, OpenCode's own context ring at the top right of a session is hidden, so the figure is
not shown twice. The widget's **Hide OpenCode's Context Ring** option turns this off; the Context tab in the side
panel is never affected.

## Widgets

| Widget | Default | Shows | Detail view (click) |
| --- | --- | --- | --- |
| Server | On, left | Connection state of the routed session's server | Name, address, local or remote, compatibility |
| Git Branch | On, left | The session's branch, with working-tree changes, changed files, lines added and removed, and optionally commits ahead and behind | Default branch, directory, worktree, upstream |
| Model | Off, left after the branch | Active model, its provider and the reasoning variant | Selected versus observed model and variant, context and output limits |
| Allowances | On, right | Five-hour, weekly and other windows per provider, with reset countdowns | Each window: share, state, reset time, and a graph of its period with a projection to the reset; or one graph of every window, or compared bars |
| Tokens | Off, right beside the context window | Tokens and cost across the session and its subagents, or the routed session alone | Input, output, reasoning, cache read and write, cost |
| Context | On, right, last | Context use of the latest step against the model's limit | Token classes of that step, compaction |
| Activity | Off, left | The session's state, its agent, the running turn's time, and running sessions and subagents | Each running session, background tasks |
| Project Folder | Off | The folder of the routed session's project, or its parent too | Full path |
| Session Title | Off | The routed session's title | |
| MCP Servers | Off | Connected of enabled MCP servers, or only when one needs attention | |
| Pending Requests | Off | Permission requests waiting for you and prompts queued; shown only when there are any | |
| Session Time | Off | How long ago the session started, or how long the current turn has run | |
| Cost | Off | The session's cost with its subagents | |
| Clock | Off | Time of day in your locale, 12 or 24 hours, with the date if you like | |

All of them use data the window already holds, with no requests of their own, except the branch's optional commits
ahead and behind, which the server part reads from the local repository with two read-only Git commands (it never
fetches; the figures are against the upstream as last fetched).

Other plugins can read the bar's normalised usage figures, publish figures for a provider it cannot read, or add
widgets; neither plugin depends on the other. See [interop.md](interop.md).

## Settings

![The Status bar settings page](images/settings-bar.png)

**The bar itself is the preview.** Every choice applies to it at once. The settings page has no session of its own,
so while it is open the bar fills the cells it has no live figure for with sample ones (a branch, a model, a context
window, token use, and sample allowances when no provider has reported any) and shows a **Preview** tag at its start.
Live figures always win; detail views stay closed meanwhile; leaving the page returns the bar to your own figures.
When Settings opens in its own window, which has no bottom strip, the page draws the same bar at that window's bottom
edge.

Four tabs (arrow keys move between them; settings search opens the right tab and row): Widgets, Detail View,
Providers and Advanced.

### Widgets: arranging the bar

The layout editor has three containers, **Left**, **Centre** and **Right**, holding the bar's widgets, dividers and
spacers in order. The centre group is centred in the bar whatever the sides hold; each side has half of what is left.

- Drag an item by its grip (the eight dots at its left) within a container or to another, an empty one included; a
  line shows where it will land.
- With the grip focused: Up and Down move it one place (on into the next container at either end), Page Up and Page
  Down to the container before or after, Home and End to the start or end of its own. A screen reader hears where it
  went.
- Each container's **+** adds a widget that is not in the bar, a divider, a fixed spacer (2 to 64 px) or a flexible
  spacer that takes the room to spare. The button at an item's right removes it; a removed widget keeps its options
  for when it is added again.
- A divider shows only between two widgets with something to show. Nothing adds a divider or a spacer for you.

### Widgets: each widget's options

Click a widget to open its options, one per row, in groups: what it shows, its gauge, how it judges its figures, and
its place in a narrow window. A box lists only the options that apply as the others stand: a ring's centre only for a
ring, window names only in the detailed presentation, and so on. Every widget has:

- **Presentation**: Standard (icons and values), Detailed (labels and secondary figures as well) or Compact (an
  allowance's extra gauges and countdowns go too).
- **Label Style**, **Font** and **Size** (80 to 130 %: this widget's type, gauges and height only; the bar is as tall
  as its largest widget, and the others keep their own size within it) and **Padding** (the room inside it, 0 to
  200 %).
- **Details in a Narrow Window** (give way earlier, as usual, later or never) and **Widget in a Narrow Window** (its
  usual priority, one you choose, or last of all).

Allowances have a set of options for every provider and one per provider over it (**Applies To**). Dividers open to
their line (strength, thickness, height, padding) and fixed spacers to their width and whether they give way first
when room runs out.

An option set for this widget is marked with a dot, and its revert button (beside every option, greyed until the option
is changed) returns it to what it would otherwise take; the name's tooltip says where each value comes from (its own,
every allowance's, Overrides, locked, or the default).

A change shows at once, in the bar and in the preview, and is saved once you pause (a slider being dragged is saved
once, when it stops). Anything not yet saved is saved when you leave the settings page or close the window.

### Widgets: Overrides

Under the layout, **Overrides** holds the defaults every widget takes where it has no choice of its own: **Font**,
**Size**, **Padding**, **Gap Between Items**, Presentation, Label Style, the gauge and its shape, colour, animation and
narrow-window behaviour. A row is listed while some widget in the bar uses it.

- **Font** is OpenCode (the app's own type), OpenCode monospace, a common font installed on this computer, or Other…
  for any font by name (several, comma-separated, are tried in order, with OpenCode's type after them). Installed fonts
  are found by measuring text on a canvas; nothing leaves the computer. Names are cleaned to letters, digits, spaces,
  dashes, dots and underscores before they are saved or reach CSS.
- **Size** scales text and gauges; **Padding** is the room inside each widget (below 100 % the bar is also shorter);
  **Gap Between Items** is the room between widgets, dividers and spacers (0 to 12 px). Spacers and dividers add
  their own.
- The **lock** beside a row enforces it: every widget it applies to takes it, and the widget's own choice is shown
  locked (a square, a **Locked** tag and a disabled control) and kept. Unlocking gives each widget its own choice back;
  nothing is overwritten. The gap is the bar's own and has no lock.

### Detail View

How the view a widget opens is laid out and drawn, separately from how the widget looks in the bar: an allowance can be
a segmented bar in the bar and a filled graph in its view. Choose a **View** (each provider's allowance, then the
built-in widgets' and contributed widgets' views). The preview is drawn by the same components as the real view, at
the view's own width, type and size, so it shows what the view will show, and every change applies at once to both.
Point at its graphs as in the real view; its buttons do nothing.

**View** (and, for an allowance, **Applies To**) heads the tab. Below it the options are on the left, in sections
(**Appearance**, **Graph**, **Interaction** and **Layout**), each a title beside its control with a revert button greyed
until the option is changed; **Reset This View's Options** and **Reset Every View's Options** are beneath them. The
preview is on the right in its own frame, kept in view below the settings header while the options scroll; in a window
shorter than the preview it sticks as far up as shows its foot, so every part of it can be scrolled into view. Where the
column is narrow, an option's title wraps beside its control rather than the control being cut short, and the preview is
drawn a little smaller (never below 80 %) rather than squeezed; pointing at its graphs works as in the view. Only in a
window too narrow for both does the preview sit between **View** and the options. The page follows [Wide Mode](https://github.com/PixelQubed/opencode-wide-mode)'s layout contract: with Wide
Mode installed and on for plugin pages, the page takes the width Wide Mode gives it, and the options get the extra room.
Wide Mode is not needed; without it the page is as wide as OpenCode makes it.

The preview draws your own figures and the plugin's local history wherever there are any, tagged **Live figures**.
Where there is nothing live to show (the settings page has no session, and a provider may not have reported yet) it is
drawn from demonstration figures, tagged **Demonstration figures**: two demonstration providers, one with several
windows and one with a single window, with a demonstration history so the graph styles can be seen. That history is
made up in the preview only; it is never stored, sent, or shown in the bar's own views, which only ever draw what was
recorded.

Allowance views have a set of options for every provider and one per provider over it (**Applies To**), as on the
Widgets tab. Each lists only what applies as the others stand: a graph's line only for the styles that draw one, the
pointer's options only for graphs over time, and so on.

| Option | Choices | Applies to |
| --- | --- | --- |
| **Layout** | Card per window, One graph, Compared bars | Allowances |
| **Graph** | Filled graph, Line, Bar graph, Sparkline (over time); Bar, Segmented bar (the share now) | Allowance cards; context (Bar, Segmented bar or None) |
| **Graph Height**, **Line Thickness**, **Time Markers**, **Legend** | 24–120 px, 50–300 %, on or off | Graphs over time |
| **Segments**, **Segment Spacing**, **Corner Rounding** | 3–24, 0–4 px, 0–100 % | Segmented bars; bars and columns |
| **Projection Line**, **Even-Pace Line** | On (default) or off | Graphs over time and compared bars |
| **Crosshair**, **Point Highlights**, **Tooltip**, **Tooltip Values**, **Pointer Tracking** | On or off; usage, remaining and pace, or usage only; continuous or snap to observations | Graphs over time |
| **Synchronised Hover** | Off (default) or on: pointing at one window's graph shows the same moment on the others | Allowance cards |
| **Provider Icon**, **Figures**, **Pace Summary**, **Reset Time** | On or off; as the widget, used or left; on or off; countdown and time, countdown, time or hidden | Allowances |
| **Latest Step Tokens**, **Compactions** | On or off | Context |
| **Share of Total**, **Reasoning Tokens**, **Cache Tokens**, **Cost** | On or off | Tokens |
| **Changed Files**, **Files Listed**, **Line Counts**, **Ahead and Behind** | On or off; 3, 5 or 8 | Git branch |

**Overrides for Every View**, under the preview, holds what every view has: **Font**, **Size** (80–130 %), **Padding**
(the room inside the view), **Card Spacing**, **Width** (fit the content, between 240 and 380 px, or 280 to 480 px;
never wider than the window), **Colour** (the window's state, the text colour or the accent; badges always say the
state) and **Animation**. Each has a lock that applies it to every view, keeping each view's own choice for when it is
unlocked, as Overrides on the Widgets tab does. **Reset This View's Options** and **Reset Every View's Options** clear
the choices; every default draws the views as they were.

Warning levels stay the widget's (Widgets tab), so a window is judged the same in the bar and in its view. In Developer
mode each window's card adds its source and basis, when it was observed, its reset and period start (ISO times), how
many samples its history holds and since when, and its pace per hour; the tab adds a diagnostics section saying whether
the preview is live or demonstration and the view's stored options.

### Providers

- **Providers to Display** (the active provider, or every provider with usage data), **Hide Providers Without Usage
  Data** (on) and **Mark Usage as Outdated After**.
- A box per provider: whether it is reporting, when it last updated, or why it has no usage, and a switch that shows
  or hides it. Opened, it has its **Display Name** and **Icon** (its own logo by default, any of OpenCode's provider
  logos, its initial or a host icon).
- **Usage Sources** includes **Automatically Retrieve Provider Usage**, **Automatically Retrieve CLI Usage** and
  **Refresh Usage Now**, plus any applicable local sources. Both automatic switches are on for new installations.
  Each source shows how its usage is read and what to do if it needs attention.

### Advanced

**Show the Status Bar**, **Git Refresh** (after activity only, or also every minute or 5 minutes), **OpenCode Usage
Refresh** (every 5 minutes, or when its detail opens), **Antigravity Usage Refresh**, and **Developer Mode**.

**Developer Mode** is off by default. On, the settings show technical detail: every telemetry source with its state,
last read, schedule and retries (response headers, model socket frames, Claude agent session events, rate-limit
retries, OpenCode budgets, provider usage addresses), where each provider's figures come from, and the Diagnostics
section (what the plugin holds: timers, listeners, observers, channels, subscriptions). Each allowance window's card
in its detail view adds its source, basis, timing and history (see [Detail View](#detail-view)). It changes nothing
about what is read, requested or shown in the bar, and shows no credentials or response bodies. Off, none of it is
shown.

Preferences live in OpenCode's global store and apply at once. **Restore defaults** resets them. Saved preferences are
kept across updates, and an existing setup keeps its look: the bar-wide size, spacing and type of earlier versions
become Size, Padding and Font in Overrides, unlocked.

## Where the allowance figures come from

Install the plugin and it shows whatever reliable usage information your existing OpenCode setup can provide: no
extra accounts, no extra sign-ins, no extra keys and no model requests. One telemetry service in the plugin's server
part gathers it. It can use the following sources.

- **Passive observation** of what OpenCode already receives:
  - response headers and WebSocket frames of model requests OpenCode makes anyway: Anthropic unified and API rate
    limits, ChatGPT plan windows, OpenAI-style `x-ratelimit-*`, and throttles;
  - Claude subscription windows from completed OpenCode Claude Agent steps, when the event contains figures.
- **Local retrieval** uses the selected server's cache and usage route for signed-in OpenCode Go and Console. The
  cache can preview a workspace while the bar waits for a confirmed reading. Windows and projects share eligible
  refreshes for the same Console connection. Antigravity ACP provides its own cooldown while a model is routed.
- **CLI usage** comes from the Codex and Antigravity CLIs' read-only commands, or the optional Claude Code status
  line bridge. The *Codex CLI* and *Antigravity CLI* entries use the tools' own sign-ins. Codex keeps named pools
  distinct, and Antigravity can show a remaining count even when a percentage is unavailable.
- **Authorised usage requests** (Automatically Retrieve Provider Usage, on by default): for OpenRouter, DeepSeek,
  Moonshot, Vercel AI Gateway and OpenCode Go, when OpenCode holds an API key for them, the provider's own documented
  usage or balance address, asked with that key every 5 to 15 minutes. A provider set to a custom address is skipped,
  so its key never goes elsewhere. Balances are shown as money, never as a percentage.

**Other plugins** can publish figures through the telemetry contract: they are labelled with the plugin's name, never
replace an observed figure, and lapse unless republished.

Status Bar paces active reads with per-source intervals, backoff after
failures, a provider's `retry-after` always honoured, a pause when no window has looked for 15 minutes, and "Refresh"
at most once a minute. A failing source affects only itself.

Figures stay with the account and allowance scope that supplied them. Where several scopes are available, choose one
in the provider's detail view. An unverified reading can show current values. Only readings with a verified identity
and scope enter account graphs. With Developer Mode on, Diagnostics shows counts of earlier records kept for review.
[Telemetry and storage](telemetry.md) · [Provider compatibility](providers.md)

### Claude Agent in OpenCode

Use the Claude Agent in an OpenCode chat to receive usage from its completed steps. A step can report a limit state
and reset even when it omits a percentage. Where OpenCode omits the account, the figure stays unverified. An on-demand
Claude read is unavailable in Status Bar.

### An existing Claude Code status line

For standalone Claude Code, open **Settings → Status bar → Providers → Usage Sources** and use **Show command** on
**Claude Code Status Line**. Add the command to Claude Code's `statusLine`. Add `--then` followed by your existing
command if you want to keep it. The source shows the last confirmed invocation, delivery and figure observation.
It distinguishes an unconfirmed invocation, missing numerical fields, redisplay and failed writes. For a recognised
1.1.1 writer, choose **Upgrade writer**. Keep using the command already configured in Claude Code. On Windows the
writer path must be safe to quote. A path containing `%` or `!` prevents Status Bar from preparing that command.

## Privacy

Status Bar uses OpenCode's authenticated client for native usage and supported provider APIs. It reads model response headers, selected frame fields and session events. For CLI allowances it can start the installed Codex app-server or Antigravity usage command under the server user's existing environment. Git checks use local read-only commands. [Telemetry sources](telemetry.md)

Provider keys stay with their server-side integration. Other plugins can read normalised figures and opaque account keys. Preferences and recent history live in the selected server's OpenCode storage. For a remote server, its CLI installations, authentication and plugin state determine the available figures.

## Compatibility and limits

- OpenCode V2 Desktop 2.4.5 or later. The plugin SDK's GUI parts are experimental, so a later OpenCode can break the
  bar; `bun run check` against the pinned SDK guards this.
- The bar sits at the bottom of the window only. OpenCode gives plugins no slot at the top of the window, and the bar
  does not move itself there by other means; a top bar will follow if OpenCode adds one
  ([decision record](decisions/0002-bar-placement.md)).
- Tested on Windows. On Linux only the unit tests and the package build run. What was verified, and how, is in
  [qualification.md](qualification.md).
- The older Codex sign-in's response fields and the Claude Agent's step metadata may change. The coverage and limits
  for each sign-in are in the [provider matrix](providers.md).
- Not verified on screen: a live session's model, token and context figures (the qualification profile has no model
  credentials).
