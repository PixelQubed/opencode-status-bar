// The bar while figures change width, frame by frame, at window widths where it has to give way. Passes when no frame
// paints the bar overflowing (cells cut off at its edge): every fit lands before the browser paints.
import { load, shareAll } from "./lib.mjs"

const WIDTHS = [760, 560, 470]

export default {
  name: "fit",
  description: "No frame of the bar painted overflowing while figures change width",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const width of WIDTHS) {
      await load(page, ctx.url, { width, height: 600 })
      await page.sleep(300)
      await page.eval(`(() => { window.__f = []; const tick = () => { const gs = [...document.querySelectorAll('.osb-bar .osb-group')]; window.__f.push(gs.reduce((s, g) => s + Math.max(0, g.scrollWidth - g.clientWidth), 0)); requestAnimationFrame(tick) }; requestAnimationFrame(tick) })()`)
      const steps = { oneDigit: shareAll(9, 1), threeDigits: shareAll(100, 2), twoDigits: shareAll(57, 3), settingsReset: "osb.resetPrefs()" }
      const r = {}
      for (const [name, js] of Object.entries(steps)) {
        await page.eval("window.__f = []")
        await page.eval(js)
        await page.sleep(500)
        const frames = await page.eval("window.__f")
        r[name] = { frames: frames.length, overflowFrames: frames.filter(o => o > 0).length, worst: Math.max(0, ...frames) }
        if (r[name].overflowFrames > 0) failures.push(`${width}px ${name}: ${r[name].overflowFrames} frames overflowing by up to ${r[name].worst}px`)
      }
      results[width] = r
    }
    return { pass: failures.length === 0, results, failures }
  },
}
