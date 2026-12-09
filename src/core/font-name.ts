/** Font names as the user types them, cleaned: what a custom font option and the bar's typeface accept. */

/** The longest font list kept, in characters. */
export const MAX_FONT = 120

/** Up to six font names, without quotes or anything a CSS font list could not hold, at most MAX_FONT characters. */
export function cleanFont(value: unknown): string {
  if (typeof value !== "string") return ""
  return value
    .split(",")
    .map(name => name.replace(/["']/g, "").replace(/[^\p{L}\p{N} ._-]+/gu, " ").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .slice(0, 6)
    .join(", ")
    .slice(0, MAX_FONT)
}
