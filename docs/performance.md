# Offline operation and run performance policies

These additions ship in 0.5.0; immutable npm 0.4.0 does not include them. Install with `npm install -g spec2eval@0.5.0`. Development checkouts can instead use `npm ci && npm run build` and `spec2eval`. They preserve functional grading. Limits describe the evaluation run, including its environment and controller overhead; they do not benchmark the candidate's algorithm independently.

## Enforce a zero-dollar provider boundary

Preload reviewed images and model weights before starting. A task must use a local fixture rather than a repository URL. Offline execution requires Docker, passes `--network none --pull never`, exposes no Docker socket, and rejects credential environment forwarding. Existing non-root, read-only root, resource limits and separate agent/grader containers remain intact.

```sh
spec2eval experiment examples/tasks --agent demo-fixer \
  --profiles examples/agents/profiles.yaml --docker --offline-only \
  --out runs/offline --json
# Equivalent budget policy: --docker --max-run-cost-usd 0
spec2eval run examples/tasks/pagination-cursor --docker --offline-only \
  --cmd true --out unchanged.json --json
# The unchanged candidate fails (exit 1); it cannot call a paid API.
```

Add `--sandbox-runtime runsc` only on a host with that runtime installed. Missing runtimes/images fail; there is no local fallback or automatic image pull. A zero-dollar experiment persists the policy as `maxRunCostUsd: 0`; resume applies it again. Local-mode commands, credential-bearing profiles, positive budget arguments and repository-backed tasks are rejected. No API requests or billable model calls are needed to verify the boundary.

This prevents provider API access during contained evaluation, subject to Docker/gVisor's threat model. It is **not** a promise of free machines, electricity, storage, pre-downloads or an uncompromised host. Positive-dollar limits remain conservative scheduling reservations; there is no paid-provider billing gateway. Do not embed secrets in fixtures, images or input files.

## Opt-in scoped RSS measurement

On trusted Linux local runs, add `--measure-memory` to `run`, `validate` or `experiment`. Install GNU Time at `/usr/bin/time` first (Ubuntu: `sudo apt-get install time`). Other platforms and Docker combinations reject the option rather than silently producing another method.

The controller launches each measured command through GNU Time, reads `%M` from a private temporary file and converts KiB to bytes. Result `measurements.memoryMethod` is `linux-gnu-time-maxrss`. `peakMemoryBytes` is the maximum per-command RSS high-water mark when **all** observed commands have valid evidence; any missing command makes the aggregate null. Each command also has optional `peakMemoryBytes` and `memoryMethod` fields. Traces and reports retain this scope.

Linux's [resource usage contract](https://man7.org/linux/man-pages/man2/getrusage.2.html) counts the largest individual process RSS among the command and descendants that are waited for, **not the combined peak of concurrently running processes**. It does not measure all memory charged to a container. Docker/gVisor peak memory remains null. No `docker stats` polling is used. Timeout, cancellation, overflow, absent or invalid output leave RSS null. GNU Time adds launch overhead; compare runs with the same collection settings. This is trusted local evidence and can be altered by a same-user adversary.

## Check a saved run against explicit limits

Save a JSON policy outside the sealed task pack:

```json
{
  "schemaVersion": 1,
  "maxDurationMs": 60000,
  "maxAgentMs": 30000,
  "maxStdoutBytes": 1048576,
  "maxStderrBytes": 1048576
}
```

```sh
spec2eval assess results.json --policy limits.json --out assessment.json --json
# A completed experiment directory also works instead of results.json.
```

Optional limits are `maxDurationMs`, `maxAgentMs`, `maxGradeMs`, `maxStdoutBytes`, `maxStderrBytes` and `maxPeakMemoryBytes`. Memory limits require `memoryMethod: "linux-gnu-time-maxrss"`. Unknown fields, empty policies, negative or nonfinite limits are rejected. The exported policy schema is `schema/performance-policy-v1.schema.json`.

A measured value equal to its maximum passes. Missing evidence yields UNKNOWN and exit 1. Any unsuccessful functional verdict or exceeded limit yields FAIL and exit 1. Exit 0 requires every attempt's functional verdict and all configured limits to pass. `assess` reads completed records; it does not execute tasks, change result files, stop running candidates, write run traces or override F2P/P2P verdicts. Use existing timeouts for execution-time limits. Avoid comparing differing drivers, concurrency, hosts or measurement methods as if latency were directly comparable.

## Offline dashboard

```sh
spec2eval report results.json --format html --out dashboard.html
```

Open the file locally. Filter by task ID, verdict or sandbox; sort by duration. Summary counts and p50/p95 always use **all attempts**, even when the table is filtered. Unknown drivers/metrics stay visible. Every row includes phase/resource evidence; attempt details remain available below. Without JavaScript all rows remain readable.

The self-contained dashboard makes no network calls and has no external dependencies. Result text is HTML-escaped. A CSP hash authorizes only the fixed filtering script. There is no hosted backend, tracking, telemetry or authentication service. Review results for private metadata before sharing.

## Migration and remaining platform evidence

Old results and experiment manifests still parse. New optional `measurements.offlineOnly` selection evidence, RSS fields/method and `measureMemory` manifest flag require updated strict readers. To use an older reader, export a copy stripping unsupported fields, preserving original evidence separately. Task schemas and sealed task hashes do not change.

Actual WSL 2 verification requires an actual host. From a Linux checkout inside WSL 2, run `bash scripts/verify-wsl2.sh`; it rejects ordinary Linux/WSL 1 before running checks. No WSL 2 host was available for this pass, so WSL 2 execution is **not verified**. Native Windows remains unsupported. Exact aggregate container peak collection, positive-dollar provider enforcement and a hosted dashboard remain separate capabilities; this implementation does not claim them.
