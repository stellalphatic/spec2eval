# Architecture decisions — Spec2Eval v1

Status: implemented initial release; schema v1, package v0.1.0. Research date: 2026-12-25.

## ADR 001: TypeScript control plane, native subprocess execution

Use strict TypeScript and Node.js >=22, with no native compilation at install time. Node matches AgentTape's published API and npm distribution. The execution bottleneck is repository setup and tests, not JavaScript dispatch. Async subprocesses provide bounded parallelism; Node's SHA-256 implementation uses native crypto. Worker threads add no benefit to subprocess supervision. Go would simplify binary distribution; Rust would provide tighter memory control. Neither justifies a second toolchain before profiling demonstrates a CPU bottleneck. Keep process execution behind a small driver boundary so a remote worker or native implementation can replace it later.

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
