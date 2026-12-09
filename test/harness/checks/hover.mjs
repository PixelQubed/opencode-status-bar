// Graph hover accuracy: real pointer events at seven points across every graph of the allowance view, in each
// environment. Passes when the crosshair is drawn within a pixel of the pointer (snapped tracking excepted), a tooltip
// shows inside the window without covering the pointer, and leaving the graph clears both. Also: pointing reads no
// history, redraws no line and keeps one tooltip element; synchronised hover shows the same moment on every graph.
import { box, load, openAllowance } from "./lib.mjs"

const ENVIRONMENTS = [
  { name: "dark", width: 1400, height: 900 },
  { name: "light-reduced-motion", width: 1400, height: 900, scheme: "light", reduce: true },
  { name: "narrow", width: 520, height: 700 },
  { name: "short-window", width: 1400, height: 260 },
  { name: "view-130-480px", width: 1400, height: 900, prefs: { detailDefaults: { scale: 130, width: 480 } } },
  { name: "view-80-padding-50", width: 1400, height: 900, prefs: { detailDefaults: { scale: 80, padding: 50 } } },
  { name: "line-markers", width: 1400, height: 900, prefs: { detailOptions: { allowance: { graph: "line", markers: true } } } },
  { name: "columns", width: 1400, height: 900, prefs: { detailOptions: { allowance: { graph: "columns" } } } },
  { name: "one-graph", width: 1400, height: 900, prefs: { detailOptions: { allowance: { layout: "combined" } } } },
  { name: "snap", width: 1400, height: 900, snap: true, prefs: { detailOptions: { allowance: { tracking: "snap" } } } },
]
const POINTS = [0, 0.001, 0.25, 0.5, 0.75, 0.999, 1]

async function sweep(page, env) {
  const failures = []
  let checks = 0
  const count = await page.eval(`document.querySelectorAll('.osb-pop .osb-graph svg').length`)
  for (let gi = 0; gi < count; gi++) {
    // A short window scrolls the view: bring this graph into view and measure it there.
    const g = await page.eval(`(() => { const s = document.querySelectorAll('.osb-pop .osb-graph svg')[${gi}]; s.scrollIntoView({ block: "nearest" }); const b = s.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })()`)
    for (const f of POINTS) {
      const x = g.x + Math.min(g.w - 0.01, g.w * f)
      const y = g.y + g.h / 2
      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y })
      await page.sleep(40)
      const r = await page.eval(`(() => { const s = document.querySelectorAll('.osb-pop .osb-graph svg')[${gi}]; const c = s.querySelector('.osb-graph-cross'); const tip = document.querySelector('.osb-tip')?.getBoundingClientRect(); return { cross: c ? +c.getAttribute('x1') : null, vbw: +s.getAttribute('viewBox').split(' ')[2], tip: tip ? { inside: tip.left >= 0 && tip.right <= innerWidth && tip.top >= 0 && tip.bottom <= innerHeight, covers: tip.left <= ${x} && tip.right >= ${x} && tip.top <= ${y} && tip.bottom >= ${y} } : null } })()`)
      checks++
      const crossX = r.cross === null ? null : g.x + (r.cross / r.vbw) * g.w
      if (crossX === null) failures.push(`graph ${gi} at ${f}: no crosshair`)
      else if (!env.snap && Math.abs(crossX - x) > 1) failures.push(`graph ${gi} at ${f}: crosshair at ${crossX.toFixed(2)}, pointer at ${x.toFixed(2)}`)
      if (!r.tip) failures.push(`graph ${gi} at ${f}: no tooltip`)
      else if (!r.tip.inside || r.tip.covers) failures.push(`graph ${gi} at ${f}: tooltip ${r.tip.inside ? "" : "outside the window "}${r.tip.covers ? "under the pointer" : ""}`)
    }
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    await page.sleep(40)
    if (await page.eval(`!!document.querySelector('.osb-graph-cross') || !!document.querySelector('.osb-tip')`)) failures.push(`graph ${gi}: hover not cleared on leave`)
  }
  return { graphs: count, checks, failures }
}

export default {
  name: "hover",
  description: "Graph pointer accuracy, tooltip placement and clearing, across themes, sizes, zoom and display scales",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const env of ENVIRONMENTS) {
      await load(page, ctx.url, { ...env, scale: ctx.realScale ? 0 : 1 })
      await openAllowance(page)
      await page.sleep(600)
      const r = await sweep(page, env)
      results[env.name] = { graphs: r.graphs, checks: r.checks, failed: r.failures.length, dpr: await page.eval("devicePixelRatio") }
      if (r.graphs === 0) failures.push(`${env.name}: no graph drawn`)
      failures.push(...r.failures.map(f => `${env.name}: ${f}`))
      const pop = await page.eval(box(".osb-pop"))
      if (pop) await page.shot(ctx.file(`hover-${env.name}.png`), { x: Math.max(0, pop.x - 8), y: Math.max(0, pop.y - 8), width: pop.w + 16, height: Math.min(pop.h + 16, env.height) })
    }

    // Pointing reads nothing and redraws nothing; synchronised hover follows one moment.
    await load(page, ctx.url, { prefs: { detailOptions: { allowance: { sync: true } } } })
    await openAllowance(page)
    await page.sleep(600)
    const before = await page.eval(`(() => { window.__lines = [...document.querySelectorAll('.osb-graph-line')]; window.__d = window.__lines.map(l => l.getAttribute('d')); window.__mut = 0; new MutationObserver(m => { for (const r of m) if (r.target.closest?.('.osb-graph-area') && [...r.addedNodes, ...r.removedNodes].some(n => n.nodeType === 1 && !n.matches?.('.osb-graph-cross, .osb-graph-pt'))) window.__mut++ }).observe(document.body, { childList: true, subtree: true }); return osb.historyCalls() })()`)
    const g = await page.eval(box(".osb-pop .osb-graph svg"))
    let tipId
    let tipSame = true
    for (let i = 0; i <= 40; i++) {
      await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + (g.w * i) / 40, y: g.y + g.h / 2 })
      await page.sleep(16)
      const id = await page.eval(`(() => { const t = document.querySelector('.osb-tip'); if (!t) return null; t.__id ??= Math.random(); return t.__id })()`)
      if (id !== null) tipSame &&= tipId === undefined || tipId === id
      if (id !== null) tipId = id
    }
    // Inside the graph again (the sweep ended at its edge, where the pointer leaves it).
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + g.w * 0.7, y: g.y + g.h / 2 })
    await page.sleep(80)
    const synced = await page.eval(`[...document.querySelectorAll('.osb-pop .osb-graph')].map(gr => !!gr.querySelector('.osb-graph-cross'))`)
    const after = await page.eval(`({ calls: osb.historyCalls(), sameLines: [...document.querySelectorAll('.osb-graph-line')].every((l, i) => l === window.__lines[i] && l.getAttribute('d') === window.__d[i]), mutations: window.__mut })`)
    results.pointing = { historyReads: after.calls - before, sameLines: after.sameLines, mutations: after.mutations, oneTooltip: tipSame, synchronised: synced }
    if (after.calls !== before) failures.push(`pointing: ${after.calls - before} history reads`)
    if (!after.sameLines || after.mutations > 0) failures.push("pointing: graph lines were redrawn")
    if (!tipSame) failures.push("pointing: the tooltip was rebuilt")
    if (!synced.every(Boolean)) failures.push(`synchronised hover: ${JSON.stringify(synced)}`)
    await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
    return { pass: failures.length === 0, results, failures }
  },
}
