import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { spawn, spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { createClaudeBridge } from "../src/cli-host"
import { BRIDGE_FILE, BRIDGE_LOCK, BRIDGE_MAX_BYTES, BRIDGE_RECEIPT_FILE, BRIDGE_SCRIPT, claudeBridgeScript, parseBridge } from "../src/core/cli"

let fixture: string
let state: string
let bridge: ReturnType<typeof createClaudeBridge>
let script: string
const reset = 4_000_000_000
const day = 86_400
const twoWindows = {
  version: "2.1.334 private-extra",
  session_id: "fixture-private",
  transcript_path: "fixture-private",
  rate_limits: {
    five_hour: { used_percentage: 0, resets_at: reset, token: "fixture-private" },
    seven_day: { used_percentage: 58, resets_at: reset + day },
  },
}

beforeEach(() => {
  const parent = fileURLToPath(new URL("../.qualification/", import.meta.url))
  mkdirSync(parent, { recursive: true })
  fixture = mkdtempSync(join(parent, "status-bar-bridge-integrity-"))
  state = join(fixture, "opencode-status-bar")
  script = join(state, BRIDGE_SCRIPT)
  bridge = createClaudeBridge(() => state)
})
afterEach(() => rmSync(fixture, { recursive: true, force: true }))

function invoke(input: unknown, args: string[] = []) {
  const result = spawnSync("node", [script, ...args], { input: JSON.stringify(input), cwd: fixture, windowsHide: true, encoding: "utf8", timeout: 5_000 })
  expect(result.error).toBeUndefined()
  expect(result.stderr).toBe("")
  return result
}

describe("Claude status-line bridge", () => {
  test("inspection never installs a writer and explicit preparation is idempotent", async () => {
    expect((await bridge.inspect()).diagnostics).toEqual({ writer: "missing", sample: "missing", receipt: { state: "missing" } })
    expect(existsSync(state)).toBe(false)
    const command = await bridge.prepare()
    const before = statSync(script).mtimeMs
    expect(command).toBe(`node "${script.replace(/\\/g, "/")}"`)
    expect(await bridge.prepare()).toBe(command)
    expect(statSync(script).mtimeMs).toBe(before)
    expect((await bridge.inspect()).diagnostics).toEqual({ writer: "current", sample: "missing", receipt: { state: "missing" } })
  })

  test("a custom bridge script remains byte-identical even when preparation is requested", async () => {
    mkdirSync(state)
    writeFileSync(script, "// The user's existing writer\n")
    expect((await bridge.inspect()).diagnostics.writer).toBe("unrecognised")
    await expect(bridge.prepare()).rejects.toThrow("not a recognised generated writer")
    expect(readFileSync(script, "utf8")).toBe("// The user's existing writer\n")
    expect(readdirSync(state)).toEqual([BRIDGE_SCRIPT])
  })

  test("a command pointing to another state directory never installs or replaces a writer", async () => {
    await expect(bridge.prepare('node "/another-state/claude-statusline-bridge.mjs"')).rejects.toThrow("another state folder")
    expect(existsSync(state)).toBe(false)
    const command = await bridge.prepare()
    expect(await bridge.prepare(command)).toBe(command)
  })

  test("only explicit preparation recovers an old lock whose recognised owner is gone", async () => {
    const command = await bridge.prepare()
    const processFixture = spawnSync("node", ["-e", ""], { cwd: fixture, windowsHide: true })
    expect(processFixture.status).toBe(0)
    const lock = join(state, BRIDGE_LOCK)
    mkdirSync(lock)
    writeFileSync(join(lock, `owner-${processFixture.pid}-11111111-1111-4111-8111-111111111111`), "")
    const old = new Date(Date.now() - 60_000)
    utimesSync(lock, old, old)
    expect((await bridge.inspect()).diagnostics.lock).toBe("recoverable")
    expect(existsSync(lock)).toBe(true)
    expect(await bridge.prepare(command)).toBe(command)
    expect(existsSync(lock)).toBe(false)
    expect(invoke(twoWindows).status).toBe(0)
    expect((await bridge.inspect()).diagnostics.receipt).toMatchObject({ value: { outcome: "windows-written" } })
  })

  test("a live or unidentified lock is left intact", async () => {
    const command = await bridge.prepare()
    const lock = join(state, BRIDGE_LOCK)
    mkdirSync(lock)
    const marker = `owner-${process.pid}-11111111-1111-4111-8111-111111111111`
    writeFileSync(join(lock, marker), "")
    const old = new Date(Date.now() - 60_000)
    utimesSync(lock, old, old)
    expect((await bridge.inspect()).diagnostics.lock).toBe("unresolved")
    expect(await bridge.prepare(command)).toBe(command)
    expect(readdirSync(lock)).toEqual([marker])
    rmSync(join(lock, marker))
    utimesSync(lock, old, old)
    expect((await bridge.inspect()).diagnostics.lock).toBe("unresolved")
    expect(await bridge.prepare(command)).toBe(command)
    expect(existsSync(lock)).toBe(true)
  })

  test("a real Node invocation with gateway-only data reports no eligible windows and no output", async () => {
    await bridge.prepare()
    const result = invoke({ ...twoWindows, rate_limits: { spend_limit: { used_percentage: 25 } } })
    expect(result.status).toBe(0)
    expect(result.stdout).toBe("")
    expect(await bridge.read()).toBeUndefined()
    const resultState = (await bridge.inspect()).diagnostics
    expect(resultState.writer).toBe("current")
    expect(resultState.sample).toBe("missing")
    expect(resultState.receipt).toMatchObject({ state: "readable", value: { outcome: "no-eligible-windows" } })
    expect(readFileSync(join(state, BRIDGE_RECEIPT_FILE), "utf8")).not.toContain("fixture-private")
  })

  test("redisplay does not refresh the sample and a changed five-hour value cannot refresh weekly", async () => {
    await bridge.prepare()
    expect(invoke(twoWindows).stdout).toBe("")
    const sampled = await bridge.inspect()
    expect(sampled.diagnostics.receipt).toMatchObject({ state: "readable", value: { outcome: "windows-written" } })
    expect(sampled.text).not.toContain("fixture-private")
    expect(sampled.text).not.toContain("private-extra")
    const before = parseBridge(sampled.text!)
    expect(before.format).toBe("observed")
    expect(before.windows.map(w => [w.usedPercent, w.resetsAt])).toEqual([[0, reset * 1000], [58, (reset + day) * 1000]])

    expect(invoke(twoWindows).stdout).toBe("")
    const same = await bridge.inspect()
    const redisplayed = parseBridge(same.text!)
    expect(redisplayed.at).toBe(before.at)
    expect(redisplayed.selectedAt).toBeGreaterThan(before.selectedAt!)
    expect(redisplayed.windows).toEqual(before.windows)
    expect(same.diagnostics.receipt).toMatchObject({ state: "readable", value: { outcome: "redisplayed" } })
    expect(invoke({}).stdout).toBe("")
    expect(await bridge.read()).toBe(same.text)
    expect((await bridge.inspect()).diagnostics.receipt).toMatchObject({ state: "readable", value: { outcome: "no-eligible-windows" } })

    invoke({ ...twoWindows, rate_limits: { ...twoWindows.rate_limits, five_hour: { used_percentage: 5, resets_at: reset } } })
    const changed = parseBridge((await bridge.read())!)
    expect(changed.windows.map(w => w.usedPercent)).toEqual([5, 58])
    expect(changed.windows[0]!.observedAt).toBeGreaterThan(before.windows[0]!.observedAt)
    expect(changed.windows[1]!.observedAt).toBe(before.windows[1]!.observedAt)
    expect(readdirSync(state).sort()).toEqual([BRIDGE_FILE, BRIDGE_RECEIPT_FILE, BRIDGE_SCRIPT].sort())
  })

  test("disjoint deliveries reveal only the latest status line's fields, including redisplay", async () => {
    await bridge.prepare()
    invoke({ rate_limits: { five_hour: twoWindows.rate_limits.five_hour } })
    const first = parseBridge((await bridge.read())!)
    expect(first.windows.map(window => window.scope)).toEqual(["five_hour"])
    invoke({ rate_limits: { seven_day: twoWindows.rate_limits.seven_day } })
    const second = parseBridge((await bridge.read())!)
    expect(second.windows.map(window => window.scope)).toEqual(["seven_day"])
    expect(second.selectedAt).toBeGreaterThan(first.selectedAt!)
    invoke({})
    expect(parseBridge((await bridge.read())!)).toEqual(second)
    invoke({ rate_limits: { five_hour: twoWindows.rate_limits.five_hour } })
    const again = await bridge.inspect()
    expect(again.diagnostics.receipt).toMatchObject({ value: { outcome: "redisplayed" } })
    expect(parseBridge(again.text!).windows).toEqual(first.windows)
  })

  test("a write failure and a failure to diagnose are independently visible", async () => {
    await bridge.prepare()
    mkdirSync(join(state, BRIDGE_FILE))
    expect(invoke(twoWindows).status).toBe(0)
    expect((await bridge.inspect()).diagnostics).toMatchObject({ sample: "unreadable", receipt: { state: "readable", value: { outcome: "write-failed" } } })
    rmSync(join(state, BRIDGE_FILE), { recursive: true })
    rmSync(join(state, BRIDGE_RECEIPT_FILE))
    mkdirSync(join(state, BRIDGE_RECEIPT_FILE))
    expect(invoke(twoWindows).status).toBe(0)
    expect((await bridge.inspect()).diagnostics).toMatchObject({ sample: "readable", receipt: { state: "unreadable" } })
    expect(parseBridge((await bridge.read())!).windows).toHaveLength(2)
  })

  test("legacy snapshots remain parseable and explicitly distinguish the legacy receipt clock", () => {
    const at = Date.now()
    expect(parseBridge(JSON.stringify({ v: 1, at, rate_limits: twoWindows.rate_limits }))).toMatchObject({
      format: "legacy", at, reason: "ok",
    })
  })

  test("the explicit chained command receives the same stdin and controls stdout and exit code", async () => {
    await bridge.prepare()
    const renderer = join(fixture, "renderer.mjs")
    writeFileSync(renderer, "import { readFileSync } from 'node:fs'; process.stdout.write(readFileSync(0)); process.exitCode = 7\n")
    const result = invoke(twoWindows, ["--then", "node", `"${renderer}"`])
    expect(result.status).toBe(7)
    expect(result.stdout).toBe(JSON.stringify(twoWindows))
    expect((await bridge.inspect()).diagnostics.sample).toBe("readable")
  })

  test("overlapping writer processes keep a complete snapshot containing one invocation's fields", async () => {
    await bridge.prepare()
    const run = (data: unknown) => new Promise<number | null>((resolve, reject) => {
      const child = spawn("node", [script], { cwd: fixture, stdio: ["pipe", "ignore", "ignore"], windowsHide: true })
      child.on("error", reject)
      child.on("exit", resolve)
      child.stdin.end(JSON.stringify(data))
    })
    expect(await Promise.all([
      run({ rate_limits: { five_hour: { used_percentage: 12, resets_at: reset } } }),
      run({ rate_limits: { seven_day: { used_percentage: 36, resets_at: reset + day } } }),
    ])).toEqual([0, 0])
    const selected = parseBridge((await bridge.read())!).windows.map(w => w.usedPercent)
    expect(selected).toHaveLength(1)
    expect([12, 36]).toContain(selected[0]!)
    expect(existsSync(join(state, BRIDGE_LOCK))).toBe(false)
  })
})

test("the generated writer fits the bounded loader", () => {
  expect(Buffer.byteLength(claudeBridgeScript())).toBeLessThan(BRIDGE_MAX_BYTES)
})
