# Desktop and terminal qualification for @pixelqubed/opencode-status-bar 1.2.1

## Windows Desktop 2.5.1

All four packed candidates ran together in a disposable, signed-out profile on 13 December 2026.
Configurator 1.1.1, Status Bar 1.2.1, Wide Mode 1.2.1 and Extension Manager 1.3.1 activated.
The Widgets page showed Server, Git Branch and Allowances. Disabling the plugin removed its page and service. Both returned on reactivation and the state RPC reported schema 2.

Only `package.json` changed in the Desktop and companion input set. The new description and search
keyword identify terminal support. Comparing the candidate with the published 1.2.0 archive
showed identical file lists and 88 byte-identical files, including every
runtime file. Only the README, changelog and package metadata differed.

PixelQubed authorised the documentation release. These automated checks supplement the
[previous native qualification](desktop-1.2.0.md) for unchanged Desktop and terminal behaviour.

## Terminal and service checks

The new screenshot comes from an isolated OpenCode 2.5.1 terminal on Windows using the published
plugins with demonstration data. The previous terminal checks apply to these identical runtime files.

Fresh installation and upgrade from 1.2.0 passed on OpenCode services 2.4.5 and 2.5.1.

## Local qualification inputs

- Tested source `e7f7a93c5fc9027f751d73a3b064e217761e10c5`
- Identical tree on main `893eb300e3bb7bc2a6e0cf2e9303514a4810c3e3`
- Desktop and companion inputs (SHA-256) `486ea6c4f3faf26f54d103f1472e2e438945bbd59dea122f1685ee29969d5e0d`
- Local archive (SHA-256) `7896d5f9a702cc50108168892c432020113609d8ab65cebd0f986f35c7fa6cc9`

The protected workflow builds, verifies and attests the release archive at the merge commit.
