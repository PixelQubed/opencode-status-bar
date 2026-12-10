# Releasing

Releases are published by `.github/workflows/publish.yml`, never from a developer machine.

## Steps

1. On the feature branch, update the package version and both root version entries in `package-lock.json`, then
   describe the release in `CHANGELOG.md`.
2. `bun run check` must pass, and `dist/gui-experimental.cjs` must be rebuilt and committed (the workflow fails if a
   Linux build differs from it).
3. Qualify the package on the pushed feature branch. After the owner authorises the merge, merge to `main` through a
   pull request. CI (`ci.yml`) runs the check and the production audit.
4. Once publication is authorised, push a tag named exactly `v<version>` on the merged commit.

   ```powershell
   git tag v1.0.0
   git push origin v1.0.0
   ```

   A version containing `-` is published under the `next` dist-tag, any other under `latest`.

## What the workflow does

| Job | Does |
| --- | --- |
| `qualify` | Checks the tag names the package version and a commit on `main`; `npm ci --ignore-scripts`; typecheck, tests and build; confirms the committed bundle is reproduced; `npm audit`; packs with `scripts/pack.mjs`; verifies the tarball's inventory and manifest with `scripts/verify-pack.mjs`; refuses a version already on npm; uploads the tarball. |
| `publish` | In the `npm-publish` environment: checks the tarball's SHA-256 and runs `npm publish --provenance`. |

For Linux qualification, run the workflow on the feature branch with `publish=false` and the SHA-256 of the locally
verified tarball. Check that the run used the expected commit, the qualification job succeeded, the publish job was
skipped and the downloaded artefact matches the local hash.

## One-time setup on npmjs.com and GitHub

- The GitHub environment `npm-publish` exists. Add required reviewers to it if a tag push should wait for approval.
- Publishing authenticates in one of two ways:
  - **Trusted publishing**: on npmjs.com, package settings → Trusted publisher → GitHub Actions, repository
    `PixelQubed/opencode-status-bar`, workflow `publish.yml`, environment `npm-publish`. npm can configure this only
    once the package exists.
  - **Token**: add an automation or granular token with publish rights as the secret `NPM_TOKEN` of the `npm-publish`
    environment. The workflow uses it when present. Use this for the first publish of a new package, then switch to
    trusted publishing and delete the secret.

## Checking a tarball locally

```powershell
node scripts/pack.mjs HEAD
$version = (Get-Content -Raw package.json | ConvertFrom-Json).version
$tarball = "release/pixelqubed-opencode-status-bar-$version.tgz"
node scripts/verify-pack.mjs $tarball
```

The packer uses `git archive` on the specified commit. The verifier reads the resulting tarball.
From the pushed feature branch, pass its digest to the qualification workflow.

```powershell
$branch = git branch --show-current
$digest = (Get-FileHash -Algorithm SHA256 -LiteralPath $tarball).Hash.ToLowerInvariant()
gh workflow run publish.yml --ref $branch -f publish=false -f "sha256=$digest"
```
