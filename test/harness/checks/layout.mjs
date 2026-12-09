// The Detail View tab's layout at the settings column widths OpenCode and Wide Mode give it, and the other tabs in a
// widened column. Wide Mode is emulated by its contract's own rule (test/harness/index.html: a page carrying
// `data-wide-mode` takes the width a check sets); its real stylesheet in a Desktop window is a separate, manual check
// (docs/qualification.md).
import { box, load, openTab } from "./lib.mjs"

const OPTIONS_MIN = 380
const GAP = 24
const COLUMNS = [
  { name: "opencode-column" },
  { name: "wide-780", wide: 780 },
  { name: "wide-900", wide: 900 },
  { name: "wide-900-view-480", wide: 900, prefs: { detailDefaults: { width: 480 } } },
  { name: "wide-1200", wide: 1200 },
  { name: "wide-1200-light", wide: 1200, scheme: "light" },
]

export default {
  name: "layout",
  description: "Detail View options beside a sticky preview where the column has room, stacked otherwise; Wide Mode opt-in",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const c of COLUMNS) {
      await load(page, ctx.url, { width: 1600, height: 900, page: "settings", wide: c.wide, prefs: c.prefs, scheme: c.scheme })
      await openTab(page, "Detail View")
      await page.sleep(600)
      const r = {
        optIn: await page.eval(`!!document.querySelector('[data-wide-mode]')`),
        beside: await page.eval(`document.querySelector('.osb-dv').hasAttribute('data-beside')`),
        grid: await page.eval(box(".osb-dv")),
        view: await page.eval(box(".osb-dv-view")),
        opts: await page.eval(box(".osb-dv-opts")),
        preview: await page.eval(box(".osb-dv-preview")),
        pop: await page.eval(box(".osb-dv-preview .osb-pop")),
        sideways: await page.eval(`(() => { const m = document.querySelector('.osb-h-main'); return m.scrollWidth - m.clientWidth })()`),
      }
      await page.shot(ctx.file(`layout-${c.name}.png`))
      const fits = r.grid.w >= OPTIONS_MIN + GAP + r.pop.w
      if (!r.optIn) failures.push(`${c.name}: the page carries no data-wide-mode`)
      if (r.beside !== fits) failures.push(`${c.name}: ${r.beside ? "side by side" : "stacked"} with a ${r.grid.w}px column and a ${r.pop.w}px preview`)
      if (r.sideways > 0) failures.push(`${c.name}: the page scrolls sideways by ${r.sideways}px`)
      const fixed = c.prefs?.detailDefaults?.width
      if (fixed && r.pop.w !== fixed) failures.push(`${c.name}: the preview is ${r.pop.w}px, its view ${fixed}px`)
      if (r.beside) {
        if (!(r.preview.x >= r.opts.right && r.view.x === r.opts.x)) failures.push(`${c.name}: the preview is not to the right of the options`)
        await page.eval(`document.querySelector('.osb-h-main').scrollTop = 600`)
        await page.sleep(200)
        r.scrolled = { preview: await page.eval(box(".osb-dv-preview")), opts: await page.eval(box(".osb-dv-opts")) }
        if (r.scrolled.preview.y < 0 || r.scrolled.preview.y > 60) failures.push(`${c.name}: the preview did not stay in view (top at ${r.scrolled.preview.y}px)`)
        await page.shot(ctx.file(`layout-${c.name}-scrolled.png`))
        const g = await page.eval(box(".osb-dv-preview .osb-graph svg"))
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + g.w * 0.4, y: g.y + g.h / 2 })
        await page.sleep(120)
        r.hover = await page.eval(`({ cross: !!document.querySelector('.osb-dv-preview .osb-graph-cross'), tip: !!document.querySelector('.osb-tip') })`)
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
        if (!r.hover.cross || !r.hover.tip) failures.push(`${c.name}: no hover in the preview`)
      } else if (!(r.view.bottom <= r.preview.y && r.preview.bottom <= r.opts.y)) failures.push(`${c.name}: stacked, but not View, preview, options in that order`)
      results[c.name] = r
    }
    // Inactive tabs: their rows stay in the page for the host's settings search, the Detail View preview draws only while
    // its tab is shown, a row the search marks brings its tab forward, and the arrow keys move between tabs.
    {
      await load(page, ctx.url, { width: 1400, height: 900, page: "settings" })
      const state = `({ tab: document.querySelector('[role=tab][aria-selected=true]')?.textContent.trim(), previewDrawn: !!document.querySelector('.osb-dv-preview .osb-pop .osb-win, .osb-dv-preview .osb-pop .osb-graph'), detailRow: !!document.querySelector('#osb-panel-detail [data-setting=detail-view]') })`
      const r = { start: await page.eval(state) }
      await openTab(page, "Detail View")
      await page.sleep(400)
      r.shown = await page.eval(state)
      await openTab(page, "Providers")
      await page.sleep(300)
      r.hiddenAgain = await page.eval(state)
      await page.eval(`(() => { document.querySelector('#osb-panel-detail [data-setting=detail-override-width]').setAttribute('data-search-target', '') })()`)
      await page.sleep(400)
      r.searched = await page.eval(state)
      await page.eval(`document.querySelectorAll('[data-search-target]').forEach(e => e.removeAttribute('data-search-target'))`)
      await page.eval(`document.querySelector('[role=tab][aria-selected=true]').focus()`)
      await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 })
      await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 })
      await page.sleep(300)
      r.arrowRight = await page.eval(`({ ...${state}, focused: document.activeElement?.getAttribute('role') === 'tab' && document.activeElement.getAttribute('aria-selected') === 'true' })`)
      results.inactiveTabs = r
      if (r.start.previewDrawn) failures.push("inactive tabs: the Detail View preview draws while its tab is hidden")
      if (!r.start.detailRow) failures.push("inactive tabs: the Detail View rows are not in the page while hidden (settings search)")
      if (!r.shown.previewDrawn) failures.push("inactive tabs: the preview is not drawn when its tab is shown")
      if (r.hiddenAgain.previewDrawn) failures.push("inactive tabs: the preview stays drawn after leaving its tab")
      if (r.searched.tab !== "Detail View" || !r.searched.previewDrawn) failures.push(`inactive tabs: a search mark on a Detail View row left the page on ${r.searched.tab}`)
      if (r.arrowRight.tab !== "Providers" || !r.arrowRight.focused) failures.push(`inactive tabs: ArrowRight from Detail View went to ${r.arrowRight.tab}`)
    }

    // The other tabs in a widened column: native rows stretch, nothing leaves its panel.
    await load(page, ctx.url, { width: 1800, height: 1000, page: "settings", wide: 1400 })
    for (const tab of ["Widgets", "Providers", "Advanced"]) {
      await openTab(page, tab)
      await page.sleep(400)
      const r = await page.eval(`(() => { const panel = [...document.querySelectorAll('[role=tabpanel]')].find(p => !p.hidden && p.getBoundingClientRect().width > 100); const pr = panel.getBoundingClientRect(); const outside = [...panel.querySelectorAll('*')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > pr.right + 1 || r.left < pr.left - 1) }).length; const m = document.querySelector('.osb-h-main'); return { panel: Math.round(pr.width), outside, sideways: m.scrollWidth - m.clientWidth } })()`)
      results[`wide-1400-${tab}`] = r
      if (r.outside > 0 || r.sideways > 0) failures.push(`${tab} at 1400px: ${r.outside} elements outside the panel, ${r.sideways}px sideways`)
      await page.shot(ctx.file(`layout-wide-1400-${tab}.png`))
    }
    return { pass: failures.length === 0, results, failures }
  },
}
