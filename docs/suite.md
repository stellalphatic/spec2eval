# AgentTape → Spec2Eval → CI

AgentTape records an instrumented agent's calls and terminal failure. Spec2Eval turns a **reviewed recording or git fix** into a draft task, then checks an author's independent tests and reference fix. CI grades candidate changes against the sealed task. Recording, authoring and grading are separate responsibilities; an authentic tape does not make its instructions safe or its failure a valid benchmark.

```mermaid
flowchart LR
  A[AgentTape failure recording] --> R[Human review and baseline recovery]
  G[Git bugfix with separate tests] --> R
  R --> D[Spec2Eval draft]
  D --> T[Independent tests and source-only reference fix]
  T --> V[Seal and validate baseline / reference]
  V --> C[CI candidate workspace: baseline + TASK.md]
  C --> E[Separate grading workspace]
  E --> O[Verdict and report]
```

## 1. Capture and review

Instrument the relevant I/O with AgentTape's `record` and wrappers such as `session.wrapShell`, then save a sealed failed tape. Only wrapped calls are recorded. A tape is not a repository archive: retain the matching baseline commit or snapshot separately. Review the tape locally for credentials and private content before import; do not upload raw private tapes to issues or CI artifacts. Spec2Eval never automatically executes recorded commands.

The supported parser is pinned to `@agent-tape/core@0.1.1`. Its header supplies `snapshotId`; `gitSha` and `workspaceHash` are extracted only if present in recorded calls. A tape without a terminal failure is rejected.

## 2. Import one reviewed source

These commands assume the paths and immutable fix SHA refer to your reviewed material:

```sh
spec2eval from-tape reviewed-failure.tape.jsonl --out tasks/from-failure
# Alternatively, import a single-parent commit containing separate source/tests:
spec2eval from-git /path/to/repository --commit FIX_SHA --out tasks/from-fix
```

Both produce drafts. The tape path needs a recovered baseline, solution-free problem statement, tests and a reference patch. The git path splits source changes into `solution/gold.patch` and test changes into withheld verification material; that split still requires review. Inspect provenance, licenses, selected tests and literal-overlap exceptions. Never put the fix or hidden tests in `problem.md` or the baseline fixture.

## 3. Author, seal and validate

Follow [task authoring](task-authoring.md) to supply independent bug/regression tests and exact test identities. For the chosen task directory:

```sh
spec2eval check tasks/from-fix
# Complete the reviewed draft and set status: ready in task.yaml.
spec2eval seal tasks/from-fix
spec2eval validate tasks/from-fix
```

`check` is static. `seal` accepts reviewed bytes; it does not certify correctness or authorship. `validate` executes baseline and reference-fix checks: fail-to-pass tests must fail before the fix and pass after it; pass-to-pass tests must remain passing. Do not reseal automatically in evaluation CI. A changed manifest requires author review.

## 4. Grade a candidate in CI

CI should install the pinned Spec2Eval release, check out a reviewed task pack, validate it and run the configured agent. This template assumes `installed-agent` is your reviewed executable on a **trusted/cooperative local worker**:

```sh
spec2eval validate tasks/from-fix
spec2eval run tasks/from-fix --cmd "installed-agent" --json --out results.json
spec2eval report results.json --format html --out results.html
```

Use separate CI steps and run the report step even when the candidate step fails; preserve the candidate step's nonzero status. Upload reviewed results with an explicit retention period. A no-op or failed candidate must not be converted into a green CI result. [Experiments](experiments.md) add repeated attempts, pinned profiles and saved comparisons.

The candidate workspace receives baseline source and `TASK.md`; hidden tests, provenance and the gold patch stay withheld. Local mode is **not a sandbox** and cannot stop a malicious same-user process reading the original pack. For untrusted candidates, provision the offline [Docker/gVisor worker path](zero-cost-pilot.md), with the agent executable/dependencies already available in its image or declared inputs. Offline workers cannot call hosted model APIs. Separate verifier containers still do not make same-interpreter test results unforgeable; read [SECURITY.md](../SECURITY.md).

## AgentTape 0.3.0 compatibility decision

The dependency remains **@agent-tape/core@0.1.1**. The audit tested real 0.3.0 recordings against that importer:

- Basic sealed v1 terminal failure: accepted as a **draft**, snapshot/git context retained and diagnostics redacted.
- `agentName`, chain, sidecar, structuralVersion 2, scrubbed and incomplete tapes: rejected before destination publication.
- A real zstd archive, created and restored successfully by 0.3.0: rejected by Spec2Eval before destination publication.

The 0.3.0 `parseTape` accepts extra header forms and chain records; sidecars require its filesystem-aware `readTape`, and archives require decompression. A pin bump would broaden acceptance without dedicated import/provenance handling. Keep the original private recording unchanged; do not strip metadata or reseal it to bypass rejection. Scrubbed/incomplete evidence cannot become a ready task. Even basic imports always require independent authoring/review.

Parser review: Spec2Eval reads one regular UTF-8 JSONL file, bounds total bytes to 64 MiB and records to 100,003, and now enforces the 4 MiB **byte** limit on complete as well as partial records before JSON parsing. The pinned upstream parser verifies record fields, sequence, hashes and terminal seal. No sidecar reads or archive expansion occur. Buffered parsing is bounded, not constant-memory streaming. Original recording bytes are not copied into the draft; redacted context is retained.

Reproduce with Node 24 (zstd generation needs Node 22.15+ or 24), after building source:

```sh
compat_dir=$(mktemp -d)
npm install --prefix "$compat_dir" --ignore-scripts --no-audit --no-fund @agent-tape/core@0.3.0
node scripts/check-tape-compat.mjs "$compat_dir/node_modules/@agent-tape/core"
rm -r "$compat_dir"
```

The Node 24 quality CI job runs this check. It validates each synthetic original using upstream 0.3.0, checks draft or rejection semantics, verifies source bytes are unchanged, and tests the record-size rejection. It never converts a real recording to force an import.

## Relationship to SWE-bench

SWE-bench provides curated datasets and an established evaluation harness. Spec2Eval helps maintainers author and repeatedly grade tasks from their own reviewed failures. They are complementary: this pipeline is not a substitute for independent corpus curation or evidence of comparable benchmark validity. The v0.4 pilot solved **0/10 per configuration**, and establishes no general model ranking.
