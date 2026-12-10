/** Run with an explicit, trusted Codex binary: `bun test/qualification/codex-signed-out.ts /path/to/codex`. */
import { strict as assert } from "node:assert"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { basename, dirname, isAbsolute, join } from "node:path"
import { run } from "../../src/cli-host"
import { CODEX_ARGS, CLI_TIMEOUT_MS, CodexExchange } from "../../src/core/cli"

const file = process.argv[2]
assert(file && isAbsolute(file), "An absolute, trusted Codex binary path is required")
assert(/^(codex|codex\.exe)$/i.test(basename(file)), "Use the native binary rather than a launcher or script")
const binary = realpathSync(file)
const parent = realpathSync(tmpdir())
const allowed = ["initialize", "initialized", "account/read"]
const systemKeys = ["SystemRoot", "WINDIR", "ComSpec", "ProgramFiles", "ProgramFiles(x86)", "ProgramData", "SystemDrive", "PATHEXT"]

async function clean(root: string) {
  const resolved = realpathSync(root)
  assert.equal(dirname(resolved).toLowerCase(), parent.toLowerCase())
  assert(basename(resolved).startsWith("status-bar-codex-signed-out-"))
  // The production runner stops the process on reply. On Windows releasing its cwd can lag that reply.
  for (let retry = 0; ; retry++) {
    try {
      rmSync(resolved, { recursive: true })
      return
    } catch (error) {
      const code = (error as { code?: string }).code
      if (retry >= 20 || (code !== "EBUSY" && code !== "EPERM")) throw error
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
}

async function sample() {
  const root = mkdtempSync(join(parent, "status-bar-codex-signed-out-"))
  let proxyRefusals = 0
  const proxy = createServer((_request, response) => {
    proxyRefusals++
    response.writeHead(503, { Connection: "close" }).end()
  })
  proxy.on("connect", (_request, socket) => {
    proxyRefusals++
    socket.end("HTTP/1.1 503 Restricted fixture\r\nConnection: close\r\nContent-Length: 0\r\n\r\n")
  })
  try {
    await new Promise<void>((resolve, reject) => {
      proxy.once("error", reject)
      proxy.listen(0, "127.0.0.1", resolve)
    })
    const address = proxy.address()
    assert(address && typeof address !== "string")
    const url = `http://127.0.0.1:${address.port}`

    // The production runner merges overrides into its environment. Undefined overrides drop every inherited value
    // except those explicitly restored below. No ambient tokens, launch config or PATH entries reach the child.
    const env: Record<string, string | undefined> = Object.fromEntries(Object.keys(process.env).map(key => [key, undefined]))
    for (const key of systemKeys) env[key] = process.env[key]
    env.PATH = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32") : "/usr/bin:/bin"
    env.HOME = env.USERPROFILE = root
    for (const [key, suffix] of Object.entries({ APPDATA: "roaming", LOCALAPPDATA: "local", TEMP: "tmp", TMP: "tmp", CODEX_HOME: "codex", XDG_CONFIG_HOME: "config", XDG_DATA_HOME: "data", XDG_CACHE_HOME: "cache", XDG_STATE_HOME: "state" })) {
      env[key] = join(root, suffix)
      mkdirSync(env[key], { recursive: true })
    }
    const localProxy = { HTTP_PROXY: url, HTTPS_PROXY: url, ALL_PROXY: url, NO_PROXY: "" }
    Object.assign(env, localProxy, { CI: "1", DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" })
    writeFileSync(join(root, "codex", "config.toml"), 'cli_auth_credentials_store = "file"\ncheck_for_update_on_startup = false\n')

    // `run` uses its parent's temp directory for the child working directory.
    const temp = process.env.TEMP
    const tmp = process.env.TMP
    const tmpdirEnv = process.env.TMPDIR
    process.env.TEMP = process.env.TMP = process.env.TMPDIR = join(root, "tmp")
    env.TMPDIR = process.env.TMPDIR
    try {
      const exchange = new CodexExchange({ version: "qualification" }, Date.now)
      const methods: string[] = []
      let unsafe = false
      let signedOut: boolean | undefined
      const check = (lines: readonly string[]) => lines.every(line => {
        const method = (JSON.parse(line) as { method?: string }).method
        if (typeof method !== "string" || method !== allowed[methods.length]) return false
        methods.push(method)
        return true
      })
      const first = exchange.first()
      assert(check(first), "Unexpected initial method")
      const start = performance.now()
      await run(binary, CODEX_ARGS, env, {
        first,
        reply(line) {
          try {
            const message = JSON.parse(line) as { id?: number; result?: { account?: unknown } }
            if (message.id === 2) {
              signedOut = message.result?.account === null
              if (!signedOut) return { done: true, send: [] }
            }
            const result = exchange.reply(line)
            if (check(result.send)) return result
            unsafe = true
            return { done: true, send: [] }
          } catch {
            return { done: false, send: [] }
          }
        },
      })
      const elapsedMs = Math.round((performance.now() - start) * 10) / 10
      const result = exchange.result()
      assert(signedOut === true, "Disposable profile did not return a null account")
      assert(!unsafe, "Production exchange proposed an unexpected method")
      assert.deepEqual(methods, allowed)
      assert.equal(result.reason, "not-signed-in")
      assert.equal(result.windows.length, 0)
      assert.equal(proxyRefusals, 0, "A request reached the loopback refusal proxy")
      return { version: result.version, reason: result.reason, signedOut, methods, elapsedMs, proxyRefusals }
    } finally {
      for (const [key, value] of Object.entries({ TEMP: temp, TMP: tmp, TMPDIR: tmpdirEnv })) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  } finally {
    if (proxy.listening) await new Promise<void>(resolve => proxy.close(() => resolve()))
    await clean(root)
  }
}

const samples = []
for (let i = 0; i < 3; i++) samples.push(await sample())
// Bun on Windows can retain a closed child-process handle. All owned children and proxy listeners have been stopped.
process.stdout.write(`${JSON.stringify({ timeoutMs: CLI_TIMEOUT_MS, network: "HTTP proxy refusal on loopback", samples }, null, 2)}\n`, () => process.exit(0))
