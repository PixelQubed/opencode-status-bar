# Security notes

## Reporting

Open an issue on the repository that names the problem without exploit detail and asks for a private channel; the
maintainer will reply there.

## What the plugin can reach

| Capability | Used for | Limits |
| --- | --- | --- |
| `http.response` and `experimental.ws.receive` hooks | Reading rate-limit headers and frames | Headers only; frames up to 64 KiB that mention rate limits; bodies are never read or kept |
| `ctx.integration.connection` | The API key OpenCode holds for OpenCode Go, OpenRouter, DeepSeek, Moonshot or Vercel AI Gateway | Only for a key connection of an enabled provider that uses its default address; sent only to that provider's fixed HTTPS usage address, redirects refused; never stored, logged, sent over RPC or shown; error text is scrubbed of it and of bearer-like strings |
| `retry` hook and `session.step.ended`, `credential.*`, `integration.updated`, `provider.updated` events | Throttles, Claude agent rate-limit events, account switches | Read-only; the retry decision is never changed; error text is not kept |
| Child processes (the branch's commits ahead and behind, opt-in) | `git rev-parse` and `git rev-list --count`, read-only, in the routed session's folder | No shell; fixed arguments; no network, no fetch, no repository locks; 10 s timeout; output capped. |
| Child processes (coding-agent CLIs, on by default, 1.1.1) | `codex app-server` (`initialize`, `account/read`, `account/rateLimits/read`), `agy --version`, `agy usage --json` | No shell; an absolute executable from the CLI's own override or `PATH`, never a script shim; fixed arguments; a temporary folder; 10 s timeout; output capped; stopped once answered; never kept running. Each CLI uses its own sign-in: no token or credential file is read. Version-gated, and an answer that is not the read asked for switches the CLI off. Claude Code is never run |
| Files outside the host's store (Claude Code bridge, 1.1.1) | Writes the bridge script when the user asks for its command; reads the figures the bridge writes | Only `opencode-status-bar` in the user's state folder. Claude Code's settings are never read or changed; the bridge keeps only `rate_limits` and the version from the status line input |
| `ctx.storage` | Preferences, source settings and the figures seen | Local, the host's own store; figures only, never a credential or a provider's raw answer |

The plugin makes no model request in any configuration. By default its only outbound requests are the provider usage
reads in [telemetry.md](telemetry.md), and only for providers OpenCode already holds an API key for; the CLIs it reads
make their own usage requests with their own sign-in.

## Security review, 1.1.0 (2026-12-08)

A review of what 1.1.0 adds, on Windows, Node 26.14.0, npm 11.21.3. No finding needed a change beyond the tests named.

| Area | What was checked | Result |
| --- | --- | --- |
| Migration and validation | Every stored field passes `normalise` (`src/core/prefs.ts`): choices against their lists, numbers against their range and step, ids against a pattern, at most 128 widgets' options and 64 hidden providers. Revision 6 moves the bar-wide size, spacing and type into Overrides once, only where unset | Pass. A value that fails is dropped, not repaired into something else. Tests: `overrides.test.ts`, `settings-options.test.ts`, `format-prefs.test.ts` |
| Custom fonts and CSS injection | A font name is cleaned (`cleanFont`: letters, digits, spaces, `.`, `_`, `-`; at most six names, 120 characters) before it is saved, and a stored font is kept only if it is already clean (`isFontValue`). It reaches CSS only through `fontOf`/`fontStack`, which quotes each name. Installed fonts are found by measuring text on an unattached canvas; nothing is requested or listed from the system | Pass. Quotes, semicolons, braces, `url(`, `@import`, backslash escapes and control characters cannot reach a style. Test: "untrusted values never reach CSS unchecked" |
| Other untrusted values in the page | Provider names are cleaned and rendered as text. The only `innerHTML` is a provider logo from the package's own bundled table, looked up by own key. Inline styles carry numbers from validated options | Pass |
| Telemetry privacy and credentials | Keys stay in the server part; source details sent to the window are scrubbed of the key and of bearer-like strings (`scrub`, `src/core/endpoints.ts`) and clamped to 140 characters. The window receives figures, states and reasons only | Pass |
| Developer mode | Read only by the settings page (`src/gui/settings.tsx`) to show or hide rows. It changes no collection, schedule, request, authentication or stored preference other than itself, and logs nothing | Pass. It shows the same scrubbed source states the window already holds; no credential or response body exists in the window to show |
| Contribution interface | Contributed figures and widgets are validated by the contract (`src/core/contrib.ts`): ids, provider, account, age, rate and size limits; text clamped, control characters removed; a contributed figure never replaces an observed one | Pass (unchanged since 1.0; its tests pass) |
| Git child processes | `git -C <dir> rev-parse` and `rev-list --count` only, with fixed arguments, no shell, `core.fsmonitor=false`, no optional locks, no terminal prompt, a 10 s timeout and 1 MiB of output. The directory must be absolute (it cannot start with `-`), have no control characters and be at most 1000 characters | Pass. Git applies its own `safe.directory` ownership check to the repository |
| Diagnostics and cleanup | Hiding the bar or disabling the plugin releases every timer, listener, observer, channel and subscription the Diagnostics section counts; the font list and settings add none | Pass in the browser harness: hiding the bar took its count from 2 observers to 0 timers, listeners, observers, channels and subscriptions. The harness has no live data layer, so its count was not exercised there |

`npm audit --omit=dev`, `npm audit` and `bun audit`, 2026-12-09, on the lockfiles at `554c59b`: 0 vulnerabilities each.
No `audit fix` was run. `bun.lock` had last been written before the overrides below and still held the vulnerable
`tar`, `minimatch`, `glob` and `cross-spawn` (30 findings in `bun audit`); it was regenerated from `package.json` with
`bun install --lockfile-only`, which changed only those packages and their own dependencies, to the overridden ranges.

## Dependency audit, 2026-12-06 (`0.1.0-rc.2`, lockfile `package-lock.json`)

| Command | Before | After |
| --- | --- | --- |
| `npm audit --omit=dev` | 0 vulnerabilities | 0 vulnerabilities |
| `npm audit` (all dependencies) | 17 (3 critical, 1 high, 13 moderate), all inside `@opencode/plugin` → `@opencode/util` (a development dependency that is not shipped): `tar`, `minimatch`, `glob`, `cross-spawn` and the npm tooling that depends on them | 0 vulnerabilities |

The fix is `overrides` in `package.json` (`tar` ^8.1.3, `minimatch` ^11.0.10, `glob` ^15.0.0, `cross-spawn` ^7.1.1),
the versions that carry the fixes. They affect only the development tree: the published package declares no runtime
dependencies, and `effect` and `@opencode/plugin` are peers that the host provides. Remove an override when the SDK
ships a release that no longer needs it. CI runs `npm audit --omit=dev --audit-level=low` on every change, and the
publish workflow also runs `npm audit --audit-level=high`.

## Release integrity

- Packages are built on a GitHub-hosted Linux runner from the lockfile (`npm ci --ignore-scripts`), after the check,
  and the committed GUI bundle must be reproduced byte for byte.
- The publish job never checks out repository code. It publishes the tarball the qualify job verified, after checking
  its SHA-256, with npm provenance, in the `npm-publish` environment.
- A release tag must equal `v<package.json version>` and point at a commit on `main`.
