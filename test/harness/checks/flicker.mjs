// Frame recording of the allowance views while things change, with the history read slowed to 400 ms as an RPC to the
// server part can be. Passes when no frame draws a bar in place of a graph, and nothing of a view is rebuilt (removed
// and added again) by new figures, a clock tick, a setting or a settings reset: every layout updates in place.
import { load, newFigures, openAllowance, openTab, recorder } from "./lib.mjs"

const LAYOUTS = ["cards", "combined", "stacked"]

async function moments(page, where) {
  const out = {}
  const step = async (name, js) => {
    await page.eval("window.__rec.collect()")
    if (js) await page.eval(js)
    await page.sleep(900)
    out[name] = await page.eval("window.__rec.collect()")
  }
  await step("newFigures", newFigures(0))
  await step("newFigures2", newFigures(1))
  await step("tick", "osb.now(20000)")
  await step("setting", "osb.setPrefs({ detailOptions: { ...osb.prefs().detailOptions, allowance: { ...(osb.prefs().detailOptions.allowance ?? {}), chartHeight: 44 } } })")
  // Settings reset to their defaults, keeping the layout under test (in the same save: a reset alone would change it).
  void where
  await step("reset", `(() => { const layout = osb.prefs().detailOptions.allowance?.layout; osb.resetPrefs(layout ? { detailOptions: { allowance: { layout } } } : {}) })()`)
  return out
}

export default {
  name: "flicker",
  description: "No bar in place of a graph and no rebuilt view while figures, the clock or settings change",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const layout of LAYOUTS) {
      const prefs = layout === "cards" ? undefined : { detailOptions: { allowance: { layout } } }
      // The bar's own view, from opening it.
      await load(page, ctx.url, { prefs, historyDelay: 400 })
      await page.eval(recorder(".osb-pop"))
      await openAllowance(page)
      await page.sleep(900)
      const open = await page.eval("window.__rec.collect()")
      const view = { open, ...(await moments(page, "view")) }
      // The Detail View settings preview.
      await load(page, ctx.url, { prefs, historyDelay: 400, page: "settings" })
      await openTab(page, "Detail View")
      await page.sleep(900)
      await page.eval(recorder(".osb-dv-preview"))
      const preview = await moments(page, "settings")
      results[layout] = { view, preview }
      for (const [where, set] of Object.entries({ view, preview }))
        for (const [moment, r] of Object.entries(set)) {
          if (r.barFrames > 0) failures.push(`${layout} ${where} ${moment}: ${r.barFrames} frames drew a bar in place of a graph`)
          if (moment !== "open" && r.rebuilt > 0) failures.push(`${layout} ${where} ${moment}: rebuilt ${JSON.stringify(r.kinds)}`)
        }
    }
    return { pass: failures.length === 0, results, failures }
  },
}
