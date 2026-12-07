/**
 * Which monochrome logo marks a provider. The logos are the ones OpenCode itself uses for its providers (see
 * `scripts/provider-icons.mjs`); a provider with none is marked by its initial. Pure: the set of known logos is passed in.
 */

/** Display names of the bundled logos, for the icon choice in settings. */
export const LOGO_NAMES: Readonly<Record<string, string>> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  "claude-agent": "Claude",
  google: "Google",
  opencode: "OpenCode",
  "opencode-go": "OpenCode Go",
  "github-copilot": "GitHub Copilot",
  xai: "xAI",
  mistral: "Mistral",
  meta: "Meta",
  perplexity: "Perplexity",
  openrouter: "OpenRouter",
  groq: "Groq",
  cohere: "Cohere",
  nvidia: "NVIDIA",
  lmstudio: "LM Studio",
  zai: "Z.AI",
  togetherai: "Together AI",
  "fireworks-ai": "Fireworks AI",
  vercel: "Vercel",
  gitlab: "GitLab",
  synthetic: "Synthetic",
}

/** Names for providers that have no bundled logo but whose usage the bar can read. */
const EXTRA_NAMES: Readonly<Record<string, string>> = {
  deepseek: "DeepSeek",
  moonshotai: "Moonshot AI",
  "vercel-ai-gateway": "Vercel AI Gateway",
  "zai-coding-plan": "Z.AI Coding Plan",
  "antigravity-acp": "Antigravity",
}

/**
 * A readable name for a provider OpenCode has not named (one that is not installed, such as a contributor's): a known
 * name, else the id in sentence case (`acme-cloud` → `Acme cloud`). Never the raw id with its dashes.
 */
export function readableName(providerID: string): string {
  const id = providerID.trim()
  const known = LOGO_NAMES[id.toLowerCase()] ?? EXTRA_NAMES[id.toLowerCase()]
  if (known) return known
  const words = id.split(/[-_.:/]+/).filter(Boolean).join(" ")
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : id
}

/** Providers OpenCode names differently from the company whose mark they carry. */
const ALIASES: readonly (readonly [RegExp, string])[] = [
  [/^(antigravity|gemini|google)/, "google"],
  [/^(openai|chatgpt|codex)/, "openai"],
  [/^claude/, "claude-agent"],
  [/^anthropic/, "anthropic"],
]

/** The logo id for a provider id, or undefined when there is none. */
export const logoFor = (providerID: string, known: (id: string) => boolean): string | undefined => {
  const id = providerID.trim().toLowerCase()
  if (known(id)) return id
  for (const [pattern, logo] of ALIASES) if (pattern.test(id) && known(logo)) return logo
  const head = id.split(/[-_.:/]/)[0]
  return head && known(head) ? head : undefined
}

/** A stored icon choice: "initial", a logo (`logo:<id>`), or anything else (a host icon name). */
export const LOGO_PREFIX = "logo:"
export const logoChoice = (id: string) => `${LOGO_PREFIX}${id}`
export const choiceLogo = (choice: string | undefined): string | undefined => (choice?.startsWith(LOGO_PREFIX) ? choice.slice(LOGO_PREFIX.length) : undefined)
