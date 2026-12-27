# Changelog

## Unreleased

- Correct pilot unittest errors/subtest errors to infrastructure ERROR; explicitly re-seal harnesses. The harness-only audit yielded seven valid tasks and three rejected baselines, invalidating old ten-pass evidence.
- Author explicit behavior assertions for the three rejected contracts, retain reviewable test-only patches, and validate all ten revised tasks locally and in Docker. Add mutant/error regressions; independent human review remains pending.
- Configure npm trusted publishing for the existing package and canonical release workflow; no release performed. GitHub environment protection and private reporting changes remain permission-blocked.
- Test real AgentTape 0.3.0 basic and seven extended forms in CI; retain the 0.1.1 parser boundary and enforce complete-record byte bounds.
- Add opt-in Node starter external assertions and private controller report writing, with legacy forgery and fail-closed protocol regressions. This does not solve hostile grading.
- Record optional image-pull policy/oracle selection in results and traces; ordinary Docker may pull, offline-only forbids it.
- Cache GNU Time probing per process and reuse an already-verified fixture manifest during materialization, preserving post-agent integrity checks.
- Correct public docs to distinguish published 0.5.0, historical evidence and these unreleased source changes. No release or version bump.

## 0.5.0

- For exact fork main mirrors, verify canonical macOS execution on the identical SHA instead of waiting for a duplicate runner; retain independent fork Linux/gVisor and PR/manual macOS checks.

- Add offline-only execution requiring Docker, preloaded images, local fixtures and no credential forwarding; zero-dollar experiments reuse this policy on resume.
- Add strict saved-run performance policies with UNKNOWN failing closed, opt-in Linux GNU Time RSS evidence with explicit scope, and a filterable offline HTML dashboard. Functional verdicts remain unchanged.
- Adopt compatible ESLint 10 with TypeScript 5.9 and align the source Node engine/CI floor to 22.13.0 (or Node 24+); keep incompatible TypeScript 7 out of the dependency graph.

- Add repeatable macOS 15 Intel check/package verification and actual gVisor isolation/measurement checks on public GitHub-hosted runners, reusing the pinned runtime installer. WSL 2 verification remains a separate host requirement.

- Add optional strict controller measurements and an exported result JSON Schema while retaining legacy saved-result compatibility and existing F2P/P2P verdicts. Record selected driver, phase command times, observed byte counts and timeout/overflow/cancellation evidence; leave unavailable resource evidence null.
- Inspect named Docker containers before removal for per-command OOM/exit evidence without changing isolation limits. No sampled peak-memory claim is made.
- Save bounded, redacted metadata-only traces beside run/experiment results; show driver/phase evidence in reports and warn when comparison drivers differ. See [measurement contract and migration](docs/measurements.md).
- Source already includes Commander 15 from PR #9, while published 0.4.0 uses Commander 14. The subsequent compatibility pass aligns source Node requirements to `^22.13.0 || >=24.0.0`. npm ownership stays unchanged: waqas-rashid owns the package; the spec2eval org exists but owns no packages, and trusted publishing remains account-side work.

- Document the npm first-run path, WSL 2 setup, AgentTape compatibility, current release ownership and scoped contributor tasks without changing evaluation semantics or the package version.

- Expand contributor setup, support, and maintainer notes so `main` is a usable landing branch for v0.4.0.

## 0.4.0

- Add a pinned two-model, ten-task local-inference pilot at zero provider spend; retain raw prompts, responses, inference timing and offline replay evidence.
- Add GitHub-hosted gVisor workers, bounded matrix execution, isolation probes and matched comparison artifacts.
- Add manual/label-triggered merged-PR draft import without executing imported source.
- Accept an explicit zero-dollar run cap only for offline Docker profiles without credentials.
- Fix omitted prototype-named files in integrity manifests and symlink traversal in declared inputs.
- Require baseline/reference validation and matching budget reservations when reading saved attempts.
- Reject candidate changes to the problem prompt and baseline test paths; label all agent-reported costs clearly.
- Add candidate-adapter and integrity regression tests. Independent human corpus approval and general paid-provider billing enforcement are not implied by these features.

## 0.3.0

- Add ten MIT-licensed real more-itertools bugfix tasks with pinned provenance, original regression tests and validated reference fixes.
- Add offline Docker profile experiments and explicit installed-gVisor runtime selection, without credential injection or runtime fallback.
- Add opt-in IID per-task Wilson intervals and pass@k, suppressing inference on invalid attempts.
- Add deterministic whole-task sharding, complete-run merging and bounded JSONL dataset exports.
- Add public GitHub PR draft import, configurable agent-profile scaffolding and durable conservative scheduling reservations.
- Improve result loading/comparison indexing and add clearly labeled synthetic scale measurements.
- Real-agent pilot results, independent billing enforcement, remote worker provisioning, maintainer task review and npm publication remain pending.


## 0.2.0

- Reusable argv-based agent profiles, explicit environment-variable injection, declared input fingerprints, setup checks, and opt-in smoke tasks.
- Static task checks, native reporter ID discovery from sealed drafts, and configurable exact test paths for git imports.
- Versioned experiments with baseline/gold evidence, repeated attempts, seed schedules, bounded concurrency, durable JSONL records, cancellation and guarded resume.
- Comparisons on identical task versions, per-task regressions, invalid-attempt reporting, duration/cost coverage, escaped HTML/Markdown, and CI thresholds.
- Offline two-configuration demonstration, package installation smoke checks, regression workflow and manual release preparation/publishing workflow.
- Existing v1 task packs and legacy result arrays remain supported. New optional `grading.testPaths` requires the v0.2 reader when used.

Publication is separate from preparing this version. Real-agent pilot results are not bundled or claimed.

## 0.1.0

Initial task schema, AgentTape/git imports, baseline/gold validation, local/offline Docker execution, reporters, five starter fixtures and launch evidence.
