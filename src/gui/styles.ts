/**
 * The bar follows the host's own inline debug bar (the only built-in `window.bottom` content in 2.4.5): 20 px cells,
 * monospaced tabular values, 10 px uppercase labels at reduced opacity, a raised-surface hover and the focus border
 * token for keyboard focus. Colours come from the host's `--v2-*` theme tokens only, so light, dark and custom
 * themes apply. What fits is measured by the bar (see bar.tsx and core/layout.ts), not decided here: CSS never hides a
 * part or clips a value, so what the bar shows is always whole.
 *
 * Motion: opacity, colour and transform only, 120–200 ms, on state changes. Nothing waits for it, and the bar's height
 * never changes. All of it is off under `prefers-reduced-motion` and the host's `data-motion="reduce"`.
 *
 * Shared with the Extension Manager's page: warning and success text are mixed with the body text so they keep AA
 * contrast on light and dark themes (marks such as gauges and dots keep the pure state colour), a tone is a faint wash
 * of its colour behind text, and dividers inside the detail view are soft at both ends.
 */
const warnText = "color-mix(in srgb, var(--v2-state-fg-warning) 55%, var(--v2-text-text-base))"
const successText = "color-mix(in srgb, var(--v2-state-fg-success) 80%, var(--v2-text-text-base))"
const dangerText = "var(--v2-state-fg-danger)"
const focus = "2px solid var(--v2-border-border-focus, Highlight)"
/** A small tag: the tone's text colour on a faint wash of the same colour. */
/** A hairline in the text colour at low strength: it separates without drawing the eye, on light and dark themes. */
const hairline = (strength: number) => `color-mix(in srgb, var(--v2-text-text-base, #8a8a8a) ${strength}%, transparent)`
const popShadow = "0 2px 6px rgb(0 0 0 / 0.07), 0 12px 32px rgb(0 0 0 / 0.14)"
const wash = (selector: string, colour: string) => `${selector} { color: ${colour}; background: color-mix(in srgb, ${colour} 13%, transparent); }`

export const styles = `
/* The bar in a settings window, where the main window has its bottom strip: a last child of the window's column, full
   width, so the bar inside it lays out exactly as it does in the strip. */
.osb-preview-strip { flex-shrink: 0; display: flex; flex-direction: column; min-width: 0; }
.osb-bar {
  /* The look is a handful of variables, set by the user's choices below. Defaults: the host's own type, medium size. */
  --osb-font: var(--v2-font-family-sans, system-ui, sans-serif);
  --osb-fs: 11px;
  --osb-size-cell: 18px;
  --osb-trim: 0px;
  --osb-ring-n: 14;
  --osb-ring: calc(var(--osb-ring-n) * 1px);
  /* A cell is exactly this tall, enough for its largest mark; the bar is the cell plus 1 px above and 9 px below, so a
     cell (and its hover and focus surface) is never clipped by the bar. */
  --osb-cell-h: max(calc(var(--osb-size-cell) - var(--osb-trim) / 2), calc(var(--osb-ring) + 2px));
  --osb-gap: 4px;
  --osb-padx: 8px;
  --osb-inner: 5px;
  --osb-ring-px: 1.5;
  --osb-ring-font: 6.5px;
  --osb-ring-glyph: 8px;
  --osb-h: calc(var(--osb-cell-h) + 10px);
  container-type: inline-size;
  display: flex;
  align-items: center;
  gap: var(--osb-gap);
  width: 100%;
  box-sizing: border-box;
  height: var(--osb-h);
  min-height: var(--osb-h);
  padding: 1px 10px 9px;
  color: var(--v2-text-text-muted);
  font-family: var(--osb-font);
  font-size: var(--osb-fs);
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  pointer-events: auto;
  user-select: none;
  overflow: hidden;
}
/* Size, spacing and ring weight are set on the bar itself from their percentages (core/prefs.ts barMetrics), a ring
   that holds something larger. */
/* With a centre group the bar is three columns: the centre group is centred in the bar whatever the sides hold, and
   takes the room it needs first; each side has half of what is left, and the fit gives way within it. */
.osb-bar[data-centred] { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, max-content) minmax(0, 1fr); }
.osb-group[data-side="centre"] { justify-self: center; max-width: 100%; }
/* The groups clip only as a last resort (a single cell wider than the window); the bar's fit keeps them whole. */
.osb-group { display: flex; align-items: center; min-width: 0; overflow: hidden; }
/* The gap between widgets is a leading margin on every non-empty item after another, not a flex gap: a widget with
   nothing to show, or moved to the overflow menu, leaves an empty slot that then takes no room at all. */
.osb-group > :not(:empty) ~ :not(:empty) { margin-inline-start: var(--osb-gap); }
/* A placed divider: the gap on each side of a 1 px line, so it is centred between its widgets. It is empty, so the
   gap rule above passes over it; the bar hides it (data-off) without a shown widget on one of its sides. */
.osb-divider {
  width: var(--osb-line-w, 1px);
  height: var(--osb-line-h, 12px);
  max-height: var(--osb-cell-h);
  opacity: var(--osb-line-o, 1);
  margin-inline: calc(var(--osb-gap) + var(--osb-line-m, 0px)) var(--osb-line-m, 0px);
  border-radius: calc(var(--osb-line-w, 1px) / 2);
  background: var(--v2-border-border-muted);
  flex-shrink: 0;
}
.osb-divider[data-off] { display: none; }
/* A spacer: room the user placed, added to the gap. A fixed one keeps its width; a flexible one takes what its side
   has left over, and gives it back first when the window narrows. */
.osb-spacer { flex: 0 0 var(--osb-spacer, 12px); align-self: stretch; }
.osb-spacer[data-flex] { flex: 1 1 0; min-width: 0; }
/* A fixed spacer set to give way when room runs out: the bar's fit takes its width first, before any widget gives way. */
.osb-spacer[data-shed] { flex-basis: 0; }
/* A side with a flexible spacer reaches to the other side (or to the centre group), so the spacer has room to take. */
.osb-group:has(> .osb-spacer[data-flex]) { flex: 1 1 auto; }
.osb-group[data-side="end"]:has(> .osb-spacer[data-flex]) { margin-inline-start: 0; }
/* The end group is pushed to the end by its margin, not by justify-content: overflow then runs to the inline end, where
   the bar's measurement (scrollWidth) sees it; with flex-end it ran to the start and went unseen. */
.osb-group[data-side="end"] { margin-inline-start: auto; }
/* While Status bar settings is open the bar previews itself with sample figures; the tag says so. */

.osb-preview-tag {
  flex-shrink: 0;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 16px;
  font-weight: 600;
  color: var(--v2-text-text-muted);
  background: color-mix(in srgb, var(--v2-text-text-base, #8a8a8a) 8%, transparent);
  outline-offset: 1px;
}
.osb-preview-tag:focus-visible { outline: ${focus}; }
.osb-bar[data-preview] .osb-cell { cursor: default; }
.osb-slot { display: inline-flex; align-items: center; gap: var(--osb-gap); flex-shrink: 0; }


.osb-cell {
  all: unset;
  /* The bar's font, or the widget's own: a widget with a font of its own sets the variable on its cell. */
  font-family: var(--osb-font);
  /* Its type and height from its own size (a widget sized apart from the bar sets the variables on its cell), not the
     bar's, which is its largest widget's. */
  font-size: var(--osb-fs);
  --osb-cell-h: max(calc(var(--osb-size-cell) - var(--osb-trim) / 2), calc(var(--osb-ring) + 2px));
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: var(--osb-inner);
  height: var(--osb-cell-h);
  flex-shrink: 0;
  padding: 0 var(--osb-padx);
  border-radius: 4px;
  color: var(--v2-text-text-muted);
  white-space: nowrap;
  cursor: pointer;
  min-width: 0;
}
.osb-cell:hover, .osb-cell[aria-expanded="true"] {
  background: var(--v2-background-bg-layer-02);
  color: var(--v2-text-text-base);
}
.osb-cell:focus-visible { outline: ${focus}; outline-offset: -2px; }
.osb-cell [data-slot="icon-svg"], .osb-cell svg { flex-shrink: 0; opacity: 0.85; }
.osb-cell[data-tone="success"] .osb-icon { color: var(--v2-state-fg-success); }
/* A warning or danger state colours the marks (icon, gauge, dot), never the text beside them. */
.osb-cell[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-cell[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-cell .osb-meter { color: var(--osb-tone, currentColor); }
.osb-cell[data-tone="muted"] { color: var(--v2-text-text-faint); }
.osb-icon { display: inline-flex; align-items: center; }
.osb-overflow { padding-inline: 4px; }

.osb-label {
  font-size: 1em;
  line-height: 1;
  font-weight: 500;
  opacity: 0.7;
}
.osb-cell[data-case="upper"] .osb-label {
  font-size: 0.91em;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}
.osb-provider { opacity: 0.85; }
/* A provider's mark: its monochrome logo (painted in the text colour); a provider with no logo shows its initial. */
.osb-logo { width: 1.25em; height: 1.25em; flex-shrink: 0; color: var(--v2-text-text-base); fill: currentColor; opacity: 0.9; }
/* A provider mark never takes a usage colour, whatever the cell reports. */
.osb-cell .osb-mark, .osb-cell .osb-mark * { color: var(--v2-text-text-base); }
.osb-ring-glyph .osb-logo { width: var(--osb-ring-glyph); height: var(--osb-ring-glyph); }
.osb-initial {
  display: inline-grid;
  place-items: center;
  width: 1.45em;
  height: 1.45em;
  border-radius: 4px;
  background: var(--v2-background-bg-layer-03, var(--v2-border-border-muted));
  color: var(--v2-text-text-base);
  font-size: 0.82em;
  font-weight: 700;
  line-height: 1;
  flex-shrink: 0;
}
.osb-ring-glyph .osb-initial { width: auto; height: auto; background: none; font-size: calc(var(--osb-ring-font) * 1.5); font-weight: 700; }
/* Values are shortened in words (middle ellipsis) before they reach the cell, never cut here. */
.osb-value { border-radius: 3px; }
/* A ticking figure keeps the room of its widest likely value (an invisible copy beneath it), aligned to its end. */
[data-reserve] { display: inline-grid; justify-items: end; }
[data-reserve] > * { grid-area: 1 / 1; }
.osb-ghost { visibility: hidden; }
.osb-sub { opacity: 0.7; }
.osb-dirty { color: ${warnText}; }
/* The branch's figures: working-tree lines in the add and delete colours, upstream commits in the text colour. */
.osb-git { display: inline-flex; align-items: center; gap: 0.35em; }
.osb-cell .osb-add { color: ${successText}; }
.osb-cell .osb-del { color: ${dangerText}; }
.osb-sync { opacity: 0.85; }
.osb-cell .osb-sep { height: 10px; margin: 0; }
/* A figure the bar did not observe or read itself (estimated by a contributor) carries a mark; calculated resets say so in the detail. */
.osb-approx { opacity: 0.75; margin-inline-end: 0.08em; }
.osb-sep { width: 1px; height: 12px; background: var(--v2-border-border-muted); margin: 0 3px; flex-shrink: 0; }

.osb-dot { width: 6px; height: 6px; border-radius: 999px; flex-shrink: 0; background: var(--v2-text-text-faint); }
.osb-dot[data-tone="success"] { background: var(--v2-state-fg-success); }
.osb-dot[data-tone="warning"] { background: var(--v2-state-fg-warning); }
.osb-dot[data-tone="danger"] { background: var(--v2-state-fg-danger); }

/* A slim meter: the bar shows proportion at a glance; the number beside it is the exact figure. */
.osb-meter {
  position: relative;
  width: 22px;
  height: 4px;
  border-radius: 2px;
  background: var(--v2-background-bg-layer-03, var(--v2-border-border-muted));
  overflow: hidden;
  flex-shrink: 0;
}
.osb-meter > span { position: absolute; inset: 0 auto 0 0; border-radius: 2px; background: currentColor; opacity: 0.9; }
.osb-meter[data-tone="muted"] > span { opacity: 0.35; }
.osb-meter[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-meter[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-ring-centre { position: relative; color: var(--v2-text-text-muted); font-size: var(--osb-ring-font); line-height: 1; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.osb-ring-glyph { display: inline-flex; font-size: 0; }
.osb-ring-glyph [data-slot="icon-svg"], .osb-ring-glyph svg { width: var(--osb-ring-glyph); height: var(--osb-ring-glyph); opacity: 0.9; }
/* Gauges (gui/gauges.tsx): measured in pixels by core/gauge.ts, drawn here with one track, fill and tone each. */
.osb-g { position: relative; display: inline-grid; place-items: center; flex-shrink: 0; --osb-g-fill: currentColor; --osb-g-track: var(--v2-background-bg-layer-03, var(--v2-border-border-muted)); }
.osb-g[data-colour="accent"] { --osb-g-fill: var(--v2-text-text-accent, var(--v2-border-border-focus, Highlight)); }
.osb-g[data-colour="success"] { --osb-g-fill: var(--v2-state-fg-success); }
.osb-g[data-tone="warning"], .osb-g [data-tone="warning"] { --osb-g-fill: var(--v2-state-fg-warning); }
.osb-g[data-tone="danger"], .osb-g [data-tone="danger"] { --osb-g-fill: var(--v2-state-fg-danger); }
.osb-g > svg { position: absolute; inset: 0; overflow: visible; }
.osb-g-track { fill: none; stroke: var(--osb-g-track); }
.osb-g-arc { fill: none; stroke: var(--osb-g-fill); opacity: 0.9; }
.osb-g-needle { stroke: var(--osb-g-fill); fill: var(--osb-g-fill); }
.osb-g[data-tone="muted"] .osb-g-needle { opacity: 0.35; }
.osb-g-row { display: flex; align-items: center; }
.osb-g-grid { display: grid; }
.osb-g-box { position: relative; display: block; overflow: hidden; flex: none; background: var(--osb-g-track); }
.osb-g-stacked { position: absolute; left: 0; }
/* Segments and dots (one SVG each, gui/gauges.tsx Cells): the track, and over it the fill at the strength of how much
   of the cell is lit. */
.osb-g-seg { fill: var(--osb-g-track); }
.osb-g-lit { fill: var(--osb-g-fill); opacity: 0.9; }
.osb-g-hatch { fill: var(--osb-g-fill); }
.osb-g[data-tone="muted"] .osb-g-lit { opacity: 0.35; }
.osb-g[data-estimated] .osb-g-lit { opacity: 1; }
.osb-g-level { position: absolute; left: 0; bottom: 0; display: block; background: var(--osb-g-fill); opacity: 0.9; border-radius: inherit; }
/* A stale share is faded; an estimated one has a dotted track (round styles) or a hatched fill (straight ones). */
.osb-g[data-tone="muted"] .osb-g-arc, .osb-g [data-tone="muted"] .osb-g-arc, .osb-g[data-tone="muted"] .osb-g-level, .osb-g-level[data-tone="muted"] { opacity: 0.35; }
.osb-g[data-estimated] .osb-g-track, .osb-g [data-estimated] .osb-g-track { stroke-dasharray: 3 3; }
.osb-g[data-estimated] .osb-g-arc, .osb-g [data-estimated] .osb-g-arc { opacity: 0.6; }
.osb-g[data-estimated] .osb-g-level, .osb-g-level[data-estimated] { background: repeating-linear-gradient(135deg, var(--osb-g-fill) 0 1.5px, transparent 1.5px 3px); opacity: 1; }
/* More windows than a group has room for: counted, and named in the tooltip. */
.osb-more { font-size: 0.82em; line-height: 1; opacity: 0.7; font-variant-numeric: tabular-nums; }
.osb-stale { font-style: italic; }

/* Detail view */
.osb-pop {
  position: fixed;
  z-index: 60;
  box-sizing: border-box;
  width: max-content;
  min-width: 240px;
  max-width: min(380px, calc(100vw - 16px));
  max-height: min(70vh, 520px);
  overflow: auto;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid ${hairline(9)};
  background: var(--v2-background-bg-layer-01);
  box-shadow: ${popShadow};
  color: var(--v2-text-text-base);
  font-family: var(--v2-font-family-sans, system-ui, sans-serif);
  font-size: 12px;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
  user-select: text;
}
/* The view takes focus when it opens; a soft ring says so without outshining its content (cells keep the full ring). */
.osb-pop:focus { outline: none; }
.osb-pop:focus-visible { box-shadow: 0 0 0 1px color-mix(in srgb, var(--v2-border-border-focus, Highlight) 45%, transparent), ${popShadow}; }
@media (forced-colors: active) { .osb-pop { border-color: CanvasText; } .osb-pop:focus-visible { outline: 2px solid Highlight; } }
.osb-pop h2 { margin: 0 0 6px; font-size: 13px; line-height: 18px; font-weight: 600; }
.osb-pop p.osb-meta { margin: 0; }
.osb-head { display: flex; align-items: center; gap: 9px; margin-bottom: 10px; min-width: 0; }
.osb-head-text { display: grid; min-width: 0; }
.osb-head h2 { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.osb-head .osb-logo { width: 20px; height: 20px; }
.osb-head .osb-initial { width: 22px; height: 22px; border-radius: 6px; font-size: 11px; }
.osb-head .osb-icon { display: inline-grid; place-items: center; width: 22px; height: 22px; }
/* Under the cards, with room above and below so it reads as a footnote to them, not as part of the list after it. */
.osb-pop .osb-refreshed { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 2px 12px; margin: 10px 0 12px; padding-inline: 2px; }
.osb-pop .osb-refreshed ~ h3:first-of-type { margin-top: 0; }
.osb-pop h3 {
  margin: 10px 0 4px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--v2-text-text-muted);
}
.osb-pop h3:first-of-type { margin-top: 2px; }
.osb-dl { display: grid; grid-template-columns: auto 1fr; gap: 2px 14px; margin: 0; }
.osb-dl dt { color: var(--v2-text-text-muted); }
.osb-dl dd { margin: 0; text-align: end; overflow-wrap: anywhere; }
.osb-note { margin: 6px 0 0; color: var(--v2-text-text-muted); font-size: 11px; line-height: 15px; }
.osb-ok { margin: 2px 0 0; color: ${successText}; }
.osb-faint { color: var(--v2-text-text-faint); }
.osb-add { color: ${successText}; }
.osb-del { color: ${dangerText}; }
.osb-mono { font-family: var(--v2-font-family-code, ui-monospace, monospace); font-size: 11px; }
.osb-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.osb-list li { display: flex; gap: 6px; align-items: center; min-width: 0; }
.osb-list li > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.osb-list li[data-child] { padding-inline-start: 14px; color: var(--v2-text-text-muted); }
.osb-list li[data-tone="danger"] { color: ${dangerText}; }
.osb-list li[data-tone="warning"] { color: ${warnText}; }
.osb-list li[data-tone="muted"] { color: var(--v2-text-text-faint); }
.osb-files li { justify-content: space-between; }
.osb-files li > span:last-child { flex-shrink: 0; }
.osb-files [data-kind="added"] { color: ${successText}; }
.osb-files [data-kind="deleted"] { color: ${dangerText}; }

/* Each window or balance is a soft card: name and figure on top, a full-width meter, then when it resets and where the
   figure comes from, quieter. */
.osb-win { display: grid; gap: 3px; padding: 7px 10px 8px; border-radius: 8px; background: ${hairline(4)}; }
.osb-win + .osb-win { margin-top: 5px; }
.osb-win-head { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.osb-win-head > b { font-weight: 600; }
.osb-win-head > span:last-child { margin-inline-start: auto; font-size: 13px; font-weight: 600; }
.osb-win .osb-meter { width: 100%; height: 6px; border-radius: 3px; margin: 2px 0 1px; background: ${hairline(10)}; }
.osb-win .osb-meter > span { border-radius: 3px; }
/* Read again, in a view's top corner: the icon turns while the reading runs. */
.osb-head > .osb-refresh { margin-inline-start: auto; flex: none; align-self: flex-start; margin-top: -3px; margin-inline-end: -6px; }
@media (prefers-reduced-motion: no-preference) { .osb-refresh[data-busy] [data-slot="icon-svg"] { animation: osb-turn 700ms linear infinite; } }
@keyframes osb-turn { to { transform: rotate(360deg); } }
/* Windows over their period (usage-chart.tsx), drawn at the plotting area's measured size: no stretching, so lines keep
   their width and the pointer reads the same coordinates the shapes use. */
.osb-graph { margin: 3px 0 0; display: grid; gap: 2px; color: var(--osb-tone, var(--v2-text-text-base)); --osb-s1: currentColor; --osb-s2: var(--v2-text-text-accent, var(--v2-border-border-focus, Highlight)); --osb-s3: var(--v2-state-fg-success); --osb-s4: var(--v2-text-text-muted); }
.osb-graph-area { position: relative; min-width: 0; }
.osb-graph svg { position: absolute; inset: 0; display: block; overflow: visible; cursor: crosshair; touch-action: none; }
.osb-graph svg:focus { outline: none; }
.osb-graph svg:focus-visible { outline: 1px solid var(--v2-border-border-focus, Highlight); outline-offset: 2px; border-radius: 2px; }
.osb-graph path, .osb-graph line { fill: none; }
.osb-graph-base { stroke: ${hairline(14)}; stroke-width: 1; }
.osb-graph-marker { stroke: ${hairline(9)}; stroke-width: 1; }
.osb-graph-series { color: var(--osb-s1); }
.osb-graph-series[data-series="2"], .osb-graph-pt[data-series="2"] { color: var(--osb-s2); }
.osb-graph-series[data-series="3"], .osb-graph-pt[data-series="3"] { color: var(--osb-s3); }
.osb-graph-series[data-series="4"], .osb-graph-pt[data-series="4"] { color: var(--osb-s4); }
.osb-graph-fill { fill: currentColor !important; opacity: 0.12; stroke: none; }
.osb-graph-line { stroke: currentColor; stroke-linejoin: round; }
.osb-graph-col { fill: currentColor; opacity: 0.55; }
.osb-graph-col[data-projected] { opacity: 0.18; }
.osb-graph-even { stroke: var(--v2-text-text-muted); stroke-width: 1; stroke-dasharray: 2 3; opacity: 0.8; }
.osb-graph-projection { stroke: currentColor; stroke-width: 1; stroke-dasharray: 3 4; opacity: 0.45; }
.osb-graph-now { stroke: var(--v2-text-text-muted); stroke-width: 1; opacity: 0.45; }
.osb-graph-cross { stroke: currentColor; stroke-width: 1; opacity: 0.6; pointer-events: none; }
.osb-graph-pt { fill: currentColor; stroke: var(--v2-background-bg-layer-01); stroke-width: 1.5; pointer-events: none; }
.osb-graph-pt[data-kind="projected"] { fill: var(--v2-background-bg-layer-01); stroke: currentColor; stroke-width: 1; }
.osb-graph-pt[data-kind="even"] { fill: var(--v2-background-bg-layer-01); stroke: var(--v2-text-text-muted); stroke-width: 1; }
.osb-graph-ends { display: flex; justify-content: space-between; font-size: 10px; line-height: 13px; color: var(--v2-text-text-faint); }
.osb-spark { flex: none; align-self: center; margin-inline-start: auto; color: var(--osb-tone, var(--v2-text-text-base)); overflow: visible; }
.osb-spark path { fill: none; }
.osb-spark + span { margin-inline-start: 6px !important; }
.osb-win-head > span[data-point="projected"] { opacity: 0.7; }
.osb-win-head > span[data-point="none"] { opacity: 0.5; }
.osb-win-gauge { display: block; width: 100%; height: 6px; margin: 2px 0 1px; color: var(--osb-tone, var(--v2-text-text-muted)); }
.osb-win-gauge > .osb-g { display: flex; }
.osb-summary .osb-tag { font-size: 9px; line-height: 13px; padding: 0 4px; vertical-align: 1px; }
.osb-why { font-style: italic; }
.osb-win .osb-diag { margin-top: 4px; padding-top: 4px; border-top: 1px solid ${hairline(8)}; font-size: 10px; }
/* The tooltip: outside the view, so nothing clips it; it never takes the pointer. */
.osb-tip {
  position: fixed;
  z-index: 70;
  pointer-events: none;
  display: grid;
  gap: 2px;
  max-width: 260px;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid ${hairline(9)};
  background: var(--v2-background-bg-layer-01);
  box-shadow: ${popShadow};
  color: var(--v2-text-text-base);
  font-family: var(--v2-font-family-sans, system-ui, sans-serif);
  font-size: 11px;
  line-height: 15px;
  font-variant-numeric: tabular-nums;
}
.osb-tip-row { display: grid; }
.osb-tip-row + .osb-tip-row { margin-top: 3px; }
.osb-tip-kind { color: var(--v2-text-text-muted); }
.osb-tip-row[data-kind="projected"] b { font-style: italic; font-weight: 600; }
.osb-tip-name::before, .osb-key-series::before { content: ""; display: inline-block; width: 8px; height: 2px; margin-inline-end: 4px; vertical-align: middle; background: var(--osb-s1, currentColor); }
.osb-tip-name, .osb-tip { --osb-s1: var(--v2-text-text-base); --osb-s2: var(--v2-text-text-accent, var(--v2-border-border-focus, Highlight)); --osb-s3: var(--v2-state-fg-success); --osb-s4: var(--v2-text-text-muted); }
.osb-pop { --osb-s1: var(--v2-text-text-base); --osb-s2: var(--v2-text-text-accent, var(--v2-border-border-focus, Highlight)); --osb-s3: var(--v2-state-fg-success); --osb-s4: var(--v2-text-text-muted); }
[data-series="2"].osb-tip-name::before, [data-series="2"].osb-key-series::before { background: var(--osb-s2); }
[data-series="3"].osb-tip-name::before, [data-series="3"].osb-key-series::before { background: var(--osb-s3); }
[data-series="4"].osb-tip-name::before, [data-series="4"].osb-key-series::before { background: var(--osb-s4); }
.osb-chart-key .osb-key-series::before { border: 0; height: 2px; }
/* Windows compared side by side: the share now, the even pace as a mark, the pace so far as a fainter extension. */
.osb-compare { display: grid; grid-template-columns: auto 1fr auto; gap: 6px 8px; align-items: center; }
.osb-compare-row { display: contents; }
.osb-compare-name { white-space: nowrap; }
.osb-compare-track { position: relative; height: 8px; background: ${hairline(10)}; overflow: hidden; }
.osb-compare-row[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-compare-row[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-compare-fill { position: absolute; inset-block: 0; inset-inline-start: 0; background: var(--osb-tone, var(--v2-text-text-base)); opacity: 0.85; }
.osb-compare-ahead { position: absolute; inset-block: 0; background: var(--osb-tone, var(--v2-text-text-base)); opacity: 0.22; }
.osb-compare-even { position: absolute; inset-block: -1px; width: 2px; margin-inline-start: -1px; background: var(--v2-text-text-muted); }
.osb-compare-value { text-align: end; font-weight: 600; }
.osb-compared { gap: 6px; }
.osb-chart-key { display: inline-flex; flex-wrap: wrap; gap: 2px 10px; flex: none; }
.osb-chart-key > span:not(.osb-key-series)::before { content: ""; display: inline-block; width: 12px; margin-inline-end: 4px; vertical-align: middle; border-top: 1.5px dashed currentColor; }
.osb-key-even::before { border-top-style: dotted !important; opacity: 0.8; }
.osb-key-projection::before { color: var(--v2-text-text-base); border-top-width: 1px !important; opacity: 0.55; }
/* The view's colour option: the window's state (as it was), the text colour, or the accent. Badges keep their state. */
.osb-detail[data-colour="text"] .osb-win[data-tone], .osb-detail[data-colour="text"] .osb-compare-row[data-tone] { --osb-tone: var(--v2-text-text-base); }
.osb-detail[data-colour="accent"] .osb-win, .osb-detail[data-colour="accent"] .osb-compare-row { --osb-tone: var(--v2-text-text-accent, var(--v2-border-border-focus, Highlight)) !important; }
.osb-detail .osb-win + .osb-win { margin-top: var(--osb-d-gap, 5px); }
@media (forced-colors: active) { .osb-graph-line, .osb-graph-projection, .osb-graph-cross { stroke: CanvasText; } .osb-graph-fill { display: none; } .osb-tip { border-color: CanvasText; } }
.osb-win[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-win[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-win[data-tone="success"] { --osb-tone: var(--v2-text-text-base); }
.osb-win .osb-meter { color: var(--osb-tone, var(--v2-text-text-muted)); }
.osb-badge, .osb-tag {
  display: inline-block;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 15px;
  font-weight: 600;
  white-space: nowrap;
  background: var(--v2-background-bg-layer-02);
  color: var(--v2-text-text-muted);
}
.osb-tag { font-weight: 500; }
${wash('.osb-badge[data-tone="warning"], .osb-tag[data-tone="warning"]', warnText)}
${wash('.osb-badge[data-tone="danger"], .osb-tag[data-tone="danger"]', dangerText)}
${wash('.osb-tag[data-tone="success"]', successText)}
.osb-meta { color: var(--v2-text-text-muted); font-size: 11px; line-height: 15px; }
.osb-actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 12px; padding-top: 8px; border-top: 1px solid ${hairline(8)}; flex-wrap: wrap; }

/* Overflow menu */
.osb-menu { list-style: none; margin: -4px -6px; padding: 0; display: grid; gap: 1px; }
.osb-item {
  all: unset;
  box-sizing: border-box;
  display: flex;
  justify-content: space-between;
  gap: 16px;
  width: 100%;
  padding: 4px 6px;
  border-radius: 6px;
  cursor: pointer;
}
.osb-item:hover { background: var(--v2-background-bg-layer-02); }
.osb-item:focus-visible { outline: ${focus}; outline-offset: -2px; }
.osb-item-name { color: var(--v2-text-text-muted); }
.osb-item-value { text-align: end; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: var(--v2-font-family-code, ui-monospace, monospace); font-size: 11px; }
.osb-item[data-tone="warning"] .osb-item-value { color: ${warnText}; }
.osb-item[data-tone="danger"] .osb-item-value { color: ${dangerText}; }
.osb-item[data-tone="muted"] .osb-item-value { color: var(--v2-text-text-faint); }

/* Settings: segmented tabs and the layout editor. */
.osb-order { display: inline-flex; align-items: center; gap: 4px; }
.osb-tabs { display: inline-flex; align-self: flex-start; width: max-content; max-width: 100%; overflow-x: auto; gap: 2px; padding: 2px; margin: 0 0 4px; border-radius: 8px; background: var(--v2-background-bg-layer-02, rgba(128,128,128,.12)); }
.osb-tab { all: unset; box-sizing: border-box; padding: 4px 12px; border-radius: 6px; font-size: 13px; line-height: 20px; font-weight: 500; color: var(--v2-text-text-muted); cursor: pointer; }
.osb-tab:hover { color: var(--v2-text-text-base); }
.osb-tab[aria-selected="true"] { color: var(--v2-text-text-base); background: var(--v2-background-bg-layer-04, var(--v2-background-bg-base)); box-shadow: 0 1px 2px rgba(0,0,0,.18); }
.osb-tab:focus-visible { outline: ${focus}; outline-offset: 1px; }
.osb-panels { position: relative; }
/* The active tab spaces its sections as the host spaces the page's own (its gap is read when the page mounts). */
.osb-panel[data-active] { display: flex; flex-direction: column; gap: var(--osb-host-gap, 24px); }
/* An inactive tab stays laid out but clipped and inert, so settings search can still find its rows. */
.osb-panel:not([data-active]) { position: absolute; inset: 0 auto auto 0; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); pointer-events: none; }

/* A percentage slider: a native range in the host's colours, its value beside it at a fixed width so it never moves. */
.osb-slider { display: inline-flex; align-items: center; gap: 8px; }
.osb-slider input { width: 148px; margin: 0; accent-color: var(--v2-text-text-base); cursor: pointer; }
.osb-slider input:focus-visible { outline: ${focus}; outline-offset: 3px; border-radius: 2px; }
.osb-slider output { min-width: 4.2em; text-align: end; font-variant-numeric: tabular-nums; color: var(--v2-text-text-muted); font-size: 12px; }
.osb-slider[data-disabled] { opacity: .5; }
.osb-slider[data-disabled] input { cursor: default; }
/* The layout editor (layout-editor.tsx): the bar's three sides as rounded containers, each item a box with its grip
   at the start, its remove button at the end and, for a widget, its options under its name. */
.osb-sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
/* The host's settings list pads its rows at the sides only; the editor is not a row, so it pads itself evenly. */
[data-component=settings-list]:has(> .osb-layout) { padding-inline: 0; }
.osb-layout { display: flex; flex-direction: column; gap: 8px; padding: 8px; }
.osb-zone { border: 1px solid ${hairline(10)}; border-radius: 10px; padding: 6px; background: ${hairline(2)}; transition: border-color 120ms ease, background-color 120ms ease; }
.osb-zone[data-drop-into] { border-color: ${hairline(28)}; }
.osb-zone-head { display: flex; align-items: center; gap: 8px; min-height: 28px; padding-inline: 8px 0; margin-bottom: 6px; }
.osb-zone-head h3 { margin: 0; font-size: 12px; line-height: 16px; font-weight: 600; color: var(--v2-text-text-base); }
.osb-zone-count { flex: 1; min-width: 0; font-size: 11px; color: var(--v2-text-text-muted); }
.osb-zone-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 4px; }
.osb-zone-empty { padding: 10px; border: 1px dashed ${hairline(18)}; border-radius: 8px; text-align: center; font-size: 12px; line-height: 16px; color: var(--v2-text-text-muted); transition: border-color 120ms ease, background-color 120ms ease, color 120ms ease; }
.osb-zone-empty[data-drop-here] { border-style: solid; border-color: var(--v2-border-border-focus, Highlight); color: var(--v2-text-text-base); background: color-mix(in srgb, var(--v2-border-border-focus, Highlight) 8%, transparent); }
.osb-zone-end { height: 2px; margin: 3px 6px 0; border-radius: 1px; background: var(--v2-border-border-focus, Highlight); }
.osb-li { position: relative; border-radius: 8px; border: 1px solid ${hairline(7)}; background: var(--v2-background-bg-layer-01, ${hairline(3)}); transition: opacity 120ms ease, box-shadow 120ms ease; }
.osb-li[data-dragging] { opacity: .4; }
.osb-li[data-drop-before]::before { content: ""; position: absolute; inset-inline: 6px; top: -4px; height: 2px; border-radius: 1px; background: var(--v2-border-border-focus, Highlight); }
.osb-li-head { display: flex; align-items: center; gap: 6px; min-height: 34px; padding: 3px; }
/* The grip: 28 px square, the eight dots centred in it on whole pixels. */
.osb-grip { flex: none; box-sizing: border-box; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; color: var(--v2-text-text-muted); cursor: grab; transition: background-color 120ms ease, color 120ms ease; }
.osb-grip:hover { color: var(--v2-text-text-base); background: ${hairline(8)}; }
.osb-grip:active { cursor: grabbing; }
.osb-grip:focus-visible { outline: ${focus}; outline-offset: -2px; }
.osb-grip-dots { display: block; fill: currentColor; flex: none; }
.osb-li-label { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 8px; min-height: 28px; padding: 0 6px; }
.osb-li-toggle { margin: 0; border: 0; border-radius: 6px; background: none; color: inherit; font: inherit; text-align: start; cursor: pointer; transition: background-color 120ms ease; }
.osb-li-toggle:hover { background: ${hairline(6)}; }
.osb-li-toggle:focus-visible { outline: ${focus}; outline-offset: -2px; }
.osb-li-chevron { flex: none; display: inline-flex; margin-inline-start: auto; color: var(--v2-text-text-muted); transition: transform 200ms ease, color 120ms ease; }
.osb-li-toggle:hover .osb-li-chevron { color: var(--v2-text-text-base); }
.osb-li[data-open] .osb-li-chevron { transform: rotate(180deg); }
.osb-li-text { flex: 1 1 auto; min-width: 0; display: flex; align-items: baseline; gap: 8px; }
.osb-li-name { flex: none; font-size: 13px; line-height: 18px; font-weight: 500; color: var(--v2-text-text-base); white-space: nowrap; }
.osb-li-note { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 15px; color: var(--v2-text-text-muted); }
.osb-li-controls { display: flex; align-items: center; gap: 10px; flex: none; }
.osb-li-controls .osb-slider input { width: 112px; }
.osb-li-actions { display: flex; align-items: center; gap: 2px; flex: none; margin-inline-start: 4px; }
/* Remove stands apart: a hairline and room between it and everything else in the box. */
.osb-li-remove { display: inline-flex; margin-inline-start: 4px; padding-inline-start: 6px; border-inline-start: 1px solid ${hairline(9)}; }
/* Opens by growing from no height to its own (grid rows 0fr to 1fr), fading in; hidden once closed. */
.osb-li-body { display: grid; grid-template-rows: 0fr; visibility: hidden; transition: grid-template-rows 200ms ease, visibility 0s linear 200ms; }
.osb-li[data-open] .osb-li-body { grid-template-rows: 1fr; visibility: visible; transition: grid-template-rows 200ms ease, visibility 0s; }
.osb-li-body-inner { min-height: 0; overflow: hidden; opacity: 0; transition: opacity 160ms ease; }
.osb-li[data-open] .osb-li-body-inner { opacity: 1; transition-delay: 40ms; }
.osb-li-body-inner > .osb-opts { padding: 2px 12px 10px 43px; }
/* A widget's options in its box: one option per full-width row, its name on the left and its control on the right,
   every control in a column of the same width so sliders, values and resets line up. A group after the first starts
   a little apart, under a hairline. The box is a size container, so a narrow window stacks each control under its name. */
.osb-opts[data-inline] { container-type: inline-size; }
.osb-opts[data-inline] .osb-opts-list { display: flex; flex-direction: column; }
.osb-opts[data-inline] .osb-opts-scope { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 32px; margin-bottom: 4px; padding-bottom: 4px; border-bottom: 1px solid ${hairline(6)}; }
.osb-opts[data-inline] .osb-opt { min-height: 32px; padding: 2px 0; border-top: 0; gap: 12px; }
.osb-opts[data-inline] .osb-opt[data-starts] { margin-top: 4px; padding-top: 6px; border-top: 1px solid ${hairline(6)}; }
.osb-opts[data-inline] .osb-opt-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; line-height: 16px; font-size: 12px; font-weight: 400; color: var(--v2-text-text-muted); }
.osb-opts[data-inline] .osb-opt[data-own] .osb-opt-name { color: var(--v2-text-text-base); }
/* An option set for this widget: a dot before its name (its reset button sits beside the control). */
.osb-opts[data-inline] .osb-opt[data-own] .osb-opt-name::before { content: ""; display: inline-block; width: 5px; height: 5px; margin-inline-end: 6px; border-radius: 50%; vertical-align: 1px; background: var(--v2-text-text-interactive, var(--v2-border-border-focus, Highlight)); }
.osb-opt { display: flex; align-items: center; justify-content: space-between; }
.osb-opt-control { display: flex; align-items: center; justify-content: flex-end; gap: 4px; flex: none; min-width: 0; }
.osb-opts[data-inline] .osb-opt-control { width: 248px; max-width: 100%; }
.osb-opts[data-inline] .osb-opt-control > :first-child { flex: 1 1 auto; min-width: 0; }
.osb-opts[data-inline] .osb-opt-control > :first-child:is(.osb-slider) { justify-content: flex-end; }
.osb-opts[data-inline] .osb-opt-control .osb-slider input { flex: 1 1 auto; width: auto; min-width: 72px; max-width: 148px; }
.osb-opts[data-inline] .osb-opt[data-kind=bool] .osb-opt-control > :first-child { flex: none; margin-inline-start: auto; }
.osb-opt-reset { flex: none; display: inline-flex; min-width: 24px; justify-content: center; }
.osb-opt-reset[data-hidden] { visibility: hidden; }
/* An option locked in Overrides: a square before its name rather than a dot (the shape tells them apart, not only the
   colour), a Locked tag, its control disabled and a lock where its reset would be. */
.osb-opts[data-inline] .osb-opt[data-enforced] .osb-opt-name { color: var(--v2-text-text-base); }
.osb-opts[data-inline] .osb-opt[data-enforced] .osb-opt-name::before { content: ""; display: inline-block; width: 6px; height: 6px; margin-inline-end: 6px; border-radius: 1.5px; vertical-align: 0; background: var(--v2-text-text-interactive, var(--v2-border-border-focus, Highlight)); }
.osb-opt-locked { display: inline-block; margin-inline-start: 6px; padding: 0 5px; border-radius: 4px; font-size: 10px; line-height: 15px; font-weight: 500; vertical-align: 1px; color: var(--v2-text-text-interactive, Highlight); box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--v2-text-text-interactive, Highlight) 40%, transparent); white-space: nowrap; }
@media (forced-colors: active) { .osb-opts[data-inline] .osb-opt[data-own] .osb-opt-name::before, .osb-opts[data-inline] .osb-opt[data-enforced] .osb-opt-name::before { background: Highlight; } .osb-opt-locked { box-shadow: inset 0 0 0 1px CanvasText; } }
@container (max-width: 400px) {
  .osb-opts[data-inline] .osb-opt { flex-wrap: wrap; row-gap: 2px; padding: 4px 0; }
  .osb-opts[data-inline] .osb-opt-control { width: 100%; }
}
/* Overrides: the host's settings rows, each control with its lock and reset at the side, the same width in every row. */
.osb-override { display: inline-flex; align-items: center; justify-content: flex-end; gap: 4px; }
.osb-override > :first-child { flex: none; }
.osb-override .osb-slider input { width: 148px; }
.osb-override .osb-lock button[aria-pressed="true"] { color: var(--v2-text-text-interactive, Highlight); }
/* A font: the list, and a name field under it for "Other". */
.osb-font { display: inline-flex; flex-direction: column; align-items: stretch; gap: 4px; min-width: 0; }
.osb-font-input input { width: 100%; min-width: 0; box-sizing: border-box; }
/* Providers: boxes like the layout editor's items, in the host's settings list, which pads at the sides only. */
[data-component=settings-list]:has(> .osb-providers) { padding-inline: 0; }
.osb-providers { display: flex; flex-direction: column; gap: 4px; padding: 8px; }
.osb-pbox .osb-li-label { padding-inline: 8px 6px; }
.osb-pbox .osb-li-body-inner > .osb-opts { padding: 2px 12px 10px 14px; }
.osb-pbox[data-hidden-provider] .osb-li-name { color: var(--v2-text-text-muted); }
.osb-provider-actions { gap: 10px; margin-inline: 4px 6px; }
.osb-provider-source { white-space: normal; text-align: end; overflow-wrap: anywhere; }
.osb-opts[data-inline] .osb-opt:has(.osb-provider-source) .osb-opt-control { width: auto; flex: 1 1 60%; }
@media (prefers-reduced-motion: reduce) { .osb-layout, .osb-layout *, .osb-providers, .osb-providers * { transition: none !important; } }
:root[data-motion="reduce"] .osb-layout, :root[data-motion="reduce"] .osb-layout *, :root[data-motion="reduce"] .osb-providers, :root[data-motion="reduce"] .osb-providers * { transition: none !important; }
.osb-g[data-motion="off"] *, :root[data-motion="reduce"] .osb-g * { transition: none !important; }
/* A source's state in Settings: a tag in its tone, so working, failing and not-applicable sources read at a glance. */
.osb-source-state { display: inline-block; padding: 0 6px; border-radius: 5px; font-size: 11px; line-height: 18px; font-weight: 500; white-space: nowrap; color: var(--v2-text-text-muted); background: var(--v2-background-bg-layer-02); }
${wash('.osb-source-ok', successText)}
${wash('.osb-source-error', dangerText)}
.osb-source-off, .osb-source-none { color: var(--v2-text-text-faint); background: transparent; box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted); }
.osb-diag { font-family: var(--v2-font-family-code, ui-monospace, monospace); font-size: 11px; color: var(--v2-text-text-muted); }
.osb-bridge { display: flex; align-items: center; gap: 8px; max-width: 100%; min-width: 0; }
.osb-bridge-command { flex: 1 1 auto; min-width: 0; max-width: 360px; overflow-wrap: anywhere; user-select: text; }

@media (prefers-reduced-motion: no-preference) {
  .osb-meter > span { transition: width 200ms ease-out, opacity 200ms ease-out; }
  .osb-g-arc { transition: stroke-dasharray 240ms ease-out, opacity 200ms ease-out, stroke 200ms ease-out; }
  .osb-g-needle { transition: transform 240ms ease-out, stroke 200ms ease-out, fill 200ms ease-out; }
  .osb-g-level { transition: width 240ms ease-out, height 240ms ease-out, opacity 200ms ease-out, background-color 200ms ease-out; }
  .osb-g-lit { transition: fill-opacity 240ms ease-out, fill 200ms ease-out; }
  .osb-cell { transition: color 160ms ease-out, background-color 160ms ease-out; }
  .osb-badge, .osb-tag, .osb-source-state { transition: color 160ms ease, background-color 200ms ease; }
  .osb-dot { transition: background-color 200ms ease-out; }
  .osb-slot { animation: osb-in 160ms ease-out; transition: max-width 160ms ease-in, opacity 160ms ease-in; }
  .osb-slot[data-leaving] { max-width: 0; opacity: 0; overflow: hidden; pointer-events: none; }
  .osb-dot[data-pulse] { animation: osb-pulse 1.6s ease-in-out infinite; }
  .osb-pop { animation: osb-pop-in 120ms ease-out; }
  .osb-pop[data-closing] { animation: osb-pop-out 120ms ease-in forwards; }
}
@keyframes osb-in { from { opacity: 0; max-width: 0; } to { opacity: 1; max-width: 520px; } }
@keyframes osb-fade { from { opacity: 0; } to { opacity: 1; } }
/* OpenCode's own context ring in the session header (its Tooltip wrapper, holding a button with a progress ring) gives
   way to the bar's context widget. Structural attributes only: its labels are translated. Leaves with the plugin. */
body:has(.osb-bar[data-host-context="hide"]) .session-header-actions > :has(> [data-component="button-v2"] [data-component="progress-circle"]) { display: none; }
@keyframes osb-pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }
@keyframes osb-pop-in { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
@keyframes osb-pop-out { from { opacity: 1; transform: none; } to { opacity: 0; transform: translateY(4px); } }
/* The Detail View tab: a header section (View, and Applies To for an allowance), then a grid. Where the tab has room for
   the options beside the preview, at the view's own width or drawn a little smaller (measured, gui/detail-settings.tsx),
   the options' sections are on the left and the preview on the right in its own frame, kept in view below the page's
   sticky header while the options scroll. Otherwise they stack: the preview, then the options. */
.osb-dv { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-areas: "preview" "opts"; gap: 16px; }
.osb-dv[data-beside] { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "opts preview"; }
.osb-dv-opts { grid-area: opts; min-width: 0; display: flex; flex-direction: column; gap: 16px; }
.osb-dv-actions { display: flex; flex-wrap: wrap; gap: 6px; }
.osb-dv-preview { grid-area: preview; min-width: 0; display: grid; justify-items: center; align-content: start; gap: 8px; }
.osb-dv[data-beside] .osb-dv-preview { position: sticky; top: var(--osb-dv-top, calc(var(--osb-dv-stuck, 0px) + 12px)); align-self: start; }
.osb-dv-preview > .osb-dv-tag { justify-self: start; }
.osb-dv-fit { min-width: 0; }
/* The options' sections: the host's sections and lists, with compact rows. Each row has its title on the left and its
   control on the right, controls ending at one edge (their reset or lock after them), a hairline between rows; a
   slider has one width and its value a fixed room, so values line up. */
.osb-dv-opts [data-component=settings-list]:has(> .osb-opts) { padding-inline: 16px; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt { min-height: 36px; padding: 4px 0; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt + .osb-opt { border-top: .5px solid var(--v2-border-border-base, ${hairline(8)}); }
.osb-dv-opts .osb-opts[data-inline] .osb-opt-name { font-size: 13px; line-height: 18px; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt[data-kind=range] .osb-opt-control { width: 200px; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt-control .osb-slider { width: 100%; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt-control .osb-slider input { max-width: none; }
.osb-dv-opts .osb-opts[data-inline] .osb-opt-control .osb-slider output { min-width: 3.6em; }
/* A narrow options column (beside the preview): each row keeps its title and its control on one line, the control at
   its own width (a value is never cut short) and a long title wrapping onto a second line beside it. Only where even a
   short title has no room beside the control (the narrowest windows) does the control take a line of its own. */
@container (max-width: 400px) {
  .osb-dv-opts .osb-opts[data-inline] .osb-opt { flex-wrap: wrap; column-gap: 12px; row-gap: 2px; }
  .osb-dv-opts .osb-opts[data-inline] .osb-opt-name { flex: 1 1 48px; min-width: 48px; overflow-wrap: break-word; }
  .osb-dv-opts .osb-opts[data-inline] .osb-opt-control { width: auto; max-width: 100%; flex: 0 1 auto; margin-inline-start: auto; }
  .osb-dv-opts .osb-opts[data-inline] .osb-opt[data-kind=range] .osb-opt-control { width: 176px; }
}
.osb-dv-tag { font-size: 11px; line-height: 15px; padding: 1px 7px; border-radius: 999px; background: var(--v2-background-bg-layer-02); color: var(--v2-text-text-muted); }
.osb-dv-tag[data-demo] { color: ${warnText}; background: color-mix(in srgb, var(--v2-state-fg-warning) 14%, transparent); }
.osb-pop[data-static] { position: relative; z-index: auto; max-height: none; overflow: visible; animation: none; }
.osb-pop[data-motion="off"], .osb-pop[data-motion="off"] * { animation: none !important; transition: none !important; }
:root[data-motion="reduce"] .osb-bar *, :root[data-motion="reduce"] .osb-pop, :root[data-motion="reduce"] .osb-slot, :root[data-motion="reduce"] .osb-refresh * { animation: none !important; transition: none !important; }
`
