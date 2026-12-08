/**
 * Settings titles are in title case: every word capitalised except short articles, conjunctions and prepositions
 * inside the title ("Type of Tuning"). Descriptions, choices and messages stay in sentence case.
 */
const MINOR = new Set(["a", "an", "the", "and", "but", "or", "nor", "for", "of", "to", "in", "on", "at", "by", "as", "per", "via", "from", "with", "into"])

export function titleCase(text: string): string {
  const words = text.split(" ")
  return words
    .map((word, i) => {
      if (word.includes("{{")) return word
      const edge = i === 0 || i === words.length - 1
      return word
        .split("-")
        .map((part, j) => (!edge && j === 0 && MINOR.has(part) ? part : part.charAt(0).toLocaleUpperCase("en") + part.slice(1)))
        .join("-")
    })
    .join(" ")
}

const WIDGET_IDS = ["divider", "spacer", "server", "branch", "sessions", "model", "context", "tokens", "allowance", "cost", "directory", "title", "duration", "clock", "mcp", "requests"]
/** Keys under `settings.` and `opt.` that are not titles: descriptions, buttons, formats and messages. */
const NOT_TITLES = new Set(["settings.description", "settings.tabs", "settings.minutes", "settings.hours", "settings.reset", "opt.title", "opt.own", "opt.family", "opt.inherited", "opt.default", "opt.resetOne", "opt.resetWidget", "opt.resetWidgetNamed", "opt.resetProvider", "opt.characters"])

/** Whether a message key names a setting, a section, a tab or a widget (the copy written in title case). */
export function isTitleKey(key: string, optionKeys: ReadonlySet<string>): boolean {
  if (NOT_TITLES.has(key)) return false
  const parts = key.split(".")
  if (parts[0] === "widget") return parts.length === 2
  if (parts[0] === "settings") return parts.length === 2 || (parts.length === 3 && (parts[1] === "tab" || parts[1] === "section"))
  if (parts[0] === "layout") return ["layout.divider", "layout.spacer", "layout.every", "layout.gap", "layout.spacer.kindName", "layout.spacer.widthName"].includes(key)
  if (parts[0] === "diag") return ["diag.server", "diag.status", "diag.bar", "diag.contributions"].includes(key)
  if (parts[0] === "opt") {
    if (parts.length === 2) return optionKeys.has(parts[1]!) || parts[1] === "scope"
    return parts.length === 3 && WIDGET_IDS.includes(parts[1]!) && optionKeys.has(parts[2]!)
  }
  return false
}
