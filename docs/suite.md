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

## AgentTape 0.2.0 compatibility decision

The dependency stays **0.1.1** in this PR; evaluation/import semantics are unchanged. A synthetic probe using the actual 0.2.0 package verified four valid upstream tape forms:

- Basic `record`/`writeTape` v1 tape: imported as a sealed **draft**, with snapshot and git context retained.
- `agentName` header metadata: rejected by the 0.1.1 exact-field parser.
- Chained tape (`chain: true`): rejected before task publication.
- Sidecar tape (`deduplicate: true`): rejected before task publication.

A successful basic import is not proof of complete 0.2.0 compatibility. Changing the parser pin expands accepted formats and requires a separate review of size limits, metadata preservation, sidecar loading and existing rejection/redaction behavior. The current bridge reads a bounded single JSONL file and calls `parseTape`; a pin bump alone is not a sidecar importer. Do not strip metadata or reseal another format to bypass rejection. Keep the original recording and use the reviewed git-fix/manual authoring path when needed.

Reproduce without changing the repository lockfile, from a built source checkout:

```sh
npm ci
npm run build
compat_dir=$(mktemp -d)
npm install --prefix "$compat_dir" --ignore-scripts --no-audit --no-fund @agent-tape/core@0.2.0
node scripts/check-tape-compat.mjs "$compat_dir/node_modules/@agent-tape/core"
rm -r "$compat_dir"
```

The script checks upstream validity first, then asserts accepted-draft context or rejection with no task directory. It creates synthetic tapes temporarily and removes them. It does not test every 0.2.0 feature or change the parser dependency.

## Relationship to SWE-bench

SWE-bench provides curated datasets and an established evaluation harness. Spec2Eval helps maintainers author and repeatedly grade tasks from their own reviewed failures. They are complementary: this pipeline is not a substitute for independent corpus curation or evidence of comparable benchmark validity. The v0.4 pilot solved **0/10 per configuration**, and establishes no general model ranking.
