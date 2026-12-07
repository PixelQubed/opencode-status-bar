# Provider telemetry: compatibility matrix

Research for the unified telemetry service (milestone 1 of the telemetry and UX overhaul), 7 December 2026, against
OpenCode Desktop **2.4.5** (the installed version, `opencode-cli.exe` 2.4.5 bundled with it) and the pinned SDK
`@opencode/plugin` 2.4.5. The decision this research led to is recorded in
[decisions/0001-unified-telemetry.md](decisions/0001-unified-telemetry.md).

## How each finding was established

| Mark | Meaning |
| --- | --- |
| **S** | Read in OpenCode's own code: the SDK type declarations under `node_modules/@opencode/*`, or the server bundle inside the installed `opencode-cli.exe` (read-only string search; the routes and services named below were found there). |
| **D** | The provider's public documentation says so. |
| **C** | Community sources only (issue trackers, third-party clients); not verified here. |
| **R** | Seen at runtime in this project (isolated profile or the owner's session). |
| **U** | Unverified: the mechanism is in place but no live answer has been seen yet. |

## Conclusion in one paragraph

OpenCode has **no common telemetry interface** for provider usage. Its only native usage route is the experimental
`GET /api/experimental/usage/limits`, which covers the OpenCode Console workspace (Go allowance and Console budgets)
and nothing else (S). Every community quota plugin found reads OpenCode's `auth.json` or the Claude CLI's credential
file directly and calls private provider endpoints (C), which the requirements forbid. Status Bar therefore defines
its own normalised telemetry model, fed by passive observation first, then OpenCode's own route, then providers'
documented usage interfaces called with the credential OpenCode already holds, and exposes it read-only to other
plugins, with an optional contribution route so other plugins can add providers.

## Matrix

"Default" means Status Bar uses the source without any setting; "opt-in" means the user turns it on; "not used"
means the source exists but fails the authentication requirements, so the telemetry is reported as unavailable.

| Provider and integration | Telemetry available | Access mechanism | Authentication | Refresh limits | Reliability and known limits | Status Bar |
| --- | --- | --- | --- | --- | --- | --- |
| **OpenCode Go**, Console sign-in (`opencode` integration) | Rolling, weekly and monthly use as a percentage, a `limited` flag and reset times (epoch **milliseconds**, S); Console workspace id and name | OpenCode route `GET /api/experimental/usage/limits` (S). Its server reads `<console>/zen/go/v1/usage` and `<console>/api/policies/current-budgets` with the connection's own credential and `x-opencode-org-id`, 15 s timeout (S) | OpenCode's own sign-in; nothing extra | None stated; Status Bar asks every 5 minutes while a window is open, one window for all (Web Locks leader) | Experimental route; `null` when not signed in; a 403 means no Go plan (S) | **Default**, basis *reported* |
| **OpenCode Console budgets** | Spend against each monthly limit (USD), scope, per-model or set, reset | Same route (S) | Same | Same | The limit is configured by the workspace; spend is the Console's figure | **Default**, basis *configured* |
| **OpenCode Go**, API key (`opencode-go` integration) | Same three meters | Provider endpoint `https://opencode.ai/zen/go/v1/usage` with the stored key: the same request OpenCode's server makes, and it sends a key when the connection holds one (S) | Key already in OpenCode, used only in the server part, never stored or returned | At most every 5 minutes, backoff on failure | **U**: a key-only answer (no `x-opencode-org-id`) has not been observed yet. Skipped when the native route already reports Go | **Default** (documented-source tier) |
| **Anthropic API key** (`anthropic`) | Per-minute request and token limits, remaining, reset | Response headers `anthropic-ratelimit-{requests,tokens,input-tokens,output-tokens}-*` (D) through the `http.response` hook (S) | None | Only when a model request happens anyway | Rate limits, not spend. The usage and cost Admin API needs an Admin key: **unavailable** | **Default**, observed |
| **Claude subscription**, Claude Agent provider (`claude-agent`) | Status (`allowed`, `allowed_warning`, `rejected`), window type (`five_hour`, `seven_day`, `seven_day_opus`, `seven_day_sonnet`, `overage`), reset time; utilisation when the CLI includes it, and per-window `unifiedWindows` in newer CLIs (C) | OpenCode's Claude Agent driver keeps Claude Code's last `rate_limit_event` and records it as the step's provider metadata (`native.rateLimit`) on the assistant message and on `session.step.ended` (S); Status Bar reads that event | Claude Code's own sign-in; nothing read by Status Bar | Per completed step | Utilisation is often absent while the status is `allowed` (C), so the bar may know a reset and a state but no percentage. With several Claude config directories OpenCode rotates accounts without recording which one answered (S), so per-account attribution is **unavailable** there | **Default**, observed |
| Claude subscription through `claude -p /usage` | Session, week and per-model week | The CLI's interactive slash command run in print mode | Claude Code's own sign-in | n/a | `/usage` is not a documented print-mode interface; if a CLI version stops treating it as local the prompt becomes a paid model turn (this happened once during development, `docs/telemetry.md`) | **Not used** (retired in 0.2.0) |
| **Anthropic OAuth on `anthropic`** (if a subscription is routed through it) | Five-hour and weekly utilisation, reset, status | Response headers `anthropic-ratelimit-unified-*` (C) | None | Per request | Undocumented headers; parsed only when present | **Default**, observed |
| **ChatGPT plan**, `openai` with sign-in | Primary and secondary windows: used %, length, reset | `x-codex-*` response headers and `rate_limits` WebSocket frames on the model traffic OpenCode already sends (C) | None | Per request | Undocumented but sent by the backend on every response | **Default**, observed |
| ChatGPT plan, `chatgpt.com/backend-api/wham/usage` | Same | Private endpoint with OpenCode's OpenAI sign-in | OpenCode's credential sent to an endpoint OpenCode itself never calls (no reference in the 2.4.5 server, S) | n/a | Not a supported interface for this credential | **Not used** (retired in 0.2.0) |
| ChatGPT plan through the **Codex CLI** | Same windows | `codex app-server` JSON-RPC `account/rateLimits/read` (D: app-server protocol; method added in openai/codex#5302; schema is version-specific) | The Codex CLI's own sign-in; it may be a different account from OpenCode's | Opt-in, at most every 5 minutes, one process per read, stopped as soon as it answers | Needs the CLI installed and signed in; a separate account is possible and is labelled | **Opt-in** (local tools) |
| **OpenAI API key** | Per-minute `x-ratelimit-*` (D) | Headers | None | Per request | Usage and cost API needs an Admin key: **unavailable** | **Default**, observed |
| **GitHub Copilot** | No documented interface for remaining premium requests (D: the billing usage API reports usage, needs a fine-grained token with *Plan* read, and only for personally billed plans) | `copilot_internal/user` is internal; OpenCode calls it only to check entitlement when connecting (S) | Would need a separate token or an internal endpoint | n/a | **Unavailable**; HTTP 429 throttles are still observed | Throttles only |
| **OpenRouter** | Credit limit, remaining credit, usage today, this week, this month, all time, reset period | `GET https://openrouter.ai/api/v1/key` (D) | The API key already in OpenCode | Per-IP burst limit (D); Status Bar reads at most every 10 minutes | Credits, not a subscription window; `limit` is null for unlimited keys | **Default** (documented-source tier), basis *reported* |
| **DeepSeek** | Balance per currency (total, granted, topped-up), whether it suffices | `GET https://api.deepseek.com/user/balance` (D) | Key already in OpenCode | At most every 15 minutes | Amounts are strings in the documented example (D) | **Default** (documented-source tier) |
| **Moonshot / Kimi** (`moonshotai`) | Available, voucher and cash balance | `GET https://api.moonshot.ai/v1/users/me/balance` (D) | Key already in OpenCode; China-platform keys answer 401 on `.ai` (D) | At most every 15 minutes | Read only when the provider points at `api.moonshot.ai` | **Default** (documented-source tier) |
| **Vercel AI Gateway** | Remaining credit balance and total used | `GET https://ai-gateway.vercel.sh/v1/credits` (D) | Key already in OpenCode | At most every 15 minutes | Some teams receive 403 (C); field names unconfirmed live (**U**) | **Default** (documented-source tier) |
| **Z.ai coding plan** | Five-hour and weekly limits | Only `api.z.ai/api/monitor/usage/quota/limit`, undocumented (Z.ai's own Claude Code plugin uses it, C) | Key | n/a | Not a documented interface | **Not used**; a contributor plugin may provide it. HTTP 429 code 1310 is observed as a throttle |
| **Google** (Gemini API, Vertex) | No usage interface for keys | 429 `RESOURCE_EXHAUSTED` with retry information | n/a | n/a | Cloud quota APIs need extra IAM permissions: **unavailable** | Throttles only |
| **Groq, Cerebras, Together, Fireworks, xAI, DeepInfra** and other OpenAI-compatible providers | Per-minute and per-day request and token limits where the provider sends `x-ratelimit-*` (D for Groq and Cerebras) | Headers | None | Per request | Only what each provider sends | **Default**, observed |
| **Amazon Bedrock, Azure** | Service quotas | Cloud management APIs | Extra cloud permissions | n/a | **Unavailable** | Throttles only |
| **Antigravity** (`antigravity-acp` plugin) | Quota cooldown; per-bucket remaining fraction via the CLI | The plugin's own RPC `getState` (local, while one of its models is routed); `agy usage --json` (the CLI's own command) | None; the CLI uses its own sign-in | Cooldown every 30 s while routed; CLI opt-in, at most every 5 minutes | The plugin reports no percentages itself | Cooldown **default**; CLI **opt-in** |
| **Custom providers** | Whatever standard headers they send | Headers | None | Per request | Keyed by the provider id OpenCode reports | **Default**, observed |
| **Any provider** | Throttling: HTTP 429 with `retry-after`, session retries with a delay | Headers; `session.retry.scheduled` events | None | Event-driven | A throttle, never an allowance | **Default** |
| **Another plugin's figures** | Anything in the normalised model, labelled with its owner and basis | Status Bar telemetry contract (`status-bar` RPC `publish`) | The contributor's business; never passes credentials | Contributor's own | Validated and clamped; a faulty contributor is isolated | **Default** when a contributor is installed |

## Accounts and switching

- OpenCode keeps several credentials per integration and reports a switch with `credential.switched` and changes with
  `credential.updated` and `integration.updated` (S). `integration.connection.active(id)` returns the active
  connection's id, label and method, never its secret (S). Status Bar keys every figure by integration and connection
  id, so two accounts' figures are never merged, and switching back shows the earlier account's last figures with
  their age.
- OpenCode's usage route names the Console workspace (id and name), which is used as that source's account.
- The Claude Agent provider can rotate between several Claude config directories, but records neither the directory
  nor the account on the step (S): figures from it are attributed to the provider, with a note when more than one
  directory is configured.
- The Codex CLI and Antigravity CLI use their own sign-ins, which can differ from OpenCode's; their figures say so.

## Events and APIs available to a plugin (S)

| Interface | Used for |
| --- | --- |
| `session.hook("http.response")`, `session.hook("experimental.ws.receive")` | Passive header and frame capture |
| `event.subscribe({ types })` | `session.step.ended` (Claude Agent rate-limit metadata), `session.retry.scheduled` (throttles), `credential.switched`, `credential.updated`, `integration.updated`, `provider.updated` (account changes) |
| `integration.list()`, `integration.connection.active()` | Which accounts exist and which is active, without secrets |
| `integration.connection.resolve()` | The credential for a documented usage endpoint, inside the server part only |
| `rpc.register()` and the window's `client.rpc()` | Snapshot, settings, the window's reports of OpenCode usage, and the public read and contribution methods |
| Window data `location.usage.limits` and `.sync()` | OpenCode's usage route |
| `storage` | Persisted figures (14 days) and server-side settings |

## Community plugins reviewed (C, from their published descriptions; not audited)

| Plugin | Approach | Compatible with the requirements? |
| --- | --- | --- |
| `opencode-quotas` | Antigravity, Codex and Copilot in the chat footer; predicts exhaustion by regression | No: reads stored tokens and private endpoints |
| `@howaboua/opencode-usage-plugin` | `/usage` command for Codex, Claude OAuth and Copilot | No: private endpoints with stored tokens |
| `@slkiser/opencode-quota` | Many providers; Claude only through the local CLI | No for most providers |
| `@npv12/opencode-quota` | TUI sidebar; Anthropic "needs setup" | No: separate setup for some providers |
| `opencode-mystatus` | Account quota for several platforms | No: stored tokens |
| `opencode-glm-quota` | Z.ai monitor endpoint | No: undocumented endpoint |

None exposes a reusable interface: each renders its own UI or command. The contribution route below lets any of
them publish into Status Bar without Status Bar reading credentials itself; whether a contributor's own data
gathering meets these requirements is that contributor's responsibility and is shown as its basis and owner.

## Sources

- OpenCode 2.4.5: `@opencode/schema` `usage-limits.d.ts`, `@opencode/protocol` `groups/usage.d.ts`, `@opencode/plugin`
  `promise/{plugin,integration,event,session,rpc}.d.ts`, `@opencode/client` generated types; server bundle in
  `opencode-cli.exe` (services `@opencode/UsageLimits`, Claude Agent stream mapping, session runner `finish` handling).
- [Codex App Server](https://developers.openai.com/codex/app-server), [openai/codex#5302](https://github.com/openai/codex/pull/5302)
- [OpenRouter: get current API key](https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key),
  [limits](https://openrouter.ai/docs/api/reference/limits)
- [DeepSeek: get user balance](https://api-docs.deepseek.com/api/get-user-balance)
- [Moonshot / Kimi: balance](https://platform.kimi.ai/docs/api/balance)
- [Vercel AI Gateway: usage and credits](https://vercel.com/docs/ai-gateway/capabilities/usage)
- [GitHub billing usage REST API](https://docs.github.com/en/rest/billing/usage)
- [Z.ai coding plan FAQ](https://docs.z.ai/devpack/faq), [usage query plugin](https://docs.z.ai/devpack/extension/usage-query-plugin)
- Claude rate-limit events: [anthropics/claude-code#41185](https://claudeissues.com/issue/41185-rate-limit-event-include-utilization-in-allowed-status),
  [#50518](https://claudeissues.com/issue/50518-claude-agent-sdk-expose-per-bucket-rate-limit-utilization-to-headless-sdk-consum),
  [#91857](https://claudeissues.com/issue/91857-agent-sdk-rate-limit-event-already-carries-per-bucket-unifiedwindows-utilization)
- Community plugins: [opencode-quotas](https://github.com/PhilippPolterauer/opencode-quotas),
  [@howaboua/opencode-usage-plugin](https://www.pkgstats.com/pkg:@howaboua/opencode-usage-plugin),
  [opencode-mystatus](https://github.com/vbgate/opencode-mystatus),
  [@npv12/opencode-quota](https://cdn.jsdelivr.net/npm/@npv12/opencode-quota@1.1.0/README.md),
  [opencode-glm-quota](https://cdn.jsdelivr.net/npm/opencode-glm-quota@1.8.0/README.md)
