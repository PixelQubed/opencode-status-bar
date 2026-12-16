# Changelog

## 1.3.0 — 16 December 2026

**Status Bar now supports Simplified Chinese in OpenCode Desktop.** Choose **简体中文** in OpenCode’s language
settings to translate the bar, widget details, charts and settings. The terminal footer is unchanged.

Thanks to [@TacLoky](https://github.com/TacLoky) for the translation and the test that checks all 882 messages
and their placeholders in [#12](https://github.com/PixelQubed/opencode-status-bar/pull/12).

## 1.2.1 — 13 December 2026

**Native TUI support is now documented alongside Desktop.** The README now shows the live footer preview inside Configurator and explains mouse and keyboard access. The installation guide covers terminal setup and standalone use.

This documentation patch keeps the runtime from 1.2.0 unchanged.

## 1.2.0 — 13 December 2026

### A live, interactive footer for the OpenCode terminal

Status Bar now runs across the bottom of the TUI, below both the prompt and the sidebar. Desktop and the terminal share the same server readings, so opening a second interface adds no extra polling.

- Click a reading or run `/status-details` for provider allowances, reset times, context, tokens, cost, model, activity, Git or connection details. History and projections appear when enough data is available.
- Switch details by clicking another widget. Press Esc to dismiss or S to edit the selected widget.
- Use `/status-bar` to arrange left, centre and right groups and choose which readings stay visible on narrow screens.
- With Configurator installed, click a widget in the live settings preview to jump to its controls. Standalone settings use the same saved layout.

## 1.1.3 — 12 December 2026

- Shared polling releases each completed wait’s abort listener, preventing a build-up during long sessions.
- Reject widget IDs beginning with `divider:` or `spacer:` so the layout cannot mistake them for spacing controls.

## 1.1.2 (2026-12-10)

- Allowance history follows the verified account and scope. Switching accounts discards late readings from the old connection. Opening a view leaves the figure's age and reset time intact. Earlier stores remain available for review outside current graphs.
- OpenCode Go and Console open the selected server's cached workspace preview and share eligible refreshes across windows and project directories using the same Console credential.
- Codex CLI and Antigravity CLI report separate allowances. Named Codex pools stay distinct, and Antigravity can show a remaining count when it supplies neither a percentage nor a reset.
- Claude Code bridge diagnostics distinguish an unconfirmed invocation, missing usage fields, failed writes and redisplay. **Upgrade writer** updates a recognised 1.1.1 bridge at the same command path.
- For session-reported allowances, send the agent a message in an OpenCode chat to establish the usage link. Claude Agent uses completed-step events. An on-demand Claude read remains unavailable.

See the [release notes](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/releases/1.1.2.md).

## 1.1.1 (2026-12-09)

A reliability update, with usage from the coding-agent CLIs installed on the machine.

### Allowance graphs
- The chosen graph style is drawn whatever the figures. A window with no recorded history drew its share as a bar,
  as if Bar were chosen; it now draws its period empty in the chosen style (area, line, columns or sparkline), with
  the even pace and the reason beneath. A stale window with recorded history also fell back to a bar; it now draws
  that history, ending at its last observation, without a projection or a pace summary. The one-graph and compared
  layouts take the same history.

### Expired figures
- A window that has reset since its figure was seen is now **Expired**, kept apart from **Stale** (an old figure of a
  window still running) and **Unknown** (never reported). Its share is unknown until a new figure arrives: the card
  shows "—" instead of the old share, with no bar, gauge, graph line or projection, and says the window has reset. A
  reset is never read as the whole allowance left. Seen in a live store: Claude's five-hour window, reset since it was
  last seen two days earlier, still showed "47% left" beside "Window reset since this was seen".
- A fresh figure moves a window's observation time on even when the share is unchanged (it already did; now covered
  by a test).

### Usage from coding-agent CLIs
- **Automatically Retrieve CLI Usage** (Settings, Providers; on for new installations): plan usage from the CLIs
  installed here, through their own documented, read-only interfaces and their own sign-in. Nothing is installed or
  signed in, no token is read and no model request is made. Each CLI found has its own switch; one that is missing,
  too old or signed out is not listed (Developer mode lists it, with why).
  - **Codex CLI** 0.48.0+: `codex app-server` `account/read` and `account/rateLimits/read`, about 1 s a read. Shown as
    its own provider, *Codex CLI*, with its plan, never as OpenCode's OpenAI connection, whose account and allowance
    cannot be shown to be the same.
  - **Antigravity CLI** 1.5.22+: `agy usage --json`, which starts no conversation; about 3 s a read. Its weekly and
    five-hour shares join the Antigravity provider when the Antigravity ACP plugin is installed (the same executable and
    sign-in), else show as *Antigravity CLI*.
  - **Claude Code** has no command that reports usage without a session, so it is never run. Its status line input
    carries the plan's five-hour and weekly use: Settings, Providers shows a bridge command to add to Claude Code's
    `statusLine` yourself (`--then` keeps your own status line); its figures then show as *Claude Code*.
  - Gemini CLI shows quota only interactively and is not offered.
- Every read goes through the one scheduler (each CLI at most every 5 minutes, one read at a time, paused while no
  window asks), so any number of windows causes one read per CLI; no process is kept between reads. Every operation is
  version-gated, and an answer that is not the read asked for switches that CLI off until the server restarts.
- Saved switches are kept: a 1.0 local-tools switch left off, or a 0.1.x one, keeps CLI usage off.

### ChatGPT plan usage
- With Sign in with ChatGPT, OpenCode's default OpenAI sign-in, OpenAI sends no plan usage to apps and offers no read
  for it ("not supported at the moment", openai/sign-in-with-chatgpt-devkit#3). The provider's detail now says so and
  where to see it, instead of waiting for figures that cannot come. When OpenAI reports the plan's limit reached
  (`subscription_sharing_usage_limit_exceeded`), the provider shows it, without a reset time, as OpenAI gives none.

### OpenCode 2.5.0
- Cause of ChatGPT figures stopping: not a plugin or SDK defect. OpenCode 2.5.0 signs in to OpenAI with Sign in with
  ChatGPT token sharing, whose requests go to `api.openai.com/v1/responses`; only the legacy Codex browser and
  device-code sign-ins still use the route that carried `x-codex-*` plan headers. One request traced in an isolated
  profile reached the plugin's response hook with its headers intact and carried none. The live figures last updated on
  2026-12-07 came from 0.1.0-rc.2's direct read, retired in 1.0.0. Evidence: docs/qualification.md.

## 1.1.0 (2026-12-09)

Accepted by the owner on 2026-12-09. Release notes: docs/releases/1.1.0.md.

### Fitting the window
- The bar measures what fits instead of switching at fixed window widths. When the cells do not fit it gives way one
  step at a time, measuring after each: countdowns and tertiary figures first, then every label at once, then
  secondary figures and second gauges; then low-priority widgets move into the "…" menu; then provider names give way
  to their marks and a percentage to its gauge; then medium and high-priority widgets move. A wide window shows
  everything again. Widgets were previously moved below 900 and 680 px whatever their size, labels and secondary
  figures were hidden below 680 px by a style rule, and the two halves of the bar could clip each other when the
  detailed layout was wider than the window.
- The fit runs in the same task as the change that calls for it, before the browser paints. It ran 30 ms later, so new
  figures that needed more room (a share going from 9 % to 100 % in a narrow window) were painted for a few frames cut
  off at the bar's edge before the bar gave way.
- Values are never cut with an ellipsis any more (long names are still shortened in the middle before they reach the
  bar), and a figure that ticks keeps the room of its widest likely value, so 9 % becoming 10 % or a countdown gaining
  a digit no longer moves the widgets beside it.
- Cells are exactly as tall as their largest mark and the bar leaves a pixel above them; they were 20 px in a 19 px
  space, so their top edge (and the hover surface) was cut by a pixel.
- With every widget on one side of the bar the fit now sees the overflow: the end group was aligned with
  `justify-content: flex-end`, so its overflow ran towards the start, out of sight of the measurement, and the first
  widgets were cut off.
- Gaps between widgets are even: a divider now sits centred between its neighbours (it had the gap on one side and
  twice the gap on the other), and a widget with nothing to show, or moved to the menu, no longer leaves a double gap.
- Small is 24 px tall (was 25 px), large 32 px (was 33 px), and a ring that holds its figure makes the bar 30 px (was
  29 px). Medium stays 28 px.

### Arranging the bar
- The Widgets tab is a layout editor: three containers, Left, Centre and Right, each holding its widgets, dividers and
  spacers in the bar's order. An item moves by dragging its grip (eight dots at its far left) within a container or to
  another, an empty one included; a line shows where it will land, and an empty container is a drop target of its
  own. With the grip focused, Up and Down move it one place (on into the next container at either end), Page Up and
  Page Down to the container before or after, Home and End to the start or end of its own; focus stays on the moved
  item and a screen reader hears where it went. The reorder arrow buttons, Alt+Up and Alt+Down, and the per-widget
  side and "restore place" controls are gone: the container an item is in is its side.
- Each container's + menu adds a widget that is not in the bar, a divider, a fixed spacer or a flexible spacer. A
  widget in the bar is never offered (the menus are rebuilt whenever that changes, so a widget just added leaves
  every menu at once); dividers and spacers always are. The
  remove button sits at the far right of each item, apart from the grip, and a click on it straight after a drag is
  ignored. A removed widget keeps its options and goes back where it is added; a removed divider or spacer is gone.
- Dividers are items of their own instead of being drawn by the bar: one can go between any two items, and it shows
  only when there is a widget with content on both sides of it in its group. A spacer is a fixed gap (2 to 64 px,
  scaled with the bar's size) or flexible, taking the room its group has spare. The Appearance tab's Dividers switch
  is gone.
- Existing setups keep their look: a store from before this release gains a divider where the bar drew one (before
  the context window, or before tokens when they sit next to it), and with the Dividers switch on, one before every
  widget after the first on each side. This happens once; a divider removed after that stays removed. The full layout
  is stored under a new optional `layout` key; `widgets` still holds the widgets alone as earlier versions read them,
  and `separators` is written on when every widget after the first on its side has a divider, so an earlier version
  reading the store keeps the nearest look.
- A widget can be on the left, in the centre or on the right. The centre group is centred in the bar whatever the
  sides hold and takes the room it needs first; each side has half of what is left and gives way within it. A bar
  with nothing in the centre is laid out exactly as before. A centred widget is stored as the right side plus
  `centre: true`, so an earlier version reading the store puts it on the right instead of failing to read it.
- Size and padding are sliders, in percent: size from 80 % to 130 % of the medium size, padding from 0 % to 200 % of
  the normal room inside widgets (together with the gap they replace Spacing; see Settings). The earlier steps sit on the sliders and draw
  exactly what they drew (small, medium and large at 90, 100 and 110 %; loose spacing at 200 %). The ring weight is each widget's gauge thickness now (see Gauges), and
  thin and bold become 65 % and 150 % there.
- Compact mode is gone: its spacing is 50 % padding (below 100 % the bar is also shorter, as compact mode's was), and its single gauge per provider without countdowns is the allowance's compact presentation. A store
  with compact mode on loads as exactly that, with the same 26 px bar.
- The tightest spacing (0 % padding with a 1 px gap, where "Tight" was) keeps a pixel between widgets and 3 px inside each, so every hover
  area reads as its own; Tight had none between them. Below 50 % the bar is the shorter compact height.
- When Settings opens in its own window, which has no bottom strip, the page draws the bar where the main window does:
  below the page, outside it, full width and at the bottom edge. It is the same bar, laid out by the same code, so
  what the preview shows is what the bar looks like in use; the harness checks that its widths, height and cell
  positions match the main window's bar for default, tight, large and centred layouts.

### Each widget's own options
- Everything about what one widget shows, how much it says, how its gauge is drawn and how it judges its figures is
  now that widget's own option, in its box on the Widgets tab; the Appearance tab keeps only what applies to the whole
  bar (visibility, type, size, spacing and label case). The bar-wide presentation (density), gauge style, ring centre
  and ring thickness are gone: each is every widget's own presentation, gauge, ring centre and thickness. The context window's icon, percentage, warning level and OpenCode's own
  context ring, the branch's working-tree changes, and the allowances' provider mark, used-or-left and warning level
  moved there from the global settings. The warning levels are sliders (context 50 to 94 %, allowances 50 to 99 %),
  and an allowance's can differ per provider.
- Options are contextual: a widget's box lists only those that apply as its other options stand. A gauge's shape
  lists only what its style uses; a ring's centre and needle only for a ring (or the needle for a semicircle); where
  an allowance's icon sits only while a ring is not holding it; the details the widget's presentation leaves out
  (window names, file and line counts, the token breakdown beside the total, the context window's token counts, the
  countdown in the compact presentation) only with a presentation that shows them; the percentage only beside a
  gauge, without which it is always shown. Presentation is listed first, as it decides what the rest are.
- Allowances have options for every provider and per provider. Choices are stored sparsely in a
  new optional `widgetOptions` key; unknown or invalid entries are dropped when read.
- Stores from 1.0, and 1.1.0 candidates', are migrated once (marked by a new `revision` key, now 4) to exactly the
  look they had. The density becomes every widget's presentation where it was detailed (a widget that followed it shows
  what it showed); the gauge style becomes the allowances' (and the context window's single counterpart of it); the
  ring centre and weight go to each widget, and each provider with a style of its own, drawn as a ring (the weight
  also to semicircles and concentric rings), only where they differ from its default. Every moved setting
  becomes the widget's own option only where it differs from that option's default, so most installs gain few options
  or none, and a widget's own choice is never replaced. The earlier fields are still written, from the current
  choices (the allowances' for the bar-wide gauge, ring centre and weight), so 1.0 reading the store keeps the nearest
  look.
- Each widget's box in the layout editor shows its name and a one-line description of what it shows; clicking it
  opens the box onto that widget's options, a compact grid of names and controls, with a short animation (none when
  reduced motion is asked for). Closed, its options are out of the tab order too; a box moved to another container
  stays open or closed. The containers sit evenly inside their card: Desktop's settings list pads only its sides,
  which left the editor 28 px in from the sides and 8 px from the top. Every change applies to the bar at once. An option set for this widget has a dot before its name and a
  reset beside it; its name's tooltip says what it does and whether it follows the bar's setting, has its own default,
  or is set for this widget (or, for one provider's allowance, for every provider). The reset in a widget's head
  returns all of its options (for the allowances, every provider's too), and every widget's can be reset together.
  Places and sides are not touched by these resets.
- The Widgets tab ends with "Widget options", which resets every widget's options at once.

### Gauges
- Nine gauge styles: ring, semicircular arc, bar, segmented bar, vertical meter, stacked bars, concentric rings, dot
  matrix, and figures only. Every style is a choice for every allowance, for one provider and for the context window,
  so providers can draw in different styles at once. In a segmented bar or a dot matrix a partly lit segment or dot
  fades in rather than being cut off. Segments, dots and the gaps between them are measured in whole device pixels
  for the display's scale and the app's zoom, so every segment is drawn the same width; a bar's length is the nearest
  to the chosen one that divides evenly. Stores keep their gauge:
  "bar", "ring" and "none" mean what they did; the bar-wide style earlier versions read is written as the nearest of
  bar or ring (the field's earlier schema accepts only those), so they never fail to read the store.
- Stacked bars give each window a row in one gauge and concentric rings a ring each, for any number of windows of any
  kind. A group draws as many as its size and thickness leave room for, in the provider's order, and counts the rest
  ("+1"); in a narrow window it gives way to the headline as the other styles do. The tooltip names every window the
  cell shows with its own share. Shares of different windows are never combined. The context window, one figure,
  offers the styles that draw one share.
- Each style has its own options, and Settings lists only those of the style chosen: length, size, thickness,
  segments, horizontal and vertical spacing, rows of dots, corner rounding, colour (the text colour, the accent or the
  success green below the warning level) and animation. The provider's mark can sit before the gauge or after the
  figures, and window names ("5h", "wk") can be left out of the figures.
- A ring can hold its percentage or the widget's icon (Ring Centre). With the icon, the provider's mark moves from
  before the gauge into the first ring, and the context window's icon into its ring; the Icon centre showed nothing
  before when the mark was shown beside the ring. A ring that holds something is drawn larger, and the bar's cells grow
  with it, as before; now only that widget's rings are larger.
- Rings and semicircles can have a needle pointing at the share (off by default): from the centre of a ring, or part-way
  out when the ring holds something, so it never covers it; from a hub at the base of a semicircle. It turns with the
  share, under the same animation rules as the fill. Sliders read in their own
  units (px, a count or %). Every default draws exactly what the bar drew before; the harness checks the cells of the
  default, tight, large and centred bars are where they were.
- Warning states are each window's own: a window below its warning level keeps the normal colour in a cell another
  window turns to warning (every gauge in the cell took the warning colour). An alert level sets when the alert colour
  starts (allowances: 100 %, only an exhausted window, as before; context window: 95 %, as before), and both levels are
  judged on the share used whether the gauge shows used or left.
- A stale share stays faded; an estimated one (only ever a contributor's) now has a dotted track or a hatched fill as
  well as its "≈", so it reads as an estimate with the percentage switched off too. An unknown share has no gauge.
- Values move with a short transition (240 ms), never when the system asks for reduced motion or the widget's
  animation option is off. Gauges are measured in pixels from the bar's own ring size and line, so each fits the cell
  height at every size and thickness and stays centred on its line.

### Settings
- Three tabs: Widgets (now first), Providers and Advanced. The Appearance tab is gone; the Widgets tab holds the
  layout editor and, under it, **Overrides**. **Show the Status Bar** is the first row of Advanced.
- **Overrides** holds the defaults every widget takes where it has no choice of its own: **Font**, **Size**,
  **Padding**, **Gap Between Items**, presentation, label style, the gauge and its shape, colour, animation and
  narrow-window behaviour, as the host's own settings rows, each listed while some widget in the bar uses it. A lock
  beside each (the gap is the bar's own and has none) enforces it: every widget it applies to then takes it, its own
  choice shown locked and kept, and unlocking gives each widget its own choice back; nothing is overwritten. In a
  widget's box a dot marks its own choice, and a square and a **Locked** tag a locked one, its control disabled; the
  name's tooltip says where each value comes from (its own, every allowance's, Overrides, locked, or the default).
- Spacing has one name per job: **Size** scales text and gauges, **Padding** is the room inside each widget (below
  100 % the bar is also shorter, as compact mode's was), **Gap Between Items** the room between them (0 to 12 px),
  and spacers and dividers add their own. There is no Density setting; nothing adds a divider or a spacer for you.
- Each widget has its own **Font** and **Size** as well as its own **Padding**. A widget's size changes that widget
  only: its type, gauges and height. The bar is as tall as its largest widget, and every other widget keeps its own
  size within it. Font is a list: OpenCode (the app's own type), OpenCode monospace, the common fonts installed on this
  computer (found by measuring text on a canvas; nothing leaves the computer), and Other… for any font by name
  (several, comma-separated, are tried in order, with OpenCode's own type after them). Names are cleaned to letters,
  digits, spaces, dashes, dots and underscores before they are saved or reach CSS.
- A widget's box lists its options one per full-width row, in groups set apart by a hairline, every control in a
  column of the same width so sliders, values and resets line up; a narrow window stacks each control under its
  name. Only the options that apply are listed (no ring options with a bar gauge).
- Dividers and spacers open like widgets. A divider's line has a strength (opacity), thickness, height and padding
  on each side; a fixed spacer its width and what it does when room runs out (keep its width, or give it up before
  any detail or widget gives way). Their defaults draw what they always drew.
- Providers: **Providers to Display**, **Hide Providers Without Usage Data** and **Mark Usage as Outdated After**,
  then a box per provider that shows whether it is reporting and when it last updated (or why it has no usage),
  with its Show switch; opened, it has its **Display Name** and **Icon**. **Usage Sources** has **Automatically
  Retrieve Provider Usage**, **Refresh Usage Now** and the local integrations, and says plainly how usage is read:
  from responses OpenCode already receives, from local state, and, if allowed, from providers' own usage addresses
  with the connection OpenCode already has. Status Bar never makes a model request and needs no extra sign-in.
- Advanced: **Show the Status Bar**, **Git Refresh** (was Read the Working Tree), **OpenCode Usage Refresh** (was
  OpenCode Meters), **Antigravity Usage Refresh** (was Antigravity Cooldown) and **Developer Mode**.
- **Developer Mode** (off by default, kept with the other settings) shows technical detail in these settings: every
  telemetry source with its state, last read, schedule and retries, where each provider's figures come from, and
  the Diagnostics section. It changes nothing about what is read, requested or shown in the bar, and shows no
  credentials or response bodies. Off, none of it is shown and no empty section is left.
- Existing setups keep their look: the bar-wide size, spacing (density) and type become the Size, Padding and Font in
  Overrides, unlocked, and the gap is what the spacing drew (kept to the tenth of a pixel), so the bar measures
  exactly as before at every size and spacing; an upper-case label style becomes the default label style. A setup at
  the defaults gains nothing. The new values are stored under `widgetDefaults`, `widgetEnforced`, `gapPx` and
  `developer`; `sizePct`, `densityPct`, `spacingPct`, `spacing`, `labelCase`, `face`, `typeface` and `font` are still
  written from them for an earlier version.
- Settings titles (tabs, sections, rows, widget names and option names) are in title case ("Type of Tuning"); their
  descriptions and choices stay in sentence case. A test keeps new titles to it.
- An option's description in its tooltip now falls back to the shared one (the gauge's shape options had none shown).

### Placement
- The bar stays at the bottom of the window, the only window-level slot OpenCode 2.4.5 gives plugins; there is no top
  slot, and the timeline's title row (the nearest supported place) is per session and collapses with the title, so it
  cannot hold the bar. No setting for a top bar is shown, and nothing imitates a slot with CSS, moved elements or host
  patches. The bar's code is ready for more than one bar: each placement names the slot it needs, each bar draws with
  the shared preferences and its own layout and look over them, and every bar reads the one status. The build checks
  the supported placements against the SDK's slots and fails once a `window.top` slot appears, so it is wired up then.
  See docs/decisions/0002-bar-placement.md; `window.top` is requested upstream as anomalyco/opencode#69210.

### Git branch
- The branch widget's options: its icon, the branch name, the working-tree mark, the changed-file count, the added and
  removed lines, dividers between them, and commits ahead of and behind the upstream. Working-tree changes and commits
  are told apart: uncommitted changes show as a mark (compact) or a file count with +/− lines in the add and delete
  colours (detailed); commits show as ↑ ahead and ↓ behind in the text colour, and the tooltip and detail name the
  upstream.
- Ahead and behind is off by default. On, this plugin's server part reads it where the repository is, with two local,
  read-only Git commands (no shell, no network, no repository locks), at the moments the working tree is read anyway;
  one answer per folder serves every window for 20 seconds. It is against the upstream as last fetched: the bar never
  fetches. A branch without an upstream says so in the detail.

### Every widget's options
- Server: connection dot, name, local or remote, MCP count.
- Activity: agent, state, elapsed time of the running turn, subagents, other running sessions.
- Model: provider as a name, a logo, both or neither; model name; reasoning variant; which model (the latest step's,
  the one selected for the next prompt, or the first while there is no step yet). The tooltip names the next model
  when it differs from the latest step's.
- Context: icon, gauge (bar, ring or none), percentage, tokens in the window, its size, OpenCode's own context ring,
  and its warning level.
- Tokens: total, input, output, reasoning, cache reads, cache writes and cost, for the session and its subagents or
  the routed session alone (from figures OpenCode already holds).
- Allowances, for every provider and per provider: mark (name, logo or both), which windows (the headline, two, or
  all), gauge (bar, ring or none), percentage, reset countdown, balance, used or left, and the warning level.
- Project folder (the folder or its parent too), session title (length), time (turn, session or either), clock (12 or
  24 hours, date), MCP (only when a server needs attention), cost and requests (icon).
- The project folder is now found with either path separator.

### Each widget in a narrow window
- Presentation: standard (icons and values, the default), detailed (labels and secondary figures as well) or compact
  (an allowance's extra gauges and countdowns go too); each widget's own, or one for every widget in Overrides.
- Details: give way earlier than other widgets, as usual, later, or not at all (they then leave only with the widget).
- Keep: the widget moves to the "…" menu by its usual priority, at a priority you choose, or last of all (pinned).
- These choices are read each time the bar fits itself, so changing one applies at once.

### Usage sources
- The local tools are removed: the Codex CLI's `app-server` and the Antigravity CLI's `agy usage --json` are no longer
  run, with their switch and the Codex CLI location setting. ChatGPT plan windows still come from response headers and
  frames for OpenCode's own account, without a process; Antigravity's per-bucket shares are no longer shown (its
  cooldown still is). Figures the tools stored are dropped when the server part loads, and the stored switch is
  ignored. A 0.1.x window's local-read switch is accepted and changes nothing.
- A window that has reset since its figure was seen no longer leads a provider's cell. Checked against a live store
  (read-only) where every figure was a day old: Claude's five-hour window had reset 28 hours earlier at 53 % and,
  being the most used, led the cell as "53 %" over the weekly window still running at 23 %. It now comes after every
  other window, gets no gauge, and when nothing else is left the cell shows no figure and its tooltip says the window
  has reset. The detail view still lists its last figure, marked "Window reset since this was seen".

### Allowance details
- Each window in a provider's detail now has a graph of its current period, read left to right: the share as recorded
  locally (a solid line, filled below), the even pace that would use it all exactly at the reset (dotted), and a faint
  dashed projection from the pace so far (the share used since the window began, as a straight line). The graph rises
  with the share used or falls with the share left, as the figure beside it reads. The line under it, labelled
  **Projected**, says where that pace leads ("At this pace, 39 % left at the reset", or when it runs out), and the card
  names the window's state ("Near limit"). Graphs take the provider's warning colour. The detail is compact enough that
  three windows fit without scrolling.
- Pointing at a graph (or focusing it and using the arrow keys, Home and End) shows a crosshair, a point on each line
  and a tooltip: the time, the share used and left, what the reading is (recorded, last recorded, projected, or no
  observation yet; nothing is interpolated) and the even pace and projection at that moment. One pointer layer covers
  the whole plotting area and reads the moment from the graph's measured box, so the reading matches the pointer under
  padding, resizing, page zoom and display scaling. The tooltip sits above the graph, below it or beside the pointer,
  wherever the window has room, never covers the pointer and takes no pointer events; leaving clears it. Pointing reads
  only what the view already holds: no request, and the graph's lines are not redrawn.
- Graphs are drawn at the plotting area's measured width, so lines, columns and markers keep their thickness at any
  width instead of being stretched, and columns and segments land on whole device pixels.
- A window without history still shows its share and reset, and says why there is no graph: nothing recorded yet, no
  reset time reported, or a server part from before 1.1.0.
- The history behind them is kept by this plugin's server part from the figures it already records, with no request
  of any kind: up to 240 samples per window (a run of equal values keeps only its ends), the current period only,
  stored with the figures and dropped with them. A server part from before 1.1.0 has none; the detail then shows the
  meter as before. Windows of a minute or less and cooldowns have no graph.
- A provider's detail shows only that provider: the list of other providers is gone. The boxes no longer list the
  header or field names a figure was read from, nor its source line; the source, basis and age are in the window
  name's tooltip.
- "Read again" is a refresh button in the corner of the provider and branch details; its icon turns while the
  reading runs. For a provider it asks only what can be asked for that provider (OpenCode's usage route, or its
  documented endpoint, each at most once a minute) and otherwise reads the server part's figures again;
  its tooltip says which. It previously asked OpenCode's usage route and every source whichever provider was open.
- Window names from a provider's own wording are capitalised: "Weekly · Fable" (was "Weekly · fable").
- The "Status bar settings" button is gone from every detail view.

### Detail View settings
- A **Detail View** tab, between Widgets and Providers, sets how each view a widget opens is laid out and drawn,
  separately from the widget in the bar. Choose a view (each provider's allowance, the built-in views, contributed
  widgets); its options sit beside a preview drawn by the same components as the real view (above the options in a
  narrow page), and every change applies to both at once. The preview's graphs answer the pointer as the real ones do;
  its buttons do nothing.
- The preview draws live figures and local history wherever there are any, tagged **Live figures**. With nothing live
  it draws two demonstration providers (several windows, and one window) with a demonstration history, tagged
  **Demonstration figures** and footed "demonstration history, not your usage". That history exists in the preview
  only: it is never stored, sent or drawn in the bar's own views.
- Allowance views: **Layout** (a card per window, one graph of every window, each across its own period, or the
  shares compared as bars with an even-pace mark and the projection beyond), **Graph** (filled, line, bar graph,
  sparkline, or the share now as a bar or segmented bar), graph height, line thickness, segments and their spacing,
  corner rounding, projection and even-pace lines, time markers, legend, crosshair, points, tooltip and its values,
  continuous or snapped tracking, synchronised hover across cards, provider icon, used or left, the pace summary and
  the reset time. Context: its bar style, latest step tokens and compactions. Tokens: share of total, reasoning, cache
  and cost. Git branch: changed files, how many are listed, line counts and ahead and behind. A box lists only the
  options that apply as the others stand.
- **Overrides for Every View**: font, size, padding, card spacing, width, colour and animation, each with a lock that
  applies it to every view and keeps each view's own choice for when it is unlocked. Allowances have a set for every
  provider and one per provider. **Reset This View's Options** and **Reset Every View's Options**.
- The options are stored under three new optional keys, `detailOptions`, `detailDefaults` and `detailEnforced`, sparse
  like the widget options; every default draws the views as before, so existing stores need no migration.
- **View** (and, for an allowance, **Applies To**: every provider or this one) heads the tab. Below it the options sit
  in OpenCode's own sections, **Appearance**, **Graph**, **Interaction** and **Layout**, in compact rows: a title
  beside its control, sliders and their values aligned, a long value kept on its row (the title wraps beside it). Each
  option has a revert button, greyed until the option is changed. The reset actions are beneath the options.
- The options and the preview are side by side in OpenCode's own settings column: the options on the left, and the
  preview in its own frame on the right, kept in view below the settings header while the options scroll. A preview
  taller than the room below the header sticks as far up as shows its foot, so every part of it can be scrolled into
  view. The preview is at the view's
  own width, or drawn smaller to fit (never below 80 %), with its graphs, crosshair and tooltip as in the view; the
  list keeps less padding beside it than its own. Only a window too narrow for both (in Desktop, about 880 px with the
  settings sidebar shown, 600 px without) stacks View, the preview and the options. Measured from the column and the
  preview, not a fixed breakpoint. The page carries Wide Mode's `data-wide-mode` opt-in, so Wide Mode, when installed
  and on for plugin pages, gives the options more room; nothing depends on it.
- New figures, a changed setting or reset settings no longer show bars in place of the graphs for a moment. The preview
  built its view again on each of them, which read the history afresh and drew each window as a bar until the read
  returned; the cards were also built again whenever new figures arrived. Cards now keep their place by window id and
  update in place (hover and measured width included), the preview builds its view only when another is chosen, and the
  demonstration figures are made once a quarter hour instead of on every read.
- A view opened again starts from the history it last read, and while its first read is on its way a window keeps the
  graph's room, empty, instead of drawing a bar. A read that fails or leaves a window out keeps that window's graph
  while it is still the window's current period.
- One graph of every window and the compared bars also keep their place and update in place, so new figures, the clock
  and settings no longer rebuild them; hover and the graphs' widths are kept.
- A view never draws another account's history or a period that has ended. After a switch of account a window keeps
  its graph's room until that account's history is read, or at once shows what was read of it before; after a reset it
  keeps the room until the new period is read.
- With Developer mode on, each window's card adds its source and basis, when it was observed, its reset and period
  start, its history (samples and since when) and its pace; the tab adds a diagnostics section. Nothing else changes.

- A settings change shows at once, in the preview and in the bar and its views, and is written to OpenCode's store
  once changes pause for 300 ms: a dragged slider writes once, not at every step. A change still waiting is written
  at once when the settings page closes, the window is hidden or the page goes, and the newest change is the one
  written. Changing a setting keeps the tab, scroll position, focus, expanded widgets and the chosen view.
- The settings page keeps drawing when the preview's figures change under it (a provider or window appearing or
  going as live figures replace the demonstration); a stale read could fail the page, which then opened again on the
  Widgets tab.

### Performance
- Settings, option values, the views' look and number and date formats are worked out once per change of settings
  instead of on every figure drawn, and the Detail View preview draws nothing while its tab is hidden (its options stay
  reachable by OpenCode's settings search, links and keyboard). Every recurring update (the clock, new figures,
  resizing, pointing at a graph) takes under half a frame at 60 FPS in the harness; see docs/performance.md.
- An option row is drawn again only when its own value, source or label changes. A settings change in Desktop takes
  2.5 to 3.7 ms (median) and shows by the next frame; every row was re-evaluated on each change before.

### Fixes
- A detail view opened again within a moment of closing no longer closes itself (and leaves nothing behind).

### Development
- Scripted qualification checks (`node test/harness/checks/run.mjs`): hover accuracy, flicker and frame recording,
  the bar's fit, the Detail View layout (with a window shorter than the preview) and Wide Mode opt-in, settings
  responsiveness and writes, each widget's own size, resource cleanup, performance against a baseline commit, and the
  detail views' markup against a baseline for refactoring. The widgets' and the detail views' options share
  one rules module, and the detail views are split into a module per kind of view.
- A layout harness (`bun run harness`, test/harness) mounts the real bar with the installed Desktop's own stylesheet,
  fonts and icons, and measures overflow, overlaps, clipping, gaps and vertical alignment in a headless browser.
  It also mounts the page as Desktop's settings window does, and its sample running sessions have the shape the
  service gives them (the Activity detail lists them).
- `bun.lock` follows the development dependency overrides, as `package-lock.json` does; `bun audit` and `npm audit`
  both find no vulnerabilities.

## 1.0.0 (2026-12-07)

First stable release, accepted by the owner, and the version scheme brought in line with the other OpenCode plugins.
It was developed as 0.2.0: 0.2.0-rc.1 was packed for review and never published, and 0.2.0-rc.2 was published to npm;
1.0.0 is 0.2.0-rc.2's code with only the version changed, and every change of both candidates is listed here. (The
copy of this changelog inside the 1.0.0 package says 0.2.0-rc.2 was never published; that is wrong.) Qualified against OpenCode Desktop 2.4.5 on Windows and on Linux (docs/qualification.md).

### Research
- Provider telemetry compatibility matrix (docs/providers.md): what OpenCode 2.4.5 and each provider expose, how, with
  which authentication, refresh limits and reliability, verified against OpenCode's own code and provider
  documentation. OpenCode has no common telemetry interface; its only usage route covers the Console workspace.
- Decision record docs/decisions/0001-unified-telemetry.md: one telemetry service in the server part with a normalised,
  account-aware model, four source tiers, and a read-only and contribution interface for other plugins.

### One telemetry service
- Every allowance, balance and throttle now comes from one service in the server part, replacing five separate merge
  paths in the window and server. Figures are kept per provider and per account (the OpenCode connection they were
  read with, the Console workspace, or a local tool's own sign-in); only the current account's figures are shown, the
  others are kept and come back when you switch. A credential switch re-reads the sources it affects at once.
- One scheduler paces every source that has to ask: one request at a time, per-source intervals with jitter,
  exponential backoff to one hour, a provider's `retry-after` always honoured, a pause when no window has asked for
  15 minutes, and a manual "Read again" at most once a minute. A failing source affects only itself.
- New by default, with no setting and no extra sign-in: Claude subscription windows from the Claude agent's own
  session events; throttles from OpenCode's rate-limit retries; and, for providers OpenCode holds an API key for, the
  provider's own documented usage or balance address: OpenRouter (key limit, with its documented reset), DeepSeek,
  Moonshot and Vercel AI Gateway (balances) and OpenCode Go. A provider set to another address is skipped, so its key
  never goes elsewhere.
- Balances are shown as money in their own currency, never as a percentage. Every figure carries its basis
  (observed, reported, calculated, configured or estimated); a reset worked out from a documented schedule says so.
- Settings, Usage sources: provider addresses (on) and local tools (off) switches, and every source's state with the
  reason when it does not apply (not signed in, another sign-in method, custom address, refused, waiting for a
  provider's retry time, and so on). OpenCode's own meters are now read automatically every five minutes while
  signed in, one window for all.
- Retired: the private `chatgpt.com/backend-api/wham/usage` read with OpenCode's sign-in, and `claude -p /usage`, which
  could turn into a paid model turn. ChatGPT plan windows still come from response traffic and, with local tools on,
  the Codex CLI's own `app-server`.
- Global usage monitoring is no longer a separate setting: the service always keeps figures across restarts, and a
  saved "on" becomes the "all providers" scope. The window's own figure cache and the 0.1.x server stores are migrated
  once.

### Interoperability
- Telemetry contract 1 on the `status-bar` RPC (docs/interop.md): `telemetry` gives other plugins a read-only,
  normalised snapshot of every provider's figures and every source's state, with no credential, connection id,
  provider free text, error detail or settings in it; `publish` and `withdraw` let a plugin add figures for a provider
  Status Bar cannot read itself. Contributed figures are namespaced so they never replace an observed one, labelled
  with the contributor and its declared basis, held in memory only, lapse without a new publish, and are rate-limited
  and capped. Settings, Usage sources lists each contributor and its last result. Types and the RPC definition are
  exported, optionally, as `@pixelqubed/opencode-status-bar/telemetry`.

### Look
- Polish shared with the Extension Manager: warning and success text are mixed with the body text so they keep AA
  contrast on light and dark themes (gauges and dots keep the pure state colour); state badges and tags are a faint
  wash of their colour; focus rings fall back to the system highlight colour.
- The detail view is calmer: a hairline border in the text colour at low strength instead of the theme's border
  colour, a soft shadow, and a faint focus ring when it opens by keyboard (cells keep the full ring; Windows high
  contrast keeps a solid border and ring). A provider's detail opens with its logo and name; each window or balance is
  a soft card with its figure on the right, a full-width rounded meter, its reset, and where the figure came from in
  quieter text; other providers are listed with their logos; a hairline separates the actions.
- Provider logos: every monochrome mark in OpenCode's own provider sprite (76, up from 22), with regional and plan
  variants pointing at their company's mark (`zai-coding-plan`, `minimax-cn`, `google-vertex` and so on). OpenCode's
  generic placeholder shape is no longer shown as if it were a provider's logo (LM Studio and Synthetic had it): those
  providers show their initial. Marks drawn in fixed colours, and three very large ones, are left out.
- Provider names in the bar are shortened by dropping a plan or gateway suffix, then to the first word, instead of
  being cut from the middle ("Z.AI Coding Plan" was "Z.AI Co…g Plan", now "Z.AI").
- The context window stands apart from the allowances: it is last on the bar, after a divider (tokens, when on, sit
  beside it inside that divider), and before the session's first step it shows "—" instead of disappearing, so the
  bar keeps its shape. Two new switches in Widget options: **Context window percentage** (on) and **Context window
  icon** (off; OpenCode's own context icon). A ring that holds an icon never holds one for the context window.
- The "Last observed" line in a provider's detail has room above and below; a style rule had been removing its
  margin.
- An estimated figure (only ever another plugin's) carries "≈" in the bar and in the detail's list of other providers,
  and the detail tags estimated and calculated figures, so neither reads as a reported one.
- Settings shows each usage source's state as a coloured tag (working, failing, not applicable, off).
- A provider OpenCode has not named (such as one another plugin reports) is shown by a readable name ("Z.AI Coding
  Plan", "DeepSeek") instead of its raw id.

### Defaults
- Rings with the provider's logo, instead of slim bars with its name.
- On by default: server and branch at the start; allowances, then the context window last, at the end. Model, tokens
  and activity are off, in place: switched on, the model follows the branch and tokens sit beside the context window.
- Providers that have not reported a figure are left out until they do.
- Saved preferences are kept. A saved widget layout that is still exactly 0.1.x's default moves to the new one (it was
  never arranged by hand); any other layout is left as it is. The other new defaults apply to a new installation and
  to **Restore defaults**.

### Settings
- The bar itself is the preview: every choice applies to it at once, so the page has no separate sample. The settings
  page has no session, so while it is open the bar fills the cells it has no live figure for with sample ones (branch,
  model, context window, tokens, and sample allowances when no provider has reported any), shows a **Preview** tag,
  and opens no detail view. Live figures always win; leaving the page ends the preview.
- Four tabs: Appearance, Widgets, Providers and Advanced, as segmented buttons with arrow-key, Home and End
  navigation. Settings search still finds every row: inactive tabs stay laid out but clipped and inert, and the page
  opens the tab of the row search marks.
- Widgets can be dragged by a grip, with a line showing where they will land; the arrow buttons and Alt+Up and
  Alt+Down still work.
- Each provider shows its state (reporting, waiting, unavailable, failing or off) and why: how many windows or
  balances it reported, from which source or plugin, and how long ago; or which source covers it and why that source
  has nothing, such as OpenCode not being signed in to it.

### OpenCode's context ring
- While the bar's context widget is on, OpenCode's own context ring at the top right of a session is hidden, so the
  figure is not shown twice. **Settings → Status bar → Hide OpenCode's context ring** (on by default) turns this off;
  the Context tab stays in the side panel. It is one style rule on OpenCode's structural attributes (its labels are
  translated), active only while the bar shows with that widget on, and it goes with the plugin.

### Fixes
- A bar fitted before its styles applied or before a session's cells arrived (such as one switched back on from
  Settings) kept an icon-only fit until the window was resized; the fit now also follows what the cells say.
- The check that a provider uses its own key or address read the wrong field of OpenCode's provider list, so it never
  applied.

## 0.1.0-rc.2

### Release
- First public release candidate. Published to npm under the `next` dist-tag by a GitHub workflow (`publish.yml`) from a
  version tag, after a Linux qualification; CI checks every pull request. See docs/release.md.
- Dependency audit: no vulnerabilities in the shipped package or in the development tree (overrides for the SDK's
  vulnerable transitive tooling). Performance and resource audit in docs/performance.md. Provider-mark notices in
  THIRD_PARTY_NOTICES.md.
- The README is rewritten with screenshots, installation, settings and the data sources.

### Fixes
- A box flashed behind a value each time it changed; the highlight is removed, and the bar refits only when something
  that can change a width has changed, which also lowers work after every refresh.
- A detailed allowance's text is no longer cut with an ellipsis.

Widget and UX refinement on top of the initial candidate.

### Look and extra information
- The bar now matches OpenCode: the host's own sans-serif type and sentence-case labels by default. Settings, Look:
  type (match OpenCode or monospace), size (small, medium, large: text, gauges and bar height together), spacing,
  dividers and label style.
- Ring gauges can hold their percentage or a small icon, and have a thickness setting. A ring that holds something is
  larger and the bar grows with it.
- Seven optional widgets, off by default: project folder, session title, MCP servers, pending requests, session time,
  cost and clock. They use data the window already holds; nothing makes a request.
- Compact mode (Settings, Bar): tighter spacing and a shorter bar, one gauge per provider and no reset countdowns.
  Whatever the setting, the bar also measures itself and thins the allowances step by step (countdowns, then one
  gauge per provider, then an icon or initial in place of the name) before anything is clipped. This fixes the
  OpenAI allowance overlapping its neighbour at moderate window widths.
- Providers: a custom display name per provider, a choice of icon per provider, and a "Provider mark" setting
  (name, icon, or icon and name). The ring centre of an allowance shows the provider's icon (its initial by default)
  instead of a clock.
- Provider marks are the providers' own monochrome logos (the ones OpenCode uses; they follow the text colour and the
  theme), with the initial only as a last resort. Each provider's icon can be set to automatic, any bundled logo, the
  initial or a host icon. When the mark is shown beside the name, the ring centre stays empty instead of repeating it.
- A usage warning colours the gauge only, never the text or the provider mark beside it. Ring thickness is now the same in pixels at every size
  (it grew with the ring before, so large rings looked heavy). Tight, normal and loose spacing now differ clearly.
- Settings, Codex CLI location: type the path of `codex.exe`, the folder it is in, or your npm global folder for the
  ChatGPT plan read through the Codex CLI; the page says whether it was found. Empty keeps the automatic lookup. A
  failed direct ChatGPT read now always lets the CLI fallback run.
- Fixes: the gauge choice (bar or ring) now applies at once instead of after a reload; cells no longer overlap when
  the window is too narrow for every allowance (content is clipped instead).
- Server part: RPC answers are now valid JSON. A snapshot with an absent reset time or throttle made the host reject
  every call (HTTP 500), so the window never received any figure.
- ChatGPT plan usage can also be read through the Codex CLI's own `app-server` (`account/rateLimits/read`) when the
  direct read fails, using the Codex sign-in; nothing is sent to any model.

### Data and telemetry
- Every allowance window states its basis: observed, reported by OpenCode, configured limit, stale or unavailable.
  Nothing is estimated and subscription usage is never inferred from token counts.
- Working-tree status beside the branch (changed files, added and removed lines), read locally through OpenCode and
  refreshed after session activity, on a branch change, on focus and when the detail opens. Ahead/behind is shown as
  not reported, because OpenCode does not provide it.
- Activity widget: the routed session's state (idle, running, waiting for you), its agent and the subagent count.
- Server widget reports MCP server health (connected, failed, needs sign-in) from what OpenCode already knows.
- Context detail shows compaction information (count, last compaction, compacting now).
- Windows of the same app share one fetch of the working tree and of Antigravity's cooldown (Web Locks leader and a
  broadcast channel). The server part announces changes at most once a second, and a returning window reloads at most
  every 30 seconds.

### Active usage reads (opt-in)
- Settings, Refresh, "Read plan usage directly" (off by default): the server part reads OpenCode Go and ChatGPT plan
  usage from the providers' own usage endpoints using the credential OpenCode already holds, every five minutes at
  most, shared by every window. Allowlisted endpoints only, no redirects, the credential never leaves the server part,
  and each source's last result is listed in Settings. See docs/telemetry.md.
- Claude and Antigravity are read through their own local commands (`claude -p /usage`, `agy usage --json`) when
  those providers are in use, with no credential involved; a command whose answer is not provably free of model turns
  is switched off until the server restarts. Claude's per-model weekly windows are included.
### Fixes after first live use
- Every installed provider (a connection on its integration, or enabled by configuration, so custom providers too) is
  listed by default, shown as unknown until it reports; the default scope is now all providers.
- A subagent on another provider now shows that provider's allowance: providers in play include those of the routed
  session's subagents.
- The popover says why a provider has no figure: the server part is not the current one, no response seen yet, or
  responses seen with none carrying a figure (with the names of rate-limit-like headers, never values). When the
  server part is old it offers "Restart OpenCode when idle" through the Extension Manager's idle-guarded restart
  (optional; otherwise it shows the command). A second click confirms.
- The bar no longer overlaps the content above it by 4 px, which could trim the top of the hover highlight; value text
  has a pixel of vertical room so clipping cannot touch glyph tops. The hover highlight is 18 px tall with even gaps above and below, so it no longer touches the window's bottom edge. The bar is 2 px taller, which lifts the content above it, and its cells sit 1 px higher, so the top of the highlight is no longer trimmed.
### Gauges and global monitoring
- Usage gauges can be drawn as a small ring instead of the slim bar (Settings, Usage gauges). Rings follow the same
  tones, hide on very narrow windows and animate only when motion is allowed.
- Global usage monitoring (Settings, Providers and allowances): lists every provider with telemetry whatever session is
  routed, or none. Allowances captured from responses already persist across restarts in the server part; OpenCode's
  meters and Antigravity's cooldown exist only while a session is routed, so with this option on their last reading is
  kept between sessions and restarts, shown with its own age and as stale once old.
- Custom and built-in providers are handled alike: the capture is keyed by whatever provider id OpenCode reports and
  reads standard rate-limit headers, so a custom provider appears once it sends them. Tests cover this.
### Interoperability
- Other plugins can contribute widgets through a small window-event protocol (contract 1), with no dependency in either
  direction. Contributions are validated, clamped, limited to 16, guarded on every call and switched off after three
  consecutive errors (Settings offers a retry, or forgetting a widget whose plugin is not loaded). Each is removable by
  event or abort signal, and everything is released when the bar is disposed. The contract types are exported as
  `@pixelqubed/opencode-status-bar/contract`

### Interface
- Compact or detailed presentation; low-priority widgets move into a "…" menu on narrow windows instead of vanishing.
- Detail views state their basis, last observation and other providers' headline figures.
- Subtle motion: widgets fade in and out, values highlight when they change, activity pulses while running, popovers
  fade; all off under reduced motion. Nothing delays information and the bar's height never changes.

### Settings
- Presentation, hide unavailable allowances, per-widget on/off, side and reset, ordering by buttons and Alt+Arrow.
- Provider switches, separate warning thresholds for allowances and context, stale limit.
- Refresh choices for the working tree, Antigravity cooldown and OpenCode meters, each bounded.
- Diagnostics: what the plugin holds (timers, listeners, observers, channels, subscriptions); hiding the bar or
  disabling the plugin releases all of it.

### Internal
- Resources are acquired through a ledger and released on dispose; the message-key test fails on any missing string.
- The saved preference format gained optional fields; the first candidate's `labels` setting migrates to the
  detailed presentation.

## 0.1.0-rc.1

Initial candidate for review.

- Status bar in the Desktop's `window.bottom` slot with server, branch, sessions, model, context, tokens and
  allowance widgets, each with a detail view.
- Passive allowance capture from response headers and WebSocket frames, OpenCode Go meters and budgets, and
  Antigravity cooldowns; persisted across server restarts for 14 days.
- Settings page: visibility, labels, per-widget on/off, side and order, allowance scope, display, warning threshold
  and stale limit.
- Commands to toggle the bar and open its settings.
- Isolated Desktop profile script for manual qualification.
