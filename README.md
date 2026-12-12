![OpenCode Status Bar: plan allowances, context, branch and server state at a glance.](https://raw.githubusercontent.com/PixelQubed/.github/main/branding/assets/opencode-status-bar/banner.svg)

[![npm](https://img.shields.io/npm/v/@pixelqubed/opencode-status-bar?style=flat-square&label=npm&color=E5A93F)](https://www.npmjs.com/package/@pixelqubed/opencode-status-bar)
![OpenCode Desktop 2.4.5 or later](https://img.shields.io/badge/OpenCode%20Desktop-2.4.5%2B-3B3350?style=flat-square)
[![Licence: MIT](https://img.shields.io/badge/licence-MIT-3B3350?style=flat-square)](https://github.com/PixelQubed/opencode-status-bar/blob/main/LICENSE)
[![Buy me a brew](https://img.shields.io/badge/Buy%20me%20a%20brew-FF5E5B?style=flat-square&logo=ko-fi&logoColor=white)](https://ko-fi.com/pixelqubed)

A configurable status bar for **OpenCode V2 Desktop** (2.4.5 or later) and the **Windows TUI** (2.5.1).
Both use OpenCode's theme and share the server's telemetry.

- **Plan allowances** with reset countdowns, or a balance where the provider reports one.
- **Detail views** with usage history, pace projections and a live layout preview in settings.
- **Session and Git** widgets show context window use, branch and changes.
- **Desktop** has fourteen widgets and nine gauge styles. Arrange them by dragging or with the keyboard.
- **Widget options** set the layout, font and size. The bar adapts to narrow windows.

![The status bar under an OpenCode window, with a provider's allowance detail open: five-hour and weekly use, reset times and source](https://raw.githubusercontent.com/PixelQubed/opencode-status-bar/main/docs/images/hero.png)

*Demonstration values, published by a test plugin in a profile with no model credentials.*

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

Restart OpenCode. In the terminal, enter `/status-bar` for [details and layout](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/guide.md#terminal).
On Desktop, for allowances reported during a session, choose the agent in an **OpenCode chat** and
send a message to establish the usage link. Then check **Settings → Status bar → Providers**.
[Installation and options](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/install.md).

## Compatibility and limits

- **Provider usage reads** send OpenCode's key only to that provider's usage address. Session capture reads selected
  headers, frame fields and events. Status Bar makes no model requests and collects no analytics.
- **CLI usage** comes from the signed-in Codex and Antigravity CLIs. Account history requires a verified identity.
  You can turn off automatic provider and CLI reads in Providers.
- **Claude usage** comes from OpenCode session events or the optional Claude Code status line bridge.
  On-demand Claude usage is unavailable.
- **Sign in with ChatGPT** shows a reached limit only. The older Codex sign-in relies on response fields that may change.
- **Companion widgets** need unique IDs. The layout reserves `divider:` and `spacer:` for separators and spaces.
- **Host limits.** The Desktop plugin API is experimental. Linux checks cover unit tests and the package build.
- **Not verified on screen:** a live session's model, token and context figures.

[Privacy, security and vulnerability reporting](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/security.md).

## Documentation

- Widgets, gauges and settings in the [user guide](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/guide.md).
- [Telemetry sources](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/telemetry.md) and [provider compatibility](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/providers.md).
- [Interoperability](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/interop.md) for other plugins.
- [Development](https://github.com/PixelQubed/opencode-status-bar/blob/main/docs/development.md) and [changelog](https://github.com/PixelQubed/opencode-status-bar/blob/main/CHANGELOG.md).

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
