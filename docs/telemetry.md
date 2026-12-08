# Telemetry sources

Every allowance, balance and throttle the bar shows comes from one service in the server part
(`src/telemetry/service.ts`). This page lists each source, what it reads and the rules it follows. Which providers
offer what, and why some are unavailable, is in [providers.md](providers.md); the design is recorded in
[decisions/0001-unified-telemetry.md](decisions/0001-unified-telemetry.md).

Parsers ignore anything they do not recognise. A source that cannot apply says why in Settings; nothing is ever
shown as 0 % or 100 % when it is not known.

## The service

- **One model.** Every figure is a window (a share of a limit, with its reset) or a balance (money or credit left,
  never a percentage), recorded per provider **and per account**, with its source, its basis and when it was seen.
- **Basis.** *Observed* (seen in traffic or an event), *reported* (a provider or OpenCode said so), *calculated*
  (derived, such as a reset time worked out from a provider's documented schedule), *configured* (a limit someone
  set, such as a Console budget) and *estimated*. A figure older than the stale limit, or whose window has reset since,
  is shown as *stale*.
- **Accounts.** The account is the OpenCode connection a figure was read with (`ctx.integration.connection.active`),
  the Console workspace for OpenCode's own route, or the local tool's own sign-in. Only the current account's figures
  are shown; the others are kept, so switching back shows them at once. A change of credential (`credential.switched`,
  `credential.updated`, `integration.updated`, `provider.updated`) re-reads the sources it affects immediately.
- **Scheduling.** One scheduler for every source that has to ask: one request at a time, each source no more often
  than its own interval (with jitter), exponential backoff after a failure up to one hour, a provider's
  `retry-after` always honoured, a slow 30-minute recheck for a source that does not apply, and a pause when no window
  has asked for figures for 15 minutes. A manual refresh (the button in a provider's detail) asks only the open provider's own sources, and each at most once a minute; a provider whose figures come only with model responses has nothing to ask, so the bar reads its figures again.
- **Isolation.** A failing source changes only its own health; the others carry on.
- **Storage.** `telemetry.v2` in the plugin's own storage: figures only, at most 200 provider-account entries, 64
  figures each, kept 14 days. The 0.1.x stores (`allowances.v1`, `active.v1`, and the window's own `usage` cache) are
  migrated once.
- **Release.** Disposing the plugin aborts the event subscription, clears every timer and saves once.

## Passive sources (always on, no request)

| Source | Reads | Records |
| --- | --- | --- |
| Response headers (`src/core/headers.ts`, `http.response` hook) | Anthropic unified (`anthropic-ratelimit-unified-<claim>-*`) and API (`anthropic-ratelimit-{requests,tokens,…}-*`) limits; ChatGPT plan windows (`x-codex-{primary,secondary}-*`); OpenAI-style `x-ratelimit-*`; HTTP 429 with `retry-after` | Windows, observed; throttles |
| WebSocket frames (`src/core/frames.ts`, `experimental.ws.receive`) | Frames up to 64 KiB that mention rate limits: `rate_limits` / `rateLimits` with `primary` and `secondary` slots; `usage_limit_reached`, `rate_limit_exceeded` | Windows, observed; throttles |
| Claude agent session events (`session.step.ended`) | Claude Code's own `rate_limit_event`, which OpenCode's Claude agent driver records as the step's `native.rateLimit`: status, window type (`five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`), utilisation when present, reset | `anthropic-unified:5h`, `:7d`, `:7d_opus`, `:7d_sonnet`, observed. Overage is skipped. A step with a status and reset but no utilisation gives a state and a reset, no percentage |
| Rate-limit retries (`retry` hook, read-only) | A retry OpenCode schedules for a rate-limit or quota error, and its delay | A throttle; the error text is not kept |

Header and frame capture can be switched off with the server option `capture: false`.

## OpenCode's own route (window side, on by default)

`location.usage.limits` and `usage.sync` (OpenCode's experimental `/api/experimental/usage/limits`): Go `rolling`,
`weekly` and `monthly` meters (`percent`, `limited`, `resetsAt` in epoch milliseconds) and Console budgets (spent
against limit, in US dollars). One window asks every five minutes while OpenCode is signed in to its Console and
shares the answer with the others (Web Locks leader, BroadcastChannel); Settings can limit this to opening the detail.
Each reading is reported to the service under the Console workspace it belongs to. A `null` answer means not signed
in.

## Antigravity plugin cooldown (window side, on by default)

While one of the Antigravity ACP plugin's models is routed, its local `getState({sessionID})` is read on the chosen
interval. An active `cooldownUntil` becomes an exhausted cooldown window; outside a cooldown there is no figure.

## Provider usage addresses (server side, on by default)

For a provider OpenCode is already signed in to **with an API key**, the service asks that provider's own documented
usage or balance address with the key OpenCode holds. This is the same kind of request the key is issued for; it is
never a model request and costs nothing.

| Source | Address | Every | Records |
| --- | --- | --- | --- |
| OpenCode Go (key) | `GET https://opencode.ai/zen/go/v1/usage` | 5 min | Rolling, weekly, monthly meters, reported. Skipped while OpenCode's own route has fresh Go figures |
| OpenRouter | `GET https://openrouter.ai/api/v1/key` | 10 min | The key's credit limit as a window in US dollars, reported; its reset worked out from the documented period (midnight UTC; weeks start on Monday; months on the 1st), calculated. An unlimited key has nothing to show |
| DeepSeek | `GET https://api.deepseek.com/user/balance` | 15 min | Balance per currency |
| Moonshot | `GET https://api.moonshot.ai/v1/users/me/balance` | 15 min | Available balance |
| Vercel AI Gateway | `GET https://ai-gateway.vercel.sh/v1/credits` | 15 min | Credit balance |

Rules:

- Read only when the provider is enabled, has an active connection whose method is a key, and is not configured for
  another base address (a provider pointed at a proxy or a regional host is skipped, so the key is never sent
  somewhere it was not meant for). A sign-in of another kind is reported as such and not tried.
- HTTPS to a fixed address, redirects refused, 12 s timeout, 256 KB cap.
- The key is used in the server part only: never stored, logged, returned over RPC or shown. Error text is scrubbed
  of it and of anything that looks like a bearer token before it reaches Settings.
- 401 or 403 is reported as refused; 429 waits for the provider's `retry-after`; an empty answer clears the figures
  that source had recorded.
- Switching the source off in Settings removes its figures.

## Local tools (server side, opt-in)

Off by default. Runs a provider's own installed command-line tool, which uses its own sign-in, so no credential is
read by this plugin.

| Source | Command | Runs only if | Records |
| --- | --- | --- | --- |
| Codex CLI | `codex app-server --listen stdio://`, sent `initialize`, `initialized` and `account/rateLimits/read`, stopped once it answers | An OpenAI provider is in use and the CLI is found (Settings location, `OPENCODE_CODEX_PATH`, `PATH`, or an npm global install) | Primary and secondary windows under the header ids (`openai-codex:primary`, `:secondary`), reported, as the Codex CLI's own account |
| Antigravity CLI | `agy usage --json` | The `antigravity-acp` provider is in use and `agy` is found (`AGY_BIN`, `PATH`) | Every bucket as `1 - remaining_fraction`, calculated |

Safeguards: no shell, fixed arguments, a temporary working directory, 10 s timeout, 256 KB cap, every 5 minutes at
most. An answer that is not provably free of a model turn switches that tool off until the server restarts.

## Retired in 1.0.0

| Source | Why |
| --- | --- |
| `chatgpt.com/backend-api/wham/usage` with OpenCode's OpenAI sign-in | A private endpoint OpenCode itself never calls with that credential. ChatGPT plan windows still come from response headers and frames, and from the Codex CLI when local tools are on. |
| `claude -p /usage` | Not a documented print-mode interface; when a CLI version treated it as a prompt it cost a real model turn (about 0.04 USD of subscription usage, once, during development). Claude subscription windows now come from the agent's own session events. |

## Unverified

- The live field names of the Vercel credits answer and of an OpenCode Go key-only answer.
- How often Claude Code includes `utilization` in its rate-limit event while the status is `allowed`.
- Whether `http.response` fires for every provider path.
