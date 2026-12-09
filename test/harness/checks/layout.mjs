// The Detail View tab's layout at the settings column widths OpenCode (in narrower windows too) and Wide Mode give it, and the other tabs in a
// widened column. Wide Mode is emulated by its contract's own rule (test/harness/index.html: a page carrying
// `data-wide-mode` takes the width a check sets); its real stylesheet in a Desktop window is a separate, manual check
// (docs/qualification.md).
import { box, load, openTab } from "./lib.mjs"

// The least the options column and the preview's scale may be side by side (OPTIONS_MIN, LEAST_SCALE in detail-settings.tsx).
const OPTIONS_MIN = 240
const LEAST_SCALE = 0.8
// Each case says what the column must give: the preview beside the options at its own size, beside them scaled down
// to fit, or stacked (a window too narrow for both). Without Wide Mode first: side by side must not need it.
const COLUMNS = [
  { name: "opencode-column", expect: "beside" },
  { name: "window-760", window: 760, expect: "beside" },
  { name: "window-680", window: 680, expect: "scaled" },
  { name: "window-560", window: 560, expect: "stacked" },
  { name: "wide-780", wide: 780, expect: "beside" },
  { name: "wide-900", wide: 900, expect: "beside" },
  { name: "wide-900-view-480", wide: 900, prefs: { detailDefaults: { width: 480 } }, expect: "beside" },
  { name: "wide-1200", wide: 1200, expect: "beside" },
  { name: "wide-1200-light", wide: 1200, scheme: "light", expect: "beside" },
]

// Option rows whose title and control overlap, and visible text cut short, in the options column and the View row.
const crowded = `(() => {
  const overlaps = [...document.querySelectorAll('.osb-dv-opts .osb-opt, .osb-dv-opts .osb-opts-scope')].filter(o => o.offsetParent).filter(o => {
    const kids = [...o.children].map(k => k.getBoundingClientRect()).filter(b => b.width > 0)
    return kids.some((p, a) => kids.some((q, b) => b > a && p.right > q.left + 1 && q.right > p.left + 1 && p.bottom > q.top + 1 && q.bottom > p.top + 1))
  }).map(o => o.textContent.trim().slice(0, 24))
  const cut = [...document.querySelectorAll('.osb-dv-opts *, .osb-dv-view *')].filter(e => e.offsetParent && !e.classList.contains('sr-only') && e.children.length === 0 && e.textContent.trim() && e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1).map(e => e.textContent.trim().slice(0, 24))
  const opts = document.querySelector('.osb-dv-opts').getBoundingClientRect()
  const outside = [...document.querySelectorAll('.osb-dv-opts *')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && (b.right > opts.right + 1 || b.left < opts.left - 1) }).length
  return { overlaps, cut, outside }
})()`

export default {
  name: "layout",
  description: "Detail View options beside a sticky preview with or without Wide Mode, scaled to fit, stacked only when too narrow",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const c of COLUMNS) {
      await load(page, ctx.url, { width: c.window ?? 1600, height: 900, page: "settings", wide: c.wide, prefs: c.prefs, scheme: c.scheme })
      await openTab(page, "Detail View")
      await page.sleep(600)
      const r = {
        optIn: await page.eval(`!!document.querySelector('[data-wide-mode]')`),
        beside: await page.eval(`document.querySelector('.osb-dv').hasAttribute('data-beside')`),
        scale: await page.eval(`Number(document.querySelector('.osb-dv-fit')?.dataset.scale ?? 1)`),
        grid: await page.eval(box(".osb-dv")),
        view: await page.eval(box(".osb-dv-view")),
        opts: await page.eval(box(".osb-dv-opts")),
        preview: await page.eval(box(".osb-dv-preview")),
        pop: await page.eval(box(".osb-dv-preview .osb-pop")),
        crowded: await page.eval(crowded),
        sideways: await page.eval(`(() => { const m = document.querySelector('.osb-h-main'); return m.scrollWidth - m.clientWidth })()`),
      }
      await page.shot(ctx.file(`layout-${c.name}.png`))
      const got = !r.beside ? "stacked" : r.scale < 1 ? "scaled" : "beside"
      if (!r.optIn) failures.push(`${c.name}: the page carries no data-wide-mode`)
      if (got !== c.expect) failures.push(`${c.name}: ${got} (scale ${r.scale}) with a ${r.grid.w}px column, expected ${c.expect}`)
      if (r.sideways > 0) failures.push(`${c.name}: the page scrolls sideways by ${r.sideways}px`)
      if (r.crowded.overlaps.length) failures.push(`${c.name}: titles and controls overlap in ${r.crowded.overlaps.join(", ")}`)
      if (r.crowded.cut.length) failures.push(`${c.name}: text cut short: ${r.crowded.cut.join(", ")}`)
      if (r.crowded.outside > 0) failures.push(`${c.name}: ${r.crowded.outside} elements outside the options column`)
      const fixed = c.prefs?.detailDefaults?.width
      if (fixed && Math.abs(r.pop.w - fixed * r.scale) > 1) failures.push(`${c.name}: the preview is ${r.pop.w}px, its view ${fixed}px at ${r.scale}`)
      if (r.beside) {
        if (r.scale < LEAST_SCALE) failures.push(`${c.name}: the preview is drawn at ${r.scale}, below ${LEAST_SCALE}`)
        if (r.opts.w < OPTIONS_MIN) failures.push(`${c.name}: the options column is ${r.opts.w}px, below ${OPTIONS_MIN}px`)
        if (!(r.preview.x >= r.opts.right && r.view.x === r.opts.x && r.preview.right <= r.grid.right + 12)) failures.push(`${c.name}: the preview is not to the right of the options, inside the list`)
        // Scrolled: the preview stays in view just below the page's sticky header, the options moving under it.
        await page.eval(`document.querySelector('.osb-h-main').scrollTop = 400`)
        await page.sleep(200)
        r.scrolled = { head: await page.eval(box(".osb-h-head")), preview: await page.eval(box(".osb-dv-preview")), opts: await page.eval(box(".osb-dv-opts")) }
        const below = r.scrolled.preview.y - r.scrolled.head.bottom
        if (below < 0 || below > 24) failures.push(`${c.name}: scrolled, the preview's top is ${below}px from the header's bottom`)
        await page.shot(ctx.file(`layout-${c.name}-scrolled.png`))
        const g = await page.eval(box(".osb-dv-preview .osb-graph svg"))
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + g.w * 0.3, y: g.y + g.h / 2 })
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: g.x + g.w * 0.4, y: g.y + g.h / 2 })
        await page.sleep(120)
        r.hover = await page.eval(`({ cross: !!document.querySelector('.osb-dv-preview .osb-graph-cross'), tip: !!document.querySelector('.osb-tip') })`)
        await page.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 2, y: 2 })
        if (!r.hover.cross || !r.hover.tip) failures.push(`${c.name}: no hover in the preview`)
      } else if (!(r.view.bottom <= r.preview.y && r.preview.bottom <= r.opts.y)) failures.push(`${c.name}: stacked, but not View, preview, options in that order`)
      results[c.name] = r
    }
    // A window shorter than the preview: scrolled through the options, the preview's foot comes into view and stays
    // there (it sticks higher, its top under the header), rather than staying out of view until the options end.
    {
      await load(page, ctx.url, { width: 1400, height: 560, page: "settings" })
      await openTab(page, "Detail View")
      await page.sleep(300)
      const feet = []
      for (const f of [0.3, 0.5, 0.7]) {
        await page.eval(`(() => { const m = document.querySelector(".osb-h-main"), g = document.querySelector(".osb-dv"); m.scrollTop += g.getBoundingClientRect().top - m.getBoundingClientRect().top + f_ * (g.offsetHeight - m.clientHeight) })()`.replace("f_", String(f)))
        await page.sleep(200)
        feet.push(await page.eval(`(() => { const m = document.querySelector(".osb-h-main").getBoundingClientRect(), p = document.querySelector(".osb-dv-preview").getBoundingClientRect(); return { taller: p.height > m.height - 100, foot: Math.round(m.bottom - p.bottom) } })()`))
      }
      results.shortWindow = feet
      if (!feet[0].taller) failures.push("short window: the preview fits, so this case checks nothing (make the window shorter)")
      for (const [i, s] of feet.entries()) if (s.foot < 0) failures.push(`short window, scrolled ${[30, 50, 70][i]} %: the preview's foot is ${-s.foot}px out of view`)
      await page.shot(ctx.file("layout-short-window.png"))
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
