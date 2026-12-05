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
