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
  await step("tick", "osb.now(osb.time() + 1000)")
  await step("setting", "osb.setPrefs({ detailOptions: { ...osb.prefs().detailOptions, allowance: { ...(osb.prefs().detailOptions.allowance ?? {}), chartHeight: 44 } } })")
  // Settings reset to their defaults, keeping the layout under test (in the same save: a reset alone would change it).
  void where
  await step("reset", `(() => { const layout = osb.prefs().detailOptions.allowance?.layout; osb.resetPrefs(layout ? { detailOptions: { allowance: { layout } } } : {}) })()`)
  return out
}

/**
 * Account switches and an allowance reset. The change and the start of the recording are one evaluation, so the first
 * frame is the first drawn after the change. The other account's windows reset when the first's do, with other
 * shares: a view that kept the first account's periods would draw them at once.
 */
async function switches(page) {
  const out = {}
  const step = async (name, js) => {
    await page.eval(`(() => { window.__rec.collect(); ${js} })()`)
    await page.sleep(900)
    out[name] = await page.eval("window.__rec.collect()")
  }
  const account = (key, scale) =>
    `osb.set({ providers: osb.providers().map(p => { const ws = p.windows.map(w => ({ ...w, usedPercent: w.usedPercent === undefined ? undefined : Math.min(99, Math.max(1, Math.round(w.usedPercent * ${scale}))), observedAt: w.observedAt + 5000 })); return { ...p, accountKey: ${JSON.stringify(key)}, windows: ws, observedAt: Math.max(...ws.map(w => w.observedAt), p.observedAt ?? 0) } }) })`
  await step("accountA", account("a", 1))
  await step("accountB", account("b", 0.34))
  await step("backToA", account("a", 2.9))
  // The shown provider's earliest window resets: the clock passes its reset, and new figures begin its next period.
  await step(
    "allowanceReset",
    `(() => {
      const LEN = { "five-hour": 18e6, daily: 864e5, weekly: 6048e5 }
      const all = osb.providers()
      const shown = document.querySelector(".osb-pop h2")?.textContent
      const target = all.find(p => p.name === shown) ?? all[0]
      const first = target.windows.filter(w => w.resetsAt !== undefined).sort((a, b) => a.resetsAt - b.resetsAt)[0]
      const at = first.resetsAt + 60000
      osb.now(at)
      osb.set({ providers: all.map(p => ({ ...p, observedAt: at, windows: p.windows.map(w => w.id === first.id && p === target ? { ...w, usedPercent: 2, observedAt: at, resetsAt: w.resetsAt + (w.windowSeconds ? w.windowSeconds * 1000 : LEN[w.kind] ?? 18e6) } : { ...w, observedAt: at }) })) })
    })()`,
  )
  return out
}

export default {
  name: "flicker",
  description: "No bar in place of a graph, no rebuilt view and no other period's history while figures, the clock, settings or the account change, or an allowance resets",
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
      const view = { open, ...(await moments(page, "view")), ...(await switches(page)) }
      // The Detail View settings preview.
      await load(page, ctx.url, { prefs, historyDelay: 400, page: "settings" })
      await openTab(page, "Detail View")
      await page.sleep(900)
      await page.eval(recorder(".osb-dv-preview"))
      const preview = { ...(await moments(page, "settings")), ...(await switches(page)) }
      results[layout] = { view, preview }
      for (const [where, set] of Object.entries({ view, preview }))
        for (const [moment, r] of Object.entries(set)) {
          if (r.barFrames > 0) failures.push(`${layout} ${where} ${moment}: ${r.barFrames} frames drew a bar in place of a graph`)
          // A switch of account, or a reset, legitimately replaces a graph (by the room it keeps, then the new one).
          const replaces = ["open", "accountA", "accountB", "allowanceReset"].includes(moment)
          if (!replaces && r.rebuilt > 0) failures.push(`${layout} ${where} ${moment}: rebuilt ${JSON.stringify(r.kinds)}`)
          // Cards: the first frame after a switch to an account not read yet draws no graph (no other account's periods),
          // and the last draws every one; after the reset, the reset window waits and then draws its new period.
          if (layout === "cards" && ["accountA", "accountB"].includes(moment)) {
            if (r.first?.includes("G")) failures.push(`${layout} ${where} ${moment}: the first frame drew a graph from before the switch (${r.first})`)
            if (r.last?.includes("W") || !r.last?.includes("G")) failures.push(`${layout} ${where} ${moment}: the last frame is ${r.last}`)
          }
          if (layout === "cards" && moment === "allowanceReset") {
            if (!r.first?.includes("W")) failures.push(`${layout} ${where} ${moment}: the reset window drew its ended period (${r.first})`)
            if (r.last?.includes("W") || !r.last?.includes("G")) failures.push(`${layout} ${where} ${moment}: the last frame is ${r.last}`)
          }
          if (moment === "backToA" && r.rebuilt > 0) failures.push(`${layout} ${where} ${moment}: rebuilt ${JSON.stringify(r.kinds)}`)
        }
    }
    return { pass: failures.length === 0, results, failures }
  },
}
