import { describe, expect, test } from "bun:test"
import { MAX_CODEX_PATH, cleanCodexPath, isAbsolutePath, resolveCodex, type CodexFs } from "../src/core/codex-path"

const B = "\\"
const win = (...parts: string[]) => parts.join(B)

const fake = (files: string[], dirs: string[], native?: Record<string, string>, windows = true): CodexFs => ({
  kind: p => (files.includes(p) ? "file" : dirs.includes(p) ? "dir" : undefined),
  join: (...parts) => parts.join(windows ? B : "/"),
  dirname: p => p.slice(0, Math.max(p.lastIndexOf(B), p.lastIndexOf("/"))),
  native: d => native?.[d],
  windows,
})

describe("cleanCodexPath", () => {
  test("trims, unquotes, drops control characters and bounds the length", () => {
    expect(cleanCodexPath(`  "${win("C:", "Tools", "codex.exe")}"  `)).toBe(win("C:", "Tools", "codex.exe"))
    expect(cleanCodexPath(`C:${B}a${String.fromCharCode(0)}${String.fromCharCode(10)}b`)).toBe(`C:${B}ab`)
    expect(cleanCodexPath("x".repeat(1000)).length).toBe(MAX_CODEX_PATH)
    expect(cleanCodexPath(42)).toBe("")
  })
  test("only absolute paths are accepted", () => {
    expect(isAbsolutePath(win("C:", "x"))).toBe(true)
    expect(isAbsolutePath("C:/x")).toBe(true)
    expect(isAbsolutePath(B + B + "host" + B + "share")).toBe(true)
    expect(isAbsolutePath("/usr/bin/codex")).toBe(true)
    expect(isAbsolutePath("codex.exe")).toBe(false)
    expect(isAbsolutePath(".." + B + "codex")).toBe(false)
  })
})

describe("resolveCodex", () => {
  const tools = win("C:", "Tools")
  const exe = win(tools, "codex.exe")
  test("an executable path is used as given", () => expect(resolveCodex(exe, fake([exe], []))).toBe(exe))
  test("a folder holding the executable, or a bin folder under it", () => {
    expect(resolveCodex(tools, fake([exe], [tools]))).toBe(exe)
    const bin = win(tools, "bin", "codex.exe")
    expect(resolveCodex(tools, fake([bin], [tools]))).toBe(bin)
  })
  test("an npm shim or an npm global folder resolves to the native executable", () => {
    const npm = win("C:", "npm")
    const native = win(npm, "node_modules", "@openai", "codex", "node_modules", "@openai", "codex-win32-x64", "vendor", "x", "bin", "codex.exe")
    const shim = win(npm, "codex.cmd")
    expect(resolveCodex(shim, fake([shim], [], { [npm]: native }))).toBe(native)
    expect(resolveCodex(npm, fake([], [npm], { [npm]: native }))).toBe(native)
  })
  test("nothing runnable, or a relative path, resolves to nothing", () => {
    expect(resolveCodex(win("C:", "missing"), fake([], []))).toBeUndefined()
    expect(resolveCodex("codex.exe", fake(["codex.exe"], []))).toBeUndefined()
    expect(resolveCodex("", fake([], []))).toBeUndefined()
  })
})
