# Maintainer notes

These notes record repository administration that cannot be completed from a pull request. They do not change product behavior.

## Current administration gaps

- The GitHub default branch is still `feat/spec2eval-v1-core`. Contributors and visitors should use `main`, which matches `spec2eval@0.4.0`.
- The repository About description and topics are empty.
- GitHub Discussions are not enabled.
- Private vulnerability reporting should be confirmed in repository security settings.
- npm trusted publishing still needs account-side configuration. See [releasing](releasing.md).

## Review and release

`stellalphatic` owns architecture, default-branch settings, and releases. Collaborator work must keep the authenticated author. Do not invent co-author trailers.

Before a release, keep `package.json`, `package-lock.json`, `src/version.ts` and `CHANGELOG.md` aligned. A GitHub release or local tarball is not npm publication.

## Contributor intake

Label newcomer work `good first issue` only when the files, acceptance criteria, and verification commands are explicit. Do not label schema or isolation work as a first issue.
