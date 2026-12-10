![OpenCode Status Bar: plan allowances, context, branch and server state at a glance.](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-status-bar/banner.svg)

[![npm](https://img.shields.io/npm/v/@pixelqubed/opencode-status-bar?style=flat-square&label=npm&color=E5A93F)](https://www.npmjs.com/package/@pixelqubed/opencode-status-bar)
![OpenCode Desktop 2.4.5 or later](https://img.shields.io/badge/OpenCode%20Desktop-2.4.5%2B-3B3350?style=flat-square)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3B3350?style=flat-square)](https://github.com/PixelQubed/opencode-status-bar/blob/main/LICENSE)
[![Buy me a brew](https://img.shields.io/badge/Buy%20me%20a%20brew-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/pixelqubed)

A compact, configurable status bar for **OpenCode V2 Desktop** (2.4.5 or later). It sits under the window content,
uses OpenCode's own type, theme and provider logos, and shows what you otherwise have to go and look for. Status Bar
makes no model requests of its own.

- **Plan allowances** per provider with reset countdowns, or money left where a provider reports a balance.
- **Detail views with graphs:** each window's period from local history, where the pace leads by the reset, and a
  tooltip for any moment. The Detail View tab sets each view's layout, graph style, hover and tooltip, for every
  provider or one, beside a live preview of the view.
- **Context window** use of the session against the model's limit, and the branch with its changes.
- **Arrange it your way:** fourteen widgets, dividers and spacers on the left, in the centre or on the right, by
  dragging or with the keyboard.
- **Nine gauge styles** and each widget's own options, font and size, with Overrides to set or lock one for every
  widget. The bar thins itself in a narrow window.
- **Honest figures:** each says how it was obtained, and an unknown one is never shown as 0 % or 100 %.

![The status bar under an OpenCode window, with a provider's allowance detail open: five-hour and weekly use, reset times and source](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/hero.png)

*Demonstration values, published by a test plugin in a profile with no model credentials.*

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

Restart OpenCode Desktop. For allowances reported during an agent session, send the agent a message **from OpenCode**
to establish the usage link. Then check **Settings → Status bar → Providers**.
[Installation and options](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/install.md).

## Compatibility and limits

- **Usage requests use the keys OpenCode already holds**, each sent only to that provider's own usage address, and
  can be turned off. The plugin reads response headers, never bodies or prompts, and has no analytics.
- **CLI usage (1.1.1):** the Codex and Antigravity CLIs, when installed and signed in, are asked for plan usage through
  their own read-only usage commands, and Claude Code's through an optional status line bridge you add yourself. On by
  default; Settings, Providers turns them off. Nothing is installed or signed in, and no model request is made.
- **ChatGPT plan usage is not available with Sign in with ChatGPT**, OpenCode's default OpenAI sign-in: OpenAI does not
  offer it to apps. A reached limit is still shown.
- **Bottom of the window only:** OpenCode gives plugins no slot at the top.
- **Tested on Windows Desktop.** On Linux only the unit tests and the package build run.
- **The Desktop plugin API is experimental**, so a later OpenCode can break the bar.
- **ChatGPT (Codex sign-in) and Claude Agent plan reads rely on interfaces their vendors do not publish for plugins**;
  they may change.
- **Not verified on screen:** a live session's model, token and context figures.

Details: [privacy and security](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/security.md) and
[compatibility and limits](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/guide.md#compatibility-and-limits).

## Documentation

- [Using the status bar](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/guide.md): gauge styles, widgets, arranging the bar, Overrides, detail views and graphs, settings and screenshots.
- [Telemetry sources](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/telemetry.md) and [provider compatibility](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/providers.md): where each figure comes from.
- [Interoperability](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/interop.md): reading figures, publishing them or adding widgets from another plugin.
- [Development](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/development.md): building, testing and releasing.
- [Changelog](https://github.com/PixelQubed/opencode-status-bar/blob/main/CHANGELOG.md): what changed in each version.

<!-- pixelqubed:more (generated from PixelQubed/.github branding/products.json; do not edit by hand) -->
![](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-status-bar/divider.svg)

## More from PixelQubed

[![Extension Manager for OpenCode: find and manage plugins](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-extension-manager/card.svg)](https://github.com/PixelQubed/opencode-extension-manager)
[![Wide Mode for OpenCode: use your whole screen width](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-wide-mode/card.svg)](https://github.com/PixelQubed/opencode-wide-mode)
[![Configurator for OpenCode: every setting, with previews](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-configurator/card.svg)](https://github.com/PixelQubed/opencode-configurator)
<!-- /pixelqubed:more -->

## Support

If you've found this project useful and fancy buying me a brew, you can support my work on Ko-fi. Contributions are
always appreciated, but never expected. ☕

[Buy me a brew](https://ko-fi.com/pixelqubed)

## Licence

MIT, see [LICENSE](https://github.com/PixelQubed/opencode-status-bar/blob/main/LICENSE). Provider logos are trademarks
of their owners; see [third-party notices](https://github.com/PixelQubed/opencode-status-bar/blob/main/THIRD_PARTY_NOTICES.md).
