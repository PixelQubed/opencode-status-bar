// What the checks share: loading the harness in a known state, opening a view, changing figures, and reading boxes.
// Every figure comes from the harness's own scripted scene (test/harness/scene.ts); nothing is read from a live
// OpenCode, a provider or the user's configuration.

/** Loads the harness with default preferences and the given environment. */
export async function load(page, url, o = {}) {
  await page.viewport(o.width ?? 1400, o.height ?? 900, o.scale ?? 1)
  await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: o.reduce ? "reduce" : "no-preference" }] })
  await page.goto(url)
  await page.waitFor("!!window.osb && !!document.querySelector('.osb-bar')", 30000)
  await page.eval(`(() => {
    document.documentElement.dataset.colorScheme = ${JSON.stringify(o.scheme ?? "dark")}
    osb.resetPrefs()
    ${o.prefs ? `osb.setPrefs(${JSON.stringify(o.prefs)})` : ""}
    ${typeof o.wide === "number" ? `osb.wide?.(${o.wide})` : "osb.wide?.()"}
    osb.historyDelay?.(${o.historyDelay ?? 0})
    osb.page(${JSON.stringify(o.page ?? "session")})
  })()`)
  await page.sleep(500)
}

/** Opens the first provider's allowance view from the bar. */
export const openAllowance = page =>
  page.eval(`[...document.querySelectorAll('.osb-slot[data-slot=allowance] [role=button], .osb-slot[data-slot=allowance] button')].find(e => /Anthropic|^A/.test(e.getAttribute('aria-label') ?? e.textContent))?.click()`)

/** Opens a settings tab by its name. */
export const openTab = (page, name) => page.eval(`(() => { const t = [...document.querySelectorAll('[role=tab]')].find(t => t.textContent.trim() === ${JSON.stringify(name)}); t?.click(); return !!t })()`)

/** An expression for an element's box, rounded to whole CSS pixels, or null. */
export const box = sel => `(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right), bottom: Math.round(r.bottom) } : null })()`

/** Providers with their figures changed by `windows`, each observed when its newest window was (as the status says). */
export const withWindows = windows => `osb.set({ providers: osb.providers().map(p => { const ws = p.windows.map(w => (${windows})(w, p)); return { ...p, windows: ws, observedAt: ws.length ? Math.max(...ws.map(w => w.observedAt)) : p.observedAt } }) })`

/**
 * New figures as a reload brings them: the same windows as new objects, observed a second later, the share a point up
 * or down, the reset a few seconds off (as providers report it).
 */
export const newFigures = i =>
  withWindows(`w => ({ ...w, usedPercent: w.usedPercent === undefined ? undefined : Math.max(1, Math.min(99, w.usedPercent + ${i % 2 ? 1 : -1})), observedAt: w.observedAt + ${1000 * (i + 1)}, resetsAt: w.resetsAt === undefined ? undefined : w.resetsAt + ${i % 2 ? 2000 : -2000} })`)

/** Shares that change the cells' widths: every window at `value` percent. */
export const shareAll = (value, step) => withWindows(`w => ({ ...w, usedPercent: w.usedPercent === undefined ? undefined : ${value}, observedAt: w.observedAt + ${step * 1000} })`)

/** CDP performance metrics by name. */
export const metrics = async page => Object.fromEntries((await page.send("Performance.getMetrics")).metrics.map(m => [m.name, m.value]))

/** Collects garbage, so heap figures compare. */
export async function gc(page) {
  await page.send("HeapProfiler.enable")
  await page.send("HeapProfiler.collectGarbage")
  await page.sleep(100)
}

/**
 * Installs a frame recorder under `root`: each animation frame, what each window draws (G a graph, W the graph's room
 * while its history is on its way, B a bar, - neither), and every element of a view rebuilt (removed) since the last
 * collection. `collect` returns and resets both.
 */
export const recorder = root => `(() => {
  const ROOT = ${JSON.stringify(root)}
  const shape = () => [...(document.querySelector(ROOT)?.querySelectorAll('.osb-win') ?? [])].map(w => w.querySelector('.osb-graph svg') ? 'G' : w.querySelector('.osb-graph[aria-busy]') ? 'W' : w.querySelector('.osb-meter, .osb-win-gauge') ? 'B' : '-').join('')
  const REBUILT = '.osb-win, .osb-graph, .osb-graph-series, .osb-compare-row'
  window.__rec?.stop?.()
  const rec = { frames: [], rebuilt: 0, kinds: {}, barSeen: 0, on: true }
  const note = el => { const k = el.classList[0]; rec.kinds[k] = (rec.kinds[k] ?? 0) + 1; rec.rebuilt++ }
  const mo = new MutationObserver(list => {
    for (const m of list) for (const n of m.removedNodes) if (n.nodeType === 1) { if (n.matches(REBUILT)) note(n); n.querySelectorAll?.(REBUILT).forEach(note) }
    if (shape().includes('B')) rec.barSeen++
  })
  mo.observe(document.body, { childList: true, subtree: true })
  const tick = () => { if (!rec.on) return; rec.frames.push(shape()); requestAnimationFrame(tick) }
  requestAnimationFrame(tick)
  rec.stop = () => { rec.on = false; mo.disconnect() }
  rec.collect = () => { const f = rec.frames; const out = { frames: f.length, barFrames: f.filter(s => s.includes('B')).length, shapes: [...new Set(f)], first: f[0], last: f.at(-1), rebuilt: rec.rebuilt, kinds: rec.kinds, barSeen: rec.barSeen }; rec.frames = []; rec.rebuilt = 0; rec.kinds = {}; rec.barSeen = 0; return out }
  window.__rec = rec
  return true
})()`

/** The median of numbers. */
export const median = xs => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length === 0 ? NaN : s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}
