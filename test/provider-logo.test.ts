import { describe, expect, test } from "bun:test"
import { LOGO_NAMES, choiceLogo, logoChoice, logoFor, readableName, shortProviderName } from "../src/core/provider-logo"
import { normalise } from "../src/core/prefs"
import { hasLogo, LOGO_ALIASES, PROVIDER_LOGOS, resolveLogo } from "../src/gui/provider-logos"

describe("short provider names", () => {
  test("plan and gateway suffixes go; the name is never cut from the middle", () => {
    expect(shortProviderName("Z.AI Coding Plan")).toBe("Z.AI")
    expect(shortProviderName("Vercel AI Gateway")).toBe("Vercel")
    expect(shortProviderName("MiniMax Coding Plan (China)")).toBe("MiniMax")
    expect(shortProviderName("Kimi For Coding")).toBe("Kimi")
    expect(shortProviderName("OpenAI")).toBe("OpenAI")
    expect(shortProviderName("Moonshot AI")).toBe("Moonshot AI")
    expect(shortProviderName("Thinking Machines")).toBe("Thinking")
    expect(shortProviderName("Supercalifragilistic")).toBe("Supercalifr…")
    expect(shortProviderName("Plan")).toBe("Plan")
    for (const name of ["Z.AI Coding Plan", "GitHub Copilot", "Amazon Bedrock", "CloudFerro Sherlock"]) expect(shortProviderName(name)).not.toMatch(/.…./)
  })
})

describe("readable names", () => {
  test("a known provider by its name, any other in sentence case, never as a raw id", () => {
    expect(readableName("claude-agent")).toBe("Claude")
    expect(readableName("deepseek")).toBe("DeepSeek")
    expect(readableName("zai-coding-plan")).toBe("Z.AI Coding Plan")
    expect(readableName("acme-cloud_eu")).toBe("Acme cloud eu")
  })
})

describe("logoFor", () => {
  test("a provider with its own logo, and the ones OpenCode names differently", () => {
    expect(logoFor("openai", hasLogo)).toBe("openai")
    expect(logoFor("claude-agent", hasLogo)).toBe("claude-agent")
    expect(logoFor("antigravity-acp", hasLogo)).toBe("google")
    expect(logoFor("OpenCode-Go", hasLogo)).toBe("opencode-go")
    expect(logoFor("chatgpt", hasLogo)).toBe("openai")
    expect(logoFor("xai-something", hasLogo)).toBe("xai")
    expect(logoFor("zai-coding-plan", hasLogo)).toBe("zai-coding-plan")
    expect(resolveLogo("zai-coding-plan")).toBe("zai")
    expect(logoFor("minimax-cn-coding-plan", hasLogo)).toBe("minimax")
    expect(logoFor("zhipuai", hasLogo)).toBeDefined()
    expect(logoFor("google-vertex", hasLogo)).toBe("google-vertex")
    expect(resolveLogo("google-vertex")).toBe("google")
  })
  test("a provider without one has none", () => {
    expect(logoFor("some-unknown-provider", hasLogo)).toBeUndefined()
    expect(logoFor("", hasLogo)).toBeUndefined()
  })
  test("OpenCode's generic placeholder is not bundled as a mark", () => {
    for (const id of ["lmstudio", "synthetic", "requesty", "chutes"]) expect(hasLogo(id)).toBe(false)
    for (const target of Object.values(LOGO_ALIASES)) expect(PROVIDER_LOGOS[target]).toBeDefined()
    for (const id of Object.keys(PROVIDER_LOGOS)) expect(LOGO_NAMES[id]).toBeDefined()
  })
  test("every named logo is bundled, monochrome and free of scripts", () => {
    for (const id of Object.keys(LOGO_NAMES)) {
      expect(hasLogo(id)).toBe(true)
      const body = PROVIDER_LOGOS[resolveLogo(id)!]!.body
      // Monochrome: currentColor, or no colour at all (the logo's CSS fill applies); never a fixed colour.
      for (const m of body.matchAll(/(?:fill|stroke|stop-color)\s*=\s*"([^"]+)"/g)) expect(m[1]).toMatch(/^(currentColor|none)$/i)
      expect(body).not.toMatch(/<script|on[a-z]+=/i)
    }
  })
  test("choices round-trip", () => {
    expect(choiceLogo(logoChoice("openai"))).toBe("openai")
    expect(choiceLogo("brain")).toBeUndefined()
  })
})

describe("stored icon choices", () => {
  test("logo, initial and host icons are kept; anything else is dropped", () => {
    const prefs = normalise({ providerIcons: { a: "logo:openai", b: "initial", c: "brain", d: "<script>", e: "logo:Bad Id" } } as never)
    expect(prefs.providerIcons).toEqual({ a: "logo:openai", b: "initial", c: "brain" })
  })
})
