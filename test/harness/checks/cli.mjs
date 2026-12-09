// The Providers tab's CLI usage controls: one switch for every CLI, a switch per CLI found, nothing for a CLI that is not
// installed (Developer mode lists it), and the Claude Code bridge's command shown on request, inside its row at every
// scale, without writing anything into Claude Code. Switching changes only the server part's switches.
import { load, openTab } from "./lib.mjs"

const rows = `(() => {
  const row = id => document.querySelector('[data-component="settings-row"][data-id="' + id + '"], #' + id)
  const all = [...document.querySelectorAll('[data-component="settings-row"]')]
  const byTitle = t => all.find(r => r.textContent.includes(t))
  const sw = r => r?.querySelector('input[role=switch]')
  const inside = (inner, outer) => { if (!inner || !outer) return null; const a = inner.getBoundingClientRect(), b = outer.getBoundingClientRect(); return a.left >= b.left - 0.5 && a.right <= b.right + 0.5 }
  const cli = byTitle("Automatically Retrieve CLI Usage")
  const bridge = byTitle("Claude Code Status Line")
  const code = bridge?.querySelector('.osb-bridge-command')
  return {
    cli: !!cli, cliOn: sw(cli)?.checked ?? null,
    codex: !!byTitle("Codex CLI"), codexOn: sw(byTitle("Codex CLI"))?.checked ?? null,
    antigravity: !!byTitle("Antigravity CLI"),
    claude: all.some(r => r.querySelector('[data-component="settings-row-title"], .osb-row-title')?.textContent.trim() === "Claude Code" || r.textContent.trim().startsWith("Claude CodeNot shared")),
    bridge: !!bridge, bridgeButton: bridge?.querySelector('button')?.textContent.trim() ?? null,
    command: code?.textContent.trim() ?? null,
    commandInside: inside(code, bridge),
    overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    gemini: all.some(r => /Gemini/.test(r.textContent)),
  }
})()`
const click = sel => `(() => { const all = [...document.querySelectorAll('[data-component="settings-row"]')]; const r = all.find(r => r.textContent.includes(${JSON.stringify(sel)})); const b = r?.querySelector('input[role=switch], button'); b?.click(); return !!b })()`

export default {
  name: "cli",
  description: "CLI usage switches, per-CLI switches and the Claude Code bridge command in the Providers tab",
  async run(page, ctx) {
    const failures = []
    const results = {}
    for (const width of [1100, 760]) {
      await load(page, ctx.url, { width, height: 900, page: "settings" })
      await openTab(page, "Providers")
      await page.sleep(300)
      const first = await page.eval(rows)
      const tag = `${width}px`
      if (!first.cli || first.cliOn !== true) failures.push(`${tag}: the CLI switch is missing or off by default`)
      if (!first.codex || !first.antigravity) failures.push(`${tag}: a found CLI has no row`)
      if (!first.bridge || first.bridgeButton !== "Show command") failures.push(`${tag}: the bridge row or its button is missing`)
      if (first.command !== null) failures.push(`${tag}: the bridge command shows before it is asked for`)
      await page.eval(click("Claude Code Status Line"))
      await page.sleep(200)
      const shown = await page.eval(rows)
      if (!shown.command?.includes("claude-statusline-bridge.mjs")) failures.push(`${tag}: the bridge command did not show`)
      if (shown.commandInside !== true) failures.push(`${tag}: the bridge command spills out of its row`)
      if (shown.overflow) failures.push(`${tag}: the page scrolls sideways`)
      if (shown.gemini) failures.push(`${tag}: a CLI that is not installed is listed`)
      results[tag] = { first, shown }
    }
    // Switching: a CLI off, then every CLI off, then on again; each is one call with only the switches.
    await load(page, ctx.url, { width: 1100, height: 900, page: "settings" })
    await openTab(page, "Providers")
    await page.sleep(300)
    await page.eval(click("Codex CLI"))
    await page.sleep(100)
    const off = await page.eval(rows)
    if (off.codexOn !== false || !off.codex) failures.push("a CLI switched off is no longer listed, or still on")
    await page.eval(click("Automatically Retrieve CLI Usage"))
    await page.sleep(100)
    const none = await page.eval(rows)
    if (none.codex || none.antigravity || none.bridge) failures.push("CLI rows stay while CLI usage is off")
    const calls = await page.eval("osb.sourceCalls()")
    const expected = JSON.stringify([{ cliOff: ["codex"] }, { cli: false }])
    if (JSON.stringify(calls.setSources.slice(-2)) !== expected) failures.push(`switch calls ${JSON.stringify(calls.setSources)}, expected ${expected}`)
    // Developer mode lists every CLI, the missing one included, with its reason.
    await page.eval(`osb.setPrefs({ developer: true }); osb.set({ sources: [{ id: "cli:claude-code", tier: "tool", providerID: "cli-claude-code", state: "none", reason: "not-installed", at: osb.time() }] })`)
    await page.sleep(200)
    const dev = await page.eval(`[...document.querySelectorAll('[data-component="settings-row"]')].some(r => r.textContent.includes("Claude Code") && r.textContent.includes("not installed"))`)
    if (!dev) failures.push("Developer mode does not list a CLI that is not installed")
    results.switching = { off, none, calls }
    return { pass: failures.length === 0, results, failures }
  },
}
