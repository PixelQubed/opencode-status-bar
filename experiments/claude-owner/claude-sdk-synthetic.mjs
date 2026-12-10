import assert from "node:assert/strict"
import { EventEmitter } from "node:events"
import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { performance } from "node:perf_hooks"
import { createInterface } from "node:readline"
import { PassThrough } from "node:stream"
import { pathToFileURL } from "node:url"

const [sdkDirectory, ownerModule] = process.argv.slice(2)
assert(sdkDirectory, "Pass the extracted official SDK directory and, optionally, the owner PoC module")
assert(process.permission, "Start Node with --permission and read-only allowances")
for (const scope of ["child", "net", "fs.read", "fs.write", "worker", "addon", "ffi", "wasi"]) {
  assert.equal(process.permission.has(scope), false, `Unexpected ${scope} permission`)
}
const sdkRoot = resolve(sdkDirectory)
const sdkVersion = JSON.parse(readFileSync(join(sdkRoot, "package.json"), "utf8")).version
assert.equal(sdkVersion, "0.3.301")

// The isolated Node process exposes no inherited user settings or credentials to the SDK.
const scratch = dirname(sdkRoot)
for (const key of Object.keys(process.env)) delete process.env[key]
Object.assign(process.env, {
  HOME: scratch,
  USERPROFILE: scratch,
  CLAUDE_CONFIG_DIR: join(scratch, "unused-config"),
  CLAUDE_CODE_SDK_READS_SESSION_STATE: "0",
})
const { startup } = await import(pathToFileURL(join(sdkRoot, "sdk.mjs")).href)
const createOwnedClaudeUsage = ownerModule
  ? (await import(pathToFileURL(resolve(ownerModule)).href)).createOwnedClaudeUsage
  : undefined
if (ownerModule) assert.equal(typeof createOwnedClaudeUsage, "function")

const observedAt = Date.parse("2026-12-10T12:00:00Z")
const limits = {
  five_hour: { utilization: 17, resets_at: "2026-12-10T15:00:00Z" },
  seven_day: { utilization: 42.5, resets_at: "2026-12-14T15:00:00Z" },
}
const session = {
  total_cost_usd: 0,
  total_api_duration_ms: 0,
  total_duration_ms: 0,
  total_lines_added: 0,
  total_lines_removed: 0,
  model_usage: {},
}
const account = { apiProvider: "firstParty" }
const allowedFrames = ["initialize", "get_usage", "get_usage"]
const seenFrames = []
const requestIds = new Set()
const fakeProcess = new EventEmitter()
fakeProcess.stdin = new PassThrough()
fakeProcess.stdout = new PassThrough()
fakeProcess.killed = false
fakeProcess.exitCode = null
function finishProcess(code, signal) {
  if (fakeProcess.exitCode !== null || fakeProcess.killed) return
  fakeProcess.exitCode = code
  fakeProcess.killed = signal !== null
  fakeProcess.stdout.end()
  fakeProcess.emit("exit", code, signal)
}
fakeProcess.kill = signal => {
  finishProcess(null, signal)
  return true
}
fakeProcess.stdin.once("end", () => finishProcess(0, null))

const input = createInterface({ input: fakeProcess.stdin, crlfDelay: Infinity })
input.on("line", line => {
  const frame = JSON.parse(line)
  assert.equal(frame.type, "control_request", "Unexpected non-control frame")
  assert.equal(frame.request.subtype, allowedFrames[seenFrames.length], "Unexpected control request")
  assert.equal(typeof frame.request_id, "string")
  assert(frame.request_id && !requestIds.has(frame.request_id), "Invalid or duplicate correlation ID")
  requestIds.add(frame.request_id)
  seenFrames.push(frame.request.subtype)
  let response
  if (frame.request.subtype === "initialize") {
    assert.deepEqual(frame.request.hooks ?? {}, {})
    assert.deepEqual(frame.request.sdkMcpServers ?? [], [])
    response = { commands: [], agents: [], output_style: "default", available_output_styles: [], models: [], account }
  } else {
    assert.deepEqual(frame.request, { subtype: "get_usage", skip_behaviors: true })
    const available = seenFrames.length === 2
    response = {
      session,
      subscription_type: available ? "pro" : null,
      rate_limits_available: available,
      rate_limits: available ? limits : null,
      behaviors: null,
    }
  }
  setImmediate(() => fakeProcess.stdout.write(`${JSON.stringify({
    type: "control_response",
    response: { subtype: "success", request_id: frame.request_id, response },
  })}\n`))
})

let spawnCalls = 0
let endInput
async function* idleInput() {
  await new Promise(resolve => { endInput = resolve })
}
const sentinel = join(scratch, "never-launched-claude")
assert.equal(existsSync(sentinel), false)
const startedAt = performance.now()
const startupHandle = await startup({
  initializeTimeoutMs: 1000,
  options: {
    cwd: scratch,
    env: { ...process.env },
    pathToClaudeCodeExecutable: sentinel,
    executable: "node",
    settingSources: [],
    persistSession: false,
    tools: [],
    mcpServers: {},
    strictMcpConfig: true,
    spawnClaudeCodeProcess(options) {
      assert.equal(++spawnCalls, 1)
      assert([options.command, ...options.args].includes(sentinel), "SDK must route only the fake executable")
      return fakeProcess
    },
  },
})
const query = startupHandle.query(idleInput())
function readUsage() {
  const deadline = AbortSignal.timeout(1000)
  return Promise.race([
    query.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }),
    new Promise((_, reject) => deadline.addEventListener("abort", () => reject(deadline.reason), { once: true })),
  ])
}
try {
  assert.deepEqual(seenFrames, ["initialize"])
  const startedRefreshAt = performance.now()
  let ownerChecks
  if (createOwnedClaudeUsage) {
    const binding = {}
    const owner = { binding, query, state: "idle" }
    const usage = createOwnedClaudeUsage(() => owner, () => observedAt, 1000)
    assert.equal(usage.peek(binding), undefined)
    assert.deepEqual(await usage.refresh({}), { status: "unavailable" })
    assert.deepEqual(seenFrames, ["initialize"])

    const initial = usage.refresh(binding)
    assert.equal(usage.refresh(binding), initial, "Duplicate owner refresh must coalesce")
    const result = await initial
    assert.equal(result.status, "ok")
    assert.deepEqual(result.snapshot.windows, Object.entries(limits).map(([id, value]) => ({
      id,
      usedPercent: value.utilization,
      resetsAt: Date.parse(value.resets_at),
      observedAt,
    })))
    assert.equal(result.snapshot.source, "claude-agent-sdk-experimental")
    assert.equal(result.snapshot.retrievedAt, observedAt)
    assert.equal(usage.peek(binding), result.snapshot)
    owner.state = "busy"
    assert.deepEqual(await usage.refresh(binding), { status: "unavailable" })
    owner.state = "retired"
    assert.equal(usage.peek(binding), undefined)
    ownerChecks = {
      coalescedOwnerReads: 2,
      unownedAndBusyReads: "unavailable, no frame",
      retiredCacheVisible: false,
      normalizedWindows: result.snapshot.windows.map(({ id, usedPercent }) => ({ id, usedPercent })),
    }
  } else {
    const raw = await readUsage()
    assert.equal(raw.rate_limits_available, true)
    assert.deepEqual(raw.rate_limits, limits)
    assert.equal(raw.behaviors, null)
  }
  const refreshMs = performance.now() - startedRefreshAt
  assert.deepEqual(seenFrames, ["initialize", "get_usage"])

  const raw = await readUsage()
  assert.equal(raw.rate_limits_available, false)
  assert.equal(raw.rate_limits, null)
  assert.equal(raw.behaviors, null)
  assert.deepEqual(seenFrames, allowedFrames)
  console.log(JSON.stringify({
    sdkVersion,
    node: process.version,
    platform: process.platform,
    transport: "in-memory using the public spawnClaudeCodeProcess override",
    spawnOverrideCalls: spawnCalls,
    allowedPermissions: ["restricted fs.read"],
    seenFrames,
    skipBehaviors: true,
    otherFrames: 0,
    ownerChecks,
    noLimitsControl: "successful, false availability and null limits",
    refreshMs: Number(refreshMs.toFixed(2)),
    totalMs: Number((performance.now() - startedAt).toFixed(2)),
  }, null, 2))
} finally {
  endInput?.()
  query.close()
  input.close()
}
