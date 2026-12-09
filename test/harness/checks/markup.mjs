// Markup: every detail view the bar opens, and the Detail View settings' preview, render the same HTML as a baseline
// build in the same scripted scenes. For refactoring, where the views must not change: run with
// `run.mjs markup --baseline <ref>`. Without a baseline it records each view's markup and its hash only.
import { createHash } from "node:crypto"
import { writeFileSync } from "node:fs"
import { load, openTab } from "./lib.mjs"

/** Scenes: preferences that change what the views draw (layouts, graph styles, options, Developer mode). */
const SCENES = [
  { name: "default", prefs: {} },
  { name: "developer", prefs: { developer: true } },
  { name: "combined", prefs: { detailOptions: { allowance: { layout: "combined" } } } },
  { name: "stacked", prefs: { detailOptions: { allowance: { layout: "stacked" } } } },
  { name: "sparkline", prefs: { detailOptions: { allowance: { graph: "sparkline" } } } },
  { name: "segments", prefs: { detailOptions: { allowance: { graph: "segments" }, context: { graph: "segments" } } } },
  {
    name: "options",
    prefs: {
      detailOptions: {
        allowance: { display: "left", reset: "countdown", summary: false, legend: false, icon: false },
        tokens: { share: true, reasoning: false, cost: false },
        branch: { files: false, lines: false },
        context: { tokens: false, compactions: false },
      },
    },
  },
]

/**
 * Markup with what differs between two loads of the same build taken out: generated ids (and references to them)
 * become their order of appearance.
 */
function normalised(html) {
  const ids = new Map()
  const idOf = raw => {
    if (!ids.has(raw)) ids.set(raw, `id${ids.size}`)
    return ids.get(raw)
  }
  return html
    .replace(/\b(id|for|aria-controls|aria-labelledby|aria-describedby|aria-owns)="([^"]*)"/g, (_, k, v) => `${k}="${v.split(/\s+/).map(idOf).join(" ")}"`)
    .replace(/url\(#([^)]+)\)/g, (_, v) => `url(#${idOf(v)})`)
    .replace(/href="#([^"]+)"/g, (_, v) => `href="#${idOf(v)}"`)
}

/** Every view the bar opens in one scene: each button in each widget slot, opened and closed in turn. */
async function capture(page, url, scene) {
  // Every widget on, in a window wide enough that none moves to the "…" menu, so every kind of view opens.
  await load(page, url, { prefs: scene.prefs, width: 3200 })
  await page.eval(`osb.setPrefs({ widgets: osb.prefs().widgets.map(w => ({ ...w, on: true })) })`)
  await page.sleep(400)
  const count = await page.eval(`document.querySelectorAll('.osb-slot[data-slot] [role=button], .osb-slot[data-slot] button').length`)
  const views = {}
  for (let i = 0; i < count; i++) {
    const name = await page.eval(`(() => {
      const b = document.querySelectorAll('.osb-slot[data-slot] [role=button], .osb-slot[data-slot] button')[${i}]
      if (!b) return null
      const slot = b.closest('.osb-slot').dataset.slot
      b.click()
      return slot + ' · ' + (b.getAttribute('aria-label') ?? b.textContent.trim()).slice(0, 40)
    })()`)
    if (!name) continue
    await page.sleep(400)
    const html = await page.eval(`document.querySelector('.osb-pop')?.outerHTML ?? null`)
    if (html !== null) views[name] = normalised(html)
    // Close it again, the same way it opened.
    await page.eval(`document.querySelectorAll('.osb-slot[data-slot] [role=button], .osb-slot[data-slot] button')[${i}]?.click()`)
    await page.sleep(300)
  }
  await page.eval(`osb.page("settings")`)
  await page.sleep(300)
  await openTab(page, "Detail View")
  await page.sleep(600)
  const preview = await page.eval(`document.querySelector('.osb-dv-preview')?.outerHTML ?? null`)
  if (preview !== null) views["settings · Detail View preview"] = normalised(preview)
  return views
}

const hash = s => createHash("sha256").update(s).digest("hex").slice(0, 12)

export default {
  name: "markup",
  description: "Detail views and the Detail View preview render the same HTML as the baseline in the same scenes",
  async run(page, ctx) {
    const failures = []
    const results = {}
    const dump = {}
    for (const scene of SCENES) {
      const head = await capture(page, ctx.url, scene)
      results[scene.name] = { views: Object.keys(head).length, hashes: Object.fromEntries(Object.entries(head).map(([k, v]) => [k, hash(v)])) }
      dump[scene.name] = { head }
      if (Object.keys(head).length < 16) failures.push(`${scene.name}: only ${Object.keys(head).length} views opened`)
      if (!ctx.baselineUrl) continue
      const base = await capture(page, ctx.baselineUrl, scene)
      dump[scene.name].baseline = base
      for (const name of new Set([...Object.keys(head), ...Object.keys(base)])) {
        if (head[name] === base[name]) continue
        if (head[name] === undefined || base[name] === undefined) {
          failures.push(`${scene.name} · ${name}: opened in ${head[name] === undefined ? "the baseline only" : "this build only"}`)
          continue
        }
        let at = 0
        while (at < head[name].length && head[name][at] === base[name][at]) at++
        failures.push(`${scene.name} · ${name}: differs at ${at}: baseline "${base[name].slice(Math.max(0, at - 60), at + 60)}" this build "${head[name].slice(Math.max(0, at - 60), at + 60)}"`)
      }
      results[scene.name].compared = true
    }
    writeFileSync(ctx.file("markup-views.json"), JSON.stringify(dump, null, 1))
    return { pass: failures.length === 0, failures, results }
  },
}
