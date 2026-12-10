# A read-only usage capability for the Claude Agent provider

The OpenCode Claude Agent integration owns a running Claude Agent SDK `Query` while a session uses it. Status Bar can already receive selected rate-limit fields on completed steps. Its public plugin context has no handle for the active Query. The proposed change belongs in the provider that already owns that process. [Pinned OpenCode session wrapper](https://github.com/anomalyco/opencode/blob/d98c6c183c72d0f9aa66108721b2a27c04936df2/packages/core/src/plugin/provider/claude-agent/claude/session.ts) · [Process ownership and retirement](https://github.com/anomalyco/opencode/blob/d98c6c183c72d0f9aa66108721b2a27c04936df2/packages/core/src/plugin/provider/claude-agent/claude/sessions.ts)

## Proposal for the OpenCode provider owner

1. Retain the latest eligible `rate_limit_event` per actual auth lane before step completion. Capture the selected server, account or config identity, entitlement and process generation at dispatch. Expose a cache revision when the source supplies new evidence. An unknown principal may supply an explicitly unverified snapshot.
2. Publish the normalised observation through the existing optional Status Bar telemetry contribution contract, or expose the same cached result to any consumer through an optional provider capability. A consumer can discover the capability and peek without a process start or a provider request. Supply the original evidence time when replaying a cache. [Contribution contract](../../docs/interop.md)
3. Consider an explicit refresh only when the provider already owns an eligible idle Query. The provider retains its sole stream reader and its normal lifecycle. It can grant a non-blocking lease, coalesce equivalent calls and pass `skipBehaviors: true`. A busy or absent owner returns unavailable. On timeout the caller can leave while ownership remains with the provider until the underlying operation settles. Discard late replies following a switch, retirement or change of Query.
4. A receipt should identify the source, opaque scope and individual windows. Include a provider observation time only when the provider attests it, plus a separate retrieval time. Preserve scope for application-specific or model-specific limits. Where an API can replay cached values without a version, an unchanged receipt cannot certify a new observation.

The SDK method in the pinned dependency is explicitly experimental. Anthropic could make this a supported control by specifying identity, per-window scope, cache age, behaviour-scan suppression and interaction with an in-flight turn. A read may contact Anthropic through the existing process. Collection frequency and any other network activity need qualification with an authorised signed-in profile. [Exact SDK archive](https://registry.npmjs.org/@anthropic-ai/claude-agent-sdk/-/claude-agent-sdk-0.3.301.tgz)

## Reproduce the evidence

Run `bun test experiments/claude-owner/claude-owned-query.test.ts` for deterministic owner selection, positive and negative results, coalescing, overlapping lifetimes and timeout handling. The experiment binds an existing Query through a lookup-only callback. Its imports and build are separate from the installable plugin.

The [control-plane fixture](claude-sdk-synthetic.mjs) exercises the real SDK using its public transport injection with two in-memory streams. Use an already extracted official 0.3.301 package in a disposable directory. Its npm archive SHA-512 in base64 is `mAe4zIFRL9BejcFHQVc+D0gxrMR/7mDt5GgdekfWB2DNWZebHoeGhgP2R3rZ/BcEZnW10nSGV2IwWyywwZw83Q==`. With Node 26.15, set `$sdkScratch` to the directory containing the extracted `package` folder, then run from the plugin checkout.

```powershell
$fixture = (Resolve-Path experiments/claude-owner/claude-sdk-synthetic.mjs).Path
$owner = (Resolve-Path experiments/claude-owner/claude-owned-query.ts).Path
node --permission "--allow-fs-read=$fixture" "--allow-fs-read=$owner" "--allow-fs-read=$sdkScratch" $fixture (Join-Path $sdkScratch package) $owner
```

Real SDK 0.3.301 sent `initialize`, followed by two `get_usage` controls with behaviour scanning skipped. Concurrent eligible callers shared one control. One simulated response yielded five-hour and weekly readings. The other reported that no rate limits were available. Node granted read access only to these fixture inputs and denied child processes, file writes and network access. The installed Claude process, authentication and application configuration were outside this run.

## Acceptance before a production provider change

Exercise the proposed capability on an already running disposable, signed-in Claude Agent session with owner authorisation. Check actual returned fields, the principal and entitlement bound to each read, external traffic, a switch during a read, process retirement and unchanged results. Confirm that neither passive discovery nor a busy or missing owner starts a process, runs hooks, sends a user frame or interrupts the session. Until the owner exposes this operation, Status Bar can consume the existing step events and optional bridge.
