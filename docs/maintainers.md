# Maintainer notes

These notes record repository administration that cannot be completed from a pull request. They do not change product behavior.

## Current administration facts (2026-12-27)

- The GitHub default branch is `main`. [PR #7](https://github.com/stellalphatic/spec2eval/pull/7) is merged. [PR #14](https://github.com/stellalphatic/spec2eval/pull/14) is merged and npm 0.5.0 is published; see [verified publication evidence](verification/v05-publication.json). Both repositories share the finalized source commit, with later documentation commits recording publication.
- The About description and topics are set: `benchmark`, `ci`, `coding-agents`, `continuous-integration`, `developer-tools`, `evaluation`, `llm`, `typescript`.
- GitHub Discussions are not enabled.
- Private vulnerability reporting is disabled, re-confirmed through the GitHub API on 2026-12-27. The owner should enable it; until then use the fallback contact-request process in [SECURITY.md](../SECURITY.md), without public exploit details.
- The npm org `spec2eval` exists under `stellalphatic` and currently owns no packages, as reported by the maintainer. The existing unscoped `spec2eval` package is still maintained by `waqas-rashid` (confirmed through public registry metadata). Organization existence is not package ownership or completed handover.
- npm trusted publishing and the human-approved ownership handover remain account-side tasks. No npm ownership or trusted-publisher settings were changed in this pass. See [releasing](releasing.md).

## Review and release

`stellalphatic` owns architecture, default-branch settings, and releases. Collaborator work must keep the authenticated author. Do not invent co-author trailers.

Before a release, keep `package.json`, `package-lock.json`, `src/version.ts` and `CHANGELOG.md` aligned. A GitHub release or local tarball is not npm publication.

## Contributor intake

Label newcomer work `good first issue` only when the files, acceptance criteria, and verification commands are explicit. Do not label schema or isolation work as a first issue.

Use the [first-issue drafts](good-first-issues.md) for scoped contributor intake. The [dependency review](dependency-review.md) records closed, unmerged PR #8 (superseded by the compatible toolchain in PR #14) and already-merged PR #9.
