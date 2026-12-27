# Releasing

Releases are built and published **only** from a protected tag on the protected
`main` branch through `.github/workflows/release.yml`. Never run `npm publish`
from a laptop and never reuse an npm publish token.

The workflow has three stages:

1. `verify` — the three-OS CI matrix (`ci.yml`: typecheck, tests, build).
2. `build` — no OIDC permission. Checks the tag against `package.json` and
   that the tag is an ancestor of `main`, runs the same checks, builds, packs
   `dsh-plugin-voice-cli-<version>.tgz`, writes `SHA256SUMS`, and uploads both
   as the `release-package` artifact.
3. `publish` — runs behind the protected `release` environment and is the only
   job with `id-token: write`. It downloads the artifact, verifies the file
   name, package version and checksum, publishes that tarball with
   `--provenance --access public --ignore-scripts`, then runs
   `scripts/verify-provenance.mjs` and `npm audit signatures`.

`workflow_dispatch` only re-derives the GitHub Release body from
`CHANGELOG.md`; it never publishes to npm.

## One-time repository setup (maintainer)

These settings live in GitHub/npm and are not expressible in the repository.
Record a screenshot or export as evidence for the security re-review.

### GitHub repository settings

- `main` ruleset (or branch protection): require pull requests, at least one
  approval, dismiss stale approvals, require the `verify (windows-latest)`,
  `verify (ubuntu-latest)`, and `verify (macos-latest)` checks, block force
  pushes and deletions, and require conversation resolution.
- Tag ruleset for `v*`: block force pushes, deletions, and moving tags.
- Environment `release`: at least one required reviewer, prevent
  self-review, restrict deployment to tags matching `v*` (or to the `main`
  branch plus tag policy), and ideally restrict secrets/branches.
- Actions: default workflow permissions `contents: read`; allow only the
  pinned actions (`actions/checkout`, `actions/setup-node`,
  `pnpm/action-setup`, `actions/upload-artifact`,
  `actions/download-artifact`) and require approval for pull requests from
  forks.
- Enable secret scanning and push protection, Dependabot alerts and security
  updates, and code scanning where available.
- Enable 2FA (and SSO if the organisation requires it) for all maintainers.
  Review the security log, webhooks, OAuth apps, GitHub Apps, and deploy keys;
  remove anything unrecognised.

`.github/CODEOWNERS` requires maintainer review for workflows, manifests,
lockfiles, release scripts, and security docs.

### npm package settings

- Configure **Trusted Publisher → GitHub Actions** with exactly:
  - owner/user: `EiffelBS`
  - repository: `dsh-plugin-voice-cli`
  - workflow: `release.yml`
  - environment: `release`
- Enable 2FA on the npm account and store recovery codes safely.
- Revoke every long-lived `NPM_TOKEN` / npm publish token and remove the
  repository secret if one exists. The workflow uses OIDC only.
- Publish with Node 24 (npm 11.x, OIDC trusted publishing supported).

### Version 0.3.3

0.3.3 was published outside the release workflow and has no provenance
attestation. Do not unpublish it by default (that breaks installs). Deprecate
it and point users at 0.3.4 or later:

```sh
npm deprecate dsh-plugin-voice-cli@0.3.3 \
  "0.3.3 was published outside the release workflow and lacks provenance; upgrade to 0.3.4 or later"
```

The CHANGELOG and README already carry this notice.

## Release checklist

1. Confirm the fixes are merged into protected `main` and the full three-OS
   CI matrix is green there.
2. Add the user-facing entry to `CHANGELOG.md` under `## <version> - <date>`
   and bump `version` in `package.json` and `PLUGIN_VERSION` in
   `src/protocol.ts` (a test keeps them in step). Rebuild `lib/` with
   `pnpm run build` and commit the regenerated `lib/` files.
3. Run locally on the release commit (Node 24, pnpm 12.31.0):
   ```sh
   pnpm install --frozen-lockfile
   pnpm run typecheck
   pnpm test
   pnpm run build
   npm pack --dry-run
   pnpm audit --prod
   pnpm audit
   ```
4. Open a PR to `main`; wait for review and the three-OS matrix.
5. Tag the merged `main` commit (annotated) and push the tag:
   ```sh
   git checkout main && git pull --ff-only
   git tag -a v0.3.4 -m "v0.3.4" && git push origin v0.3.4
   ```
6. Wait for the `release` workflow: `verify` → `build` → review and approve
   the `publish` job on the `release` environment → `publish` → provenance and
   `npm audit signatures` verification → `release-notes`.
7. Confirm the published evidence:
   ```sh
   npm view dsh-plugin-voice-cli@0.3.4 dist.attestations dist.integrity --json
   node scripts/verify-provenance.mjs v0.3.4 EiffelBS/dsh-plugin-voice-cli
   ```
   The attestation must name `EiffelBS/dsh-plugin-voice-cli`,
   `.github/workflows/release.yml`, `refs/tags/v0.3.4`, and the tagged commit.
8. Confirm the GitHub Release matches the CHANGELOG entry, and deprecate any
   superseded unsafe version (see 0.3.3 above).
9. Record the Actions run URL, provenance output, and verification logs as
   re-review evidence and request `release-recheck`.

If provenance verification fails after publishing, the run fails: do not
retry the same version (npm rejects a republish). Investigate, then either
deprecate the version immediately and publish a fixed patch release, or
document why the attestation is impossible for that version before announcing
it.

## Pre-release security checks

- The plugin's HTTP routes must stay `auth: 'required'` with the owner peer
  check and the loopback fence; forged headers must never pass.
- Path validation must run before config persistence; a non-audio.cpp CLI must
  not be saved; child processes must use the `childEnv()` allowlist.
- The persistent server must keep the per-start random model id and the
  required matching model path.
- The settings page must not load remote images or fonts.
