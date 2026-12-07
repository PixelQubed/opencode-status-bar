# 0001: Unified telemetry service

Status: accepted for 1.0.0 (developed as 0.2.0), 7 December 2026. Evidence: [../providers.md](../providers.md).

## Problem

Allowance figures arrived through five separate paths (server capture, an opt-in active reader, OpenCode's usage data
read in each window, the Antigravity cooldown read in each window, and a window-side cache for "global monitoring"),
each with its own caching, timing and error handling. The window merged them. Figures carried no account, so two
accounts of one provider could be blended. Two of the opt-in sources did not meet the owner's authentication
requirements: a private ChatGPT endpoint called with OpenCode's credential, and a CLI command that could become a paid
model turn.

## Constraints

- No separate logins, plugin OAuth flows, extra keys, copied or browser-extracted credentials, bypassed restrictions,
  inference requests or extra paid usage. Unavailable telemetry is reported as unavailable.
- Prefer OpenCode's own interfaces and its existing authenticated integrations; use a provider's usage interface only
  where it is documented for the credential OpenCode already holds.
- Work immediately after installation; refresh unobtrusively; one provider's failure must not affect another.
- Expose normalised telemetry to other plugins, never credentials or raw provider responses; no mandatory companions.

## Decision

1. **One service in the server part owns all telemetry.** `src/telemetry/` holds the store, the source registry, the
   scheduler and the public contract. The window no longer merges sources: it renders the service's snapshot and
   reports the two readings only a window can make (OpenCode's usage route and the Antigravity plugin's cooldown).
2. **A normalised model** (`src/core/telemetry.ts`): per provider and account, *meters* (quota windows and rate limits,
   with kind, used or remaining share, limits, units and reset), *balances* (credits and money), a throttle, the
   account's label, and per-source health. Every value carries a basis (`observed`, `reported`, `calculated`,
   `configured`, `estimated`), an observation time and a source; staleness and unavailability are derived, never
   stored as zero.
3. **Sources in four tiers**, tried in this order and each isolated:
   - *passive*: response headers, socket frames, Claude Agent's recorded rate-limit event, session retries (no
     requests, default on);
   - *OpenCode*: `GET /api/experimental/usage/limits` through the window's own data API (default on, every 5 minutes
     while a window is open, one window for all);
   - *documented provider endpoints* with the key OpenCode already holds: OpenRouter, DeepSeek, Moonshot, Vercel AI
     Gateway, OpenCode Go by key (default on; one switch turns them all off; skipped for a provider configured with a
     custom endpoint);
   - *local tools* with their own sign-in: Codex CLI app-server, Antigravity CLI (opt-in, off by default).
4. **Retired**: the ChatGPT `wham/usage` read and `claude -p /usage`. Their windows come from passive capture instead
   (ChatGPT headers and frames; Claude Agent's recorded rate-limit event), or from the opt-in Codex CLI.
5. **Accounts**: figures are keyed by provider and account (integration connection id, or the Console workspace id),
   never by secret. The service follows `credential.switched`, `credential.updated` and `integration.updated`; only
   the active account's figures are current, others are kept with their age.
6. **Scheduling**: one scheduler for every active source, with per-source minimum intervals, jitter, in-flight
   de-duplication, a single concurrent request, exponential backoff with `retry-after`, and a pause when no window has
   asked for a snapshot for 15 minutes. Announcements to windows are coalesced to at most one a second.
7. **Interoperability** on the existing `status-bar` RPC: `telemetry` (read-only, normalised, versioned) and the
   `changed` event for consumers; `publish` and `withdraw` for contributors. Types are exported as
   `@pixelqubed/opencode-status-bar/telemetry`; neither side depends on the other at runtime.

## Alternatives considered

- *Keep merging in the window.* Rejected: every window repeated reads and caches, and nothing could be shared with
  other plugins.
- *A separate telemetry plugin that Status Bar consumes.* Rejected for now: the brief forbids mandatory companions; the
  service is kept independent of the presentation layer so it can be split out later.
- *Keep the retired sources opt-in.* Rejected: they fail the requirement that access be explicitly supported and free of
  inference risk; the brief says not to trade these requirements for coverage.
- *Discover contributors by scanning plugins for a well-known RPC.* Rejected: RPC ids are owned by their plugin and
  scanning would call into unrelated plugins; a push contract is explicit and cheap.

## Invariants

- A credential is resolved only in the server part, only for an allowlisted documented endpoint of the provider it
  belongs to, sent only there over HTTPS with redirects refused, and never stored, logged, returned over RPC or shown.
- Nothing is estimated by Status Bar; a contributor's estimate is labelled as such.
- Unknown is a value: a provider without figures is shown as unavailable with the reason, never as 0 % or 100 %.
- One source's failure is recorded in its own health entry and affects nothing else.

## Migration

- `allowances.v1` is read once into the new store; its figures have no account and are shown only for a provider with
  at most one connection, so they cannot be attributed to the wrong account. Written as `telemetry.v2`.
- `active.v1` (`enabled`, `codexPath`) becomes the local-tools switch and the Codex location; the documented-source
  switch starts on.
- The window's `usage` store (global monitoring cache) is reported to the service once and then cleared.
- Preference `usageRefresh: "manual"` (the old default) becomes automatic; `"open"` stays "when the detail opens".

## Acceptance checks

- Unit tests for every adapter, the store's account keying and migration, the scheduler's backoff and de-duplication,
  credential scrubbing, contract validation and the public snapshot (no credential-shaped strings).
- In an isolated Desktop with no credentials: every provider shows as unavailable with a reason, no request leaves the
  machine except OpenCode's own usage route, and disabling the plugin releases every resource.
