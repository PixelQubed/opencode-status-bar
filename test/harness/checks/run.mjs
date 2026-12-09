#!/usr/bin/env node
// Runs the harness checks. See README.md beside this file.
//
//   node test/harness/checks/run.mjs [check ...] [--reps 3] [--baseline <git ref>] [--scales 1.25,1.5,1.75]
//                                    [--url http://127.0.0.1:28968/] [--cdp <port>]
//
// Checks: hover, flicker, fit, layout, settings, cleanup, perf, markup ("all" runs every one; with none named, every one but perf and markup).
// Starts what it needs and is not already running: the harness's Vite server (extracting the Desktop's stylesheet first
// if it never was) and a headless Chromium with its own profile; stops what it started. Results and captures go to
// .qualification/checks/<time>/ (git-ignored). Exit code 1 when a check fails.
import { spawn, spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { launch } from "./browser.mjs"
import { connect } from "./cdp.mjs"

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, "..", "..", "..")
const ALL = ["hover", "flicker", "fit", "layout", "settings", "sizes", "graphs", "cli", "cleanup", "perf", "markup"]

const argv = process.argv.slice(2)
const flag = (name, fallback) => {
  const i = argv.indexOf(`--${name}`)
  return i >= 0 ? argv.splice(i, 2)[1] : fallback
}
const url = flag("url", "http://127.0.0.1:28968/")
const cdpPort = flag("cdp")
const reps = Number(flag("reps", "3"))
const baseline = flag("baseline")
const scales = (flag("scales", "") ?? "").split(",").filter(Boolean).map(Number)
const named = argv.filter(a => !a.startsWith("--"))
const checks = named.includes("all") ? ALL : named.length ? named : ALL.filter(c => c !== "perf" && c !== "markup")
for (const c of checks) if (!ALL.includes(c)) throw new Error(`Unknown check "${c}"; checks are ${ALL.join(", ")}`)

const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)
const out = join(root, ".qualification", "checks", stamp)
mkdirSync(out, { recursive: true })
const stops = []
const reachable = async u => fetch(u).then(r => r.ok, () => false)

/** The harness's Vite server for a checkout, unless one already answers at `at`. */
async function serve(checkout, at, port) {
  if (await reachable(at)) return
  if (!existsSync(join(checkout, ".qualification", "harness", "host"))) {
    const r = spawnSync(process.execPath, [join(checkout, "test", "harness", "extract-host.mjs")], { cwd: checkout, stdio: "inherit" })
    if (r.status !== 0) throw new Error("Could not extract the Desktop stylesheet: is OpenCode Desktop installed? (OPENCODE_ASAR names another install.)")
  }
  const vite = spawn(process.execPath, [join(checkout, "node_modules", "vite", "bin", "vite.js"), "--config", "test/harness/vite.config.ts", ...(port ? ["--port", String(port)] : [])], { cwd: checkout, stdio: "ignore", windowsHide: true })
  stops.push(() => vite.kill())
  const end = Date.now() + 30000
  while (Date.now() < end) {
    if (await reachable(at)) return
    await new Promise(r => setTimeout(r, 300))
  }
  throw new Error(`The harness did not start at ${at}`)
}

/**
 * A baseline harness: the ref's source with this checkout's harness (so both answer the same scripted scene and
 * controls), in a temporary worktree under .worktrees that shares this checkout's dependencies and extracted host
 * files through links. Removed afterwards, links first, so nothing they point to is touched.
 */
async function baselineHarness(ref) {
  // Under the primary checkout's .worktrees, whichever worktree this runs from.
  const common = spawnSync("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: root, encoding: "utf8" }).stdout.trim()
  const dir = join(dirname(common), ".worktrees", "qual-baseline")
  if (existsSync(dir)) throw new Error(`${dir} exists: remove it (git worktree remove) before a baseline run`)
  const add = spawnSync("git", ["worktree", "add", "--detach", dir, ref], { cwd: root, encoding: "utf8" })
  if (add.status !== 0) throw new Error(`git worktree add failed: ${add.stderr}`)
  const links = [join(dir, "node_modules"), join(dir, ".qualification", "harness")]
  stops.push(() => {
    for (const link of links) if (existsSync(link)) unlinkSync(link)
    spawnSync("git", ["worktree", "remove", "--force", dir], { cwd: root })
  })
  for (const f of readdirSync(join(root, "test", "harness"))) if (f !== "checks") cpSync(join(root, "test", "harness", f), join(dir, "test", "harness", f), { recursive: true })
  mkdirSync(join(dir, ".qualification"), { recursive: true })
  symlinkSync(join(root, "node_modules"), links[0], "junction")
  symlinkSync(join(root, ".qualification", "harness"), links[1], "junction")
  const at = "http://127.0.0.1:28969/"
  await serve(dir, at, 28969)
  return at
}

const summary = { stamp, url, reps, baseline: baseline ?? null, checks: {} }
let failed = false
try {
  await serve(root, url)
  const baselineUrl = baseline && checks.some(c => c === "perf" || c === "markup") ? await baselineHarness(baseline) : undefined
  const browsers = [{ scale: 0, port: cdpPort ? Number(cdpPort) : undefined }, ...scales.map((scale, i) => ({ scale, port: undefined, index: i }))]
  for (const b of browsers) {
    const port = b.port ?? 9400 + (b.index ?? -1) + 1
    if (!b.port) stops.push((await launch(root, port, b.scale)).stop)
    const page = await connect(port)
    const suffix = b.scale ? `@${b.scale}` : ""
    // At a real display scale, only the hover check: it is the one that depends on device pixels.
    for (const name of b.scale ? checks.filter(c => c === "hover") : checks) {
      const check = (await import(pathToFileURL(join(here, `${name}.mjs`)).href)).default
      const started = Date.now()
      let result
      try {
        result = await check.run(page, { url, baselineUrl, reps, realScale: b.scale > 0, file: f => join(out, f.replace(/\.png$/, `${suffix.replace(".", "_")}.png`)) })
      } catch (error) {
        result = { pass: false, failures: [`error: ${error.message}`] }
      }
      const key = `${name}${suffix}`
      writeFileSync(join(out, `${key}.json`), JSON.stringify(result, null, 1))
      summary.checks[key] = { pass: result.pass, failures: result.failures, seconds: Math.round((Date.now() - started) / 1000) }
      failed ||= !result.pass
      console.log(`${result.pass ? "PASS" : "FAIL"}  ${key}  (${summary.checks[key].seconds} s)`)
      for (const f of result.failures ?? []) console.log(`      ${f}`)
    }
    page.close()
  }
} finally {
  for (const stop of stops.reverse()) {
    try {
      stop()
    } catch {}
  }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 1))
  console.log(`Results: ${out}`)
}
process.exit(failed ? 1 : 0)
