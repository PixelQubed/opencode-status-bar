// Renderer cost of fixed scenarios, from Chromium's own counters (CDP Performance.getMetrics, thread time): main-thread
// task time per event, with script, layout and style. Each scenario runs `reps` times on a fresh page; the median is
// reported. Work that recurs while the user does something else (ticks, figures, pointing, resizing) must take at most
// half a 60 FPS frame; a settings change, the user's own action, at most one frame. Run against a baseline with
// `run.mjs perf --baseline <ref>` (see README.md).
import { gc, load, metrics, newFigures, openAllowance, openTab } from "./lib.mjs"

/** The most a recurring event may take, in ms of main-thread time: half a 60 FPS frame. */
export const BUDGET_MS = 8
/** The most a settings change may take: one 60 FPS frame. */
export const SETTING_BUDGET_MS = 16.7

async function measure(page, events, fn) {
  const a = await metrics(page)
  await fn()
  await page.sleep(150)
  const b = await metrics(page)
  const ms = k => ((b[k] - a[k]) * 1000) / events
  const round = n => Math.round(n * 100) / 100
  return { perEvent: round(ms("TaskDuration")), script: round(ms("ScriptDuration") + ms("DevToolsCommandDuration")), layout: round(ms("LayoutDuration")), style: round(ms("RecalcStyleDuration")), layouts: (b.LayoutCount - a.LayoutCount) / events }
}

async function once(page, url) {
  const r = {}
  await load(page, url)
  await page.send("Performance.enable", { timeDomain: "threadTicks" })
  // What driving the page costs by itself: an evaluation that does nothing, and a pointer move over nothing. Events
  // are reported net of these.
  r.evalOverhead = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval("void 0"); await page.sleep(60) } })
  r.moveOverhead = await measure(page, 30, async () => { for (let i = 0; i < 30; i++) { await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 3 + (i % 2), y: 3 }); await page.sleep(16) } })
  // The bar alone: countdown ticks (its 15 s interval) and new figures.
  r.idleTick = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval(`osb.now(${(i + 1) * 15000})`); await page.sleep(60) } })
  r.figuresClosed = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval(newFigures(i)); await page.sleep(60) } })
  // Resizing the window, one width per frame, 1400 to 500 px (the fit).
  r.resizeFrame = await measure(page, 61, async () => { for (let i = 0; i <= 60; i++) { await page.viewport(1400 - i * 15, 900); await page.sleep(16) } })
  await page.viewport(1400, 900)
  await page.sleep(300)
  // The allowance view open: its first render, the clock (every second while a view is open), new figures, pointing.
  r.open = await measure(page, 1, async () => { await openAllowance(page); await page.sleep(500) })
  r.openTick = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval(`osb.now(${200000 + (i + 1) * 1000})`); await page.sleep(60) } })
  r.figuresOpen = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval(newFigures(i)); await page.sleep(60) } })
  const g = await page.eval(`(() => { const s = document.querySelector('.osb-pop .osb-graph svg'); if (!s) return null; const b = s.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height } })()`)
  if (g) r.pointerMove = await measure(page, 121, async () => { for (let i = 0; i <= 120; i++) { await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + (g.w * i) / 120, y: g.y + g.h / 2 }); await page.sleep(16) } await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 }) })
  await openAllowance(page)
  await page.sleep(300)
  // Opening and closing the view thirty times: time per cycle and what is left afterwards.
  await gc(page)
  const before = await metrics(page)
  r.openClose = await measure(page, 30, async () => { for (let i = 0; i < 30; i++) { await openAllowance(page); await page.sleep(100); await openAllowance(page); await page.sleep(100) } })
  await page.sleep(400)
  await gc(page)
  const after = await metrics(page)
  r.openClose.leftNodes = after.Nodes - before.Nodes
  r.openClose.leftListeners = after.JSEventListeners - before.JSEventListeners
  // A setting changed ten times, as a slider drag does, on the Widgets tab and (where there is one) the Detail View tab.
  for (const [tab, change] of [
    ["Widgets", i => `osb.setPrefs({ widgetOptions: { ...osb.prefs().widgetOptions, allowance: { ...(osb.prefs().widgetOptions?.allowance ?? {}), length: ${30 + i * 4} } } })`],
    ["Detail View", i => `osb.setPrefs({ detailOptions: { ...(osb.prefs().detailOptions ?? {}), allowance: { chartHeight: ${40 + i * 4} } } })`],
  ]) {
    await load(page, url, { page: "settings" })
    await page.send("Performance.enable", { timeDomain: "threadTicks" })
    if (!(await openTab(page, tab))) continue
    await page.sleep(600)
    r[`setting${tab.replace(" ", "")}`] = await measure(page, 10, async () => { for (let i = 0; i < 10; i++) { await page.eval(change(i)); await page.sleep(60) } })
  }
  return r
}

/** Recurring events, held to half a frame, and settings changes, held to one. */
export const RECURRING = ["idleTick", "figuresClosed", "resizeFrame", "openTick", "figuresOpen", "pointerMove"]
export const SETTINGS = ["settingWidgets", "settingDetailView"]

export async function bench(page, url, reps) {
  const runs = []
  for (let i = 0; i < reps; i++) runs.push(await once(page, url))
  const out = {}
  for (const key of Object.keys(runs[0])) {
    const values = runs.map(r => r[key]).filter(Boolean)
    const med = k => {
      const s = values.map(v => v[k]).filter(n => typeof n === "number").sort((a, b) => a - b)
      return s.length ? s[Math.floor(s.length / 2)] : undefined
    }
    out[key] = Object.fromEntries(Object.keys(values[0]).map(k => [k, med(k)]))
    out[key].runs = values.map(v => v.perEvent)
  }
  // Net of what driving the page costs: evaluations for the scripted events, pointer moves for pointing.
  for (const key of Object.keys(out)) {
    if (key.endsWith("Overhead")) continue
    const over = key === "pointerMove" ? out.moveOverhead.perEvent : key === "resizeFrame" ? 0 : out.evalOverhead.perEvent
    out[key].net = Math.max(0, Math.round((out[key].perEvent - over) * 100) / 100)
  }
  return out
}

export default {
  name: "perf",
  description: `Main-thread time per event for fixed scenarios; recurring events within ${BUDGET_MS} ms, settings changes within ${SETTING_BUDGET_MS} ms`,
  async run(page, ctx) {
    const head = await bench(page, ctx.url, ctx.reps)
    const results = { head }
    if (ctx.baselineUrl) results.baseline = await bench(page, ctx.baselineUrl, ctx.reps)
    const failures = []
    for (const key of RECURRING) if (head[key] && head[key].net > BUDGET_MS) failures.push(`${key}: ${head[key].net} ms per event (budget ${BUDGET_MS} ms)`)
    for (const key of SETTINGS) if (head[key] && head[key].net > SETTING_BUDGET_MS) failures.push(`${key}: ${head[key].net} ms per change (budget ${SETTING_BUDGET_MS} ms)`)
    if (head.openClose && (head.openClose.leftNodes > 0 || head.openClose.leftListeners > 0)) failures.push(`openClose: ${head.openClose.leftNodes} nodes and ${head.openClose.leftListeners} listeners left`)
    return { pass: failures.length === 0, results, failures }
  },
}
