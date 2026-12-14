import { expect, test } from "bun:test"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { i18n } from "../src/i18n"
import { LAYOUT_OPTIONS, PRESENTATION_OPTION, WIDGET_OPTIONS } from "../src/core/widget-options"
import { isTitleKey, titleCase } from "./title-case"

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
  for (const v of ["auto", "open"]) expect(en[`settings.usageRefresh.${v}`]).toBeDefined()
  for (const basis of ["calculated", "estimated"]) expect(en[`allowance.basis.${basis}`]).toBeDefined()
  for (const source of ["response-headers", "socket-frame", "session-event", "opencode-usage", "acp-cooldown", "provider-endpoint", "contributed", "provider-usage"]) expect(en[`allowance.source.${source}`]).toBeDefined()
  for (const state of ["ok", "idle", "none", "error", "off"]) expect(en[`source.state.${state}`]).toBeDefined()
  for (const reason of ["rejected", "pending", "ok", "waiting", "switched-off", "capture-off", "not-connected", "not-in-use", "wrong-credential", "custom-endpoint", "native-route", "not-signed-in", "no-limit", "denied", "throttled", "http", "unreadable", "timeout", "not-installed", "version", "latched", "api-key", "account-mismatch", "bridge-off", "failed"]) expect(en[`source.reason.${reason}`]).toBeDefined()
  for (const id of ["headers", "frames", "claude-agent", "retries", "opencode-usage", "acp-cooldown", "endpoint:opencode-go", "endpoint:openrouter", "endpoint:deepseek", "endpoint:moonshot", "endpoint:vercel", "cli:codex", "cli:antigravity", "cli:claude-code"]) expect(en[`source.name.${id}`]).toBeDefined()
  for (const r of ["contract", "contributor", "provider", "account", "observed-at", "empty", "too-many", "too-frequent"]) expect(en[`source.reject.${r}`]).toBeDefined()
  for (const v of ["host", "mono", "other", "name", "placeholder"]) expect(en[`font.${v}`]).toBeDefined()
  for (const v of ["ready", "unavailable", "loading"]) expect(en[`diag.link.${v}`]).toBeDefined()
})

test("zh catalogue covers every en key and preserves placeholders", () => {
  const zh = i18n.zh as Record<string, string>
  const enKeys = Object.keys(en).sort()
  const zhKeys = Object.keys(zh).sort()
  expect(zhKeys).toEqual(enKeys)

  const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]!).sort()
  const mismatched: string[] = []
  for (const key of enKeys) {
    if (!zh[key]?.trim()) mismatched.push(`${key}: empty`)
    if (placeholders(en[key]!).join(",") !== placeholders(zh[key]!).join(",")) {
      mismatched.push(`${key}: placeholders ${placeholders(en[key]!).join(",")} != ${placeholders(zh[key]!).join(",")}`)
    }
  }
  expect(mismatched).toEqual([])
})

test("settings titles are in title case (\"Type of Tuning\"); their descriptions and choices are not", () => {
  const options = new Set([PRESENTATION_OPTION, ...LAYOUT_OPTIONS, ...Object.values(WIDGET_OPTIONS).flat()].map(d => d.key))
  const wrong = Object.entries(en).filter(([key, value]) => isTitleKey(key, options) && titleCase(value) !== value)
  expect(wrong).toEqual([])
  expect(titleCase("type of tuning")).toBe("Type of Tuning")
  expect(titleCase("working-tree changes")).toBe("Working-Tree Changes")
  expect(isTitleKey("opt.gauge.ring", options)).toBe(false)
  expect(isTitleKey("settings.font.description", options)).toBe(false)
})
