/**
 * Which monochrome logo marks a provider. The logos are the ones OpenCode itself uses for its providers (see
 * `scripts/provider-icons.mjs`); a provider with none is marked by its initial. Pure: the set of known logos is passed in.
 */

/** Display names of the bundled logos (one per mark), for the icon choice in settings. */
export const LOGO_NAMES: Readonly<Record<string, string>> = {
  abacus: "Abacus",
  aihubmix: "AIHubMix",
  alibaba: "Alibaba",
  "alibaba-cn": "Alibaba China",
  "amazon-bedrock": "Amazon Bedrock",
  anthropic: "Anthropic",
  azure: "Azure",
  bailing: "Bailing",
  baseten: "Baseten",
  berget: "Berget AI",
  cerebras: "Cerebras",
  "claude-agent": "Claude",
  "cloudferro-sherlock": "CloudFerro Sherlock",
  "cloudflare-ai-gateway": "Cloudflare",
  cohere: "Cohere",
  deepseek: "DeepSeek",
  digitalocean: "DigitalOcean",
  evroc: "evroc",
  fastrouter: "FastRouter",
  "fireworks-ai": "Fireworks AI",
  firmware: "Firmware",
  friendli: "Friendli",
  "github-copilot": "GitHub Copilot",
  "github-models": "GitHub Models",
  gitlab: "GitLab",
  google: "Google",
  groq: "Groq",
  helicone: "Helicone",
  huggingface: "Hugging Face",
  iflowcn: "iFlow",
  inception: "Inception",
  inference: "Inference.net",
  "io-net": "IO.NET",
  jiekou: "Jiekou",
  kilo: "Kilo",
  "kimi-for-coding": "Kimi",
  meituan: "Meituan",
  meta: "Meta",
  minimax: "MiniMax",
  mistral: "Mistral",
  moark: "Moark",
  modelscope: "ModelScope",
  moonshotai: "Moonshot AI",
  "nano-gpt": "NanoGPT",
  nebius: "Nebius",
  nova: "Nova",
  nvidia: "NVIDIA",
  "ollama-cloud": "Ollama Cloud",
  openai: "OpenAI",
  opencode: "OpenCode",
  "opencode-go": "OpenCode Go",
  openrouter: "OpenRouter",
  ovhcloud: "OVHcloud",
  perplexity: "Perplexity",
  poe: "Poe",
  "privatemode-ai": "Privatemode",
  "qihang-ai": "Qihang",
  "qiniu-ai": "Qiniu",
  reflection: "Reflection",
  scaleway: "Scaleway",
  siliconflow: "SiliconFlow",
  stackit: "STACKIT",
  stepfun: "StepFun",
  submodel: "Submodel",
  tencent: "Tencent",
  thinkingmachines: "Thinking Machines",
  togetherai: "Together AI",
  v0: "v0",
  venice: "Venice",
  vercel: "Vercel",
  vivgrid: "Vivgrid",
  vultr: "Vultr",
  xai: "xAI",
  xiaomi: "Xiaomi",
  zai: "Z.AI",
  zenmux: "ZenMux",
}

/** Names for providers that share another's mark, have none, or whose usage the bar can read without one. */
const EXTRA_NAMES: Readonly<Record<string, string>> = {
  lmstudio: "LM Studio",
  synthetic: "Synthetic",
  zhipuai: "Zhipu AI",
  "zai-coding-plan": "Z.AI Coding Plan",
  "zhipuai-coding-plan": "Zhipu AI Coding Plan",
  "minimax-coding-plan": "MiniMax Coding Plan",
  "moonshotai-cn": "Moonshot AI China",
  "google-vertex": "Google Vertex AI",
  "vercel-ai-gateway": "Vercel AI Gateway",
  "antigravity-acp": "Antigravity",
  // Figures from coding-agent CLIs whose account is not one OpenCode is shown to use (core/cli.ts).
  "cli-codex": "Codex CLI",
  "cli-antigravity": "Antigravity CLI",
  "cli-claude-code": "Claude Code",
  llama: "Llama",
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

/** Words that say how a provider is sold or reached rather than who it is: dropped from the short name. */
const SUFFIX = /\s+(?:(?:ai\s+)?gateway|(?:for\s+)?coding(?:\s+plan)?|plan|subscription|api)$/i

/**
 * A provider's name short enough for a cell, still recognisable: no trailing qualifier in brackets, no plan or gateway
 * suffix (`Z.AI Coding Plan` → `Z.AI`), then the first word when it is still long (`Thinking Machines` → `Thinking`),
 * cut at the end only as a last resort. Never cut from the middle: `Z.AI Co…g Plan` names nothing.
 */
export function shortProviderName(name: string, max = 12): string {
  let short = name.replace(/\s*\([^)]*\)\s*$/, "").trim()
  for (let previous = ""; previous !== short && SUFFIX.test(short); ) {
    previous = short
    short = short.replace(SUFFIX, "").trim()
  }
  if (!short) short = name.trim()
  if (short.length <= max) return short
  const first = short.split(/\s+/)[0]!
  if (first.length >= 2 && first.length <= max) return first
  return `${short.slice(0, max - 1).trimEnd()}…`
}

/** Providers OpenCode names differently from the company whose mark they carry. */
const ALIASES: readonly (readonly [RegExp, string])[] = [
  [/^(antigravity|gemini|google|cli-antigravity)/, "google"],
  [/^(openai|chatgpt|codex|cli-codex)/, "openai"],
  [/^(claude|cli-claude-code)/, "claude-agent"],
  [/^anthropic/, "anthropic"],
  [/^(zhipu|bigmodel)/, "zai"],
  [/^(kimi|moonshot)/, "moonshotai"],
]

/** The logo id for a provider id, or undefined when there is none. */
export const logoFor = (providerID: string, known: (id: string) => boolean): string | undefined => {
  const id = providerID.trim().toLowerCase()
  if (known(id)) return id
  for (const [pattern, logo] of ALIASES) if (pattern.test(id) && known(logo)) return logo
  // A regional or plan variant of a known provider: `minimax-cn-coding-plan` → `minimax`.
  const bare = id.replace(/(?:-(?:cn|eu|us|global|intl))?(?:-(?:coding-plan|plan|coding|cloud|api))?$/, "")
  if (bare !== id && known(bare)) return bare
  const head = id.split(/[-_.:/]/)[0]
  return head && known(head) ? head : undefined
}

/** A stored icon choice: "initial", a logo (`logo:<id>`), or anything else (a host icon name). */
export const LOGO_PREFIX = "logo:"
export const logoChoice = (id: string) => `${LOGO_PREFIX}${id}`
export const choiceLogo = (choice: string | undefined): string | undefined => (choice?.startsWith(LOGO_PREFIX) ? choice.slice(LOGO_PREFIX.length) : undefined)
