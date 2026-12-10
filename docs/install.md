# Installation and options

The package is `@pixelqubed/opencode-status-bar`. It needs OpenCode V2 Desktop 2.4.5 or later and has no runtime
dependencies.

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

or add it to your OpenCode configuration and restart OpenCode Desktop:

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar" }] }
```

You can also install it from the [Extension Manager](https://github.com/PixelQubed/opencode-extension-manager)'s
Discover tab.

## First use

Some agents report their allowance during a conversation. In an **OpenCode chat**, choose the agent you want to track
and send it your next message. That first turn establishes the usage link. Once the agent reports an allowance, you
can see it under **Settings → Status bar → Providers**.

Figures labelled **Codex CLI** or **Antigravity CLI** come from the standalone tool's own sign-in and appear separately.

## Upgrade

In Extension Manager, open **Installed**, choose **Check for Updates**, then update Status Bar when a new version is
offered. For a manual install, change the existing `plugins` entry to `@pixelqubed/opencode-status-bar@<version>`
using the published version you want. Restart OpenCode Desktop after either route.

If you already use the optional Claude Code status line bridge, look for **Upgrade writer** under **Settings →
Status bar → Providers → Usage Sources**. It keeps the existing status line command.

## Server option

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows the other sources only.
