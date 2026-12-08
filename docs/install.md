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
Discover tab. Then open **Settings → Status bar**.

## Server option

```json
{ "plugins": [{ "package": "@pixelqubed/opencode-status-bar", "options": { "capture": false } }] }
```

`capture: false` stops reading response headers and frames; the bar then shows the other sources only.
