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

It never reads or writes the live OpenCode configuration. The provider logos are regenerated from OpenCode's provider
icon sprite by `scripts/provider-icons.mjs`.

See also the [architecture](architecture.md), [performance](performance.md), [qualification](qualification.md),
[release process](release.md) and [roadmap](roadmap.md).
