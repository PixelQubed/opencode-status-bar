/** Short, locale-aware text for the bar: counts, countdowns, ages and percentages. */

/**
 * Formatters by locale and options, made once: making an Intl formatter costs far more than using one, and the views
 * format every figure they draw again when anything changes. A formatter's output depends only on these two.
 */
const numberFormats = new Map<string, Intl.NumberFormat>()
const dateFormats = new Map<string, Intl.DateTimeFormat>()
function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let format = numberFormats.get(key)
  if (!format) numberFormats.set(key, (format = new Intl.NumberFormat(locale, options)))
  return format
}
export function dateFormat(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${locale}|${JSON.stringify(options)}`
  let format = dateFormats.get(key)
  if (!format) dateFormats.set(key, (format = new Intl.DateTimeFormat(locale, options)))
  return format
}

/** 950, 12.3k, 1.2M: at most three significant figures. */
export function compact(value: number, locale = "en"): string {
  if (!Number.isFinite(value)) return "—"
  return numberFormat(locale, { notation: "compact", maximumSignificantDigits: 3 }).format(value)
}

/** 1,234,567 */
export function whole(value: number, locale = "en"): string {
  return numberFormat(locale, { maximumFractionDigits: 0 }).format(value)
}

/** 42 % (a value already in 0–100), with at most one decimal under 10. */
export function pct(value: number, locale = "en"): string {
  const digits = value > 0 && value < 10 && !Number.isInteger(value) ? 1 : 0
  return numberFormat(locale, { style: "percent", maximumFractionDigits: digits }).format(value / 100)
}

/**
 * A countdown in its two largest units: `3d 4h`, `2h 14m`, `9m`, `45s`. Rounds up to the minute above a minute, so a
 * countdown never reads lower than the time left.
 */
export function countdown(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s"
  if (ms < 60_000) return `${Math.ceil(ms / 1000)}s`
  const minutes = Math.ceil(ms / 60_000)
  const d = Math.floor(minutes / 1440)
  const h = Math.floor((minutes % 1440) / 60)
  const m = minutes % 60
  if (d > 0) return h > 0 ? `${d}d ${h}h` : `${d}d`
  if (h > 0) return m > 0 ? `${h}h ${m}m` : `${h}h`
  return `${m}m`
}

/** How long ago, in its largest unit: `just now`, `5m`, `3h`, `2d`. */
export function age(ms: number): string {
  if (!Number.isFinite(ms) || ms < 60_000) return "<1m"
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m`
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h`
  return `${Math.floor(ms / 86_400_000)}d`
}

/** A US dollar amount with cents, or with more precision under one cent. */
export function usd(value: number, locale = "en"): string {
  const digits = value > 0 && value < 0.01 ? 4 : 2
  return numberFormat(locale, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value)
}

/** An amount of money in its own currency (ISO 4217 code); an unknown code is shown after the number. */
export function money(value: number, currency: string, locale = "en"): string {
  const digits = Math.abs(value) > 0 && Math.abs(value) < 0.01 ? 4 : 2
  try {
    return numberFormat(locale, { style: "currency", currency, minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value)
  } catch {
    return `${numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: digits }).format(value)} ${currency}`
  }
}

/** A clock time for a reset in the user's locale, with the weekday when it is not today. */
export function clock(at: number, now: number, locale = "en"): string {
  const date = new Date(at)
  const same = new Date(now).toDateString() === date.toDateString()
  return dateFormat(locale, same ? { hour: "2-digit", minute: "2-digit" } : { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(date)
}

/** A branch name shortened from the middle, keeping the distinctive end: `feat/mat…-picker`. */
export function middle(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.ceil((max - 1) / 2)
  const tail = Math.floor((max - 1) / 2)
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`
}
