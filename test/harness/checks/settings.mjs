// Changing settings: every change shows by the next frame, writes the store once it settles (not at each step of a
// drag), and leaves the page as it was (the selected tab, its scroll, the focused control, the nodes already drawn).
// The figures changing while the user edits, and the providers the preview draws changing under it (as on first
// opening, when live figures replace the demonstration), never fail the page. The harness's store applies writes in
// place, as the host's does (main.tsx), which is what once kept changes from showing.
import { load, newFigures, openTab } from "./lib.mjs"

// Page errors, tab changes and node identity, recorded in the page.
const PROBE = `(() => {
  window.__set = { errors: [], tabs: [] }
  addEventListener("error", e => { if (!/ResizeObserver/.test(e.message)) window.__set.errors.push(String(e.error?.stack ?? e.message).slice(0, 300)) })
  addEventListener("unhandledrejection", e => window.__set.errors.push(String(e.reason?.stack ?? e.reason).slice(0, 300)))
  const selected = () => [...document.querySelectorAll(".osb-tab")].find(t => t.getAttribute("aria-selected") === "true")?.textContent.trim()
  let last = selected()
  new MutationObserver(() => { const now = selected(); if (now !== last) { window.__set.tabs.push(last + " > " + now); last = now } })
    .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-selected"] })
  window.__set.nodes = [".osb-panels", ".osb-dv", ".osb-dv-preview .osb-pop", ".osb-dv-opts .osb-opt[data-option=chartHeight] input"].map(s => document.querySelector(s))
  window.__set.scroller = (() => { let e = document.querySelector(".osb-panels"); while (e && !(/(auto|scroll)/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight)) e = e.parentElement; return e ?? document.scrollingElement })()
})()`

// Changes `steps` times, each followed by a frame; how long each took and whether it showed by that frame.
const changes = (kind, key, steps, between = "") => `(async () => {
  const frame = () => new Promise(r => requestAnimationFrame(() => r()))
  const row = () => document.querySelector('.osb-dv-opts .osb-opt[data-option=${key}]')
  const times = []
  let shown = 0
  for (let n = 0; n < ${steps}; n++) {
    ${between}
    const t = performance.now()
    let ok
    if (${JSON.stringify(kind)} === "range") {
      const i = row().querySelector("input[type=range]")
      const v = Number(i.min) + Number(i.step || 1) * ((n % 8) + 1)
      i.value = String(v)
      i.dispatchEvent(new Event("input", { bubbles: true }))
      ok = () => row().querySelector("output").textContent.includes(String(v))
    } else {
      const i = row().querySelector("input[role=switch]")
      const was = i.checked
      i.click()
      ok = () => row().querySelector("input[role=switch]").checked !== was
    }
    times.push(performance.now() - t)
    await frame()
    if (ok()) shown++
  }
  times.sort((a, b) => a - b)
  return { steps: ${steps}, shown, median: +times[times.length >> 1].toFixed(2), worst: +times[times.length - 1].toFixed(2) }
})()`

export default {
  name: "settings",
  description: "Settings changes show by the next frame, write once settled and keep the page as it was",
  async run(page, ctx) {
    const failures = []
    const results = {}
    await load(page, ctx.url, { width: 1400, height: 900, page: "settings" })
    await openTab(page, "Detail View")
    await page.sleep(400)
    await page.eval(PROBE)
    // Scrolled part way, with the slider focused, as a user dragging it would be.
    await page.eval(`(() => { window.__set.scroller.scrollTop = 200; document.querySelector(".osb-dv-opts .osb-opt[data-option=chartHeight] input").focus() })()`)
    const scrollBefore = await page.eval("window.__set.scroller.scrollTop")

    const writes = () => page.eval("osb.writes()")
    let before = await writes()
    results.drag = await page.eval(changes("range", "chartHeight", 30))
    results.drag.writesDuring = (await writes()) - before
    await page.sleep(600)
    results.drag.writesSettled = (await writes()) - before
    const stored = await page.eval(`osb.stored().detailOptions`)
    const shownValue = await page.eval(`Number(document.querySelector(".osb-dv-opts .osb-opt[data-option=chartHeight] input").value)`)
    results.drag.storedValue = Object.values(stored ?? {}).map(o => o.chartHeight).find(v => v !== undefined)
    if (results.drag.writesDuring !== 0) failures.push(`a drag wrote the store ${results.drag.writesDuring} times while it went on`)
    if (results.drag.writesSettled !== 1) failures.push(`a settled drag wrote the store ${results.drag.writesSettled} times, not once`)
    if (results.drag.storedValue !== shownValue) failures.push(`the store holds ${results.drag.storedValue}, the slider shows ${shownValue}`)
    results.drag.focusKept = await page.eval(`document.activeElement === window.__set.nodes[3]`)
    if (!results.drag.focusKept) failures.push("the dragged slider lost focus")

    results.switches = await page.eval(changes("bool", "markers", 10))
    // Edited while new figures arrive between the steps.
    results.withFigures = await page.eval(changes("range", "lineWidth", 12, `${newFigures(1)};`))
    for (const [name, r] of Object.entries({ drag: results.drag, switches: results.switches, withFigures: results.withFigures })) {
      if (r.shown !== r.steps) failures.push(`${name}: ${r.steps - r.shown} of ${r.steps} changes had not shown by the next frame`)
      if (r.median > 16.7) failures.push(`${name}: a change took ${r.median} ms (median), more than a frame`)
    }

    // A change still settling when the user moves to another tab: it stays, and is written.
    before = await writes()
    await page.eval(`(() => { const i = document.querySelector(".osb-dv-opts .osb-opt[data-option=chartHeight] input"); i.value = i.min; i.dispatchEvent(new Event("input", { bubbles: true })) })()`)
    await openTab(page, "Widgets")
    await page.sleep(600)
    await openTab(page, "Detail View")
    results.pendingAcrossTabs = { writes: (await writes()) - before, shown: await page.eval(`(() => { const i = document.querySelector(".osb-dv-opts .osb-opt[data-option=chartHeight] input"); return i.value === i.min })()`) }
    if (results.pendingAcrossTabs.writes !== 1 || !results.pendingAcrossTabs.shown) failures.push(`a change made before switching tabs: ${JSON.stringify(results.pendingAcrossTabs)}`)

    // The providers the preview draws change under it: they go, come back, and lose and regain a window.
    const providers = await page.eval("JSON.stringify(osb.providers())")
    await page.eval(`osb.set({ providers: [] })`)
    await page.sleep(200)
    await page.eval(`osb.set({ providers: ${providers} })`)
    await page.sleep(200)
    await page.eval(`osb.set({ providers: osb.providers().map(p => ({ ...p, windows: p.windows.slice(1) })) })`)
    await page.sleep(200)
    await page.eval(`osb.set({ providers: ${providers} })`)
    await page.sleep(300)
    results.providersChanged = await page.eval(`!!document.querySelector(".osb-dv-preview .osb-pop")`)
    if (!results.providersChanged) failures.push("the preview was gone after its providers changed")

    const state = await page.eval(`(() => ({
      errors: window.__set.errors,
      tabs: window.__set.tabs,
      remounted: window.__set.nodes.slice(0, 3).filter(n => n && !n.isConnected).length,
      scroll: window.__set.scroller.scrollTop,
    }))()`)
    results.page = state
    if (state.errors.length) failures.push(`page errors: ${state.errors.join(" | ")}`)
    const expected = ["Detail View > Widgets", "Widgets > Detail View"]
    if (JSON.stringify(state.tabs) !== JSON.stringify(expected)) failures.push(`tab changes ${JSON.stringify(state.tabs)}, expected only the two the check made`)
    if (state.remounted) failures.push(`${state.remounted} of the page's parts were drawn again`)
    if (Math.abs(state.scroll - scrollBefore) > 1) failures.push(`the page scrolled from ${scrollBefore} to ${state.scroll}`)
    return { pass: failures.length === 0, results, failures }
  },
}
