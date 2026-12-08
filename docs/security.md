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
| Child processes (the branch's commits ahead and behind, opt-in) | `git rev-parse` and `git rev-list --count`, read-only, in the routed session's folder | No shell; fixed arguments; no network, no fetch, no repository locks; 10 s timeout; output capped. The local tools of 1.0 (`codex app-server`, `agy usage --json`) were removed in 1.1.0 |
| `ctx.storage` | Preferences, source settings and the figures seen | Local, the host's own store; figures only, never a credential or a provider's raw answer |

The plugin makes no model request in any configuration. By default its only outbound requests are the provider usage
reads in [telemetry.md](telemetry.md), and only for providers OpenCode already holds an API key for.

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
