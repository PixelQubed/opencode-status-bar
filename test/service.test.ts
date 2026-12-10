import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { migrateSettings, LEGACY_SETTINGS_KEY, LEGACY_STORE_KEY, SETTINGS_KEY, STORE_KEY, TelemetryService, type Connection, type ProviderRecord, type ServiceDeps } from "../src/telemetry/service"
import { nativeConnectionKey } from "../src/telemetry/native-usage-coordinator"
import { fakeClock, settle } from "./clock"
import type { BridgeInspection, BridgeOutcome } from "../src/core/cli"

const start = Date.UTC(2026, 11, 6, 12)
const KEYS: Record<string, string> = { openrouter: "sk-or-secret-123456", deepseek: "sk-ds-secret-654321", "opencode-go": "go-secret-123456" }
const hash = (value: string) => createHash("sha256").update(value).digest("hex").slice(0, 16)

interface Options {
  providers?: ProviderRecord[]
  connections?: Record<string, Connection | undefined>
  counts?: Record<string, number>
  storage?: Record<string, unknown>
  respond?: (url: string) => Response
  capture?: boolean
  nativeConsoleKey?: boolean
  /** Installed CLIs (none by default) and how they answer. */
  cli?: Partial<Record<"codex" | "antigravity" | "claude-code", string>>
  answer?: (file: string, args: readonly string[], sent: string[]) => string[]
  bridge?: ServiceDeps["bridge"]
}

function setup(options: Options = {}) {
  const clock = fakeClock(start)
  const storage: Record<string, unknown> = { ...(options.storage ?? {}) }
  const calls: { url: string; init: RequestInit }[] = []
  const emitted: number[] = []
  const runs: string[][] = []
  /** Every line written to a CLI's standard input. */
  const sent: string[] = []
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
    secret: async (id, captured) => (captured.type === "credential" && captured.method !== "key" ? { type: "oauth" } : KEYS[id] ? { type: "key", secret: KEYS[id], nativeConsoleKey: options.nativeConsoleKey } : undefined),
    fetch: async (url, init) => {
      calls.push({ url, init })
      if (options.respond) return options.respond(url)
      if (url.includes("openrouter")) return new Response(JSON.stringify({ data: { limit: 10, limit_remaining: 4, limit_reset: "monthly" } }))
      if (url.includes("deepseek")) return new Response(JSON.stringify({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "7.50" }] }))
      return new Response("{}", { status: 404 })
    },
    binary: id => options.cli?.[id],
    stamp: file => `${file}:1`,
    run: async (file, args, _env, io) => {
      runs.push([file, ...args])
      if (!io) return (options.answer?.(file, args, sent) ?? [""]).join("\n")
      // A stdio exchange: each line sent may be answered; the answers go back through `reply`.
      let out = ""
      const queue = [...io.first]
      while (queue.length) {
        const line = queue.shift()!
        sent.push(line)
        for (const answer of options.answer?.(file, args, [line]) ?? []) {
          out += answer + "\n"
          const r = io.reply(answer)
          if (r.done) return out
          queue.push(...r.send)
        }
      }
      return out
    },
    hash,
    bridge: options.bridge ?? { read: async () => undefined, prepare: async () => 'node "/state/claude-statusline-bridge.mjs"' },
    version: "1.1.1",
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    random: () => 0.5,
    emit: revision => void emitted.push(revision),
  }
  const service = new TelemetryService(deps, options.capture !== false)
  return { clock, service, storage, calls, emitted, runs, sent, connections }
}

const provider = (service: TelemetryService, id: string) => service.state().providers.filter(p => p.providerID === id)

describe("telemetry service", () => {
  test("native owns the matching eligible Go key; independent keys and ineligible Console keys still use the endpoint", async () => {
    const go = { type: "credential", id: "go-key", method: "key" } as const
    const providers = [{ id: "opencode-go", integrationID: "opencode-go" }]
    for (const [opencode, nativeConsoleKey, requests] of [
      [go, true, 0],
      [{ ...go, id: "independent-console-key" }, true, 1],
      [go, false, 1],
    ] as const) {
      const { clock, service, calls } = setup({ providers, nativeConsoleKey, connections: { opencode, "opencode-go": go } })
      await service.start()
      await clock.advance(30_000)
      expect(calls.filter(call => call.url.endsWith("/go/v1/usage"))).toHaveLength(requests)
      if (requests === 0) expect(service.state().sources.find(source => source.id === "endpoint:opencode-go")?.reason).toBe("native-route")
      await service.dispose()
    }
  })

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
    expect(state.settings).toEqual({ endpoints: true, cli: true, cliOff: [] })
    // No CLI is installed here: nothing is run, and each says so quietly.
    expect(state.sources.filter(s => s.id.startsWith("cli:")).map(s => [s.id, s.state, s.reason])).toEqual([["cli:codex", "none", "not-installed"], ["cli:antigravity", "none", "not-installed"], ["cli:claude-code", "none", "not-installed"]])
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

  test("passive figures stay unattributed and an account switch drops the previous observations", async () => {
    const { clock, service, connections } = setup({ counts: { anthropic: 2, openrouter: 1, deepseek: 1 } })
    await service.start()
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.3"], ["anthropic-ratelimit-unified-5h-status", "allowed"]], 200, "claude")
    await settle()
    const firstKey = provider(service, "anthropic")[0]!.account.key
    expect(firstKey).toMatch(/^unbound:/)
    connections.anthropic = { type: "credential", id: "an-2", label: "Second", method: "oauth" }
    await service.accountsChanged("anthropic")
    expect(provider(service, "anthropic")).toEqual([])
    clock.set(start + 1000)
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.9"]], 200, "claude")
    await settle()
    const next = provider(service, "anthropic")[0]!
    expect(next.account.key).toMatch(/^unbound:/)
    expect(next.account.key).not.toBe(firstKey)
    expect(next.windows[0]?.usedPercent).toBe(90)
  })

  test("figures stored by 0.1.x remain recoverable without promoting them to any current account", async () => {
    const legacy = [{ providerID: "anthropic", windows: [{ id: "anthropic-unified:5h", kind: "five-hour", observedAt: start, source: "response-headers", usedPercent: 4, fields: [] }], updatedAt: start }]
    const single = setup({ storage: { [LEGACY_STORE_KEY]: legacy, [LEGACY_SETTINGS_KEY]: { enabled: true, codexPath: "C:\\tools\\codex.exe" } } })
    await single.service.start()
    expect(provider(single.service, "anthropic")).toEqual([])
    expect(single.service.state().legacyHistory).toEqual({ source: LEGACY_STORE_KEY, entries: 1, series: 0 })
    // 0.1.x opted in to local reads here: CLI reads are on.
    expect(single.service.state().settings).toEqual({ endpoints: true, cli: true, cliOff: [] })
    await single.service.dispose()
    expect((single.storage[STORE_KEY] as { version: number }).version).toBe(3)
    expect(single.storage[LEGACY_STORE_KEY]).toEqual(legacy)
    const two = setup({ storage: { [LEGACY_STORE_KEY]: legacy }, counts: { anthropic: 2 } })
    await two.service.start()
    expect(provider(two.service, "anthropic")).toEqual([])
  })

  test("OpenCode's usage reading is kept per Console workspace, and a removed budget disappears", async () => {
    const consoleAccount = { type: "credential", id: "console-a", method: "oauth" } as const
    const { clock, service } = setup({ connections: { opencode: consoleAccount } })
    await service.start()
    const scope = { generation: service.state().nativeGeneration, freshness: "refreshed", nativeKey: nativeConnectionKey(consoleAccount) }
    const limits = (budgets: number) => ({ workspace: { id: "wrk_1", name: "Team" }, go: { rolling: { percent: 20, limited: false, resetsAt: start + 3_600_000 } }, budgets: Array.from({ length: budgets }, (_, i) => ({ id: `b${i}`, limit: 100, spent: 10, resetsAt: start + 86_400_000 })) })
    expect(await service.reportBoundNative({ kind: "opencode-usage", ...scope, observedAt: start, limits: limits(2) })).toBe(true)
    let entry = provider(service, "opencode")[0]!
    expect(entry.account).toMatchObject({ key: "workspace:wrk_1:credential:console-a", label: "Team" })
    expect(entry.windows.map(w => w.id).sort()).toEqual(["opencode-budget:b0", "opencode-budget:b1", "opencode-go:rolling"])
    clock.set(start + 1)
    await service.reportBoundNative({ kind: "opencode-usage", ...scope, observedAt: start + 1, limits: limits(1) })
    entry = provider(service, "opencode")[0]!
    expect(entry.windows.map(w => w.id).sort()).toEqual(["opencode-budget:b0", "opencode-go:rolling"])
    clock.set(start + 2)
    expect(await service.reportBoundNative({ kind: "opencode-usage", ...scope, observedAt: start + 2, limits: null })).toBe(true)
    expect(provider(service, "opencode")[0]?.current).toBe(false)
    expect(service.state().sources.find(s => s.id === "opencode-usage")).toMatchObject({ state: "none", reason: "not-signed-in" })
    expect(service.report({ kind: "nonsense" })).toBe(false)
  })

  test("the Antigravity cooldown appears while it lasts and goes when it ends", async () => {
    const { clock, service } = setup()
    await service.start()
    const scope = { generation: service.state().nativeGeneration, sessionID: "ses_one" }
    service.report({ kind: "acp-cooldown", ...scope, observedAt: start, state: { cooldownUntil: start + 60_000, lastError: "quota" } })
    expect(provider(service, "antigravity-acp")[0]!.windows[0]).toMatchObject({ id: "antigravity:cooldown", limited: true })
    clock.set(start + 1)
    service.report({ kind: "acp-cooldown", ...scope, observedAt: start + 1, state: { cooldownUntil: null } })
    expect(provider(service, "antigravity-acp")).toEqual([])
  })

  test("Claude Agent's step metadata and retries are captured without any request", async () => {
    const { service, calls } = setup({ providers: [{ id: "claude-agent", activation: "auto" }] })
    await service.start()
    service.observeStep({ sessionID: "s", native: { rateLimit: { status: "allowed", rateLimitType: "five_hour", utilization: 0.25, resetsAt: Math.floor(start / 1000) + 600 } } })
    service.observeRetry("claude-agent", { status: 429, message: "rate limited" }, 20_000, "opus")
    await settle()
    const entries = provider(service, "claude-agent")
    expect(entries.every(entry => entry.account.unverified === true)).toBe(true)
    expect(entries.find(entry => entry.windows.length)?.windows[0]).toMatchObject({ usedPercent: 25, source: "session-event" })
    expect(entries.find(entry => entry.throttle)?.throttle).toMatchObject({ status: 429, retryAfterMs: 20_000 })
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
    expect(storage[SETTINGS_KEY]).toEqual({ endpoints: false, cli: true, cliOff: [] })
    const before = calls.length
    await clock.advance(60 * 60_000)
    expect(calls.length).toBe(before)
  })

  test("1.0's local tool figures are dropped; its saved switch becomes the CLI switch, an 'off' kept as an opt-out", async () => {
    const tool = { version: 2, entries: [{ providerID: "openai", account: { key: "tool:codex" }, windows: [{ id: "openai-codex:primary", kind: "five-hour", observedAt: start, source: "local-tool", usedPercent: 27, fields: [] }], balances: [], updatedAt: start }] }
    const on = setup({ storage: { "telemetry.v2": tool, [SETTINGS_KEY]: { endpoints: true, tools: true, codexPath: "C:\codex.exe" } } })
    await on.service.start()
    expect(provider(on.service, "openai")).toEqual([])
    expect(on.service.state().settings).toEqual({ endpoints: true, cli: true, cliOff: [] })
    await on.service.dispose()
    expect((on.storage[STORE_KEY] as { entries: unknown[] }).entries).toEqual([])
    expect(on.storage["telemetry.v2"]).toEqual(tool)
    expect(migrateSettings({ endpoints: true, tools: false }, undefined)).toMatchObject({ cli: false })
    expect(migrateSettings({ endpoints: false }, undefined)).toMatchObject({ endpoints: false, cli: true })
    expect(migrateSettings(undefined, { enabled: false })).toMatchObject({ cli: false })
    expect(migrateSettings(undefined, undefined)).toEqual({ endpoints: true, cli: true, cliOff: [] })
    expect(migrateSettings({ cli: true, cliOff: ["codex", "nope"] }, undefined)).toMatchObject({ cli: true, cliOff: ["codex"] })
  })
  // ---- Coding-agent CLIs --------------------------------------------------------------------------------------------

  /** A Codex app-server: answers by request id, with a notification first as the real one sends. */
  const codexServer = (userAgent = "codex_cli_rs/0.174.0 (Windows 10.0.26200; x86_64)", account: unknown = { type: "chatgpt", email: "me@example.com", planType: "prolite" }, binding: { userId?: string; workspace?: string; responseAccount?: string; noLimit?: boolean } = {
    userId: "user-1", workspace: "acct-1", responseAccount: "acct-1",
  }) => (_file: string, _args: readonly string[], lines: string[]) => {
    const m = JSON.parse(lines[0]!) as { id?: number; method: string }
    if (m.method === "initialize") return ['{"method":"remoteControl/status/changed","params":{"status":"disabled"}}', JSON.stringify({ id: 1, result: { userAgent, codexHome: "/h", platformFamily: "windows", platformOs: "windows" } })]
    if (m.method === "account/read") return [JSON.stringify({ id: 2, result: { account, requiresOpenaiAuth: false, userId: binding.userId, workspaceRouting: { chatgptAccountId: binding.workspace } } })]
    if (m.method === "account/rateLimits/read") return [JSON.stringify({ id: 3, result: { accountId: binding.responseAccount, rateLimits: binding.noLimit ? {} : { limitId: "codex", planType: "prolite", primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1796590000 }, secondary: { usedPercent: 88, windowDurationMins: 10080, resetsAt: 1796860800 } } } })]
    return []
  }

  test("Codex CLI: one app-server exchange of read methods only, under its own provider and a digest of its account", async () => {
    const { clock, service, runs, sent } = setup({ cli: { codex: "/bin/codex" }, answer: codexServer() })
    await service.start()
    await clock.advance(30_000)
    expect(runs).toEqual([["/bin/codex", "app-server"]])
    expect(sent.map(l => (JSON.parse(l) as { method: string }).method)).toEqual(["initialize", "initialized", "account/read", "account/rateLimits/read"])
    const codex = provider(service, "cli-codex")
    expect(codex).toHaveLength(1)
    expect(codex[0]!.account).toEqual({ key: `cli:codex:${hash('["acct-1","user-1"]')}`, label: "Pro Lite" })
    expect(codex[0]!.windows.map(w => [w.id, w.kind, w.usedPercent, w.source])).toEqual([["codex:primary", "five-hour", 12, "local-tool"], ["codex:secondary", "weekly", 88, "local-tool"]])
    // Never shown as the OpenCode OpenAI connection's allowance, and the account identifier is never kept.
    expect(provider(service, "openai")).toEqual([])
    expect(JSON.stringify(service.state())).not.toContain("acct-1")
    expect(service.state().sources.find(s => s.id === "cli:codex")).toMatchObject({ state: "ok", detail: "v0.174.0" })
  })

  test("Codex CLI: a version before the documented read, a signed-out CLI and an API key stop after initialize or account/read", async () => {
    const old = setup({ cli: { codex: "/bin/codex" }, answer: codexServer("codex_cli_rs/0.47.0") })
    await old.service.start()
    await old.clock.advance(30_000)
    expect(old.sent.map(l => (JSON.parse(l) as { method: string }).method)).toEqual(["initialize"])
    expect(old.service.state().sources.find(s => s.id === "cli:codex")).toMatchObject({ state: "none", reason: "version", detail: "v0.47.0" })
    for (const [account, reason] of [[null, "not-signed-in"], [{ type: "apiKey" }, "api-key"]] as const) {
      const t = setup({ cli: { codex: "/bin/codex" }, answer: codexServer(undefined, account) })
      await t.service.start()
      await t.clock.advance(30_000)
      expect(t.service.state().sources.find(s => s.id === "cli:codex")).toMatchObject({ state: "none", reason })
      expect(provider(t.service, "cli-codex")).toEqual([])
      expect(t.sent.map(line => JSON.parse(line).method)).toEqual(["initialize", "initialized", "account/read"])
    }
  })

  test("Codex switches and empty usable limits retire current figures while preserving separately verified histories", async () => {
    let binding = { userId: "user-A", workspace: "shared", responseAccount: "shared", noLimit: false }
    const { clock, service } = setup({ cli: { codex: "/bin/codex" }, answer: (f, a, l) => codexServer(undefined, undefined, binding)(f, a, l) })
    const current = () => provider(service, "cli-codex").find(row => row.current)
    await service.start()
    await clock.advance(30_000)
    const first = current()!.account.key
    binding = { ...binding, userId: "user-B" }
    await clock.advance(61_000)
    await service.refresh()
    const second = current()!.account.key
    expect(second).not.toBe(first)
    expect(service.history("cli-codex", first)["codex:secondary"]?.samples).toHaveLength(1)
    expect(service.history("cli-codex", second)["codex:secondary"]?.samples).toHaveLength(1)
    binding = { ...binding, noLimit: true }
    await clock.advance(61_000)
    await service.refresh()
    expect(current()).toBeUndefined()
    expect(service.state().sources.find(source => source.id === "cli:codex")?.reason).toBe("no-limit")
    expect(service.history("cli-codex", second)["codex:secondary"]?.samples).toHaveLength(1)
    binding = { ...binding, userId: "user-A", noLimit: false }
    await clock.advance(61_000)
    await service.refresh()
    expect(current()?.account.key).toBe(first)
    expect(service.history("cli-codex", first)["codex:secondary"]?.samples).toHaveLength(2)
    expect(service.history("cli-codex", second)["codex:secondary"]?.samples).toHaveLength(1)
    await service.dispose()
  })

  test("Codex cannot resume durable history when only the plan, label and workspace are known", async () => {
    let binding: Parameters<typeof codexServer>[2] = { userId: "user-A", workspace: "shared", responseAccount: "shared" }
    const { clock, service, storage } = setup({ cli: { codex: "/bin/codex" }, answer: (f, a, l) => codexServer(undefined, undefined, binding)(f, a, l) })
    await service.start()
    await clock.advance(30_000)
    const first = provider(service, "cli-codex").find(row => row.current)!.account.key
    binding = { workspace: "shared", responseAccount: "shared" }
    await clock.advance(61_000)
    await service.refresh()
    expect(provider(service, "cli-codex").find(row => row.current)?.account).toMatchObject({ key: "cli:codex", unverified: true })
    expect(service.history("cli-codex", "cli:codex")).toEqual({})
    expect(service.history("cli-codex", first)["codex:secondary"]?.samples).toHaveLength(1)
    await service.dispose()
    expect((storage[STORE_KEY] as { entries: { account: { key: string } }[] }).entries.find(e => e.account.key === "cli:codex")).toBeUndefined()
  })

  const AGY_USAGE = JSON.stringify({ status: "SUCCESS", num_turns: 0, command: { name: "usage", data: { groups: [{ name: "Gemini Models", buckets: [{ id: "gemini-weekly", window: "weekly", remaining_fraction: 0.75, reset_time: "2026-12-13T16:11:44Z" }, { id: "gemini-5h", window: "5h", remaining_fraction: 1 }] }] } } })
  const agy = (usage = AGY_USAGE, version = "1.5.27") => (_file: string, args: readonly string[]) => (args[0] === "--version" ? [version] : [usage])

  test("Antigravity CLI: version asked once per build; sharing the executable leaves CLI and ACP separate", async () => {
    const providers: ProviderRecord[] = [{ id: "antigravity-acp", activation: "auto" }]
    const { clock, service, runs } = setup({ providers, cli: { antigravity: "/bin/agy" }, answer: agy() })
    await service.start()
    await clock.advance(30_000)
    await clock.advance(6 * 60_000)
    expect(runs.filter(r => r[1] === "--version")).toHaveLength(1)
    expect(runs.filter(r => r[1] === "usage").every(r => r.join(" ") === "/bin/agy usage --json")).toBe(true)
    expect(provider(service, "antigravity-acp")).toEqual([])
    expect(service.report({ kind: "acp-cooldown", generation: service.state().nativeGeneration, observedAt: clock.now(), sessionID: "ses_scoped", state: { cooldownUntil: clock.now() + 20_000 } })).toBe(true)
    expect(provider(service, "antigravity-acp")[0]?.account.key).toBe("session:ses_scoped")
    const [cli] = provider(service, "cli-antigravity")
    expect(cli?.account).toMatchObject({ key: "cli:antigravity", unverified: true })
    expect(cli?.windows.map(w => [w.id, w.usedPercent, w.resetsAt === undefined])).toEqual([["antigravity:gemini:gemini-weekly", 25, false], ["antigravity:gemini:gemini-5h", 0, true]])
    expect(service.history("cli-antigravity", "cli:antigravity")).toEqual({})
    await service.dispose()
  })

  test("Antigravity CLI: too old is quiet; an answer that took a turn latches the source off for the run", async () => {
    const old = setup({ cli: { antigravity: "/bin/agy" }, answer: agy(undefined, "1.5.21") })
    await old.service.start()
    await old.clock.advance(30_000)
    expect(old.runs.map(r => r[1])).toEqual(["--version"])
    expect(old.service.state().sources.find(s => s.id === "cli:antigravity")).toMatchObject({ state: "none", reason: "version" })
    const turn = setup({ cli: { antigravity: "/bin/agy" }, answer: agy(JSON.stringify({ status: "SUCCESS", num_turns: 1, command: { name: "usage" } })) })
    await turn.service.start()
    await turn.clock.advance(30_000)
    expect(turn.service.state().sources.find(s => s.id === "cli:antigravity")).toMatchObject({ state: "error", reason: "latched" })
    const before = turn.runs.length
    await turn.service.refresh()
    await turn.clock.advance(2 * 60 * 60_000)
    expect(turn.runs.length).toBe(before)
  })

  test("Antigravity CLI: an empty account reading withdraws the previous anonymous observation", async () => {
    let usage = AGY_USAGE
    const { clock, service } = setup({ cli: { antigravity: "/bin/agy" }, answer: (f, a) => agy(usage)(f, a) })
    await service.start()
    await clock.advance(30_000)
    expect(provider(service, "cli-antigravity").some(row => row.current)).toBe(true)
    usage = JSON.stringify({ status: "SUCCESS", num_turns: 0, command: { name: "usage", data: { groups: [] } } })
    await clock.advance(61_000)
    await service.refresh()
    expect(provider(service, "cli-antigravity")).toEqual([])
    expect(service.state().sources.find(source => source.id === "cli:antigravity")?.reason).toBe("no-limit")
    await service.dispose()
  })

  test("Claude Code: first setup is explicit and does not open Claude Code", async () => {
    const { clock, service, runs } = setup({ cli: { "claude-code": "/bin/claude" } })
    await service.start()
    await clock.advance(30_000)
    expect(service.state().sources.find(s => s.id === "cli:claude-code")).toMatchObject({ state: "none", reason: "bridge-off" })
    expect(await service.prepareBridge()).toBe('node "/state/claude-statusline-bridge.mjs"')
    expect(service.state().settings.bridge).toBe('node "/state/claude-statusline-bridge.mjs"')
    expect(service.state().sources.find(s => s.id === "cli:claude-code")?.reason).toBe("bridge-awaiting")
    expect(runs).toEqual([])
    await service.dispose()
  })

  test("Claude Code: upgrade keeps the configured command and only actual measurements change observation times", async () => {
    const command = 'node "/state/claude-statusline-bridge.mjs"'
    const resetsAt = Math.floor(start / 1000) + 3_600
    const weekly = resetsAt + 86_400
    const limits = { five_hour: { used_percentage: 8, resets_at: resetsAt }, seven_day: { used_percentage: 42, resets_at: weekly } }
    const sample = { v: 1, at: start + 10_000, version: "2.1.334", rate_limits: limits }
    let file: BridgeInspection = { text: JSON.stringify(sample), command, diagnostics: { writer: "legacy", sample: "readable", receipt: { state: "missing" } } }
    const prepared: Array<string | undefined> = []
    const { clock, service, runs, storage, calls } = setup({
      cli: { "claude-code": "/bin/claude" },
      storage: { [SETTINGS_KEY]: { endpoints: false, cli: true, cliOff: ["codex", "antigravity"], bridge: command } },
      bridge: {
        read: async () => file.text,
        inspect: async () => file,
        prepare: async expected => {
          prepared.push(expected)
          file = { ...file, diagnostics: { ...file.diagnostics, writer: "current" } }
          return command
        },
      },
    })
    const source = () => service.state().sources.find(s => s.id === "cli:claude-code")
    const windows = () => provider(service, "cli-claude-code")[0]?.windows.map(window => [window.id, window.usedPercent, window.observedAt])
    const receipt = (outcome: BridgeOutcome) => ({ state: "readable", value: { v: 2, outcome, invokedAt: clock.now() - 10, deliveredAt: clock.now() } } as const)
    const reload = async () => {
      await clock.advance(130_000)
      await service.refresh()
      await settle()
    }

    await service.start()
    await clock.advance(30_000)
    expect(source()).toMatchObject({ state: "none", reason: "bridge-legacy" })
    expect(windows()).toBeUndefined()
    expect(prepared).toEqual([])
    expect(await service.prepareBridge()).toBe(command)
    expect(prepared).toEqual([command])
    expect(service.state().settings.bridge).toBe(command)
    expect(source()).toMatchObject({ state: "none", reason: "bridge-awaiting" })
    expect(windows()).toBeUndefined()

    const at = clock.now() - 100
    const reading = { ...sample, v: 2, at, selectedAt: at, selected: ["five_hour", "seven_day"], rate_limits: { five_hour: { ...limits.five_hour, observedAt: at }, seven_day: { ...limits.seven_day, observedAt: at } } }
    file = { ...file, text: JSON.stringify(reading), diagnostics: { ...file.diagnostics, receipt: receipt("windows-written") } }
    const firstDelivery = clock.now()
    await reload()
    const original = [["claude-code:five_hour", 8, at], ["claude-code:seven_day", 42, at]]
    expect(source()).toMatchObject({ state: "ok", reason: "bridge-observed", bridge: { invokedAt: firstDelivery - 10, deliveredAt: firstDelivery, observedAt: at } })
    expect(windows()).toEqual(original)
    expect(provider(service, "cli-claude-code")[0]?.account).toMatchObject({ unverified: true })

    for (const [outcome, reason] of [["no-eligible-windows", "bridge-no-windows"], ["invalid-input", "bridge-invalid-input"], ["write-failed", "bridge-write-failed"], ["redisplayed", "bridge-redisplayed"]] as const) {
      const invokedAt = clock.now() - 10
      file = { ...file, diagnostics: { ...file.diagnostics, receipt: receipt(outcome) } }
      await reload()
      expect(source()).toMatchObject({ reason, bridge: { invokedAt, observedAt: at } })
      expect(windows()).toEqual(original)
    }

    await service.setSources({ cliOff: ["codex", "antigravity", "claude-code"] })
    expect(windows()).toBeUndefined()
    await service.setSources({ cliOff: ["codex", "antigravity"] })
    expect(source()).toMatchObject({ reason: "bridge-redisplayed", bridge: { observedAt: at } })
    expect(windows()).toEqual(original)

    file = { ...file, diagnostics: { ...file.diagnostics, receipt: { state: "unreadable" } } }
    await reload()
    expect(source()).toMatchObject({ reason: "bridge-receipt-unreadable", bridge: { observedAt: at } })
    expect(source()?.bridge?.invokedAt).toBeUndefined()
    expect(windows()).toEqual(original)

    const next = clock.now() - 100
    const retained = { ...reading.rate_limits, five_hour: { ...limits.five_hour, used_percentage: 9, observedAt: next } }
    file = { ...file, text: JSON.stringify({ ...reading, at: next, selectedAt: next, selected: ["five_hour"], rate_limits: retained }), diagnostics: { ...file.diagnostics, receipt: receipt("windows-written") } }
    await reload()
    expect(windows()).toEqual([["claude-code:five_hour", 9, next]])
    const selectedAt = clock.now() - 100
    file = { ...file, text: JSON.stringify({ ...reading, at: next, selectedAt, selected: ["seven_day"], rate_limits: retained }), diagnostics: { ...file.diagnostics, receipt: receipt("redisplayed") } }
    await reload()
    expect(windows()).toEqual([["claude-code:seven_day", 42, at]])
    expect(source()).toMatchObject({ bridge: { observedAt: at } })
    file = { ...file, text: JSON.stringify({ ...reading, at: next, selectedAt: next, selected: ["five_hour"], rate_limits: retained }) }
    await reload()
    expect(windows()).toEqual([["claude-code:seven_day", 42, at]])
    file = { ...file, text: JSON.stringify({ ...reading, at: next, selectedAt: clock.now() - 100, rate_limits: retained }), diagnostics: { ...file.diagnostics, receipt: receipt("redisplayed") } }
    await reload()
    expect(windows()).toEqual([["claude-code:five_hour", 9, next], ["claude-code:seven_day", 42, at]])
    expect(service.history("cli-claude-code", "cli:claude-code")).toEqual({})
    await service.dispose()
    expect(JSON.stringify(storage[STORE_KEY] ?? {}).includes("claude-code")).toBe(false)
    expect(calls).toEqual([])
    expect(runs).toEqual([])
  })

  test("Claude Code: a receipt read that finishes after pausing cannot restore the selection", async () => {
    const command = 'node "/state/claude-statusline-bridge.mjs"'
    const pending = Promise.withResolvers<BridgeInspection>()
    let started = false
    const { service } = setup({
      storage: { [SETTINGS_KEY]: { endpoints: false, cli: true, cliOff: ["codex", "antigravity", "claude-code"], bridge: command } },
      bridge: {
        read: async () => undefined,
        inspect: () => { started = true; return pending.promise },
        prepare: async () => command,
      },
    })
    await service.start()
    const enabling = service.setSources({ cliOff: ["codex", "antigravity"] })
    await settle()
    expect(started).toBe(true)
    await service.setSources({ cliOff: ["codex", "antigravity", "claude-code"] })
    const rate_limits = { five_hour: { used_percentage: 8, observedAt: start } }
    pending.resolve({
      text: JSON.stringify({ v: 2, at: start, selectedAt: start, selected: ["five_hour"], rate_limits }),
      command,
      diagnostics: { writer: "current", sample: "readable", receipt: { state: "readable", value: { invokedAt: start, deliveredAt: start, outcome: "windows-written" } } },
    })
    await enabling
    expect(provider(service, "cli-claude-code")).toEqual([])
    expect(service.state().sources.find(source => source.id === "cli:claude-code")).toMatchObject({ state: "off", reason: "switched-off" })
    await service.dispose()
  })

  test("the CLI switches stop reads and withdraw current figures; switching on reads at once", async () => {
    const both = { cli: { codex: "/bin/codex", antigravity: "/bin/agy" }, answer: (f: string, a: readonly string[], l: string[]) => (f.endsWith("codex") ? codexServer()(f, a, l) : agy()(f, a)) }
    const { clock, service, runs, storage } = setup(both)
    await service.start()
    await clock.advance(30_000)
    expect(provider(service, "cli-codex")).toHaveLength(1)
    await service.setSources({ cliOff: ["codex"] })
    expect(provider(service, "cli-codex").some(row => row.current)).toBe(false)
    expect(provider(service, "cli-antigravity")).toHaveLength(1)
    expect(storage[SETTINGS_KEY]).toEqual({ endpoints: true, cli: true, cliOff: ["codex"] })
    await service.setSources({ cli: false })
    expect(provider(service, "cli-antigravity")).toEqual([])
    const before = runs.length
    await clock.advance(2 * 60 * 60_000)
    expect(runs.length).toBe(before)
    await service.setSources({ cli: true, cliOff: [] })
    expect(runs.length).toBeGreaterThan(before)
    expect(provider(service, "cli-codex").some(row => row.current)).toBe(true)
  })

  test("disabling CLI collection and restarting preserves verified inactive history until the same scope is read again", async () => {
    const setupCodex = { cli: { codex: "/bin/codex" }, answer: codexServer() }
    const first = setup(setupCodex)
    await first.service.start()
    await first.clock.advance(30_000)
    const firstKey = provider(first.service, "cli-codex").find(row => row.current)!.account.key
    await first.service.setSources({ cliOff: ["codex"] })
    expect(provider(first.service, "cli-codex").some(row => row.current)).toBe(false)
    expect(first.service.history("cli-codex", firstKey)["codex:secondary"]?.samples).toHaveLength(1)
    await first.service.dispose()

    const restored = setup({ ...setupCodex, storage: first.storage })
    restored.clock.set(start + 61_000)
    await restored.service.start()
    expect(provider(restored.service, "cli-codex").some(row => row.current)).toBe(false)
    expect(restored.service.history("cli-codex")).toEqual({})
    expect(restored.service.history("cli-codex", firstKey)["codex:secondary"]?.samples).toHaveLength(1)
    await restored.service.setSources({ cliOff: [] })
    expect(provider(restored.service, "cli-codex").find(row => row.current)?.account.key).toBe(firstKey)
    expect(restored.service.history("cli-codex", firstKey)["codex:secondary"]?.samples).toHaveLength(2)
    await restored.service.dispose()
  })

  test("losing the Codex executable or signing out withdraws current figures and leaves previously verified history", async () => {
    for (const reason of ["not-installed", "not-signed-in"] as const) {
      const cli: Options["cli"] = { codex: "/bin/codex" }
      let account: unknown = { type: "chatgpt", planType: "pro" }
      const { clock, service } = setup({ cli, answer: (file, args, lines) => codexServer(undefined, account)(file, args, lines) })
      await service.start()
      await clock.advance(30_000)
      const firstKey = provider(service, "cli-codex").find(row => row.current)!.account.key
      if (reason === "not-installed") cli.codex = undefined
      else account = null
      await clock.advance(61_000)
      await service.refresh()
      expect(provider(service, "cli-codex").some(row => row.current)).toBe(false)
      expect(service.state().sources.find(source => source.id === "cli:codex")?.reason).toBe(reason)
      expect(service.history("cli-codex", firstKey)["codex:secondary"]?.samples).toHaveLength(1)
      await service.dispose()
    }
  })

  test("several windows asking at once cause one run per CLI", async () => {
    const { clock, service, runs } = setup({ cli: { codex: "/bin/codex" }, answer: codexServer() })
    await service.start()
    await clock.advance(30_000)
    const first = runs.length
    await Promise.all([service.refresh(), service.refresh(), service.refresh()])
    expect(runs.length).toBe(first)
  })

  test("a 0.1.x window still gets its snapshot; windows are told of changes at most once a second", async () => {
    const { clock, service, emitted } = setup()
    await service.start()
    for (let i = 0; i < 5; i++) {
      clock.set(start + i)
      service.observeResponse("openai", [["x-codex-primary-used-percent", String(10 + i)]], 200, "gpt")
    }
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
    expect((storage[STORE_KEY] as { entries: unknown[] }).entries).toEqual([])
  })
})

describe("telemetry contract", () => {
  const zai = { contract: 1, contributor: "acme-zai", label: "Acme Z.ai", providerID: "zai-coding-plan", windows: [{ id: "5h", kind: "five-hour", usedPercent: 30, basis: "reported" }] }

  test("published figures are current, labelled, listed as a source and never stored", async () => {
    const { clock, service, storage } = setup()
    await service.start()
    expect(service.publish(zai)).toEqual({ accepted: true })
    const entry = provider(service, "zai-coding-plan")[0]!
    expect(entry).toMatchObject({ current: true, contributor: "Acme Z.ai", account: { key: "contrib:acme-zai:!", unverified: true } })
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

  test("an unverified passive observer has no history even when both readings carry a valid window", async () => {
    const { clock, service } = setup()
    await service.start()
    const reset = String(Math.floor((start + 4 * 3_600_000) / 1000))
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.2"], ["anthropic-ratelimit-unified-5h-reset", reset]], 200, "claude")
    await settle()
    clock.set(start + 3_600_000)
    service.observeResponse("anthropic", [["anthropic-ratelimit-unified-5h-utilization", "0.35"], ["anthropic-ratelimit-unified-5h-reset", reset]], 200, "claude")
    await settle()
    const latest = provider(service, "anthropic")[0]!
    expect(latest.windows[0]?.usedPercent).toBe(35)
    expect(service.history("anthropic")).toEqual({})
    expect(service.history("anthropic", latest.account.key)).toEqual({})
    expect(service.history("openai")).toEqual({})
  })
})
