import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { i18n } from "../src/i18n"

const en = i18n.en as Record<string, string>
const dirs = ["src/gui", "src"]
const files = dirs.flatMap(dir => readdirSync(dir).filter(f => /\.(tsx?|ts)$/.test(f)).map(f => join(dir, f)))

/** Literal keys passed to `t("…")`, `ctx.t("…")` and `tn("…")`; dynamic keys (template strings) are skipped. */
function keys(source: string) {
  const plain = [...source.matchAll(/(?:\bt|ctx\.t)\(\s*"([A-Za-z][\w.-]*)"/g)].map(m => m[1]!)
  const plural = [...source.matchAll(/\btn\(\s*"([A-Za-z][\w.-]*)"/g)].map(m => m[1]!)
  return { plain, plural }
}

test("every literal message key used in the sources exists", () => {
  const missing: string[] = []
  for (const file of new Set(files)) {
    const { plain, plural } = keys(readFileSync(file, "utf8"))
    for (const key of plain) if (!(key in en)) missing.push(`${file}: ${key}`)
    for (const key of plural) for (const form of ["one", "other"]) if (!(`${key}.${form}` in en)) missing.push(`${file}: ${key}.${form}`)
  }
  expect(missing).toEqual([])
})

test("dynamic key families have copy for every member", () => {
  for (const state of ["idle", "running", "waiting"]) expect(en[`activity.state.${state}`]).toBeDefined()
  for (const basis of ["observed", "reported", "configured", "stale", "unavailable"]) expect(en[`allowance.basis.${basis}`]).toBeDefined()
  for (const kind of ["five-hour", "daily", "weekly", "monthly", "rolling", "minute", "cooldown", "budget", "other"]) expect(en[`kind.short.${kind}`]).toBeDefined()
  for (const v of ["activity", "1m", "5m"]) expect(en[`settings.gitRefresh.${v}`]).toBeDefined()
  for (const v of ["off", "30s", "1m", "5m"]) expect(en[`settings.acpRefresh.${v}`]).toBeDefined()
  for (const v of ["manual", "open"]) expect(en[`settings.usageRefresh.${v}`]).toBeDefined()
  for (const v of ["compact", "detailed"]) expect(en[`settings.density.${v}`]).toBeDefined()
  for (const v of ["ready", "unavailable", "loading"]) expect(en[`diag.link.${v}`]).toBeDefined()
})
