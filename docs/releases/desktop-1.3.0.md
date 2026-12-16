# Status Bar 1.3.0 on Windows

Choose **Settings → Preferences → Language → 简体中文** in OpenCode Desktop to use Simplified Chinese
in Status Bar. Thanks to [TacLoky](https://github.com/TacLoky) for the translation and catalogue test
in [#12](https://github.com/PixelQubed/opencode-status-bar/pull/12).

[Desktop language guide](../guide.md#desktop-language) · [Windows results and capture hashes](windows-1.3.0.json) · [Changelog](../../CHANGELOG.md)

## Desktop 2.5.1

The automated checks ran on 16 December 2026 on Windows 11 x64 in a separate, signed-out Desktop
profile. A loopback fixture supplied the readings. No model requests or provider credentials were needed.

- Switching from English to Simplified Chinese translated the bar, settings and detail views.
  The selection survived a full Desktop restart. With Traditional Chinese selected, Status Bar
  displayed English while the host remained in Traditional Chinese. Switching back restored the translation.
- The preview kept the fixture allowance alongside a sample branch and context. The tooltip explained
  the mix. The divider control read **不透明度**. Projection, point and tooltip descriptions distinguished
  recorded values from forecasts.
- An estimated daily allowance had a saved point labelled **已记录** and a card labelled **估算**.
  Pointer movement also showed held and projected values. At 74% the forecast gave a future time.
  At 100% the weekly card read **按当前速率推算，额度现已耗尽** and its source read **已观测**.
- Widgets, Detail View, Providers and Advanced fit a 468 CSS pixel column at 150% zoom.
  Checks included 100%, 125% and 150% zoom, light and dark themes, reduced motion and 125% Windows scaling.
- Configurator 1.1.1, Wide Mode 1.2.1 and Extension Manager 1.3.1 loaded alongside Status Bar.
  Disabling Status Bar removed its settings page, service and bar while Taskbook remained available.
  Re-enabling restored one bar, the saved chart tracking mode, telemetry schema 2 and the Taskbook widget.
  Turning off the optional widget withdrew it. Taskbook was a local development build.

## Terminal and service checks

Both OpenCode 2.4.5 and 2.5.1 passed fresh installs and upgrades from 1.2.1, scoped history checks,
synthetic Console and bridge tests, and signed-out Windows ConPTY interactions. The terminal kept
its English labels. A fixture supplied a 13% to 37% history. The checks covered resizing, keyboard
and pointer input, ASCII mode after restart and withdrawal. Settings passed with both companion
load orders and without Configurator.

The default background server stalled at startup in the isolated terminal jobs. The tests used
explicitly started, authenticated loopback services with the same interaction assertions. These
results cover that transport. Automatic background startup remains unverified in this environment.

## Build and scope

The locked Windows build used Node 26.15.0, npm 11.21.3 and Bun 1.3.14. TypeScript, 463 tests
and all 11 Chromium harness checks passed. Both npm audits reported zero vulnerabilities.
The build reproduced the committed GUI bundle byte for byte. The catalogue test matched all 882
keys and 135 placeholder occurrences across 109 messages. The eight revised strings were also
checked in Desktop. This was a functional check, without an independent linguistic review.

- Tested source `cd18016b0d3f3086462e0bcf75580f3b37d8e13a`
- Desktop and companion inputs SHA-256 `ca20f23c90e26e6849cfc6ab907f431b168bdfbc82515eef09c11357364a3015`
- Local 92-file archive SHA-256 `58928c834aa8d0c74a6178b27321b1cce965b71c62e13bd1a92d53c9400464fa`

The local archive predates the release documentation. The protected workflow builds and attests
the published archive at the release commit. Its integrity must be verified against npm separately.
