# Architecture decisions — Spec2Eval v1

Status: schema v1; published engine 0.5.0. Initial research: 2026-12-25; post-release audit: 2026-12-27.

## ADR 001: TypeScript control plane, native subprocess execution

Use strict TypeScript and Node.js ^22.13.0 or >=24.0.0, with no native compilation at install time. Node matches AgentTape's published API and npm distribution. The execution bottleneck is repository setup and tests, not JavaScript dispatch. Async subprocesses provide bounded parallelism; Node's SHA-256 implementation uses native crypto. Worker threads add no benefit to subprocess supervision. Go would simplify binary distribution; Rust would provide tighter memory control. Neither justifies a second toolchain before profiling demonstrates a CPU bottleneck. Keep process execution behind a small driver boundary so a remote worker or native implementation can replace it later.

## ADR 002: Versioned, language-independent task contract

A strict Zod schema generates the published JSON Schema. `schemaVersion: 1` is separate from package versions. Unknown fields are rejected. Metadata, environment, problem, grading and provenance have explicit boundaries. Commands are argv arrays, not shell interpolation. A pinned repository commit or content-addressed fixture snapshot identifies the baseline. `failToPass` and `passToPass` contain unique reporter test IDs, not aggregate exit-code expectations. Missing, skipped, duplicate, errored or malformed results cannot satisfy the contract. Draft imports cannot run until a maintainer provides executable tests and seals the pack.

Adapters consume native Jest/Vitest JSON, pytest JUnit, Go test JSON, stable Rust libtest text, or the small normalized JSON contract. Rust's stable text parser is deliberately narrow: structured nightly-only test output is not required. Runtime labels describe requirements; local runs record actual tool versions and Docker images should be digest-pinned for reproducibility.

## ADR 003: Honest security boundary

Local mode is for trusted tasks and cooperative agents. A temporary directory, chmod and hashes are tamper detection, not a sandbox against the same OS user. A malicious local process can read the original task pack, escape its cwd, alter files and restore them between checks, or attack the controller. Do not use local mode for hostile agents.

The agent receives baseline source and a problem statement, never a gold patch or hidden tests. The verify directory is an empty protected sentinel during agent execution; authoritative tests are introduced only into a fresh grading copy afterwards. Gold patches, grading metadata and provenance remain in the controller's task pack. A SHA-256 manifest covers every pack artifact and a separate digest covers the task definition. Hashes detect changes relative to a trusted manifest; they do not authenticate an untrusted publisher. No claim is made that a signed manifest or semantic test validity is proven.

Docker mode uses separate ephemeral agent and grader containers, no network, non-root UID, dropped capabilities, no-new-privileges, read-only root filesystem, CPU/memory/PID limits and a tmpfs. Only the candidate workspace is mounted into the agent; no host repository or Docker socket is mounted. Verification is mounted read-only only in the grader. Container escapes and malicious code inside the grader remain risks: test results are not a mathematical proof of behavior. Use VM/gVisor isolation and an independently trusted out-of-process verifier for adversarial deployment.

Leak scanning checks solution additions and hidden assertions against the prompt and visible baseline. This is a conservative heuristic, not a proof of non-contamination. Secret-bearing git imports fail closed because replacing secrets inside executable patches silently changes semantics. Tape diagnostics are redacted and kept outside the agent prompt. Public tasks can become contaminated; private, newly generated tasks reduce this risk, not eliminate it.

## ADR 004: Fail-to-pass validation and reproducibility

Baseline and gold phases start from independent clean snapshots. Every F2P test must explicitly fail on baseline; every P2P test must pass on baseline. On gold, all declared tests must pass and the test process must exit successfully. A timeout, missing reporter or setup failure is infrastructure ERROR, never evidence of a useful baseline failure. Candidate grading uses another clean copy and fresh reporter output. Nonzero agent exit cannot receive PASS. Reports include verdict, latency, exit code, changes, runtime and nullable cost (never invented).

## ADR 005: AgentTape 0.1.1 compatibility

Inspected the published `@agent-tape/core@0.1.1` package, including its declarations and seal implementation. Its JSONL records are header(version=1, snapshotId), calls, result, seal. **gitSha and workspaceHash are not standard header fields.** Extract them only when present in recorded git/fs/shell inputs or outputs; absence remains explicit. Stream and bound input, then use the upstream parser to verify the seal, sequence and input hashes. This caps memory at the upstream 64 MiB maximum rather than claiming constant-memory validation. Import produces a draft, not a fabricated reproducer or gold fix. The npm dependency is pinned to 0.1.1; later wire-compatible tapes work, future format versions are rejected until tested.

## ADR 006: Scale from five tasks to 10,000

Bound worker concurrency (default 1), output bytes, tape bytes and process duration. Isolate per-task files and avoid git worktrees that retain accessible gold history. Shard task directories across CI jobs; persist JSON results as artifacts. Reuse immutable container images externally rather than mutable cross-task workspaces. At 10,000 tasks use queue-backed remote sandbox workers, content-addressed snapshots, streaming result storage and resource-aware admission control. These distributed components are roadmap items, not present capabilities. Microbenchmarks measure this implementation on the recorded host, not universal performance claims.

## Standards consulted

- [SWE-bench harness](https://www.swebench.com/SWE-bench/api/harness/): preserve per-test F2P/P2P semantics and distinguish invalid execution from failure.
- [Harbor task format](https://docs.harborframework.com/tasks/overview) and [separate verifiers](https://docs.harborframework.com/tasks/verifier): separate instructions, environment, tests and solution; use fresh grading environments.
- [Inspect sandboxing](https://inspect.aisi.org.uk/sandboxing.html): sandbox providers are explicit and stronger providers are appropriate for adversarial models.
- [AgentTape source](https://github.com/waqas-rashid1/agent-tape), published core 0.1.1: use the actual sealed record contract.
- [Vitest reporters](https://vitest.dev/guide/reporters), [pytest output](https://docs.pytest.org/en/stable/how-to/output.html), [Go test2json](https://pkg.go.dev/cmd/test2json), [Cargo test](https://doc.rust-lang.org/cargo/commands/cargo-test.html): preserve framework-native identities and avoid aggregate-only grading.

## ADR 007: Controller measurements and bounded run traces

Status: published in 0.5.0, 2026-12-27. Spec2Eval measures evaluation execution; AgentTape remains the recorder/replayer for agent I/O. Keep the existing local, Docker/runc and Docker/runsc drivers and all F2P/P2P verdict rules. Faster or cheaper execution cannot override FAIL, TIMEOUT, ERROR or CHEAT_DETECTED.

Add an optional strict `measurements` object to results. Local observations describe a trusted process, not isolation. Docker observations combine controller timings/byte counts with runtime state inspected before force-removal; remove Docker's automatic `--rm` so exited state remains inspectable. Inspection failure leaves resource fields null and does not replace the evaluation outcome. No sampled memory maximum is called an exact peak. Missing observations remain null, including phases that never began.

Measure command wall time using the existing monotonic clock and aggregate setup, agent and grade commands separately. Setup includes the runtime probe and configured setup commands; grade includes verifier execution. Existing total `durationMs` continues to include controller preparation and grading overhead, so phase totals need not equal total duration. Validation aggregates both baseline and reference executions under setup/grade. Keep bounded per-command metadata so multiple container exit states are not conflated.

Persist a redacted, bounded metadata-only trace beside `run --out` results and experiment `results.json`. Include known task/baseline identity, phase/command measurements, changed paths and graded identities. Do not persist command text, stdout/stderr text, test bodies, patches or tape contents: command output can itself contain withheld assertions. Count observed bytes and record process-driver output overflow instead. Mark trace truncation explicitly. Do not invent a tape hash when provenance records only an import description or context-file digest.

Results and traces are trusted local records, not signatures or authenticated audit logs. Metrics do not harden local mode or make container grading an unforgeable oracle. Static authoring checks create no run traces. Candidate performance budgets, new VM/live-fork runtimes, eBPF, secret brokers, hosted workers, dashboards, exporters and `spec2eval gate` remain separate work.

Migration: existing required result fields and legacy `phases` test observations retain their meanings. New readers accept results with no `measurements`; render absent values as unknown. Older strict readers reject the new optional field; remove only `measurements` from an export for those readers, retaining the original evidence separately. Task schema, dependencies, engines and package version do not change. The exported result schema describes the additive contract. The engine mismatch recorded during the original measurement pass was corrected in 0.5.0 to `^22.13.0 || >=24.0.0`; npm ownership/trusted-publishing handover remains external.

See [the measurement contract](measurements.md) for field definitions, trace bounds and migration details.

## ADR 008: Offline operation, scoped memory and performance policies

Published 0.5.0 adds an explicit `--offline-only` policy: require Docker, forbid credential forwarding, require a local fixture and use `--pull never`. This prevents evaluation-time model/API egress and image downloads; it does not promise free infrastructure or prevent a compromised host from billing elsewhere. Experiments with a zero-dollar reservation use the same policy, including resume. Download and review images/models before execution. There is no paid-provider gateway.

Opt-in Linux local RSS measurement uses GNU Time `%M` (KiB converted to bytes). Its scope is the maximum RSS of the command and waited-for descendants, **not the sum of concurrent processes or container memory**. Docker/gVisor and unsupported platforms retain null memory evidence. The controller owns a private temporary output file; timeout, cancellation, overflow or unavailable output cannot become zero. Local processes remain trusted. Measurements include an explicit method; no polling approximation is presented as an exact container peak.

Performance policies operate on saved results, outside sealed task definitions. They check observed total/phase time, output bytes and explicitly scoped RSS; unknown evidence fails the policy with UNKNOWN. Functional verdicts never change and unsuccessful functional runs never satisfy the policy. These are run-level observations, not candidate algorithm benchmarks, scheduling limits, statistical claims or provider billing limits.

The HTML report gains an offline dashboard with task/verdict/driver filters and duration sorting. Data remains HTML-escaped; a hash-authorized fixed script has no network access. No backend, telemetry or hosted service is introduced.

Migration: old results and manifests remain readable. New optional measurement method/command RSS fields and `measureMemory` manifest flag require new strict readers; older readers need a copy with new fields removed. `peakMemoryBytes` accepts a number only with its documented method. Task schema and F2P/P2P semantics stay unchanged. The published 0.4.0 artifact is immutable; 0.5.0 was subsequently published with authenticated maintainer approval.

## ADR 009: Post-0.5 grading and importer audit

Unittest assertion failures remain `fail`; errors, including non-assertion subtest exceptions, become `error`. A later assertion must not downgrade a subtest error. Skip remains skip. Harness changes are explicitly author-sealed; evaluation never repairs manifests. Corrected corpus results supersede its historical validation, not the old model-attempt records.

Keep the AgentTape parser at 0.1.1 with a CI-tested 0.3.0 basic-form boundary. Enforce 4 MiB bytes per complete/partial record before parsing. Extended forms require dedicated bounded, provenance-preserving importers; no metadata stripping or re-sealing to force compatibility.

Opt-in `--external-oracle` supports only four fixed Node starter contracts. Candidate code executes in a subprocess through the existing driver; the separate controller checks strict bounded JSON observations against trusted expectations and writes a private reporter file outside the candidate workspace. Candidate exit errors, invalid/duplicate/missing observations, overflow and timeouts fail closed. The candidate never selects the report path. Default grading, task schema and experiment protocol remain unchanged. This is an assertion separation step, not protection against fabricated observations, OS compromise or same-user interference in local mode. Regression tests retain evidence of the legacy assertion forgery.

Migration: optional strict result fields `measurements.imagePullAllowed` (boolean/null) and `oracle` (`in-process`/`node-starter-external`) record selected policy. Old results remain readable; old strict readers need a copy with these fields removed. They are selection evidence, not proof a driver or pull ran. Traces include them. No version bump or npm publication occurs in this pass.

Bounded optimizations: share one GNU Time availability probe promise per controller process. Materialization derives the baseline digest from the manifest already verified by `loadTask`, avoiding a second unchanged fixture walk. Every evaluation still fully verifies its task pack; post-agent integrity is fully rechecked. No cross-run mutable workspace cache, baseline/gold skipping or stat-only integrity cache is introduced.


## ADR 010: Author assertions rather than reclassify crashes

The three rejected public Python tasks receive explicit behavioral assertions and reversible provenance patches. The adapter still distinguishes assertions, unexpected exceptions and skips. Recognized subject failures are handled narrowly inside named tests: empty input indexing, incorrect exception identity, `repr` side effects, and huge-range overflow. This is test authoring, not a global reinterpretation of exceptions. Test identities, fixture sources and upstream gold patches remain unchanged.

Migration: these three packs are explicitly re-sealed and have new verification/provenance file digests. Old saved results and historical validation records are retained unchanged. Do not resume old experiments against revised packs or reuse the old 0/10 model attempts as current-corpus evidence. Schema, runtime isolation, default grading and published 0.5.0 remain unchanged. New local/Docker baseline-reference evidence and mutation checks support technical correctness; independent human review is still pending.
