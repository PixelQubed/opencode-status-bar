# Development

```powershell
bun install
bun run check
```

`check` runs TypeScript, the unit tests and the Vite build of `dist/gui-experimental.cjs`, which is committed and is
what the package ships. Releases are built from the lockfile with `npm ci` on Linux; see
[release.md](release.md). An isolated Desktop profile for manual checks lives under the git-ignored
`.qualification` folder:

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action start
```

```powershell
pwsh -NoProfile -File scripts/isolated-desktop.ps1 -Action stop
```

It never reads or writes the live OpenCode configuration.

The layout harness (`bun run harness`) mounts the real bar, detail views and settings page with the Desktop's own
stylesheet and a scripted scene, in a browser. The scripted qualification checks drive it in a headless Chromium:
hover accuracy, flicker and frame recording, the bar's fit, the Detail View layout and Wide Mode opt-in, resource
cleanup, performance benchmarks against a baseline commit, and, for a refactor, the detail views' markup against
the commit before it:

```powershell
node test/harness/checks/run.mjs
```

```powershell
node test/harness/checks/run.mjs perf --baseline 851723f
```

```powershell
node test/harness/checks/run.mjs markup --baseline HEAD
```

See [test/harness/checks/README.md](../test/harness/checks/README.md). The provider logos are regenerated from OpenCode's provider
icon sprite by `scripts/provider-icons.mjs`.

See also the [architecture](architecture.md), [performance](performance.md), [qualification](qualification.md),
[release process](release.md) and [roadmap](roadmap.md).
