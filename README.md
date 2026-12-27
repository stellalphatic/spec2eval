# Spec2Eval

**Turn real coding-agent failures and git bugfixes into sealed, reproducible evaluation tasks.**

[![CI](https://github.com/stellalphatic/spec2eval/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/stellalphatic/spec2eval/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/spec2eval)](https://www.npmjs.com/package/spec2eval)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache%202.0-blue.svg)](LICENSE)

Build a benchmark from your own engineering failures. Prove that each bug test fails on the baseline and passes with the reference fix. Then give an agent the baseline, withhold the reference fix and hidden tests, and grade its changes in a fresh workspace.

The **v0.4.0 pilot** added a $0 local-model pilot, GitHub-hosted worker orchestration with gVisor, a merged-PR draft workflow, and stricter run/budget integrity checks. Ten attributed bugfix tasks include historical baseline/reference-fix evidence. The post-0.5 audit first rejected three tasks; explicit test authoring now restores ten passing baseline/reference contracts: see [current corpus evidence](docs/pilot.md). The [completed real-model pilot](docs/reviews/real-pilot-v0.4.md) records 0/10 solved for each small-model configuration, with no runner errors; this is a negative configuration result, not a broad model ranking. See [zero-cost operation](docs/zero-cost-pilot.md) and the [detailed review](docs/reviews/v0.4.md).

Existing task/result formats remain readable. Imports still require review; a recording or PR alone cannot establish a trustworthy benchmark. See the [threat model](SECURITY.md).

## v0.5.0

Version 0.5.0 adds [offline-only execution, run performance policies, opt-in Linux RSS measurements and a filterable offline dashboard](docs/performance.md). `--offline-only` requires Docker, local fixtures and preloaded images; `assess` checks saved measurements without changing functional verdicts. Container peak memory remains unknown.

## Five-minute quickstart

Use Linux/macOS with Node.js 24 (or Node 22.13+ within Node 22), npm, Git and Python 3.12+. On Windows, follow the [exact WSL 2 setup and report-opening commands](docs/first-run.md#windows-wsl-2); native Windows is unsupported. This path uses the published package and needs no repository clone or API key:

```sh
npm install -g spec2eval@0.5.0
spec2eval --version
mkdir spec2eval-first-run
cd spec2eval-first-run
cp -R "$(npm root -g)/spec2eval/examples/tasks" ./tasks
spec2eval validate tasks --concurrency 3
spec2eval run tasks/pagination-cursor \
  --cmd "node -e \"const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))\"" \
  --json --out results.json
spec2eval report results.json --format html --out results.html
```

Expect five successful validations and one `PASS` candidate result. Open `results.html` with `xdg-open results.html` on desktop Linux or `open results.html` on macOS. For WSL 2 and headless machines, see the [first-run guide](docs/first-run.md). This command applies a known fixture fix; it is not an AI benchmark. Local mode executes trusted code and **is not a sandbox**.

To develop from source instead, use Node.js 24 (or 22.13+ within Node 22 for the source toolchain):

```sh
git clone --branch main https://github.com/stellalphatic/spec2eval.git
cd spec2eval
npm ci
npm run build
node dist/cli.js validate examples/tasks --concurrency 3
```

Four starter tasks run on Node; the shell-quoting task runs on Python. `spec2eval init` creates an unfinished authoring draft, not the ready starter pack. The 0.5.0 engine and dependency changes are documented separately from the immutable 0.4.0 release; see the [dependency review](docs/dependency-review.md).

## Compare two configurations

From the source checkout, run the complete offline demonstration:

```sh
npm run demo
```

It evaluates two **deterministic fixture-specific demo agents**, with two attempts each on the five starter tasks, and saves experiment records plus an HTML comparison under the printed `runs/demo-*` directory. This verifies the pipeline; it is not a real-model benchmark.

For your own agent, create a profile and use the experiment commands:

```sh
node dist/cli.js agent init
# Edit spec2eval.agents.yaml with your agent's argv and named credential variables.
node dist/cli.js doctor --agent your-agent
node dist/cli.js experiment examples/tasks --agent your-agent --attempts 3 --out runs/before
# Change your agent profile, then run the same tasks into runs/after.
node dist/cli.js compare runs/before runs/after --format html --out comparison.html
```

An experiment exits 1 when attempts fail but still saves completed results. `resume runs/before` continues unfinished attempts with unchanged settings. `compare` exits 1 when regressions exceed `--max-regressions` (default 0), or when infrastructure/tampering errors make the comparison inconclusive. Read the [complete v0.2 tutorial](docs/experiments.md) for credentials, costs, cancellation, imports, and CI.

Try the runner with a deterministic source-editing command:

```sh
node dist/cli.js run examples/tasks/pagination-cursor \
  --cmd "node -e \"const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))\"" \
  --json --out results.json
node dist/cli.js report results.json --format html --out results.html
```

The `--cmd` process runs with the task workspace as its working directory. Read `TASK.md` for the problem. A no-op (`--cmd true`) fails. This demo is a known fixture fix, not an AI performance claim. Host credential environment variables are not inherited by subprocesses. Local commands can use explicitly configured tools; offline Docker mode cannot call cloud agent APIs.

## Run measurements (published 0.5.0)

Published 0.5.0 runs include optional controller measurements: selected local/Docker/gVisor driver, setup/agent/grade command timings, bounded output byte counts and available per-container exit/OOM state. `run --out results.json` also writes `results.json.trace.jsonl`; experiments write `results.json.trace.jsonl` in the run directory. Traces contain bounded, redacted metadata, not command output, hidden test bodies, gold patches or private tapes. Old results remain readable; unavailable measurements display as unknown. See the [result contract, migration notes and trace limits](docs/measurements.md).

Measurements do not change verdicts or make tests unforgeable. Local mode remains **not a sandbox**; Docker/gVisor remain the isolation path. Comparisons warn when drivers or concurrency differ. Opt-in `--measure-memory` collects scoped Linux individual-process RSS; aggregate container peak remains unknown. Costs remain agent-reported.

## Commands

```text
spec2eval init [dir]
spec2eval from-tape failure.tape.jsonl --out tasks/new-failure
spec2eval from-git /path/to/repo --commit FIX_SHA --out tasks/new-fix
spec2eval from-pr https://github.com/OWNER/REPO/pull/NUMBER --repo /path/to/checkout --out tasks/new-pr
spec2eval check tasks/new-fix
spec2eval discover-tests tasks/new-fix --out discovery.json
spec2eval seal tasks/new-fix
spec2eval validate tasks/new-fix [--docker] [--concurrency 3]
spec2eval run examples/tasks --cmd "agent-command" [--docker] [--concurrency 3]
spec2eval report results.json --format markdown|html [--out report.html]
spec2eval agent init [file]
spec2eval agent list [--profiles file]
spec2eval doctor --agent NAME [--smoke]
spec2eval experiment tasks --agent NAME --attempts 3 --out runs/before
spec2eval resume runs/before [--recover-lock]
spec2eval compare runs/before runs/after --max-regressions 0
spec2eval stats runs/before [--iid --k 1,3]
spec2eval assess results.json --policy limits.json --out assessment.json
spec2eval merge-runs runs/shard-1 runs/shard-2 --out runs/combined
spec2eval export-dataset tasks --view agent --license MIT --source-url SOURCE_URL --out tasks.jsonl
```

Every command supports `--json`, including parse errors. `run` and `validate` support `--out`, `--timeout <milliseconds>` and `--concurrency 1..64`. `run`/`validate` also support `--offline-only`, `--measure-memory` and `--sandbox-runtime runc|runsc`; experiments support those 0.5 flags too. Any non-PASS result exits 1. `seal` is an explicit author operation that accepts reviewed file changes; evaluation never repairs or silently replaces manifests.

## From recorded failure to benchmark

```mermaid
flowchart LR
  A[AgentTape sealed JSONL] --> B[Verify seal and redact diagnostics]
  G[Git fix commit] --> C[Split baseline, tests and source fix]
  B --> D[Draft task pack]
  C --> D
  D --> E[Author reproduction and regression tests]
  E --> F[Seal and validate baseline / gold]
  F --> H[Agent sees baseline + TASK.md]
  H --> I[Fresh verifier workspace]
  I --> J[JSON verdict and report]
```

The AgentTape bridge uses the published `@agent-tape/core@0.1.1` parser. It accepts that package's sealed v1 wire format, not arbitrary trace JSONL. The audited 0.3.0 basic failure form imports only as a draft. `agentName`, chain, sidecar, structuralVersion 2, scrubbed, incomplete and zstd forms fail closed; no metadata stripping or automatic format conversion occurs. See the [suite pipeline and tested compatibility boundary](docs/suite.md) and [task authoring](docs/task-authoring.md) to complete drafts.

`from-git` accepts single-parent fixes with distinct implementation and test paths. It exports a self-contained parent snapshot, withholds the new tests as `verify/tests.patch`, and stores implementation changes in `solution/gold.patch`. Rename detection is disabled; binary blobs, symlinks, submodules and secret-like content fail closed. Test path detection is conservative; unusual layouts require manual authoring.

## Compared with SWE-bench

| Dimension | SWE-bench / Verified | Spec2Eval v0.5 |
| --- | --- | --- |
| Primary input | Curated repository issues and fixes | Your git fixes and AgentTape failures |
| Dataset lifecycle | Published evaluation datasets | Continuously authored task packs |
| Test contract | F2P and P2P harness grading | Explicit per-test F2P/P2P, independently checked baseline and gold |
| Reproduction | Repository-specific environments | Content-addressed local fixtures or pinned repository commits |
| Isolation | Container evaluation harness | Trusted local runs or separate offline Docker agent/grader containers |
| Contamination | Public tasks can become known | Private fresh tasks reduce exposure; no immunity guarantee |
| Scope | Established benchmark and ecosystem | Small local-first task generation and execution tool |

These tools are complementary. Spec2Eval does not replace SWE-bench's dataset curation or claim comparable benchmark validity. [SWE-bench harness reference](https://www.swebench.com/SWE-bench/api/harness/).

## Starter pack

- Pagination cursor: off-by-one skips an item.
- Async cache: concurrent misses duplicate a loader call.
- Shell argument: apostrophes break POSIX quoting (Python).
- Nested optional schema: explicit null is accepted incorrectly.
- Retry/backoff: 429 responses exhaust retries one attempt too early.

Each task includes bug tests and passing regression tests. Runtime images are pinned by digest. To validate in Docker, pull the images named in `task.yaml`, then run:

```sh
node dist/cli.js validate examples/tasks --docker --concurrency 2
```

Ordinary `--docker` may ask the daemon to pull a missing image; the container itself has no network. Use `--offline-only` to forbid pulls (`--pull never`). New source results record `measurements.imagePullAllowed` (null for local).

Docker needs a running Linux daemon and a non-root host user with Docker access. The driver uses no network, read-only rootfs, non-root identity, 512 MiB memory, one CPU, 128 PIDs and separate short-lived containers. Preinstall dependencies in an image; setup commands cannot download packages in offline Docker mode.

## Post-0.5 audit changes (source only)

The published 0.5.0 tarball is unchanged. This branch corrects Python unittest error grading and offers `run`/`validate --external-oracle` for the four Node starters; see [oracle scope and usage](docs/oracle.md). Default grading remains unchanged. The harness-only audit produced **7 PASS / 3 ERROR**. Subsequent explicit test authoring produces **10 PASS** locally and in Docker; CI checks the authored contracts and mutation regressions. These are task-validation results, not agent scores or independent human review. The historical 0/10 model result is unchanged and cannot establish validity of the corrected corpus. WSL 2 remains unverified.

## Development

```sh
npm ci
npm run check
npm run format:check
SPEC2EVAL_DOCKER_TESTS=1 npm test
# With pytest, Go and Rust installed:
SPEC2EVAL_NATIVE_TESTS=1 npm test
```

[Experiment tutorial](docs/experiments.md) · [Architecture and research](docs/architecture-decisions.md) · [Authoring guide](docs/task-authoring.md) · [Initial launch verification](docs/launch-report.md) · [Contributing](CONTRIBUTING.md) · [Support](SUPPORT.md) · [Security](SECURITY.md) · [Roadmap](docs/roadmap.md) · [Releasing](docs/releasing.md) · [Maintainers](docs/maintainers.md)
