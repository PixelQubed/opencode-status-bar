# Telemetry sources

Status: the formats below follow the providers' documented or commonly observed fields. **None has yet been
confirmed against live traffic in this project** (milestone M2). Parsers ignore anything they do not recognise.

## Response headers (`src/core/headers.ts`)

| Family | Fields | Mapping |
| --- | --- | --- |
| Anthropic unified (subscription) | `anthropic-ratelimit-unified-<claim>-utilization`, `-reset`, `-status` | Claim `5h` → five-hour, `7d` → weekly, other claims keep their name as scope (`7d_opus`). A utilisation ≤ 1 is read as a fraction, above 1 as a percentage. `reset` is epoch seconds. Overage claims are skipped. |
| Anthropic API | `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-{limit,remaining,reset}` | Per-minute windows; used share from limit and remaining; RFC 3339 reset. |
| ChatGPT plan (Codex) | `x-codex-{primary,secondary}-{used-percent,window-minutes,reset-after-seconds,reset-at}` | Window length picks the kind (300 min → five-hour, 1 440 → daily, 10 080 → weekly, 28–31 days → monthly, ≤ 2 min → minute). |
| OpenAI-style | `x-ratelimit-{limit,remaining,reset}-{requests,tokens}` | Reset durations such as `6m0s` or `1h2m3.5s`. |
| Any | HTTP 429 with `retry-after` or `retry-after-ms` | A throttle note until the retry time. |

## WebSocket frames (`src/core/frames.ts`)

Frames up to 64 KiB that mention rate limits are parsed; `rate_limits` / `rateLimits` with `primary` and
`secondary` slots, in snake or camel case, up to four levels deep. Error codes `usage_limit_reached` and
`rate_limit_exceeded` become throttles.

## OpenCode (`src/core/sources.ts`)

`location.usage.limits` as the host syncs it: Go `rolling`, `weekly` and `monthly` meters (`percent`, `limited`,
`resetsAt`) and Console budgets (spent against limit, in US dollars). `resetsAt` below 10¹¹ is read as seconds,
otherwise milliseconds; the unit is unconfirmed.

## Antigravity

The Antigravity ACP plugin exposes no usage figures. While one of its models is routed, its local
`getState({sessionID})` is read; an active `cooldownUntil` becomes an exhausted cooldown window. Outside a cooldown
Antigravity is shown as unknown. No private endpoint is called and no token is read.

## Unverified

- Whether `http.response` fires for every provider path (OAuth subscriptions, the Claude agent provider).
- The live shape of Responses API WebSocket rate-limit frames.
- The unit of OpenCode Go `resetsAt`.

## Active usage reads (opt-in, off by default)

Passive capture cannot see a plan's usage until a response carries it, and some providers never send it. Turning on
Settings, Refresh, "Read plan usage directly" lets the server part ask the provider itself, the way other usage plugins
do (the credential comes from `ctx.integration.connection`, OpenCode's own store).

| Source | Credential | Endpoint | Windows |
| --- | --- | --- | --- |
| OpenCode Go | API key of the `opencode-go` integration | `https://opencode.ai/zen/go/v1/usage` | rolling, weekly, monthly, as `percent` and `resetsAt` |
| ChatGPT plan | sign-in (OAuth) of the `openai` integration, plus its account id when stored | `https://chatgpt.com/backend-api/wham/usage` | primary and secondary windows, reusing the header window ids |

Rules: a fixed allowlist, HTTPS only, redirects refused, 12 s timeout, 256 KB cap; one GET per source about every five
minutes (manual "Read now" at most once a minute), shared by every window because only the server part makes them; the
credential is sent only to its own endpoint and is never stored, logged, sent over RPC or shown, and error text is
scrubbed of it; a credential of the wrong type (an API key for ChatGPT) is skipped, not tried. Results are labelled
"read from the provider's usage endpoint" and each source's last attempt (read, skipped, failed, with the HTTP status)
is listed in Settings. The ChatGPT endpoint's shape comes from public knowledge of the Codex client, not from a
document OpenCode publishes, so it is unverified against a live account until the first read is seen working.

### Command sources (Claude, Antigravity)

These two have no endpoint a plugin may use, so the provider's own tool is asked for its own usage, locally.

| Source | Command | Runs only if | Windows |
| --- | --- | --- | --- |
| Claude subscription | `claude -p /usage --output-format json --no-session-persistence --strict-mcp-config --setting-sources ""` | the `claude-agent` provider is present and has no key, token or base URL of its own; `claude` is 2.1.325 or newer | session (`anthropic-unified:5h`), week (`:7d`) and each model's week (`:7d_<model>`), parsed from the text of the local command's result |
| Antigravity | `agy usage --json` | the `antigravity-acp` provider is present | every bucket the tool lists, as exact `1 - remaining_fraction`; a zero epoch reset is ignored |

Safeguards: no shell (`execFile`), fixed arguments, a temporary working directory, 10 s timeout, 256 KB cap, and
no credential is read or passed. The binary comes from an environment override (`OPENCODE_CLAUDE_PATH`, `AGY_BIN`)
or `PATH`. `claude -p "/usage"` is a local command that must answer with `local_command` of `usage` and `num_turns` of
0; `agy usage --json` must answer with `command.name` of `usage` and `num_turns` of 0. Anything else is treated as a
possible model turn: that source is switched off until the server restarts and Settings says why. Claude's reset times
are text ("Dec 6, 8:29pm (Europe/London)") and are converted with the stated time zone, within the next eight days,
otherwise left unknown, never guessed.

### ChatGPT plan through the Codex CLI

When the direct ChatGPT read fails (for example HTTP 401), the Codex CLI's own supported call is used instead:
`codex app-server --listen stdio://`, sent `initialize`, `initialized` and `account/rateLimits/read` on standard input
(no shell, temporary working directory, stopped as soon as it answers). It uses the Codex CLI's own sign-in, so no
credential is read by this plugin, and it cannot start a model turn. Primary and secondary windows are recorded under
the same ids as the response headers (`openai-codex:primary`, `:secondary`), with the window length the CLI reports
(a plan may report only a weekly window). The binary is the location typed in Settings (Codex CLI location: the executable,
its folder, or an npm global folder; absolute paths only, and if it holds nothing runnable the read reports "not
found" rather than using another Codex), else `OPENCODE_CODEX_PATH`, else `codex` on `PATH`, else the native
executable inside an npm global install beside the `codex.cmd` shim. It runs only if the direct read did not work (a
failed direct read counts, whatever the provider lookup says). It assumes OpenCode's `openai` provider and the Codex CLI use the same account.

Hazard recorded: when testing, run `claude -p /usage` from PowerShell or a process API. Git Bash rewrites a leading
`/usage` argument into a Windows path, which makes the command a prompt and costs a real model turn (one such turn
happened while developing this feature, about 0.04 USD of subscription usage). The plugin passes the argument through
`execFile`, which does not do that.
