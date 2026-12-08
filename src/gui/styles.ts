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
.osb-bar[data-type="mono"] { --osb-font: var(--v2-font-family-code, ui-monospace, monospace); }
.osb-bar[data-size="small"] { --osb-fs: 10px; --osb-ring-n: 12; --osb-size-cell: 16px; --osb-ring-font: 5.5px; --osb-ring-glyph: 7px; }
.osb-bar[data-size="large"] { --osb-fs: 12px; --osb-ring-n: 18; --osb-size-cell: 22px; --osb-ring-font: 8px; --osb-ring-glyph: 10px; }
/* Compact: a shorter bar, slimmer cells and closer marks, but still a gap between cells so each hover area reads as
   its own (an explicit spacing choice below still wins). */
.osb-bar[data-compact] { --osb-trim: 4px; --osb-gap: 2px; --osb-padx: 5px; --osb-inner: 4px; }
/* A ring that holds something is larger, and the bar grows with it. */
.osb-bar[data-center="percent"], .osb-bar[data-center="icon"] { --osb-ring-n: 18; }
.osb-bar[data-center="percent"][data-size="small"], .osb-bar[data-center="icon"][data-size="small"] { --osb-ring-n: 16; }
.osb-bar[data-center="percent"][data-size="large"], .osb-bar[data-center="icon"][data-size="large"] { --osb-ring-n: 24; }
.osb-bar[data-space="tight"] { --osb-gap: 0px; --osb-padx: 3px; --osb-inner: 3px; }
.osb-bar[data-space="loose"] { --osb-gap: 10px; --osb-padx: 12px; --osb-inner: 8px; }
.osb-bar[data-weight="thin"] { --osb-ring-px: 1; }
.osb-bar[data-weight="bold"] { --osb-ring-px: 2.25; }
/* The groups clip only as a last resort (a single cell wider than the window); the bar's fit keeps them whole. */
.osb-group { display: flex; align-items: center; min-width: 0; overflow: hidden; }
/* The gap between widgets is a leading margin on every non-empty item after another, not a flex gap: a widget with
   nothing to show, or moved to the overflow menu, leaves an empty slot that then takes no room at all. */
.osb-group > :not(:empty) ~ :not(:empty) { margin-inline-start: var(--osb-gap); }
.osb-bar[data-sep] .osb-group > .osb-slot:not(:empty) ~ .osb-slot:not(:empty)::before,
.osb-bar[data-sep] .osb-group[data-side="end"] > .osb-slot:not(:empty) ~ .osb-slot:not(:empty)::before {
  content: "";
  width: 1px;
  height: 12px;
  background: var(--v2-border-border-muted);
  flex-shrink: 0;
}
/* The end group is pushed to the end by its margin, not by justify-content: overflow then runs to the inline end, where
   the bar's measurement (scrollWidth) sees it; with flex-end it ran to the start and went unseen. */
.osb-group[data-side="end"] { margin-inline-start: auto; }
/* While Status bar settings is open the bar previews itself with sample figures; the tag says so. */
.osb-bar:not([data-sep]) .osb-slot[data-slot="tokens"]:not(:empty) + .osb-slot[data-slot="context"]::before { content: none; }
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
/* The session's own figures (tokens and the context window) stand apart from the allowances: a divider before the
   first of them (when dividers are off; on, there is one already), none between them. */
.osb-bar:not([data-sep]) .osb-group > .osb-slot:not(:empty) ~ .osb-slot[data-slot="context"]:not(:empty)::before,
.osb-bar:not([data-sep]) .osb-group > .osb-slot:not(:empty) ~ .osb-slot[data-slot="tokens"]:not(:empty)::before {
  content: "";
  width: 1px;
  height: 12px;
  background: var(--v2-border-border-muted);
  flex-shrink: 0;
}
/* A divider the user placed among the widgets shows only with a widget before and after it in its group. */
.osb-slot[data-divider] { display: none; }
.osb-group > .osb-slot:not(:empty):not([data-divider]) ~ .osb-slot[data-divider]:has(~ .osb-slot:not(:empty):not([data-divider])) { display: inline-flex; }
/* With dividers between every widget (Appearance), placed ones would double them. */
.osb-bar[data-sep] .osb-slot[data-divider] { display: none !important; }
.osb-divider { width: 1px; height: 12px; background: var(--v2-border-border-muted); flex-shrink: 0; }
/* A divider sits in its slot, so the group's gap is on its one side and the slot's gap (the same) on the other: every
   divider is centred between its cells, and every gap between cells is the same. */
.osb-slot { display: inline-flex; align-items: center; gap: var(--osb-gap); flex-shrink: 0; }


.osb-cell {
  all: unset;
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
.osb-bar[data-case="upper"] .osb-label {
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
.osb-ring[data-tone="warning"], .osb-meter[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-ring[data-tone="danger"], .osb-meter[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-ring { position: relative; display: inline-grid; place-items: center; width: var(--osb-ring); height: var(--osb-ring); flex-shrink: 0; color: var(--osb-tone, currentColor); }
.osb-ring > svg { position: absolute; inset: 0; width: 100%; height: 100%; }
.osb-ring circle { fill: none; stroke-width: calc(var(--osb-ring-px) * 14 / var(--osb-ring-n)); }
.osb-ring-centre { position: relative; color: var(--v2-text-text-muted); font-size: var(--osb-ring-font); line-height: 1; font-weight: 600; letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
.osb-ring-glyph { display: inline-flex; font-size: 0; }
.osb-ring-glyph [data-slot="icon-svg"], .osb-ring-glyph svg { width: var(--osb-ring-glyph); height: var(--osb-ring-glyph); opacity: 0.9; }
.osb-ring-track { stroke: var(--v2-background-bg-layer-03, var(--v2-border-border-muted)); }
.osb-ring-arc { stroke: currentColor; stroke-linecap: round; opacity: 0.9; }
.osb-ring[data-tone="muted"] .osb-ring-arc { opacity: 0.35; }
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
/* One window over its period (usage-chart.tsx). */
.osb-chart { margin: 3px 0 0; display: grid; gap: 3px; color: var(--osb-tone, var(--v2-text-text-base)); }
.osb-chart svg { display: block; width: 100%; height: 36px; overflow: visible; cursor: crosshair; touch-action: none; }
.osb-chart path, .osb-chart line { fill: none; vector-effect: non-scaling-stroke; }
.osb-chart-base { stroke: ${hairline(14)}; stroke-width: 1; }
.osb-chart-area { fill: currentColor !important; opacity: 0.12; stroke: none; }
.osb-chart-line { stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
.osb-chart-even { stroke: var(--v2-text-text-muted); stroke-width: 1; stroke-dasharray: 2 3; opacity: 0.8; }
.osb-chart-projection { stroke: currentColor; stroke-width: 1; stroke-dasharray: 3 4; opacity: 0.4; }
.osb-chart-cursor { stroke: currentColor; stroke-width: 1; opacity: 0.7; }
.osb-win-head > span[data-point="projected"] { opacity: 0.7; }
.osb-chart-now { stroke: var(--v2-text-text-muted); stroke-width: 1; opacity: 0.45; }
.osb-chart figcaption { font-size: 11px; line-height: 15px; color: var(--v2-text-text-muted); }
.osb-chart-key { display: inline-flex; gap: 10px; flex: none; }
.osb-chart-key > span::before { content: ""; display: inline-block; width: 12px; margin-inline-end: 4px; vertical-align: middle; border-top: 1.5px dashed currentColor; }
.osb-key-even::before { border-top-style: dotted !important; opacity: 0.8; }
.osb-key-projection::before { color: var(--v2-text-text-base); border-top-width: 1px !important; opacity: 0.55; }
@media (forced-colors: active) { .osb-chart-line, .osb-chart-projection { stroke: CanvasText; } .osb-chart-area { display: none; } }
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

/* Settings */
.osb-order { display: inline-flex; align-items: center; gap: 4px; }
/* Settings: a sample bar, segmented tabs, and drag-to-reorder marks. */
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
.osb-grip { width: 10px; height: 18px; margin-inline-end: 2px; cursor: grab; border-radius: 3px; opacity: .55; background: radial-gradient(circle, currentColor 1px, transparent 1.5px) 0 1px / 5px 5px; color: var(--v2-text-text-muted); }
.osb-grip:hover { opacity: 1; }
.osb-order[data-dragging] { opacity: .5; }
/* A widget's options button: a dot at its corner while the widget has options of its own. */
.osb-configure { position: relative; display: inline-flex; }
.osb-configure[data-own]::after {
  content: ""; position: absolute; top: 3px; inset-inline-end: 3px; width: 5px; height: 5px; border-radius: 50%;
  background: var(--v2-text-text-interactive, var(--v2-border-border-focus, Highlight)); pointer-events: none;
}
@media (forced-colors: active) { .osb-configure[data-own]::after { background: Highlight; } }

/* One widget's options (widget-settings.tsx), in a popover beside its row. */
.osb-pop-opts { width: 340px; min-width: 0; padding: 12px 12px 10px; user-select: none; }
.osb-opts-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 6px; }
.osb-opts-head h2 { margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.osb-opts-scope { flex: none; }
.osb-pop .osb-opts-group h3 { margin: 12px 0 2px; }
.osb-pop .osb-opts-group:first-of-type h3 { margin-top: 4px; }
.osb-opt { display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 32px; padding: 3px 0; }
.osb-opt + .osb-opt { border-top: 1px solid ${hairline(5)}; }
.osb-opt-text { display: grid; min-width: 0; }
.osb-opt-name { font-weight: 500; }
.osb-opt-source, .osb-opt-help { font-size: 11px; line-height: 15px; color: var(--v2-text-text-muted); }
.osb-opt[data-own] .osb-opt-source { color: var(--v2-text-text-interactive, var(--v2-text-text-base)); }
.osb-opt-control { display: flex; align-items: center; gap: 2px; flex: none; }
.osb-opt-reset[data-hidden] { visibility: hidden; }
.osb-opts-foot { display: flex; justify-content: flex-end; margin-top: 8px; padding-top: 8px; border-top: 1px solid ${hairline(7)}; }
[data-component="settings-row"][data-osb-drop="before"] { box-shadow: inset 0 2px 0 var(--v2-border-border-focus, Highlight); }
[data-component="settings-row"][data-osb-drop="after"] { box-shadow: inset 0 -2px 0 var(--v2-border-border-focus, Highlight); }
.osb-codex-controls { gap: 8px; max-width: 100%; min-width: 0; }
.osb-codex-controls > :first-child { flex: 0 1 260px; width: 260px; min-width: 0; }
.osb-codex-controls > :first-child input { width: 100%; min-width: 0; box-sizing: border-box; }
.osb-provider-controls { gap: 8px; max-width: 100%; min-width: 0; }
.osb-provider-controls > .osb-source-state { flex: 0 0 auto; }
.osb-provider-controls > :nth-child(2) { flex: 0 1 150px; width: 150px; min-width: 0; }
.osb-provider-controls > :nth-child(2) input { width: 100%; min-width: 0; box-sizing: border-box; }
.osb-provider-controls > :not(:nth-child(2)) { flex: 0 0 auto; }
.osb-providers { display: grid; gap: 2px; }
/* A source's state in Settings: a tag in its tone, so working, failing and not-applicable sources read at a glance. */
.osb-source-state { display: inline-block; padding: 0 6px; border-radius: 5px; font-size: 11px; line-height: 18px; font-weight: 500; white-space: nowrap; color: var(--v2-text-text-muted); background: var(--v2-background-bg-layer-02); }
${wash('.osb-source-ok', successText)}
${wash('.osb-source-error', dangerText)}
.osb-source-off, .osb-source-none { color: var(--v2-text-text-faint); background: transparent; box-shadow: inset 0 0 0 0.5px var(--v2-border-border-muted); }
.osb-diag { font-family: var(--v2-font-family-code, ui-monospace, monospace); font-size: 11px; color: var(--v2-text-text-muted); }

@media (prefers-reduced-motion: no-preference) {
  .osb-meter > span { transition: width 200ms ease-out, opacity 200ms ease-out; }
  .osb-ring-arc { transition: stroke-dasharray 200ms ease-out, opacity 200ms ease-out; }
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
:root[data-motion="reduce"] .osb-bar *, :root[data-motion="reduce"] .osb-pop, :root[data-motion="reduce"] .osb-slot, :root[data-motion="reduce"] .osb-refresh * { animation: none !important; transition: none !important; }
`
