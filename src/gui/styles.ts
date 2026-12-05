/**
 * The bar follows the host's own inline debug bar (the only built-in `window.bottom` content in 2.4.5): 20 px cells,
 * monospaced tabular values, 10 px uppercase labels at reduced opacity, a raised-surface hover and the focus border
 * token for keyboard focus. Colours come from the host's `--v2-*` theme tokens only, so light, dark and custom
 * themes apply. Narrow windows drop widgets by priority through a container query.
 */
export const styles = `
.osb-bar {
  container-type: inline-size;
  display: flex;
  align-items: center;
  gap: 2px;
  width: 100%;
  box-sizing: border-box;
  min-height: 24px;
  padding: 2px 10px;
  margin-top: -4px;
  color: var(--v2-text-text-muted);
  font-family: var(--v2-font-family-code, ui-monospace, monospace);
  font-size: 11px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  pointer-events: auto;
  user-select: none;
  overflow: hidden;
}
.osb-group { display: flex; align-items: center; gap: 2px; min-width: 0; }
.osb-group[data-side="end"] { margin-inline-start: auto; justify-content: flex-end; }

.osb-cell {
  all: unset;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 20px;
  max-width: 260px;
  padding: 2px 6px;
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
.osb-cell:focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: -2px; }
.osb-cell [data-component="icon"], .osb-cell svg { flex-shrink: 0; opacity: 0.85; }
.osb-cell[data-tone="success"] .osb-icon { color: var(--v2-state-fg-success); }
.osb-cell[data-tone="warning"] { color: var(--v2-state-fg-warning); }
.osb-cell[data-tone="danger"] { color: var(--v2-state-fg-danger); }
.osb-cell[data-tone="muted"] { color: var(--v2-text-text-faint); }
.osb-icon { display: inline-flex; align-items: center; }

.osb-label {
  font-size: 10px;
  line-height: 1;
  font-weight: 800;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  opacity: 0.7;
}
.osb-value { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
.osb-sub { opacity: 0.7; }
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
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid var(--v2-border-border-base);
  background: var(--v2-background-bg-layer-01);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.18);
  color: var(--v2-text-text-base);
  font-family: var(--v2-font-family-sans, system-ui, sans-serif);
  font-size: 12px;
  line-height: 17px;
  font-variant-numeric: tabular-nums;
  user-select: text;
}
.osb-pop:focus-visible { outline: 2px solid var(--v2-border-border-focus); outline-offset: -2px; }
.osb-pop h2 { margin: 0 0 6px; font-size: 12px; font-weight: 600; }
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
.osb-mono { font-family: var(--v2-font-family-code, ui-monospace, monospace); font-size: 11px; }
.osb-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 2px; }
.osb-list li { display: flex; gap: 6px; align-items: center; min-width: 0; }
.osb-list li > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.osb-list li[data-child] { padding-inline-start: 14px; color: var(--v2-text-text-muted); }

.osb-win { display: grid; gap: 3px; padding: 6px 0; border-top: 1px solid var(--v2-border-border-muted); }
.osb-win:first-of-type { border-top: 0; padding-top: 2px; }
.osb-win-head { display: flex; align-items: baseline; gap: 8px; }
.osb-win-head > b { font-weight: 600; }
.osb-win-head > span { margin-inline-start: auto; }
.osb-win .osb-meter { width: 100%; height: 5px; }
.osb-win[data-tone="warning"] { --osb-tone: var(--v2-state-fg-warning); }
.osb-win[data-tone="danger"] { --osb-tone: var(--v2-state-fg-danger); }
.osb-win[data-tone="success"] { --osb-tone: var(--v2-text-text-base); }
.osb-win .osb-meter { color: var(--osb-tone, var(--v2-text-text-faint)); }
.osb-badge {
  display: inline-block;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 10px;
  line-height: 15px;
  font-weight: 600;
  background: var(--v2-background-bg-layer-02);
  color: var(--v2-text-text-muted);
}
.osb-badge[data-tone="warning"] { color: var(--v2-state-fg-warning); }
.osb-badge[data-tone="danger"] { color: var(--v2-state-fg-danger); }
.osb-meta { color: var(--v2-text-text-muted); font-size: 11px; line-height: 15px; }
.osb-actions { display: flex; gap: 6px; justify-content: flex-end; margin-top: 10px; flex-wrap: wrap; }

/* Settings */
.osb-order { display: inline-flex; align-items: center; gap: 4px; }

/* Narrow windows: drop low, then medium priority widgets, then labels. */
@container (max-width: 900px) {
  .osb-cell[data-priority="low"] { display: none; }
}
@container (max-width: 680px) {
  .osb-cell[data-priority="medium"] { display: none; }
  .osb-label, .osb-sub { display: none; }
}
@container (max-width: 420px) {
  .osb-meter { display: none; }
  .osb-cell { max-width: 140px; }
}
@media (prefers-reduced-motion: no-preference) {
  .osb-meter > span { transition: width 200ms ease-out; }
}
:root[data-motion="reduce"] .osb-meter > span { transition: none; }
`
