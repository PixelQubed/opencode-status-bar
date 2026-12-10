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

const scopeState = `(() => {
  const view = document.querySelector('.osb-pop')
  const select = view?.querySelector('select[aria-label="Usage scope"]')
  const card = view?.querySelector('.osb-win')
  const path = card?.querySelector('.osb-graph-line')?.getAttribute('d') ?? null
  return { key: select?.value ?? null, options: [...(select?.options ?? [])].map(o => [o.value, o.textContent]),
    busy: !!card?.querySelector('.osb-graph[aria-busy]'), firstY: path?.split(',')[1]?.split('H')[0] ?? null }
})()`
const requests = "import('/scene.ts').then(scene => scene.historyCalls.requests)"
const selectScope = key => `(() => {
  const select = document.querySelector('.osb-pop select[aria-label="Usage scope"]')
  select.value = ${JSON.stringify(key)}
  select.dispatchEvent(new Event('change', { bubbles: true }))
})()`
const changeScopeFigure = (key, share) => `(() => {
  const change = p => p.accountKey !== ${JSON.stringify(key)} ? p : {
    ...p, observedAt: p.observedAt + 2000,
    windows: p.windows.map(w => w.id === '5h' ? { ...w, observedAt: w.observedAt + 2000, usedPercent: ${share} } : w),
  }
  osb.set({ providers: osb.providers().map(p => p.providerID !== 'anthropic' ? p : { ...change(p), otherScopes: p.otherScopes.map(change) }) })
})()`

/** The scope selector in the real bar popover, with synthetic delayed replies that keep their dispatch binding. */
async function scopedHistory(page, url, failures) {
  await load(page, url, { prefs: { detailOptions: { allowance: { layout: "cards", graph: "line" } } }, historyDelay: 400 })
  await page.eval(`(() => {
    const providers = osb.providers()
    const anthropic = providers.find(p => p.providerID === 'anthropic')
    const fixture = (accountKey, share) => ({ ...anthropic, accountKey, account: 'Shared fixture',
      windows: anthropic.windows.map(w => ({ ...w, usedPercent: w.id === '5h' ? share : w.usedPercent })) })
    osb.set({ providers: providers.map(p => p === anthropic ? { ...fixture('scope-a', 22), otherScopes: [fixture('scope-b', 74)] } : p) })
  })()`)
  await openAllowance(page)
  await page.waitFor(`(${scopeState}).key === 'scope-a' && (${scopeState}).firstY !== null`)
  const a = await page.eval(scopeState)
  if (JSON.stringify(a.options) !== JSON.stringify([["scope-a", "Shared fixture · Scope 1"], ["scope-b", "Shared fixture · Scope 2"]])) {
    failures.push(`scoped popover: duplicate account labels did not get distinct choices (${JSON.stringify(a.options)})`)
  }

  const secondaryPending = await page.eval(`(() => { ${selectScope("scope-b")}; return ${scopeState} })()`)
  if (secondaryPending.key !== "scope-b" || !secondaryPending.busy || secondaryPending.firstY !== null) failures.push("scoped popover: the secondary scope showed another scope's graph while loading")
  await page.waitFor(`(${scopeState}).key === 'scope-b' && (${scopeState}).firstY !== null`)
  const b = await page.eval(scopeState)
  if (b.firstY === a.firstY) failures.push("scoped popover: the secondary scope rendered the primary scope's recorded series")

  await page.eval(selectScope("scope-a"))
  await page.waitFor(`(${scopeState}).key === 'scope-a' && (${scopeState}).firstY === ${JSON.stringify(a.firstY)}`)

  const before = await page.eval("osb.historyCalls()")
  await page.eval(`osb.historyDelay(1800); ${changeScopeFigure("scope-b", 98)}; ${selectScope("scope-b")}`)
  await page.waitFor(`${requests}.then(reads => reads.some(r => r.id > ${before} && r.providerID === 'anthropic' && r.accountKey === 'scope-b' && !r.completedAt))`)
  const olderB = (await page.eval(requests)).find(r => r.id > before && r.providerID === "anthropic" && r.accountKey === "scope-b").id

  await page.eval(`osb.historyDelay(80); ${changeScopeFigure("scope-a", 44)}; ${selectScope("scope-a")}`)
  await page.waitFor(`${requests}.then(reads => reads.some(r => r.id > ${olderB} && r.providerID === 'anthropic' && r.accountKey === 'scope-a' && r.completedAt))`)
  const settled = await page.eval(scopeState)
  if (settled.key !== "scope-a" || settled.firstY === null || settled.firstY === a.firstY || settled.firstY === b.firstY) {
    failures.push("scoped popover: the new primary-scope history did not render after switching back")
  }

  await page.eval(`(() => {
    const capture = { frames: [], running: true, startedAt: performance.now() }
    window.__scopeFrames = capture
    const tick = () => {
      if (!capture.running) return
      const frame = ${scopeState}
      capture.frames.push([frame.key, frame.firstY])
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })()`)
  await page.waitFor(`${requests}.then(reads => reads.some(r => r.id === ${olderB} && r.completedAt))`)
  await page.sleep(100)
  const reads = (await page.eval(requests)).filter(r => r.providerID === "anthropic")
  const late = reads.find(r => r.id === olderB)
  const latest = reads.find(r => r.id > olderB && r.accountKey === "scope-a")
  const { frames, startedAt, stoppedAt } = await page.eval("(() => { window.__scopeFrames.running = false; return { ...window.__scopeFrames, stoppedAt: performance.now() } })()")
  if (latest?.completedAt === undefined || !(late?.completedAt > latest.completedAt)) failures.push("scoped popover: the delayed secondary reply did not arrive after the new primary reply")
  if (!(late?.completedAt >= startedAt && late?.completedAt <= stoppedAt)) failures.push("scoped popover: frame recording did not cover the delayed reply")
  if (frames.length === 0 || frames.some(([key, y]) => key !== "scope-a" || y !== settled.firstY)) failures.push("scoped popover: the late secondary response altered a frame of the primary graph")
  return { initial: a, secondaryPending, secondary: b, settled, reads, frames: frames.length }
}

export default {
  name: "flicker",
  description: "No bar in place of a graph, no rebuilt view and no other period's history while figures, the clock, settings or the account change, or an allowance resets",
  async run(page, ctx) {
    const results = {}
    const failures = []
    try {
      results.scopedHistory = await scopedHistory(page, ctx.url, failures)
    } catch (error) {
      failures.push(`scoped popover: ${error.message}`)
    }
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
