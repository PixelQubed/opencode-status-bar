// A widget's own size: one widget made larger or smaller changes that widget's type and height only. Every other
// widget keeps its size, and the bar is as tall as its largest widget needs, so no cell is cut off.
import { load } from "./lib.mjs"

const snap = `(() => {
  const bar = document.querySelector('.osb-bar').getBoundingClientRect()
  const cells = Object.fromEntries([...document.querySelectorAll('.osb-bar .osb-cell[data-widget]')].map(c => {
    const r = c.getBoundingClientRect()
    return [c.dataset.widget, { h: Math.round(r.height * 10) / 10, fs: parseFloat(getComputedStyle(c).fontSize), top: r.top, bottom: r.bottom }]
  }))
  return { bar: { h: Math.round(bar.height * 10) / 10, top: bar.top, bottom: bar.bottom }, cells }
})()`
const sized = (id, scale) => `osb.setPrefs({ widgetOptions: { ...osb.prefs().widgetOptions, ${JSON.stringify(id)}: { ...(osb.prefs().widgetOptions[${JSON.stringify(id)}] ?? {}), scale: ${scale} } } })`

export default {
  name: "sizes",
  description: "A widget's own size changes that widget only; the bar fits its largest widget",
  async run(page, ctx) {
    const results = {}
    const failures = []
    await load(page, ctx.url, { width: 1600, height: 600 })
    await page.sleep(300)
    const base = (results.default = await page.eval(snap))
    const ids = Object.keys(base.cells)
    if (!ids.includes("context") || ids.length < 3) failures.push(`expected the context widget and others in the bar, found ${ids.join(", ")}`)
    for (const [name, scale, grows] of [["larger", 130, true], ["smaller", 85, false]]) {
      await page.eval("osb.resetPrefs()")
      await page.eval(sized("context", scale))
      await page.sleep(300)
      const r = (results[name] = await page.eval(snap))
      await page.shot(ctx.file(`sizes-${name}.png`))
      const own = r.cells.context
      const was = base.cells.context
      if (grows ? !(own.fs > was.fs && own.h > was.h) : !(own.fs < was.fs && own.h <= was.h)) failures.push(`${name}: the context widget is ${own.fs}px type, ${own.h}px tall (was ${was.fs}px, ${was.h}px)`)
      for (const id of ids.filter(id => id !== "context")) {
        const c = r.cells[id], b = base.cells[id]
        if (!c) continue
        if (c.fs !== b.fs || c.h !== b.h) failures.push(`${name}: ${id} changed to ${c.fs}px type, ${c.h}px tall (was ${b.fs}px, ${b.h}px)`)
      }
      if (grows && !(r.bar.h > base.bar.h)) failures.push(`${name}: the bar did not make room for its largest widget (${r.bar.h}px)`)
      if (!grows && r.bar.h !== base.bar.h) failures.push(`${name}: a smaller widget changed the bar's height to ${r.bar.h}px (was ${base.bar.h}px)`)
      for (const [id, c] of Object.entries(r.cells)) if (c.top < r.bar.top - 0.5 || c.bottom > r.bar.bottom + 0.5) failures.push(`${name}: ${id} is cut off by the bar`)
    }
    await page.eval("osb.resetPrefs()")
    return { pass: failures.length === 0, results, failures }
  },
}
