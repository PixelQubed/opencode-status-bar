# Installation and options

The package `@pixelqubed/opencode-status-bar` includes the server, Desktop and terminal entry points.
Native TUI support starts with Status Bar 1.2.0. Both interfaces were tested on Windows with OpenCode
2.4.5 and 2.5.1. You can use the terminal without Desktop or Configurator.

## Install

```powershell
opencode plugin add @pixelqubed/opencode-status-bar
```

Alternatively, add the entry to your existing OpenCode configuration and restart OpenCode.

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar" }] }
```

Desktop users can also install it from [Extension Manager](https://github.com/PixelQubed/opencode-extension-manager).

## First use

Restart the terminal client and run `/status-bar` to open settings. With Configurator active, the
**Status Bar** tab includes a clickable preview. Without it, choose **Widget Layout**. Click a reading
in the footer or run `/status-details` to see its source and details. See the [user guide](guide.md)
for controls and available readings.

Some agents report their allowance during a conversation. In an **OpenCode chat**, choose the agent you want to track
and send it your next message. That first turn establishes the usage link. Once the agent reports an allowance, you
check **Provider Allowances** in the terminal or **Settings → Status bar → Providers** on Desktop.

Figures labelled **Codex CLI** or **Antigravity CLI** come from the standalone tool's own sign-in and appear separately.

## Upgrade

In Desktop’s Extension Manager, open **Installed**, choose **Check for Updates**, then update Status Bar when a new version is
offered. For a manual install, change the existing `plugins` entry to `@pixelqubed/opencode-status-bar@<version>`
using the published version you want. Restart each OpenCode client you use.

If you already use the optional Claude Code status line bridge, look for **Upgrade writer** under **Settings →
Status bar → Providers → Usage Sources**. It keeps the existing status line command.

## Server option

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows the other sources only.
