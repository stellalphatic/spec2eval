# Historical Spec2Eval launch report — 2026-12-25

**Historical snapshot only.** Branch names, package status and pending actions below describe the initial launch, not current state. Current default branch is `main`; npm 0.5.0 is published. See [publication evidence](verification/v05-publication.json) and [current roadmap](roadmap.md).

Implementation: package v0.1.0, task schema v1. Repository: [stellalphatic/spec2eval](https://github.com/stellalphatic/spec2eval). The three initial PRs are merged. A follow-up integration branch brings their complete contents into the current default branch, `feat/spec2eval-v1-core`. No npm release existed at that historical checkpoint; 0.5.0 is now published.

## Architecture and research

[Architecture decisions](architecture-decisions.md) documents the TypeScript/Node 22 choice, language-neutral argv/report contracts, AgentTape's actual sealed v1 wire format, baseline/gold independence, content manifests, leakage checks, security limits and sharding strategy. Go/Rust would add an installation boundary without evidence that control-plane CPU is a bottleneck. Execution remains native subprocesses; hashes use Node's native SHA-256 implementation.

Primary sources: [SWE-bench harness](https://www.swebench.com/SWE-bench/api/harness/), [Harbor tasks](https://docs.harborframework.com/tasks/overview), [Inspect sandboxing](https://inspect.aisi.org.uk/sandboxing.html), [AgentTape](https://github.com/waqas-rashid1/agent-tape), [Vitest](https://vitest.dev/guide/reporters), [pytest](https://docs.pytest.org/en/stable/how-to/output.html), [Go test2json](https://pkg.go.dev/cmd/test2json), and [Cargo test](https://doc.rust-lang.org/cargo/commands/cargo-test.html).

`@agent-tape/core@0.1.1` was inspected directly from its published package. It has `snapshotId` in its header, not standardized `gitSha`/`workspaceHash` fields. Those values are extracted only when recorded call context contains them. Tape and git imports remain drafts until an author supplies/reviews independent tests, the prompt and the gold fix.

## Initial launch verification evidence

The measurements and saved artifacts below describe the initial launch revision identified by the linked CI run. For subsequent revisions, consult the [current CI runs](https://github.com/stellalphatic/spec2eval/actions/workflows/ci.yml).

- Clean `npm ci`: passed; npm reported zero dependency vulnerabilities at installation time.
- Lint, strict typecheck, formatting, build and generated-schema consistency: passed in GitHub CI on Node 22 and 24.
- Local suite with Docker enabled: **44 passed, 0 failed, 3 skipped**. The skipped checks require pytest/Go/Rust, which were exercised in CI.
- Full CI native/container job: **47 passed, 0 failed, 0 skipped**. This includes actual pytest JUnit, Go JSON and stable Cargo/libtest output.
- Ordinary CI quality jobs: 41 passed, 6 environment-specific tests skipped; the dedicated job runs all six.
- [Verified CI run](https://github.com/stellalphatic/spec2eval/actions/runs/51777599845) tested implementation commit `b05fd033c14c9a9812ff865765db1503eb70715b`. [Machine-readable CI summary](verification/ci-summary.json).
- Generated npm tarball: installed in a clean temporary project; its packaged CLI validated all five bundled tasks successfully. The tarball is built, not published to npm.
- All five task packs validate locally and in independent Docker baseline/gold containers. **9 F2P assertions fail on baseline, 17 P2P assertions pass on baseline, and all 26 pass on gold.**
- Runner coverage includes unchanged-candidate failure, source-only candidate success, absent gold/tests/history during agent execution, protected-file mutation and removal, stale report removal, process timeout, nonzero agent exit, missing test IDs, invalid gold, leakage, symlinks, integrity changes, bounded output, secret environment omission, malformed reporter data and Unicode output boundaries.

- **async-cache**: baseline 2 F2P failing / 3 P2P passing; gold 5/5 passing. Local 225 ms; Docker 1020 ms.
- **nested-optional**: baseline 1 F2P failing / 4 P2P passing; gold 5/5 passing. Local 240 ms; Docker 992 ms.
- **pagination-cursor**: baseline 2 F2P failing / 3 P2P passing; gold 5/5 passing. Local 236 ms; Docker 924 ms.
- **retry-backoff**: baseline 2 F2P failing / 3 P2P passing; gold 5/5 passing. Local 201 ms; Docker 894 ms.
- **shell-argument**: baseline 2 F2P failing / 4 P2P passing; gold 6/6 passing. Local 204 ms; Docker 1242 ms.

Saved artifacts: [local validation JSON](verification/local-validation.json), [Docker validation JSON](verification/docker-validation.json), and [standalone HTML validation report](verification/validation-report.html). These are **reference-task validation results**, not a coding-agent leaderboard or a claim about AI performance.

Local host: Node 22.22.3, linux/x64; Python 3.14.4. The Python container and CI use Python 3.12. Runtime image digests are fixed in every starter task and reported in Docker results. Local runtime labels are descriptive requirements; actual versions are recorded.

## Illustrative runner timings

[Reproducible script](../scripts/benchmark.mjs), run after `npm run build`; [raw measurements](verification/benchmark.json).

On this warm host, 25 empty Node subprocesses took p50 **41.18 ms** and p95 **50.57 ms**, including process startup. Five-task validation took **943 ms** at concurrency 1 and **389 ms** at concurrency 3. These are host-specific measurements, not pure controller overhead, cold installation timings or demonstrated 10,000-task scale. Docker timings include container lifecycle overhead; image pull time is excluded.

## Package and module map

One npm package, with five runtime dependencies: AgentTape core, Commander, YAML, Zod and fast-xml-parser. TypeScript, ESLint and Prettier are development dependencies; no native build toolchain is needed to install the CLI.

- `schema.ts`: strict canonical task and result contracts; `export-schema.ts`: structural JSON Schema artifact.
- `files.ts`: safe traversal, regular-file policy, manifest hashing, explicit sealing and task discovery.
- `generators.ts`: no-clobber draft scaffolding, bounded AgentTape import and git fix/test splitting.
- `process.ts`: bounded subprocess supervision, sanitized environments and restricted Docker execution.
- `runner.ts`: history-free materialization, leakage guardrails, patch boundaries, dual-phase validation, candidate grading and bounded concurrency.
- `reporters.ts`: normalized JSON, Jest/Vitest JSON, pytest JUnit, Go test JSON and stable Rust libtest normalization.
- `redact.ts`: common-secret pattern redaction. Git executable material fails closed on detected secrets.
- `report.ts`: escaped Markdown/HTML exports, verdict distribution, nearest-rank percentiles and honest cost totals.
- `cli.ts` / `index.ts`: all required commands, JSON errors, batch exit codes and public library exports.
- `examples/tasks/`: five dependency-free starters; `test/`: unit, integration, Docker and real-native-reporter tests.
- `.github/`: commit-pinned CI actions, issue templates and PR template; repository root: Apache-2.0/community/security documentation.

## Branches, contribution history and remaining owner action

- `feat/spec2eval-v1-core`: architecture, schema, importers, runner, CLI, initial exports, starter pack and CI. The first published branch became the default branch because the repository was empty.
- [PR #1 — starter task edge cases](https://github.com/stellalphatic/spec2eval/pull/1): `feat/starter-pack-edge-cases` → `feat/spec2eval-v1-core`.
- [PR #2 — report exporter](https://github.com/stellalphatic/spec2eval/pull/2): `feat/report-exporter` → `feat/starter-pack-edge-cases`.
- [PR #3 — patch boundaries and launch verification](https://github.com/stellalphatic/spec2eval/pull/3): `docs/launch-verification` → `feat/report-exporter`; the patch-created symlink/submodule guard, this report, reproducible benchmark and captured verification artifacts, stacked on the report exporter.

All three PRs were merged on 2026-12-25, in the order #3, #1, #2. Because #2 entered its intermediate base after #1 was merged, the default branch did not receive the reporter enhancements, patch boundary fix or launch evidence. `fix/default-branch-integration` merges the updated intermediate branch into the current default branch without rewriting the existing history. It also enables push CI for the current default branch as well as `main`, and adds manual workflow dispatch.

The public collaborator fork is [waqas-rashid1/spec2eval](https://github.com/waqas-rashid1/spec2eval). Contributions can continue through upstream pull requests while the linked fork presents the project on the collaborator's profile. Commit attribution reflects the actual contributor.

Remaining maintainer action: review and merge the integration PR into `feat/spec2eval-v1-core`. An owner/admin can optionally rename the default branch to `main` and configure branch protection and private vulnerability reporting. Existing PRs #1–#3 require no further retargeting or merging. npm publication is a separate release step.

## Material limits and v0.2

Local mode is not an adversarial sandbox. Docker has tested filesystem/process boundaries, but candidate code can still interact with the test interpreter; neither mode is universally un-gameable. Manifests require a trusted original; leakage/secret scanners are heuristic. Docker is offline with fixed resource limits; live cloud-agent credential/network integration needs a future driver. Large/binary git histories, submodules and unusual test layouts require authored fixtures. Native Jest/Vitest parsing is fixture-tested; real pytest/Go/Rust executions are CI-tested. Costs are nullable and not inferred; pass@k is not computed. See [SECURITY.md](../SECURITY.md).

The [v0.2 roadmap](roadmap.md) prioritizes independent verifier protocols, VM/gVisor remote drivers, repeated trials and pass@k, signed provenance, larger source snapshots, Hugging Face export, a review-gated GitHub PR bot, queue-backed scale and npm trusted publishing.

## Complete deliverable file tree

Generated build output, dependencies, caches and `.git` are omitted. The source archive contains the following tracked deliverables:

```text
spec2eval/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   │   ├── bug_report.yml
│   │   └── feature_request.yml
│   ├── workflows/
│   │   └── ci.yml
│   └── pull_request_template.md
├── docs/
│   ├── verification/
│   │   ├── benchmark.json
│   │   ├── ci-summary.json
│   │   ├── docker-validation.json
│   │   ├── local-validation.json
│   │   └── validation-report.html
│   ├── architecture-decisions.md
│   ├── launch-report.md
│   ├── roadmap.md
│   └── task-authoring.md
├── examples/
│   └── tasks/
│       ├── async-cache/
│       │   ├── fixture/
│       │   │   └── subject.mjs
│       │   ├── solution/
│       │   │   └── gold.patch
│       │   ├── verify/
│       │   │   └── test.mjs
│       │   ├── problem.md
│       │   └── task.yaml
│       ├── nested-optional/
│       │   ├── fixture/
│       │   │   └── subject.mjs
│       │   ├── solution/
│       │   │   └── gold.patch
│       │   ├── verify/
│       │   │   └── test.mjs
│       │   ├── problem.md
│       │   └── task.yaml
│       ├── pagination-cursor/
│       │   ├── fixture/
│       │   │   └── subject.mjs
│       │   ├── solution/
│       │   │   └── gold.patch
│       │   ├── verify/
│       │   │   └── test.mjs
│       │   ├── problem.md
│       │   └── task.yaml
│       ├── retry-backoff/
│       │   ├── fixture/
│       │   │   └── subject.mjs
│       │   ├── solution/
│       │   │   └── gold.patch
│       │   ├── verify/
│       │   │   └── test.mjs
│       │   ├── problem.md
│       │   └── task.yaml
│       └── shell-argument/
│           ├── fixture/
│           │   └── subject.py
│           ├── solution/
│           │   └── gold.patch
│           ├── verify/
│           │   └── test.py
│           ├── problem.md
│           └── task.yaml
├── schema/
│   └── task-v1.schema.json
├── scripts/
│   └── benchmark.mjs
├── src/
│   ├── cli.ts
│   ├── export-schema.ts
│   ├── files.ts
│   ├── generators.ts
│   ├── index.ts
│   ├── process.ts
│   ├── redact.ts
│   ├── report.ts
│   ├── reporters.ts
│   ├── runner.ts
│   └── schema.ts
├── test/
│   ├── core.test.ts
│   ├── docker.test.ts
│   ├── imports.test.ts
│   ├── native.test.ts
│   └── report.test.ts
├── .gitignore
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── LICENSE
├── README.md
├── SECURITY.md
├── eslint.config.js
├── package-lock.json
├── package.json
├── tsconfig.json
└── tsconfig.tests.json
```
