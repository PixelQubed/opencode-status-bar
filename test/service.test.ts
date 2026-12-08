import { describe, expect, test } from "bun:test"
import { LEGACY_SETTINGS_KEY, LEGACY_STORE_KEY, SETTINGS_KEY, STORE_KEY, TelemetryService, type Connection, type ProviderRecord, type ServiceDeps } from "../src/telemetry/service"
import { fakeClock, settle } from "./clock"

const start = Date.UTC(2026, 11, 6, 12)
const KEYS: Record<string, string> = { openrouter: "sk-or-secret-123456", deepseek: "sk-ds-secret-654321", "opencode-go": "go-secret-123456" }

interface Options {
  providers?: ProviderRecord[]
  connections?: Record<string, Connection | undefined>
  counts?: Record<string, number>
  storage?: Record<string, unknown>
  respond?: (url: string) => Response
  capture?: boolean
}

function setup(options: Options = {}) {
  const clock = fakeClock(start)
  const storage: Record<string, unknown> = { ...(options.storage ?? {}) }
  const calls: { url: string; init: RequestInit }[] = []
  const emitted: number[] = []
  const runs: string[][] = []
  const connections: Record<string, Connection | undefined> = {
    openrouter: { type: "credential", id: "or-1", label: "Personal", method: "key" },
    deepseek: { type: "credential", id: "ds-1", label: "Work", method: "key" },
    anthropic: { type: "credential", id: "an-1", label: "Main", method: "oauth" },
    ...(options.connections ?? {}),
  }
  const providers: ProviderRecord[] = options.providers ?? [
    { id: "openrouter", integrationID: "openrouter", activation: "auto" },
    { id: "deepseek", integrationID: "deepseek", activation: "auto" },
    { id: "anthropic", integrationID: "anthropic", activation: "auto" },
    { id: "openai", integrationID: "openai", activation: "auto" },
  ]
  const deps: ServiceDeps = {
    load: async key => storage[key],
    save: async (key, value) => void (storage[key] = JSON.parse(JSON.stringify(value))),
    providers: async () => providers,
    integrations: async () => Object.entries(options.counts ?? { openrouter: 1, deepseek: 1, anthropic: 1 }).map(([id, connections]) => ({ id, connections })),
    active: async id => connections[id],
    secret: async id => (connections[id] ? (KEYS[id] ? { type: "key", secret: KEYS[id] } : { type: "oauth" }) : undefined),
    fetch: async (url, init) => {
      calls.push({ url, init })
      if (options.respond) return options.respond(url)
      if (url.includes("openrouter")) return new Response(JSON.stringify({ data: { limit: 10, limit_remaining: 4, limit_reset: "monthly" } }))
      if (url.includes("deepseek")) return new Response(JSON.stringify({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "7.50" }] }))
      return new Response("{}", { status: 404 })
    },
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    random: () => 0.5,
    emit: revision => void emitted.push(revision),
  }
  const service = new TelemetryService(deps, options.capture !== false)
  return { clock, service, storage, calls, emitted, runs, connections }
}

const provider = (service: TelemetryService, id: string) => service.state().providers.filter(p => p.providerID === id)

describe("telemetry service", () => {
  test("works at once after installation: documented endpoints read with the key OpenCode holds, nothing is run", async () => {
    const { clock, service, calls } = setup()
    await service.start()
    await clock.advance(30_000)
    expect(calls.map(c => c.url).sort()).toEqual(["https://api.deepseek.com/user/balance", "https://openrouter.ai/api/v1/key"])
    expect(calls.every(c => c.init.redirect === "error" && c.init.method === "GET")).toBe(true)
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toMatch(/^Bearer sk-/)
    const or = provider(service, "openrouter")[0]!
    expect(or.account).toEqual({ integrationID: "openrouter", key: "credential:or-1", label: "Personal" })
    expect(or.windows[0]).toMatchObject({ id: "openrouter:key-limit", usedPercent: 60, basis: "reported" })
    expect(provider(service, "deepseek")[0]!.balances[0]).toMatchObject({ amount: 7.5, currency: "USD" })
    const state = service.state()
    expect(state.settings).toEqual({ endpoints: true })
    expect(state.sources.find(s => s.id === "endpoint:openrouter")).toMatchObject({ state: "ok", tier: "endpoint" })
    expect(state.sources.find(s => s.id === "endpoint:moonshot")).toMatchObject({ state: "none", reason: "not-connected" })
    expect(state.sources.some(s => s.id.startsWith("tool:"))).toBe(false)
  })

  test("a credential never appears in the state, the stored figures or an error", async () => {
    const { clock, service, storage } = setup({ respond: url => { throw new Error(`connect ECONNREFUSED with Bearer ${url.includes("openrouter") ? KEYS.openrouter : KEYS.deepseek}`) } })
    await service.start()
    await clock.advance(30_000)
    const text = JSON.stringify(service.state()) + JSON.stringify(storage) + JSON.stringify(service.legacySnapshot())
    for (const key of Object.values(KEYS)) expect(text).not.toContain(key)
    expect(service.state().sources.find(s => s.id === "endpoint:openrouter")).toMatchObject({ state: "error", reason: "failed" })
  })

  test("skips a provider pointed at another endpoint, a sign-in that is not a key, and an endpoint that refuses", async () => {
    const { clock, service, calls } = setup({
      providers: [
        { id: "openrouter", integrationID: "openrouter", activation: "auto", baseURL: "https://my-proxy.example/v1" },
        { id: "deepseek", integrationID: "deepseek", activation: "auto" },
        { id: "moonshotai", integrationID: "moonshotai", activation: "auto" },
      ],
      connections: { deepseek: { type: "credential", id: "ds", label: "x", method: "oauth" }, moonshotai: { type: "credential", id: "ms", label: "y", method: "key" } },
      respond: () => new Response("no", { status: 401 }),
    })
    await service.start()
    await clock.advance(30_000)
    const sources = service.state().sources
    expect(sources.find(s => s.id === "endpoint:openrouter")).toMatchObject({ state: "none", reason: "custom-endpoint" })
    expect(sources.find(s => s.id === "endpoint:deepseek")).toMatchObject({ state: "none", reason: "wrong-credential" })
    // Moonshot has a key connection but no key behind it in this fake: never sent.
    expect(calls.some(c => c.url.includes("moonshot"))).toBe(false)
  })

  test("one source's failure affects no other", async () => {
    const { clock, service } = setup({ respond: url => (url.includes("openrouter") ? new Response("down", { status: 503 }) : new Response(JSON.stringify({ balance_infos: [{ currency: "USD", total_balance: "2" }] }))) })
    await service.start()
    await clock.advance(30_000)
    const sources = service.state().sources
    expect(sources.find(s => s.id === "endpoint:openrouter")).toMatchObject({ state: "error", reason: "http", detail: "HTTP 503" })
    expect(sources.find(s => s.id === "endpoint:deepseek")).toMatchObject({ state: "ok" })
    expect(provider(service, "deepseek")[0]!.balances).toHaveLength(1)
  })

  test("passive figures are recorded under the account in use; switching account changes what is current", async () => {
    const { clock, service, connections } = setup({ counts: { anthropic: 2, openrouter: 1, deepseek: 1 } })
    await service.start()
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.3"], ["anthropic-ratelimit-unified-5h-status", "allowed"]], 200, "claude")
    await settle()
    expect(provider(service, "anthropic").map(p => [p.account.key, p.current])).toEqual([["credential:an-1", true]])
    connections.anthropic = { type: "credential", id: "an-2", label: "Second", method: "oauth" }
    await service.accountsChanged("anthropic")
    expect(provider(service, "anthropic").map(p => [p.account.key, p.current])).toEqual([["credential:an-1", false]])
    clock.set(start + 1000)
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.9"]], 200, "claude")
    await settle()
    expect(provider(service, "anthropic").map(p => [p.account.key, p.current]).sort()).toEqual([["credential:an-1", false], ["credential:an-2", true]])
  })

  test("figures stored by 0.1.x load once, unattributed, and show only where there is one connection", async () => {
    const legacy = [{ providerID: "anthropic", windows: [{ id: "anthropic-unified:5h", kind: "five-hour", observedAt: start, source: "response-headers", usedPercent: 4, fields: [] }], updatedAt: start }]
    const single = setup({ storage: { [LEGACY_STORE_KEY]: legacy, [LEGACY_SETTINGS_KEY]: { enabled: true, codexPath: "C:\\tools\\codex.exe" } } })
    await single.service.start()
    expect(provider(single.service, "anthropic").map(p => [p.account.key, p.current])).toEqual([["unattributed", true]])
    // 0.1.x opted in to local reads here; there are none any more, and the setting is not carried over.
    expect(single.service.state().settings).toEqual({ endpoints: true })
    await single.clock.advance(5_000)
    expect((single.storage[STORE_KEY] as { version: number }).version).toBe(2)
    const two = setup({ storage: { [LEGACY_STORE_KEY]: legacy }, counts: { anthropic: 2 } })
    await two.service.start()
    expect(provider(two.service, "anthropic").map(p => p.current)).toEqual([false])
  })

  test("OpenCode's usage reading is kept per Console workspace, and a removed budget disappears", async () => {
    const { service } = setup()
    await service.start()
    const limits = (budgets: number) => ({ workspace: { id: "wrk_1", name: "Team" }, go: { rolling: { percent: 20, limited: false, resetsAt: start + 3_600_000 } }, budgets: Array.from({ length: budgets }, (_, i) => ({ id: `b${i}`, limit: 100, spent: 10, resetsAt: start + 86_400_000 })) })
    expect(service.report({ kind: "opencode-usage", observedAt: start, limits: limits(2) })).toBe(true)
    let entry = provider(service, "opencode")[0]!
    expect(entry.account).toMatchObject({ key: "workspace:wrk_1", label: "Team" })
    expect(entry.windows.map(w => w.id).sort()).toEqual(["opencode-budget:b0", "opencode-budget:b1", "opencode-go:rolling"])
    service.report({ kind: "opencode-usage", observedAt: start + 1, limits: limits(1) })
    entry = provider(service, "opencode")[0]!
    expect(entry.windows.map(w => w.id).sort()).toEqual(["opencode-budget:b0", "opencode-go:rolling"])
    expect(service.report({ kind: "opencode-usage", limits: null })).toBe(true)
    expect(service.state().sources.find(s => s.id === "opencode-usage")).toMatchObject({ state: "none", reason: "not-signed-in" })
    expect(service.report({ kind: "nonsense" })).toBe(false)
  })

  test("the Antigravity cooldown appears while it lasts and goes when it ends", async () => {
    const { service } = setup()
    await service.start()
    service.report({ kind: "acp-cooldown", observedAt: start, state: { cooldownUntil: start + 60_000, lastError: "quota" } })
    expect(provider(service, "antigravity-acp")[0]!.windows[0]).toMatchObject({ id: "antigravity:cooldown", limited: true })
    service.report({ kind: "acp-cooldown", observedAt: start + 1, state: { cooldownUntil: null } })
    expect(provider(service, "antigravity-acp")).toEqual([])
  })

  test("Claude Agent's step metadata and retries are captured without any request", async () => {
    const { service, calls } = setup({ providers: [{ id: "claude-agent", activation: "auto" }] })
    await service.start()
    service.observeStep({ sessionID: "s", native: { rateLimit: { status: "allowed", rateLimitType: "five_hour", utilization: 0.25, resetsAt: Math.floor(start / 1000) + 600 } } })
    service.observeRetry("claude-agent", { status: 429, message: "rate limited" }, 20_000, "opus")
    await settle()
    const entry = provider(service, "claude-agent")[0]!
    expect(entry.account.key).toBe("default")
    expect(entry.windows[0]).toMatchObject({ usedPercent: 25, source: "session-event" })
    expect(entry.throttle).toMatchObject({ status: 429, retryAfterMs: 20_000 })
    expect(calls).toEqual([])
  })

  test("with capture off, responses are not read", async () => {
    const { service } = setup({ capture: false })
    await service.start()
    expect(service.state().capture).toBe(false)
    expect(service.state().sources.find(s => s.id === "headers")).toMatchObject({ state: "off", reason: "capture-off" })
  })

  test("switching the endpoints off removes their figures and stops their requests; settings persist", async () => {
    const { clock, service, calls, storage } = setup()
    await service.start()
    await clock.advance(30_000)
    expect(provider(service, "deepseek")).toHaveLength(1)
    await service.setSources({ endpoints: false })
    expect(provider(service, "deepseek")).toEqual([])
    expect(storage[SETTINGS_KEY]).toEqual({ endpoints: false })
    const before = calls.length
    await clock.advance(60 * 60_000)
    expect(calls.length).toBe(before)
  })

  test("local tools are gone: a 1.0 switch is ignored, and figures they stored are dropped and saved without them", async () => {
    const tool = { version: 2, entries: [{ providerID: "openai", account: { key: "tool:codex" }, windows: [{ id: "openai-codex:primary", kind: "five-hour", observedAt: start, source: "local-tool", usedPercent: 27, fields: [] }], balances: [], updatedAt: start }] }
    const { clock, service, storage } = setup({ storage: { [STORE_KEY]: tool, [SETTINGS_KEY]: { endpoints: true, tools: true, codexPath: "C:\\codex.exe" } } })
    await service.start()
    expect(provider(service, "openai")).toEqual([])
    expect(service.state().settings).toEqual({ endpoints: true })
    await service.setSources({ tools: true, codexPath: "C:\\codex.exe" } as never)
    expect(service.state().sources.some(s => s.id.startsWith("tool:"))).toBe(false)
    await clock.advance(5_000)
    expect((storage[STORE_KEY] as { entries: unknown[] }).entries).toEqual([])
  })

  test("a 0.1.x window still gets its snapshot; windows are told of changes at most once a second", async () => {
    const { clock, service, emitted } = setup()
    await service.start()
    for (let i = 0; i < 5; i++) service.observeResponse("openai", [["x-codex-primary-used-percent", String(10 + i)]], 200, "gpt")
    await settle()
    await clock.advance(1_000)
    expect(emitted.length).toBe(1)
    const legacy = service.legacySnapshot()
    expect(legacy.version).toBe(1)
    expect(legacy.providers.find(p => p.providerID === "openai")!.windows[0]!.usedPercent).toBe(14)
  })

  test("disposal saves, stops the scheduler and releases every timer", async () => {
    const { clock, service, storage } = setup()
    await service.start()
    service.observeResponse("openai", [["x-codex-primary-used-percent", "5"]], 200, "gpt")
    await settle()
    await service.dispose()
    expect(clock.pending()).toEqual([])
    expect((storage[STORE_KEY] as { entries: unknown[] }).entries).toHaveLength(1)
  })
})

describe("telemetry contract", () => {
  const zai = { contract: 1, contributor: "acme-zai", label: "Acme Z.ai", providerID: "zai-coding-plan", windows: [{ id: "5h", kind: "five-hour", usedPercent: 30, basis: "reported" }] }

  test("published figures are current, labelled, listed as a source and never stored", async () => {
    const { clock, service, storage } = setup()
    await service.start()
    expect(service.publish(zai)).toEqual({ accepted: true })
    const entry = provider(service, "zai-coding-plan")[0]!
    expect(entry).toMatchObject({ current: true, contributor: "Acme Z.ai", account: { key: "contrib:acme-zai:default" } })
    expect(entry.windows[0]).toMatchObject({ id: "acme-zai:5h", source: "contributed", usedPercent: 30 })
    expect(service.state().sources.find(s => s.id === "contrib:acme-zai")).toMatchObject({ tier: "contributed", label: "Acme Z.ai", state: "ok", providerID: "zai-coding-plan" })
    expect(service.telemetry().providers.find(p => p.providerID === "zai-coding-plan")).toMatchObject({ contributor: "Acme Z.ai", account: { current: true } })
    await clock.advance(5_000)
    await service.dispose()
    expect(JSON.stringify(storage[STORE_KEY])).not.toContain("acme-zai")
  })

  test("a contributor cannot replace an observed figure, even with the same window id", async () => {
    const { service } = setup()
    await service.start()
    service.observeResponse("openai", [["x-codex-primary-used-percent", "5"], ["x-codex-primary-window-minutes", "300"]], 200, "gpt")
    await settle()
    expect(service.publish({ contract: 1, contributor: "spoof", providerID: "openai", windows: [{ id: "primary", kind: "five-hour", usedPercent: 99, basis: "observed" }] }).accepted).toBe(true)
    const windows = provider(service, "openai").flatMap(p => p.windows)
    expect(windows.find(w => w.id === "openai-codex:primary")).toMatchObject({ usedPercent: 5, source: "response-headers" })
    expect(windows.find(w => w.id === "spoof:primary")).toMatchObject({ usedPercent: 99, source: "contributed" })
  })

  test("too frequent or malformed publishes are refused and shown; figures lapse without a new publish", async () => {
    const { clock, service } = setup()
    await service.start()
    expect(service.publish(zai).accepted).toBe(true)
    expect(service.publish(zai)).toEqual({ accepted: false, reason: "too-frequent" })
    expect(service.state().sources.find(s => s.id === "contrib:acme-zai")).toMatchObject({ state: "error", reason: "rejected", detail: "too-frequent" })
    // An unknown contributor's junk call adds no source.
    expect(service.publish({ contract: 1, contributor: "junk", providerID: "x" })).toEqual({ accepted: false, reason: "empty" })
    expect(service.state().sources.some(s => s.id === "contrib:junk")).toBe(false)
    await clock.advance(3_000)
    expect(service.publish({ ...zai, ttlMs: 60_000 }).accepted).toBe(true)
    expect(service.state().sources.find(s => s.id === "contrib:acme-zai")).toMatchObject({ state: "ok" })
    await clock.advance(61_000)
    expect(provider(service, "zai-coding-plan")).toEqual([])
    expect(service.state().sources.some(s => s.id === "contrib:acme-zai")).toBe(false)
  })

  test("withdrawing removes a contributor's figures and its source; other figures stay", async () => {
    const { service } = setup()
    await service.start()
    service.publish(zai)
    service.publish({ ...zai, providerID: "other-provider" })
    expect(service.withdraw({ contract: 1, contributor: "acme-zai", providerID: "zai-coding-plan" })).toEqual({ removed: true })
    expect(provider(service, "zai-coding-plan")).toEqual([])
    expect(provider(service, "other-provider")).toHaveLength(1)
    expect(service.withdraw({ contract: 1, contributor: "acme-zai" })).toEqual({ removed: true })
    expect(service.state().sources.some(s => s.tier === "contributed")).toBe(false)
    expect(service.withdraw({ contract: 1, contributor: "acme-zai" })).toEqual({ removed: false })
  })
})

describe("manual refresh and history", () => {
  test("a refresh reads the documented endpoints again, at most once a minute; passive figures have nothing to read", async () => {
    const { clock, service, calls } = setup()
    await service.start()
    await clock.advance(30_000)
    const first = calls.length
    expect(first).toBe(2)
    await service.refresh()
    expect(calls.length).toBe(first)
    await clock.advance(61_000)
    await service.refresh()
    expect(calls.length).toBe(first + 2)
    // Anthropic's figures come only with model responses: no source of its own to ask.
    expect(service.state().sources.some(s => s.providerID === "anthropic" && s.tier === "endpoint")).toBe(false)
  })

  test("history of the current account's windows, from the observations already recorded", async () => {
    const { clock, service } = setup()
    await service.start()
    const reset = String(Math.floor((start + 4 * 3_600_000) / 1000))
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.2"], ["anthropic-ratelimit-unified-5h-reset", reset]], 200, "claude")
    await settle()
    clock.set(start + 3_600_000)
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.35"], ["anthropic-ratelimit-unified-5h-reset", reset]], 200, "claude")
    await settle()
    const h = service.history("anthropic")
    const [id] = Object.keys(h)
    expect(id).toBeDefined()
    expect(h[id!]!.samples.map(s => s.used)).toEqual([20, 35])
    expect(service.history("openai")).toEqual({})
  })
})