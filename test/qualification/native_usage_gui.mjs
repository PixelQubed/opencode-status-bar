// Run with node --conditions=browser test/qualification/native_usage_gui.mjs [installed @opencode/client directory]
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { registerHooks } from "node:module"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { buildSync } from "esbuild"

const project = fileURLToPath(new URL("../../", import.meta.url))
const clientPackage = resolve(process.argv[2] ?? join(project, "node_modules", "@opencode", "client"))
const solidPackage = join(project, "node_modules", "solid-js")
const clientVersion = JSON.parse(readFileSync(join(clientPackage, "package.json"), "utf8")).version
const solidVersion = JSON.parse(readFileSync(join(solidPackage, "package.json"), "utf8")).version
const [{ text: source }] = buildSync({
  stdin: { resolveDir: project, loader: "ts", contents: `
    export { createNativeUsage } from "./src/gui/native-usage"
    export { registerNativeUsage } from "./src/native-usage-server"
    export { NativeUsageRpc } from "./src/native-usage-rpc"
    export { StatusRpc } from "./src/rpc"
  ` },
  write: false, bundle: true, platform: "node", format: "esm", conditions: ["browser"], external: ["solid-js", "solid-js/*"],
}).outputFiles
const peerParent = pathToFileURL(join(solidPackage, "package.json")).href
registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === "solid-js" || specifier.startsWith("solid-js/")) return nextResolve(specifier, { ...context, parentURL: peerParent })
  return nextResolve(specifier, context)
} })
globalThis.fetch = () => { throw new Error("Network disabled for the Phase 2 fixture.") }
const [{ createRoot, createSignal, batch }, { OpenCode }, { createData }, production] = await Promise.all([
  import("solid-js"), import(pathToFileURL(join(clientPackage, "dist/promise/index.js"))),
  import(pathToFileURL(join(clientPackage, "dist/solid/index.js"))), import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`),
])

const dirA = "/phase2-fixture/a"
const dirB = "/phase2-fixture/b"
const success = { workspace: { id: "console_fixture", name: "Synthetic Console" }, go: { weekly: { percent: 35, limited: false, resetsAt: 1_900_000_000_000 } }, budgets: [] }
const credential = { type: "credential", id: "synthetic-credential", method: "oauth" }
const options = directory => ({ location: { directory } })
const next = () => new Promise(resolve => setImmediate(resolve))
async function until(condition) {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (condition()) return
    await next()
  }
  throw new Error("Fixture condition did not settle")
}

async function fixture(initialConnection = credential) {
  const nowReal = Date.now
  let now = 1_800_000_000_000
  Date.now = () => now
  const subscriptions = new Map()
  const locations = ["default", dirA, dirB]
  const active = new Map(locations.map(directory => [directory, initialConnection]))
  const calls = []
  const reports = []
  const rpcCalls = []
  const resources = []
  const ticks = new Set()
  let paused
  let released = false
  for (const directory of locations) {
    const ctx = {
      location: { directory }, integration: { connection: { active: async () => active.get(directory) } },
      event: { async *subscribe({ signal }) { await new Promise(resolve => signal.addEventListener("abort", resolve, { once: true })) } },
      rpc: { async register(definition, handlers) { subscriptions.set(directory, { definition, handlers }); return { dispose: async () => { subscriptions.delete(directory) } } } },
    }
    const registration = await production.registerNativeUsage(ctx, () => `generation:${directory}`)
    resources.push(() => registration.dispose())
  }

  const makeClient = () => OpenCode.make({ baseUrl: "https://phase2-fixture.invalid", fetch: async (input, init) => {
    const request = new Request(input, init)
    const url = new URL(request.url)
    const directory = url.searchParams.get("location[directory]") ?? "default"
    assert.equal(url.origin, "https://phase2-fixture.invalid")
    if (url.pathname === "/api/experimental/usage/limits") {
      assert.equal(request.method, "GET")
      calls.push({ directory, at: now })
      const data = active.has(directory) && active.get(directory) ? success : null
      await paused?.promise
      return Response.json({ location: { directory }, data })
    }
    if (url.pathname === "/api/integration") {
      return Response.json({ location: { directory }, data: [{ id: "opencode", connections: active.get(directory) ? [active.get(directory)] : [] }] })
    }
    const match = /^\/api\/rpc\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    assert(match, `Unexpected call ${url.pathname}`)
    const { input: payload } = await request.json()
    if (match[1] === "status-bar" && match[2] === "report") {
      const connection = active.get(directory)
      const expected = createHash("sha256").update(JSON.stringify(["opencode-console", connection.method, connection.id])).digest("hex")
      assert.equal(payload.nativeKey, expected)
      reports.push({ directory, ...payload })
      return Response.json({ output: { accepted: true } })
    }
    const entry = subscriptions.get(directory)
    assert.equal(match[1], entry.definition.id)
    rpcCalls.push({ directory, method: match[2] })
    const output = await entry.handlers[match[2]](payload, { signal: request.signal })
    return Response.json({ output })
  } })

  async function openWindow(directory, policy) {
    const client = makeClient()
    const lifecycle = new AbortController()
    const route = directory => ({ server: { data, client }, options: { ...options(directory), signal: lifecycle.signal }, rpc: client.rpc(production.StatusRpc) })
    const data = createRoot(dispose => {
      resources.push(dispose)
      return createData({ api: () => client, directory, event: { on: () => () => {}, listen: () => () => {} } })
    })
    await Promise.all([data.location.integration.sync({ directory }), data.location.usage.sync({ directory })])
    const [selected, select] = createSignal(route(directory))
    const [generation, setGeneration] = createSignal(`generation:${directory}`)
    const view = createRoot(dispose => {
      resources.push(() => { lifecycle.abort(); dispose() })
      return production.createNativeUsage({ route: selected, generation, policy: () => policy,
        trackInterval(fn, delay) { assert.equal(delay, 300_000); ticks.add(fn); return () => ticks.delete(fn) } })
    })
    return { view, data, move(to) { batch(() => { select(route(to)); setGeneration(`generation:${to}`) }) } }
  }
  return { active, calls, reports, rpcCalls, ticks, openWindow, makeClient, tick(ms) { now += ms }, now: () => now,
    pause() { paused = Promise.withResolvers(); return () => { paused.resolve(); paused = undefined } },
    async dispose() {
      if (released) return
      released = true
      for (const dispose of resources.reverse()) await dispose()
      Date.now = nowReal
    } }
}

const results = { clientVersion, solidVersion }
const shared = await fixture()
try {
  const a = await shared.openWindow(dirA, "auto")
  const b = await shared.openWindow(dirB, "auto")
  await next()
  assert.equal(a.view.cachedHint().workspace, "Synthetic Console")
  assert.equal(a.view.usageSynced(), undefined)
  assert.equal(shared.calls.length, 2) // The two priming requests belong to the host fixture.
  assert.equal(shared.ticks.size, 2)
  await Promise.all([a.view.refreshOpencode(), b.view.refreshOpencode()])
  assert.equal(shared.calls.length, 3)
  assert.deepEqual(shared.reports.map(report => report.observedAt), [shared.now(), shared.now()])
  shared.tick(300_000)
  for (const due of shared.ticks) due()
  await until(() => shared.reports.length === 4)
  assert.equal(shared.calls.length, 4)
  assert.equal(a.view.usageSynced(), shared.now())
  assert.equal(b.view.usageSynced(), shared.now())
  assert.deepEqual(shared.reports[0].limits, shared.reports[2].limits)
  const outsider = await shared.makeClient().rpc(production.NativeUsageRpc).acquire({ key: "f".repeat(64), intent: "explicit" })
  assert.deepEqual(outsider, { kind: "unavailable" })
  results.cachedAndDue = { initialExtraUsageRequests: 0, simultaneousWindowsUsageRequests: 1,
    equalLaterDueUsageRequests: 1, reportTimes: shared.reports.map(report => report.observedAt), unboundClaimDenied: true }
} finally { await shared.dispose() }

const signedOut = await fixture(null)
try {
  const window = await signedOut.openWindow(dirA, "auto")
  assert.equal(window.data.location.usage.limits({ directory: dirA }), null)
  assert.equal(signedOut.calls.length, 1)
  assert.equal(signedOut.ticks.size, 0)
  signedOut.active.set("default", credential)
  signedOut.active.set(dirA, credential)
  window.data.location.integration.invalidate({ directory: dirA })
  await window.data.location.integration.sync({ directory: dirA })
  await until(() => signedOut.reports.length === 1)
  assert.equal(signedOut.calls.length, 2)
  results.signIn = { signedOutExtraUsageRequests: 0, extraCallsWhenAnEligibleConnectionAppears: 1 }
} finally { await signedOut.dispose() }

const stale = await fixture()
try {
  const window = await stale.openWindow(dirA, "off")
  const follower = await stale.openWindow(dirB, "off")
  const release = stale.pause()
  const pending = window.view.refreshOpencode()
  await until(() => stale.calls.length === 3)
  const joined = follower.view.refreshOpencode()
  await until(() => stale.rpcCalls.filter(call => call.method === "acquire").length === 2)
  window.move(dirB)
  release()
  await Promise.all([pending, joined])
  assert.equal(stale.calls.length, 3)
  assert.deepEqual(stale.reports, [])
  assert.equal(window.view.usageSynced(), undefined)
  results.staleRoute = { issuedRequests: 1, reportsAfterRouteSwitch: 0, abandonedLeaderReleasedFollower: true }
} finally { await stale.dispose() }

console.log(JSON.stringify(results, null, 2))
