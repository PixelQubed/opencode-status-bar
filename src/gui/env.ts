/**
 * What every bar part needs: translation, locale, the allowance judging options, and the shared wording helpers.
 */
import type { Context } from "@opencode/plugin/gui"
import { classify, type AllowanceState, type AllowanceWindow } from "../core/allowance"
import { pct } from "../core/format"
import type { Prefs } from "../core/prefs"
import { basisOf } from "../core/provenance"
import type { Status } from "./status"

export type Tone = "success" | "warning" | "danger" | "muted" | undefined
export type Priority = "high" | "medium" | "low"

export function createEnv(ctx: Context, status: Status, prefs: () => Prefs) {
  const t = (key: string, params?: Record<string, string | number>) => ctx.t(key, params)
  /** A message with a plural form: `key.one` for 1, `key.other` otherwise, with `count` filled in. */
  const tn = (key: string, count: number, params: Record<string, string | number> = {}) => t(`${key}.${count === 1 ? "one" : "other"}`, { ...params, count })
  const locale = () => ctx.locale.locale()
  const opts = () => ({ now: status.now(), staleAfterMs: prefs().staleMinutes * 60_000, warnAt: prefs().warnAt })
  const detailed = () => prefs().density === "detailed"
  const shown = (p: number) => (prefs().allowanceDisplay === "left" ? 100 - p : p)
  const shownText = (p: number) => t(prefs().allowanceDisplay === "left" ? "allowance.left" : "allowance.used", { value: pct(shown(p), locale()) })
  const stateOf = (w: AllowanceWindow | undefined): AllowanceState => classify(w, opts())
  const windowName = (w: AllowanceWindow) => {
    const base = t(`kind.${w.kind}`)
    const extra = w.scope && /_(.+)$/.exec(w.scope)?.[1]
    if (extra) return `${base} · ${extra}`
    if (w.kind === "minute" && w.unit) return `${base} · ${t(`unit.${w.unit}`)}`
    return base
  }
  return { ctx, status, prefs, t, tn, locale, opts, detailed, shown, shownText, stateOf, windowName, basisOf }
}

export type Env = ReturnType<typeof createEnv>

export const toneOf = (state: AllowanceState): Tone =>
  state === "exhausted" ? "danger" : state === "warning" ? "warning" : state === "stale" || state === "unknown" ? "muted" : undefined
