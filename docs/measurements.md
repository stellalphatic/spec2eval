# Controller measurements and run traces

These additions are in 0.5.0; the immutable 0.4.0 package does not include them. Install with `npm install -g spec2eval@0.5.0`; a source build is only needed for development. They describe how an evaluation executed and never override its F2P/P2P verdict. Faster or cheaper FAIL, TIMEOUT, ERROR or CHEAT_DETECTED results remain unsuccessful. Missing cost stays unknown, and one sample does not establish pass@k.

Spec2Eval measures evaluation execution. AgentTape remains responsible for recording/replaying agent I/O. Spec2Eval does not create an AgentTape recording from an evaluation trace.

## Result contract and migration

Results retain every existing required field and optionally add a strict `measurements` object. Existing saved result arrays and experiment attempts without it remain readable; reports display missing evidence as **unknown**. `schema/result-v1.schema.json` exports the result contract. Unknown fields in the measurement object, its phases, provenance and command records are rejected.

The object contains:

- `sandbox`: `local`, `docker-runc` or `docker-runsc`, identifying the selected driver. A selected driver does not prove it started successfully; check the verdict and command evidence. An unavailable requested runsc runtime fails; there is no fallback.
- `phases`: `setup`, `agent` and `grade` wall times in milliseconds, summed over commands in that phase using the controller's monotonic clock. A phase that never started is `null`. Setup includes the runtime-version probe and configured setup commands; grade is verifier execution. Validation sums baseline and reference commands. These are **command execution** times, excluding workspace preparation, integrity checks, container inspection and removal. Total `durationMs` retains its existing meaning and is the basis for p50/p95. Phase sums need not equal that total.
- `stdoutBytes` / `stderrBytes`: raw bytes observed by the controller across those commands, before UTF-8 decoding. Unknown command counts make the total `null`. A real observed empty stream is zero. In Docker these are the Docker CLI streams, which can include runtime diagnostics. They exclude inspection/removal output. The existing combined 2 MiB process-output cap still terminates overflowing commands; an incoming chunk can take observed counts past the cap. Counts do not claim to measure bytes emitted but never received.
- `timedOut`, `outputOverflow`, `cancelled`: whether any observed command reported that condition. They describe controller events, not new grading criteria.
- `peakMemoryBytes`: null unless all commands have opt-in Linux GNU Time RSS evidence. Optional `memoryMethod` identifies `linux-gnu-time-maxrss`; this is the largest individual-process RSS, not aggregate container memory. Commands also carry optional RSS/method fields. See [collector scope and migration](performance.md#opt-in-scoped-rss-measurement). Docker/gVisor peaks remain null.
- `taskDefinition`, `baseline`, `image`: the sealed task-definition digest, baseline commit/snapshot identity and selected Docker image when available; otherwise `null`. Local runs have no image.
- `source`: known provenance (`kind`, nullable `reference`, nullable `contextDigest`), or `null`. For AgentTape imports this copies the existing import reference and sealed context-file digest, if present. The context digest is **not** asserted to be the original tape hash. No tape body is read for tracing.
- `commands`: at most 64 command metadata records, with `commandsTruncated` indicating omitted records. Aggregate phase times and byte counts continue after this limit. Each record has phase, duration, observed bytes, controller exit code and timeout/overflow/cancellation flags, plus nullable `oomKilled` and `containerExitCode`.

Container state belongs to individual commands because setup, agent and grader use different containers. Docker state is inspected **before** `docker rm -f`, after the run command returns. Only a successfully inspected terminal (`exited` or `dead`, not running) state supplies `OOMKilled` and `ExitCode`. Failed inspection, missing containers and still-running containers leave both fields `null`. For example, a controller timeout can kill the Docker client before the container stops; cleanup then removes it without inventing an exit code. Inspection failure does not replace the evaluation outcome. Automatic `--rm` is disabled so terminal state remains inspectable; a controller crash can leave a named `spec2eval-*` container for trusted operator cleanup. Local command records always leave these Docker fields `null`.

The existing top-level `phases` field still holds baseline/gold **test observations**; it is distinct from `measurements.phases`. Older strict readers will reject the new optional `measurements` field. To use such a reader, export a copy with only that field removed, retaining the original evidence separately. No task-schema migration is required. No performance-grading fields are added to `task.yaml`.

## Trace artifacts

```sh
spec2eval run examples/tasks/pagination-cursor --cmd true --out results.json --json
# Exit 1 is expected: an unchanged candidate fails. Both files still exist:
# results.json
# results.json.trace.jsonl
spec2eval report results.json --format html --out results.html
```

`experiment --out runs/example` writes `runs/example/results.json.trace.jsonl` beside its final `results.json`. Resume rebuilds that trace from completed attempts, including unknowns for old attempts. A cancelled attempt that the existing experiment scheduler does not persist is not added to the trace. A failure before final results are written can leave only the existing attempt journal. `run` without `--out` returns measurements but does not write a trace. Static `check` and authoring commands do not execute code or write run traces.

Each JSONL evaluation record has `schemaVersion: 1`, task/attempt identity, available provenance, selected driver/image, verdict, total and phase timings, per-command exit/resource evidence, changed file paths and graded test identities/statuses. The last line is a summary with `recordsWritten`, `recordsOmitted` and `truncated`.

Traces are metadata-only: **no raw commands, stdout/stderr text, result messages, hidden test bodies, gold patches, credential values or private tape contents** are copied. Output can contain private assertions, so omitting it is safer than attempting to recognize every hidden value. Known secret patterns in metadata are redacted before storage. `outputIncluded: false` states this policy; `outputTruncated` records the process driver's overflow flag, or `null` for legacy results. It does not imply a partial output transcript exists.

Each trace is capped at 4 MiB, each evaluation line at 64 KiB, each metadata string at 512 code units, and changed-path/test-identity lists at 128 entries each. Oversized lists are omitted when necessary; oversized/excess records are omitted. Record and summary truncation flags make these losses explicit. Files are written through a private (0600) temporary file and atomically renamed. Review metadata before sharing: paths and test names can themselves disclose private context, and pattern redaction cannot recognize every secret.

## Trust and comparison boundaries

Local measurements describe a trusted process; **local mode is not an OS sandbox**. Docker/gVisor remain the isolation path, with separate offline agent/grader containers and the existing non-root, capability, filesystem and resource restrictions. Hidden tests and gold fixes remain withheld from the candidate workspace. Measurements do not make tests an unforgeable oracle or prove a malicious candidate cannot cheat. Results and traces are trusted local records, not signatures or authenticated audit logs.

CLI JSON includes the optional object. Text, HTML and Markdown reports display driver, total duration, phase times and observed byte counts, with unknowns explicit. Comparisons warn about different selected drivers or concurrency and missing driver evidence; these warnings are not statistical adjustments. Costs remain agent-reported. The controller's `--max-run-cost-usd` scheduling reservation is not provider billing enforcement.

Saved-run performance limits and an offline filterable dashboard are now implemented; see [performance policies](performance.md). Candidate algorithm benchmarks, Firecracker/Microsandbox adapters, live forks/snapshots, eBPF, secret brokers, a general hosted worker service, hosted dashboards/OpenTelemetry exporters, and `spec2eval gate` remain later work. See [ADR 007](architecture-decisions.md#adr-007-controller-measurements-and-bounded-run-traces) and the [security policy](../SECURITY.md).

## Repeatable runtime verification

The `Runtime verification` workflow runs the local check gate and package installation smoke test on macOS 15 Intel, and runs the isolation probes plus a real candidate/grader measurement test with runsc on Ubuntu 24.04. The gVisor job reuses the existing checksum-pinned ephemeral-runner installer; it does not install a runtime on developer machines. These jobs use standard runners and run only for public repositories, without paid model endpoints. A workflow definition alone is not execution evidence; inspect its completed run before claiming a platform passed.

To repeat the runsc checks on a prepared Linux host with both pinned starter images present:

```sh
npm run build
npx --no-install tsc -p tsconfig.tests.json
SPEC2EVAL_DOCKER_TESTS=1 SPEC2EVAL_SANDBOX_RUNTIME=runsc \
  node --test --test-concurrency=1 .test-dist/test/isolation.test.js .test-dist/test/gvisor.test.js
```

Actual WSL 2 verification still needs a WSL 2 host; native Windows tests would not establish it. Follow the [WSL 2 first-run guide](first-run.md#windows-wsl-2), then run `npm run check` from the Linux checkout. The supported runtime remains WSL 2, not native Windows. Scoped Linux RSS collection and offline-only zero-dollar enforcement are documented in the performance guide; aggregate container peak and positive-dollar provider billing remain unavailable.

For synchronized `waqas-rashid1/spec2eval` main pushes, `canonical-macos-evidence` requires a completed successful canonical main workflow and actual successful macOS job for the **identical commit SHA**. It fails if that evidence is missing; a skipped/queued job or different revision cannot satisfy it. This avoids duplicate fork macOS capacity failures without calling a skipped run verified. Fork pull requests/manual runs still execute their own macOS job, and fork Linux/gVisor checks remain independent. Logs link the reused canonical execution.

## Post-0.5 source additions

Optional `imagePullAllowed` is true for ordinary Docker, false for `--offline-only`, and null locally. It records permission, not a confirmed download. Docker daemon pulls are outside the container's network restriction. Optional `oracle` records `in-process` or `node-starter-external`; the latter is only available through direct `run`/`validate --external-oracle` in source. Both fields also appear in traces. Legacy absence means unknown. Older strict readers must strip these two fields from a copy; preserve original evidence. See [oracle limitations](oracle.md).
