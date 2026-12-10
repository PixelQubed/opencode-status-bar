// The Providers tab's CLI usage controls: one switch for every CLI, a switch per CLI found, nothing for a CLI that is not
// installed (Developer mode lists it), and the Claude Code bridge's command shown on request, inside its row at every
// scale, without writing anything into Claude Code. Switching changes only the server part's switches.
// The allowance popover shows separate Codex pools and an Antigravity count with no invented share or unit.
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

const bridgeStatus = (reason, state = "none", timing = false) => `osb.set({ sources: [{
  id: "cli:claude-code", tier: "tool", providerID: "cli-claude-code", state: ${JSON.stringify(state)},
  reason: ${JSON.stringify(reason)}, okAt: osb.time(),
  ${timing ? `bridge: { invokedAt: osb.time() - 60_000, deliveredAt: osb.time() - 60_000, observedAt: osb.time() - 240_000 },` : ""}
}] })`

const statusRow = `document.querySelector('[data-setting="source-cli:claude-code"]')`
const writerButton = `document.querySelector('[data-setting="bridge-writer"] button')`

async function checkConfiguredBridge(page, url, command, failures) {
  await load(page, url, { width: 1100, height: 900, page: "settings" })
  await openTab(page, "Providers")
  await page.eval(`osb.set({ sourceSettings: { endpoints: false, cli: true, cliOff: [], bridge: ${JSON.stringify(command)} } }); ${bridgeStatus("bridge-awaiting")}`)
  await page.waitFor(`(${statusRow})?.textContent.includes("No invocation receipt")`)
  const awaiting = await page.eval(`({ text: (${statusRow})?.textContent, setup: document.body.innerText.includes("set this command as statusLine"), hasUpgrade: !!${writerButton} })`)
  if (awaiting.setup || awaiting.hasUpgrade) failures.push("a configured bridge waiting for the first receipt shows installation or upgrade instructions")
  const before = await page.eval("osb.sourceCalls().prepareBridge")
  await page.eval(click("Claude Code Status Line"))
  await page.waitFor("!!document.querySelector('.osb-bridge-command')")
  const copy = await page.eval(rows)
  if (copy.command !== command || await page.eval("osb.sourceCalls().prepareBridge") !== before) failures.push("showing a configured command prepared a writer or changed the command")

  await page.eval(bridgeStatus("bridge-legacy"))
  await page.waitFor(`(${writerButton})?.textContent.trim() === "Upgrade writer"`)
  await page.eval(`(${writerButton}).click()`)
  await page.waitFor(`document.body.innerText.includes("Writer prepared. Keep using the saved command.")`)
  const upgraded = await page.eval(rows)
  const calls = await page.eval("osb.sourceCalls().prepareBridge")
  if (calls !== before + 1 || upgraded.command !== command) failures.push("explicit upgrade did not prepare exactly one writer at the same command")

  const statuses = {}
  for (const [reason, state, message] of [
    ["bridge-no-windows", "none", "without eligible plan windows"],
    ["bridge-receipt-unreadable", "error", "invocation receipt could not be read"],
    ["bridge-write-failed", "error", "could not save the usage figures"],
    ["bridge-redisplayed", "ok", "redisplayed an earlier observation"],
  ]) {
    await page.eval(bridgeStatus(reason, state, true))
    await page.waitFor(`(${statusRow})?.textContent.includes(${JSON.stringify(message)})`)
    const status = await page.eval(`(${statusRow})?.textContent`)
    statuses[reason] = status
    if (!status?.includes("Last recorded invocation") || !status?.includes("Last figure observed") || status.includes("Read successfully")) {
      failures.push(`${reason} should display distinct invocation and observation ages: ${status}`)
    }
  }
  return { awaiting, calls, sameCommand: upgraded.command === command, statuses }
}

const allowanceCard = '.osb-pop .osb-win:not(.osb-combined)'
const readCards = `[...document.querySelectorAll(${JSON.stringify(allowanceCard)})].map(card => ({
  label: card.querySelector('.osb-win-head b')?.innerText.trim(),
  details: [...card.querySelectorAll('.osb-meta')].filter(line => line.getClientRects().length).map(line => line.innerText.trim()),
  text: card.innerText.trim(),
  shareVisual: !!card.querySelector('.osb-meter, .osb-win-gauge, .osb-graph, .osb-spark'),
}))`

async function showAllowance(page, url, providerID, name, windows) {
  await load(page, url, { width: 1100, height: 900 })
  await page.eval(`(() => {
    const observedAt = osb.time() - 60_000
    osb.set({ providers: [{
      providerID: ${JSON.stringify(providerID)}, name: ${JSON.stringify(name)}, defaultName: ${JSON.stringify(name)},
      windows: ${JSON.stringify(windows)}.map(reading => ({
        observedAt, source: "local-tool", basis: "reported", fields: [], ...reading,
      })),
      observedAt, balances: [], accountKey: "", others: 0, active: true, installed: true,
    }] })
  })()`)
  const trigger = `document.querySelector('button[data-widget="allowance:${providerID}"]')`
  await page.waitFor(`!!${trigger}`)
  await page.eval(`${trigger}.click()`)
  await page.waitFor(`!!document.querySelector(${JSON.stringify(allowanceCard)})`)
  return page.eval(readCards)
}

export default {
  name: "cli",
  description: "CLI usage controls, the Claude Code bridge command, and Codex and Antigravity allowance details",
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
    results.configuredBridge = await checkConfiguredBridge(page, ctx.url, results["1100px"].shown.command, failures)

    const codex = await showAllowance(page, ctx.url, "cli-codex", "Codex CLI", [
      { id: "codex:standard:primary", kind: "five-hour", scope: "standard:primary", windowSeconds: 18_000, usedPercent: 32 },
      { id: "codex:priority:primary", kind: "five-hour", scope: "priority:primary", windowSeconds: 18_000, usedPercent: 32 },
    ])
    const codexLabels = codex.map(card => card.label).sort()
    if (codexLabels.length !== 2 || codexLabels[0] !== "5-hour · priority" || codexLabels[1] !== "5-hour · standard") {
      failures.push(`equal-duration Codex pools should both be named, found ${JSON.stringify(codexLabels)}`)
    }

    const antigravity = await showAllowance(page, ctx.url, "cli-antigravity", "Antigravity CLI", [
      { id: "antigravity:gemini:weekly", kind: "weekly", scope: "weekly_gemini", windowSeconds: 604_800, remaining: 137 },
    ])
    const amount = antigravity.find(card => card.label === "Weekly · Gemini")
    if (!amount || !amount.details.includes("Reported amount remaining · 137")) {
      failures.push(`Antigravity should show the Gemini count with no unit, found ${JSON.stringify(antigravity)}`)
    }
    if (amount && (amount.shareVisual || amount.text.includes("%"))) {
      failures.push(`amount-only Antigravity should have no share graphic or percent, found ${JSON.stringify(amount)}`)
    }
    results.allowances = { codex, antigravity }
    return { pass: failures.length === 0, results, failures }
  },
}
