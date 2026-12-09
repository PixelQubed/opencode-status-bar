// A window's graph whatever its figures: the chosen style is drawn for a window the server part has no history for
// (its period empty, with the reason), for a stale window with history (that history, without a projection) and for
// a window whose period has ended (the style's empty area). Only the share styles draw the share as a bar, and never for
// a window that has reset since it was seen: that one is expired, its share unknown (not full), its last figure not shown.
import { load, openAllowance } from "./lib.mjs"

const HOUR = 3_600_000
const DAY = 24 * HOUR
// In the harness's Anthropic provider: the 5-hour window live without history, the weekly window last seen two days ago
// (stale, with history), the Fable weekly window reset since it was seen.
const scene = `(() => {
  const t = osb.time()
  osb.withoutHistory(["5h"])
  osb.set({ providers: osb.providers().map(p => p.providerID !== "anthropic" ? p : { ...p, windows: p.windows.map(w =>
    w.id === "7d" ? { ...w, observedAt: t - 2 * ${DAY} }
    : w.id === "7d_fable" ? { ...w, observedAt: t - 2 * ${DAY}, resetsAt: t - ${HOUR} }
    : w) }) })
})()`
const cards = `[...document.querySelectorAll('.osb-pop .osb-win:not(.osb-combined)')].map(c => ({
  name: c.querySelector('.osb-win-head b')?.textContent.trim(),
  graph: !!c.querySelector('.osb-graph'),
  drawn: !!c.querySelector('.osb-graph-line, .osb-graph-fill, .osb-graph-col'),
  projection: !!c.querySelector('.osb-graph-projection'),
  spark: !!c.querySelector('.osb-spark'),
  sparkLine: !!c.querySelector('.osb-spark .osb-graph-line'),
  bar: !!c.querySelector('.osb-meter, .osb-win-gauge'),
  why: c.querySelector('.osb-why')?.textContent.trim() ?? null,
  summary: c.querySelector('.osb-summary')?.textContent.trim() ?? null,
  badge: c.querySelector('.osb-win-head .osb-badge')?.textContent.trim() ?? null,
  figure: c.querySelector('.osb-win-head > span[data-point], .osb-win-head > span:last-child')?.textContent.trim() ?? null,
}))`

const STYLES = ["area", "line", "columns", "sparkline", "meter", "segments"]

export default {
  name: "graphs",
  description: "The chosen graph style is drawn for a window without history, a stale one and an ended one",
  async run(page, ctx) {
    const results = {}
    const failures = []
    for (const style of STYLES) {
      await load(page, ctx.url, { width: 1400, height: 900, prefs: { detailOptions: { allowance: { graph: style } } } })
      await page.eval(scene)
      await page.sleep(200)
      await openAllowance(page)
      await page.sleep(700)
      const r = await page.eval(cards)
      results[style] = r
      if (style === "sparkline") await page.shot(ctx.file(`graphs-${style}.png`))
      if (style === "area") await page.shot(ctx.file(`graphs-${style}.png`))
      const card = name => r.find(c => c.name === name)
      const none = card("5-hour"), stale = card("Weekly"), ended = card("Weekly · Fable")
      if (!none || !stale || !ended) { failures.push(`${style}: expected three window cards, found ${r.map(c => c.name).join(", ")}`); continue }
      const f = (name, what) => failures.push(`${style}, ${name}: ${what}`)
      // Expired, stale and current are told apart, and an expired window says nothing of its share now.
      if (ended.badge !== "Expired") f("ended", `badged "${ended.badge}", not Expired`)
      if (stale.badge !== "Stale") f("stale", `badged "${stale.badge}", not Stale`)
      if (/\d/.test(ended.figure ?? "")) f("ended", `shows a share for a window that is over: "${ended.figure}"`)
      if (!/\d/.test(stale.figure ?? "") || !/\d/.test(none.figure ?? "")) f("current", "a current window's figure is missing")
      if (ended.projection || ended.summary) f("ended", "projects or reads a pace from a window that is over")
      if (style === "meter" || style === "segments") {
        for (const [name, c] of [["no history", none], ["stale", stale]]) if (!c.bar) f(name, "no share bar")
        if (ended.bar) f("ended", "draws a share bar for a window that is over")
        continue
      }
      const over = style !== "sparkline"
      for (const [name, c] of [["no history", none], ["stale", stale], ["ended", ended]]) {
        if (c.bar) f(name, "drawn as a share bar, not as the chosen style")
        if (over ? !c.graph : !c.spark) f(name, `no ${style} drawn`)
      }
      if (over ? none.drawn : none.sparkLine) f("no history", "draws a line or area with no history to draw it from")
      if (!none.why) f("no history", "no reason given for the empty graph")
      if (over ? !stale.drawn : !stale.sparkLine) f("stale", "its recorded history is not drawn")
      if (stale.projection) f("stale", "projects from a stale figure")
      if (stale.summary) f("stale", `says where a stale figure's pace leads: "${stale.summary}"`)
      if (over ? ended.drawn : ended.sparkLine) f("ended", "draws a period that has ended")
    }
    return { pass: failures.length === 0, results, failures }
  },
}
