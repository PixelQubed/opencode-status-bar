import { describe, expect, test } from "bun:test"
import { LOGO_NAMES, choiceLogo, logoChoice, logoFor, readableName } from "../src/core/provider-logo"
import { normalise } from "../src/core/prefs"
import { hasLogo, PROVIDER_LOGOS } from "../src/gui/provider-logos"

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
  })
  test("a provider without one has none", () => {
    expect(logoFor("some-unknown-provider", hasLogo)).toBeUndefined()
    expect(logoFor("", hasLogo)).toBeUndefined()
  })
  test("every named logo is bundled, monochrome and free of scripts", () => {
    for (const id of Object.keys(LOGO_NAMES)) {
      expect(hasLogo(id)).toBe(true)
      const body = PROVIDER_LOGOS[id]!.body
      expect(body).toContain("currentColor")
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
