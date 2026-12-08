import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GitSyncCache, acceptableDirectory, parseCounts, parseGitSync, readGitSync, type Runner } from "../src/core/git-sync"

describe("parseCounts", () => {
  test("left is behind, right is ahead", () => {
    expect(parseCounts("1\t2\n")).toEqual({ behind: 1, ahead: 2 })
    expect(parseCounts("0 0")).toEqual({ behind: 0, ahead: 0 })
    expect(parseCounts("fatal: no upstream")).toBeUndefined()
  })
})

describe("acceptableDirectory", () => {
  test("absolute paths only, without control characters", () => {
    for (const d of ["/home/a/repo", "C:\\Git\\repo", "P:/Git/repo", "\\\\server\\share\\repo"]) expect(acceptableDirectory(d)).toBe(true)
    for (const d of ["repo", "./repo", "", "C:repo", "/a\nb", 42, undefined, "/" + "x".repeat(1000)]) expect(acceptableDirectory(d)).toBe(false)
  })
})

describe("readGitSync", () => {
  const calls: string[][] = []
  const runner =
    (answers: Record<string, string | Error>): Runner =>
    async (_file, args) => {
      calls.push([...args])
      const sub = args.includes("rev-parse") ? "rev-parse" : "rev-list"
      const a = answers[sub]!
      if (a instanceof Error) throw a
      return a
    }
  test("reads the upstream and the counts, read-only and without locks", async () => {
    calls.length = 0
    expect(await readGitSync(runner({ "rev-parse": "origin/main\n", "rev-list": "3\t5\n" }), "/r")).toEqual({ ok: true, sync: { upstream: "origin/main", ahead: 5, behind: 3 } })
    for (const args of calls) {
      expect(args.slice(0, 2)).toEqual(["-C", "/r"])
      expect(args).toContain("--no-optional-locks")
      expect(args).toContain("core.fsmonitor=false")
      expect(args.some(a => /fetch|pull|push|commit|checkout/.test(a))).toBe(false)
    }
  })
  test("a branch without an upstream, and a missing Git, say so", async () => {
    expect(await readGitSync(runner({ "rev-parse": Object.assign(new Error("Exit 128"), { code: 128 }), "rev-list": "" }), "/r")).toEqual({ ok: false, reason: "no-upstream" })
    expect(await readGitSync(runner({ "rev-parse": Object.assign(new Error("spawn git ENOENT"), { code: "ENOENT" }), "rev-list": "" }), "/r")).toEqual({ ok: false, reason: "unavailable" })
    expect(await readGitSync(runner({ "rev-parse": "origin/main", "rev-list": new Error("boom") }), "/r")).toEqual({ ok: false, reason: "unavailable" })
  })
})

describe("GitSyncCache", () => {
  test("one read per directory while fresh, shared by concurrent callers", async () => {
    let now = 0
    let reads = 0
    const cache = new GitSyncCache(
      async () => (reads++, { ok: true as const, sync: { ahead: reads, behind: 0 } }),
      () => now,
      20_000,
    )
    const [a, b] = await Promise.all([cache.get("/r"), cache.get("/r")])
    expect(reads).toBe(1)
    expect(a).toEqual(b)
    now = 19_000
    await cache.get("/r")
    expect(reads).toBe(1)
    now = 21_000
    expect(await cache.get("/r")).toEqual({ ok: true, sync: { ahead: 2, behind: 0 } })
    await cache.get("/other")
    expect(reads).toBe(3)
  })
  test("a failed read is remembered as unavailable", async () => {
    const cache = new GitSyncCache(async () => Promise.reject(new Error("x")), () => 0)
    expect(await cache.get("/r")).toEqual({ ok: false, reason: "unavailable" })
  })
})

describe("parseGitSync", () => {
  test("accepts the server's answers and rejects anything else", () => {
    expect(parseGitSync({ ok: true, sync: { ahead: 1, behind: 2, upstream: "origin/x" } })).toEqual({ ok: true, sync: { ahead: 1, behind: 2, upstream: "origin/x" } })
    expect(parseGitSync({ ok: false, reason: "no-upstream" })).toEqual({ ok: false, reason: "no-upstream" })
    expect(parseGitSync({ ok: false, reason: "weird" })).toEqual({ ok: false, reason: "unavailable" })
    expect(parseGitSync({ ok: true, sync: { ahead: -1, behind: 0 } })).toBeUndefined()
    expect(parseGitSync("nope")).toBeUndefined()
  })
})

// Against a real repository with a real upstream, when Git is installed.
const git = (cwd: string, ...args: string[]) => spawnSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, GIT_TERMINAL_PROMPT: "0" } })
const hasGit = git(tmpdir(), "--version").status === 0
describe.skipIf(!hasGit)("readGitSync with Git", () => {
  test("counts commits ahead of and behind a real upstream", async () => {
    const root = mkdtempSync(join(tmpdir(), "osb-git-"))
    try {
      const id = ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false"]
      git(root, "init", "-q", "--bare", "-b", "main", "origin.git")
      git(root, "clone", "-q", "origin.git", "a")
      const a = join(root, "a")
      git(a, "checkout", "-q", "-b", "main")
      writeFileSync(join(a, "f"), "1")
      git(a, "add", "f")
      git(a, ...id, "commit", "-q", "-m", "one")
      git(a, "push", "-q", "-u", "origin", "main")
      // Two local commits, and one on the upstream from another clone.
      for (const n of ["2", "3"]) {
        writeFileSync(join(a, "f"), n)
        git(a, ...id, "commit", "-q", "-am", n)
      }
      git(root, "clone", "-q", "origin.git", "b")
      const b = join(root, "b")
      writeFileSync(join(b, "g"), "x")
      git(b, "add", "g")
      git(b, ...id, "commit", "-q", "-m", "other")
      git(b, "push", "-q", "origin", "main")
      git(a, "fetch", "-q")
      const run: Runner = async (file, args, env) => {
        const r = spawnSync(file, [...args], { encoding: "utf8", env: { ...process.env, ...env } })
        if (r.error) throw r.error
        if (r.status !== 0) throw Object.assign(new Error(`Exit ${r.status}`), { code: r.status })
        return r.stdout
      }
      expect(await readGitSync(run, a)).toEqual({ ok: true, sync: { upstream: "origin/main", ahead: 2, behind: 1 } })
      git(a, "checkout", "-q", "-b", "local-only")
      expect(await readGitSync(run, a)).toEqual({ ok: false, reason: "no-upstream" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 30_000)
})
