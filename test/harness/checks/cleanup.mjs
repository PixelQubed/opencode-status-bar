// Resource cleanup: opening and closing views, switching settings tabs and the settings page, and hiding the bar leave
// nothing behind. Passes when DOM nodes and event listeners return to where they were (after garbage collection) and
// the plugin's ledgers hold no more timers, listeners, observers, channels or subscriptions than before.
import { gc, load, metrics, openAllowance, openTab } from "./lib.mjs"

const total = snapshot => Object.values(snapshot).reduce((sum, counts) => sum + Object.values(counts).reduce((a, b) => a + b, 0), 0)

export default {
  name: "cleanup",
  description: "Views, settings tabs and the bar release what they hold",
  async run(page, ctx) {
    const results = {}
    const failures = []
    await load(page, ctx.url)
    await page.send("Performance.enable", { timeDomain: "threadTicks" })
    const settle = async () => {
      await page.sleep(500)
      await gc(page)
      const m = await metrics(page)
      return { nodes: m.Nodes, listeners: m.JSEventListeners, heapKB: Math.round(m.JSHeapUsedSize / 1024), held: total(await page.eval("osb.diagnostics()")) }
    }
    const compare = (name, a, b) => {
      const d = { nodes: b.nodes - a.nodes, listeners: b.listeners - a.listeners, heapKB: b.heapKB - a.heapKB, held: b.held - a.held }
      results[name] = { before: a, after: b, change: d }
      if (d.nodes > 0 || d.listeners > 0 || d.held > 0) failures.push(`${name}: ${d.nodes} nodes, ${d.listeners} listeners, ${d.held} held resources left behind`)
    }

    // Warm up once, so first-use caches do not count as left behind.
    await openAllowance(page)
    await page.sleep(300)
    await openAllowance(page)
    let a = await settle()
    for (let i = 0; i < 30; i++) {
      await openAllowance(page)
      await page.sleep(120)
      await openAllowance(page)
      await page.sleep(120)
    }
    compare("views opened and closed 30 times", a, await settle())

    await page.eval(`osb.page("settings")`)
    await page.sleep(500)
    await page.eval(`osb.page("session")`)
    a = await settle()
    for (let i = 0; i < 10; i++) {
      await page.eval(`osb.page("settings")`)
      await page.sleep(200)
      for (const tab of ["Detail View", "Providers", "Advanced", "Widgets"]) {
        await openTab(page, tab)
        await page.sleep(80)
      }
      await page.eval(`osb.page("session")`)
      await page.sleep(200)
    }
    compare("settings opened, every tab shown, closed, 10 times", a, await settle())

    // A view opened again while it is still closing stays open: the end of the closing animation does not close it.
    await page.eval(`osb.page("session")`)
    await page.sleep(300)
    await openAllowance(page)
    await page.sleep(200)
    await openAllowance(page)
    await page.sleep(30)
    await openAllowance(page)
    await page.sleep(600)
    const reopened = await page.eval("!!document.querySelector('.osb-pop')")
    results["opened again while closing"] = { open: reopened }
    if (!reopened) failures.push("opened again while closing: the view closed when the earlier closing animation ended")
    await openAllowance(page)
    await page.sleep(400)

    const shown = await page.eval("osb.diagnostics()")
    await page.eval("osb.setPrefs({ visible: false })")
    await page.sleep(300)
    const hidden = await page.eval("osb.diagnostics()")
    results["bar hidden"] = { shown, hidden }
    if (total(hidden.bar ?? {}) > 0) failures.push(`bar hidden: its ledger still holds ${JSON.stringify(hidden.bar)}`)
    return { pass: failures.length === 0, results, failures }
  },
}
