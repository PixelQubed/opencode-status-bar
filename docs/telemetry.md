# Telemetry sources

Every allowance, balance and throttle the bar shows comes from one service in the server part
(`src/telemetry/service.ts`). This page lists each source, what it reads and the rules it follows. Which providers
offer what, and why some are unavailable, is in [providers.md](providers.md); the design is recorded in
[decisions/0001-unified-telemetry.md](decisions/0001-unified-telemetry.md).

Parsers ignore anything they do not recognise. A provider whose usage cannot be read says why in Settings, Providers (Developer
mode lists every source, its state and schedule); nothing is ever
shown as 0 % or 100 % when it is not known.

## The service

- **One model.** Every figure is a window (a share of a limit, with its reset) or a balance (money or credit left,
  never a percentage), recorded per provider **and per account**, with its source, its basis and when it was seen.
- **Basis.** *Observed* (seen in traffic or an event), *reported* (a provider or OpenCode said so), *calculated*
  (derived, such as a reset time worked out from a provider's documented schedule), *configured* (a limit someone
  set, such as a Console budget) and *estimated*. A figure older than the stale limit is *stale* while its window is
  still running. Once the recorded window resets, the figure is *expired* and the current share is unknown.
- **Accounts.** An endpoint resolves the exact connection captured when its request started. Switching or updating
  the connection invalidates outstanding work, including a switch away and back. Go and Console readings carry
  their workspace and, when known, its member connection. CLI sign-ins have independent scopes. Claude Code's status
  line and the Antigravity CLI report no verified account identifier. A passive hook without a dispatch-time account
  also remains unverified. Open a provider's allowance detail to select among the scopes currently available.
- **Times.** `providerObservedAt` records a provider timestamp where available. `retrievedAt` records a known source retrieval. The compatibility field `observedAt` is the time of the evidence used for freshness. Developer diagnostics show when this window last read telemetry separately. A successful new read can confirm an unchanged amount. Reopening the view cannot extend an observation or its allowance reset.
- **Scheduling.** One scheduler for every source that has to ask: one request at a time, each source no more often
  than its own interval (with jitter), exponential backoff after a failure up to one hour, a provider's
  `retry-after` always honoured, a slow 30-minute recheck for a source that does not apply, and a pause when no window
  has asked for figures for 15 minutes. A manual refresh (the button in a provider's detail) asks only the open provider's own sources, and each at most once a minute; a provider whose figures come only with model responses has nothing to ask, so the bar reads its figures again.
- **Isolation.** A failing source changes only its own health; the others carry on.
- **Storage.** Each canonical OpenCode location writes its own `telemetry.v3.<location digest>` in Status Bar’s storage. Writes are serialised. When existing storage cannot be read or has an unfamiliar format, that instance keeps new figures in memory and preserves the stored data. Verified histories use the provider, account and window, with separate clocks for each source. The prior `telemetry.v2`, `allowances.v1` and GUI usage cache remain available for review. Their records have insufficient attribution for a verified graph. Diagnostics shows the earlier store’s record and series counts. The existing time and size limits apply to newly collected figures.

## Passive sources (always on, no request)

| Source | Reads | Records |
| --- | --- | --- |
| Response headers (`src/core/headers.ts`, `http.response` hook) | Anthropic unified (`anthropic-ratelimit-unified-<claim>-*`) and API (`anthropic-ratelimit-{requests,tokens,…}-*`) limits; ChatGPT plan windows (`x-codex-{primary,secondary}-*`); OpenAI-style `x-ratelimit-*`; HTTP 429 with `retry-after` | Windows, observed; throttles |
| WebSocket frames (`src/core/frames.ts`, `experimental.ws.receive`) | Frames up to 64 KiB that mention rate limits: `rate_limits` / `rateLimits` with `primary` and `secondary` slots; `usage_limit_reached`, `rate_limit_exceeded` | Windows, observed; throttles |
| Claude agent session events (`session.step.ended`) | Claude Code's own `rate_limit_event`, which OpenCode's Claude agent driver records as the step's `native.rateLimit`: status, window type (`five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`), utilisation when present, reset | `anthropic-unified:5h`, `:7d`, `:7d_opus`, `:7d_sonnet`, observed. Overage is skipped. A step with a status and reset but no utilisation gives a state and a reset, no percentage |
| Rate-limit retries (`retry` hook, read-only) | A retry OpenCode schedules for a rate-limit or quota error, and its delay | A throttle; the error text is not kept |

Header and frame capture can be switched off with the server option `capture: false`.

## OpenCode Go and Console

A window first reads the selected server's reactive `location.usage.limits` cache for its canonical directory. A populated cache can show a workspace-labelled preview without contacting a provider. The host supplies neither its observation time nor the member who retrieved it. The preview therefore carries an age and membership notice. Only a bound direct reading can update current account figures or graphs.

When a read is due, the window calls OpenCode's experimental `/api/experimental/usage/limits` through that server's existing authenticated client. The server-default Status Bar instance grants one short-lived permit per Console credential. Concurrent windows and directories receive the same completion time and result. Automatic checks run at five-minute intervals while eligible. Opening a populated cache avoids an immediate automatic request. Opening-only mode and the explicit refresh use the same coordinator. The explicit minimum interval is one minute. A failed or abandoned request backs off or expires.

A native reading can contain rolling, weekly and monthly Go meters and monthly Console budgets denominated in USD. A change to a budget's model or membership policy starts a distinct history series. An explicit signed-out result clears the current native figures. An unread cache supplies no evidence.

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
- Pausing retrieval hides the current figures and preserves verified account history during its normal retention period.

## Coding-agent CLIs (server side, on by default, 1.1.1)

The plan usage a CLI installed on the machine reports through its own documented, read-only interface and its own
sign-in. Status Bar installs nothing, starts no sign-in, reads no CLI token or credential file, sends no model request
and never edits a CLI's settings. One switch, **Automatically Retrieve CLI Usage** in Settings, Providers, with a switch
per CLI found; a CLI that is not installed, too old or signed out is not listed (Developer mode lists it, with why).

| CLI | Operation (nothing else is sent) | Version gate | Interval and cost | Where its figures go |
| --- | --- | --- | --- | --- |
| Codex | Starts `codex app-server` and identifies the build. It sends `account/read` with `refreshToken: false`, then `account/rateLimits/read` only for an eligible ChatGPT account. Signed-out and API-key profiles stop at the account reply. | 0.48.0 minimum. On qualified 0.174.0+ builds the lighter read excludes reset-credit detail. | Every five minutes at most per active location. The release's authenticated median was 954 ms over five reads on 9 December 2026. | Always *Codex CLI*. Account history requires the same workspace in the account and limits replies plus a stable member ID. A missing identifier gives an unverified snapshot. A conflict withdraws the current selection. Named limits and individual budgets retain distinct identities. |
| Antigravity | Runs `agy --version` once per executable build and `agy usage --json` with auto-update disabled. | 1.5.22 minimum. The command must identify itself as `usage` and report zero turns. | Every five minutes at most per active location. The release's authenticated median was 2.8 s over three reads. | Always *Antigravity CLI*. Each model group keeps its own buckets. A reported remaining count can be displayed without a percentage, unit, or reset. The reply has no verified principal. ACP cooldowns remain separate session observations. |
| Claude Code | Reads the Status Bar-owned bridge sample and diagnostic receipt from the server's state directory. The generated writer accepts the documented numerical status-line fields. | The optional writer is prepared or updated by an explicit action in Settings, Providers. A recognised 1.1.1 writer can be updated at the same path. | The bridge is checked every minute while active. Each window has its own first-observed time for a changed figure. Redisplaying that figure supplies a separate delivery time. | *Claude Code* is an unverified local source. The status line supplies no account or provider observation time. Current windows belong to the latest usable delivery. |
| Gemini CLI | None: account quota is shown only by the interactive `/stats model` | n/a | n/a | Not offered |

A configured bridge with no receipt shows that Status Bar is awaiting an invocation it can confirm. Once a receipt exists, the view distinguishes missing allowance fields, invalid input, a failed sample write, a changed observation and a redisplay. An unrecognised writer, unreadable receipt, missing file or different state directory has a separate diagnosis. Failure to write both the sample and the receipt cannot identify an invocation. A legacy sample's display time cannot qualify it for a verified current observation. The generated command supports an existing downstream status line through `--then`.

### Claude Agent usage experiment

Status Bar receives completed-step events from OpenCode's Claude Agent provider. The optional status line bridge
receives local samples from standalone Claude Code. An on-demand Claude read is unavailable in the release.

The [upstream proposal and Query prototype](../experiments/claude-owner/README.md) depend on the provider owning an
idle Claude Agent SDK Query and verifying its account binding. The real SDK 0.3.301 sent its experimental `get_usage`
control over in-memory streams and received simulated replies. A signed-in process and its provider round trip
remain unverified. The shipped plugin starts no Claude process.

### Collection rules

- **One scheduler.** CLI reads are scheduler tasks like the provider endpoints: one at a time, each at most every 5
  minutes, backoff after a failure, paused when no window has asked for 15 minutes, a manual refresh at most once a
  minute. Windows on one server location share that location’s CLI scheduler. Different locations may run independent CLI reads. Native Go and Console use the additional server-default coordinator described above.
- **Processes.** No shell; an absolute executable resolved from the CLI's environment override or `PATH` (script shims
  such as `.cmd` are never run); a temporary working directory; standard error ignored; a 10 s timeout and a 1 MiB
  output cap; the process is stopped once it has answered. No process is kept between reads.
- **Quiet when it does not apply.** Not installed, too old, signed out or signed in with an API key is a quiet state,
  rechecked every 30 minutes (every minute for the Claude Code bridge's file).
- **Account switches.** When a CLI reports a different account, its earlier account's current figures are dropped.
- **Switches.** On for new installations. Saved switches are kept: a 1.0 `tools: false` or a 0.1.x `enabled: false`
  stays off, because it cannot be told apart from a choice. Switching a CLI off drops its figures.

## Removed in 1.1.0, returned in 1.1.1

The local tools of 1.0 (off by default): the Codex CLI's `codex app-server` and the Antigravity CLI's
`agy usage --json`, shown as OpenCode's own providers' figures although the CLI's account could be another. 1.1.1
brings both back as the CLI sources above, with version gates and their own accounts. Figures 1.0 stored (accounts
`tool:*`) are dropped when the server part loads.

## Retired in 1.0.0

| Source | Why |
| --- | --- |
| `chatgpt.com/backend-api/wham/usage` with OpenCode's OpenAI sign-in | A private endpoint OpenCode itself never calls with that credential. ChatGPT plan windows still come from response headers and frames. |
| `claude -p /usage` | Not a documented print-mode interface; when a CLI version treated it as a prompt it cost a real model turn (about 0.04 USD of subscription usage, once, during development). Claude subscription windows now come from the agent's own session events. |

## Unverified

- The live field names of the Vercel credits answer and of an OpenCode Go key-only answer.
- How often Claude Code includes `utilization` in its rate-limit event while the status is `allowed`.
- Whether `http.response` fires for every provider path.
- What `agy usage --json` answers when the Antigravity CLI is signed out (its sign-in is kept in the system keyring, so
  it was not signed out for a test). Its changelog's 1.5.27 fix for "no account client is configured" suggests an
  error rather than a sign-in; any answer other than a usage read is a failed or latched read.
- OpenAI's `subscription_sharing_usage_limit_exceeded` reaching the plugin: recognised in OpenCode's retry hook, not
  seen live (it needs a reached limit).
