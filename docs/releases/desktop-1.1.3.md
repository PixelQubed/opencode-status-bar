# Desktop qualification for @pixelqubed/opencode-status-bar 1.1.3

PixelQubed reviewed and accepted these results on 12 December 2026.

## Test environment

All four packed candidates loaded together in an isolated, signed-out OpenCode Desktop 2.5.1 profile on Windows 11 build 26200 at 125% display scaling. The session used Configurator 1.0.1, Wide Mode 1.1.0, Status Bar 1.1.3 and Extension Manager 1.2.0. No model sessions were created.

The widget API rejected spacer:clock and divider:clock and accepted release.clock. Enabled the Taskbook widget using companion revision d773e9272d54892cb05c027e3baf6ac01e3d4e67. Taskbook stayed active while Status Bar was disabled. After reactivation and reload the layout contained exactly one taskbook.tasks entry.

Fresh installation and upgrade from the previous stable package passed on OpenCode services 2.4.5 and 2.5.1. Native UI checks covered Desktop 2.5.1 only.

## Tested inputs

- Merged source `71277fd718172732344c319fe243d57cd3afd4e5`
- Desktop and companion inputs (SHA-256) `0594c13f75fc88cb2a7da29046f041e1d50f281cffd5467b6fd7b9849259b682`
- Local qualification archive (SHA-256) `a50aa1a4c49973c0850eb13683b3aa9d8e4902b9893a48a259d1dd4cbe39d8c1`

The release workflow builds and attests its own archive from the release commit.
