# Releasing Spec2Eval

**0.5.0 is published and verified** under the existing `waqas-rashid` npm account. The registry SHA-512 integrity matches the exact tarball from [release verification run 52115680435](https://github.com/stellalphatic/spec2eval/actions/runs/52115680435), source commit `8156f6e5fa9149a449a41b845bd0796958ee2cd5`. A fresh registry install passed five starter validations, local RSS and offline Docker fixture fixes, performance policies, report generation and trace checks. See [machine-readable evidence](verification/v05-publication.json) and the [GitHub release](https://github.com/stellalphatic/spec2eval/releases/tag/v0.5.0). This used authenticated CLI publication, not OIDC. Later documentation/evidence commits do not change the published tarball.

Version **0.4.0 is published on npm** by `waqas-rashid`. A fresh registry install reports 0.4.0, and the registry's SHA-512 integrity matches the exact tested tarball built from commit `e6074fb3ece95527c91ff1bf14f67f560aec2dc6`. See [publication evidence](verification/v04-review.json). This initial release used authenticated CLI publication; it does not claim OIDC provenance. Later result-documentation commits do not change the already published tarball.

For subsequent releases, confirm `npm whoami` and registry ownership before publishing. Building a tarball or pushing code does not publish it; verify registry availability and the installed artifact after publication.

## 0.5.0 publication boundaries

The maintainer authorized 0.5.0 after green CI and completed npm browser authentication. Registry availability and exact integrity were verified on 2026-12-27. Neither 0.4.0 nor 0.5.0 may be republished. Ownership and trusted-publisher settings were not changed. WSL 2 remains unverified without a host.

## Prepare and verify

1. Merge the reviewed release changes into `main`. Check both Node CI jobs and the Docker/native test job.
2. Keep `package.json`, the root entries in `package-lock.json`, `src/version.ts`, and `CHANGELOG.md` in agreement. Existing task packs remain schema v1; run/profile metadata has its own schema v1.
3. Run `npm ci`, `npm run check`, `npm run format:check`, `npm run demo`, and `npm run test:package`. The package smoke check installs the actual tarball into a clean temporary project, preferring cached dependencies but allowing registry access for missing metadata/packages, then validates bundled tasks and the demo-agent smoke task. The benchmark demo itself needs no network or provider API.
4. Review package contents with `npm pack --dry-run`. No credentials, private task packs, or private experiment records belong in the public package.
5. Run the **Package release** workflow on `main`, providing the exact version and leaving `publish` false. It validates the package and uploads the tarball for review.

## Publish

Select one canonical publishing repository. `package.json` currently identifies `stellalphatic/spec2eval`; publishing provenance should match that repository. The fork is for collaboration and testing, not an independent package publisher under the same name.

The existing unscoped `spec2eval` package is maintained by `waqas-rashid`. The npm org `spec2eval` exists under `stellalphatic` but currently owns no packages, as reported by the maintainer; it is not yet connected to this package. The maintainer explicitly chose to leave ownership unchanged on 2026-12-27. Any future handover needs a separately authorized recipient and registry verification. Do not create a replacement package or republish 0.4.0. GitHub ownership does not grant npm publishing permissions.

The canonical repository's `release.yml` is now configured as the npm trusted publisher with environment `npm-release`. A successful `npm trust list spec2eval --json` read-back confirmed GitHub repository `stellalphatic/spec2eval`, publish and staged-publish permissions on 2026-12-27. This did not publish a package or verify an OIDC release. Configure the GitHub environment with required reviewer `stellalphatic`, self-review disabled and deployment restricted to branch `main` (no tags). An attempt with the current PAT returned HTTP 403; the maintainer left these protections pending. Do not treat the release setup as complete. The publish job has `id-token: write`, uses a GitHub-hosted runner, checks npm OIDC support, and publishes with provenance. It publishes the exact verified tarball artifact with lifecycle scripts disabled and contains no long-lived npm token. See [npm's trusted publishing requirements](https://docs.npmjs.com/trusted-publishers/) for account-side setup.

**Before the next release:** finish and verify the GitHub `npm-release` environment protections. npm ownership stays `waqas-rashid` by explicit maintainer choice. npm trust is configured; the current PAT cannot administer the GitHub environment. The successful initial CLI release did not establish OIDC publishing, and no OIDC publication was attempted during this audit. Required review with self-review disabled needs an approver other than the workflow initiator; use an authorized collaborator to initiate, or add a separately authorized independent reviewer. Do not weaken review to unblock a release.

For a future unpublished version, after the package and environment are configured, dispatch **Package release** on `main` with the exact version and `publish` true. A failed publish is not a release. Verify the registry version and provenance, then create the matching version tag/release notes from the published commit. Do not overwrite an existing published version.

## Compatibility

v0.2 reads existing task schema v1 packs and result arrays. `grading.testPaths` is optional and does not alter seals for older packs; older readers cannot load packs using the new field. Experiments use `run.json`/`attempts.jsonl` schemas distinct from task schema. Resume requires the recorded controller/tool version; changed tools or task content require a new experiment. Document future schema migrations rather than silently rewriting saved records.
