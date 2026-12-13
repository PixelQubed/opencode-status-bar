# Desktop and terminal qualification for @pixelqubed/opencode-status-bar 1.2.0

## Windows Desktop 2.5.1

All four packed candidates ran together in a disposable, signed-out profile on 13 December 2026.
Configurator 1.1.0, Status Bar 1.2.0, Wide Mode 1.2.0 and Extension Manager 1.3.0 activated.
The Desktop preview displayed the context and server widgets. Disabling Status Bar removed its service and page. Re-enabling it restored both and the telemetry RPC reported schema 2.

The Desktop bundle matched the previous stable release byte for byte. Only `bun.lock`, `package-lock.json`, `package.json`
changed in the Desktop and companion input set. The [previous Desktop checks](desktop-1.1.3.md)
remain applicable to unchanged controls and companion contracts.

PixelQubed authorised this release subject to successful preview and verification.
This record combines the earlier maintainer review with automated checks of the new packages.

## Terminal and service checks

The session footer matched the live preview in Settings. Clicking widgets selected their sections. Hiding and resetting Session Tokens updated the preview, resizing preserved the row and closing the editor restored the draft.
Combined Windows terminal runs used OpenCode 2.5.1 and 2.4.5 in opposite plugin orders with synthetic readings.
Fresh installation and upgrade from 1.1.3 passed on OpenCode services 2.4.5 and 2.5.1.

## Local qualification inputs

- Source `ebc192157ea62aaadb37261797e49951df2ec6d3`
- Desktop and companion inputs (SHA-256) `d13503e5e11cdd9f60ed3b582aa78b144c060972078fe4dee6f2afd4d105dd18`
- Local archive (SHA-256) `26a38849f2d7aece57b919b2689e2f95c17241fd1207274c77d23c68598e8c8a`

The protected workflow builds, verifies and attests the release archive at the merge commit.
