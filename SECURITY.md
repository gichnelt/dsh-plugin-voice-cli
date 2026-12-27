# Security policy

## Supported versions

Only the latest published release of `dsh-plugin-voice-cli` receives security
fixes. Version **0.3.3** was published outside the release workflow and has no
provenance attestation; upgrade to **0.3.4** or later.

## Reporting a vulnerability

Please report vulnerabilities privately through GitHub Security Advisories on
the repository:

<https://github.com/EiffelBS/dsh-plugin-voice-cli/security/advisories/new>

Do not open a public issue, discussion, or pull request for a suspected
vulnerability. Include the version, the DSH version and operating system, a
description of the impact, and the smallest reproduction you can share. Remove
tokens, credentials, personal paths, and audio or transcript content from
anything you attach.

You should receive an acknowledgement within a few business days. The
maintainer will confirm the report, agree on a fix and disclosure plan with
you, and credit you in the release notes unless you ask otherwise.

## Release integrity

Releases are built and published only by `.github/workflows/release.yml` after
the three-OS CI matrix passes. Publishing runs behind the protected `release`
environment through npm Trusted Publisher (OIDC) with provenance; long-lived
npm tokens are not used. The workflow verifies the published attestation and
registry signatures. Never install a version whose npm provenance does not
name `EiffelBS/dsh-plugin-voice-cli`, `.github/workflows/release.yml`, and the
release tag. See [`docs/releasing.md`](docs/releasing.md).

## Scope

The plugin runs on the local machine and launches the configured audio.cpp
programs with the user's privileges. In scope for security reports are
unauthenticated or cross-user access to the plugin's HTTP routes, unsafe path
or environment handling, release-chain weaknesses, and accidental remote
network requests. Not in scope are vulnerabilities in DSH itself, in
audio.cpp, or in model files (report those upstream), and the fact that the
authenticated DSH owner can choose which local executable to configure.
