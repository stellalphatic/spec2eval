# Authoring a v1 task

Start with `spec2eval init my-task`, `from-git`, or `from-tape`. All generate drafts. Never invent expected test outcomes from an aggregate exit code.

v0.2 adds `check <dir>` for non-executing authoring diagnostics and `discover-tests <dir>` for explicitly executing reviewed, sealed drafts and suggesting exact test IDs. `from-git --test-path <paths...>` supports additional exact test filenames outside the built-in conventions. See the [end-to-end tutorial](experiments.md) for importing, reviewing, sealing, validating and comparing agent attempts.

1. Put the buggy baseline in `fixture/`, or set `repoUrl` to an HTTPS URL and `baseCommit` to its full immutable commit SHA (remove `fixturePath`). Repository snapshots omit history; local fixtures are the easiest offline option.
2. Write a solution-free `problem.md` that specifies observable behavior. Imports deliberately do not copy raw tape instructions or commit messages into agent prompts.
3. Write hidden tests in `verify/`, with named bug and regression cases. A git import also contains a test-only patch, applied only during grading. Go/Rust tests can live in a test patch because those toolchains expect in-package tests. Never put implementation fixes in a test patch.
4. Store a unified source-only diff in `solution/gold.patch`. It must apply cleanly to the fixture. Changes to tests or reserved paths are rejected.
5. Set `testCommand`, `reporter`, `resultFile`, `failToPass`, `passToPass`, `runtime` and setup argv arrays. Use unique exact IDs. Skipped, missing, duplicate or infrastructure-error results never satisfy a required test.
6. Inspect imported `provenance/context.txt`. Redaction is best effort. Review all fixtures, patches and prompts for secrets and leakage before publication.
7. Set `status: ready`, run `spec2eval seal my-task`, then `spec2eval validate my-task`. Sealing is not validation or publisher authentication.

The [JSON Schema](../schema/task-v1.schema.json) is generated from the authoritative TypeScript schema. Both JSON and YAML task files are accepted by the YAML parser, but the filename is always `task.yaml`. Refinements (unique IDs, source XOR, ready-state invariants) are enforced by the TypeScript loader in addition to the generated structural JSON Schema.

## Layout and trust

```text
my-task/
  task.yaml                 # controller-only definition and manifests
  problem.md                # copied to agent workspace as TASK.md
  fixture/                  # only baseline source
  verify/                   # withheld until grading
  solution/gold.patch       # never copied into agent workspace
  provenance/               # controller-only imported context
```

Reserved baseline paths are `.git`, `verify`, `solution` and `TASK.md`. Symlinks and special files are rejected. SHA-256 covers each pack file and a canonical task-definition digest. A fixture uses `baseCommit: snapshot:<digest>`, updated by `seal`. The fixture digest includes relative paths and file bytes. Permissions are preserved on copy but are not part of the content digest. Trust the original manifest before relying on it.

Limits: 20,000 files, 16 MiB per file, 128 MiB per task/workspace snapshot, 64 MiB tapes, 4 MiB unterminated JSONL records, 100,003 tape records, 2 MiB subprocess output, 4 MiB reports, 100–3,600,000 ms per command, at most 64 concurrent tasks. This initial release intentionally favors small reproducible tasks; large monorepos should use reduced fixtures.

## Reporter adapters

The command is always an argv array. Only `run --cmd` intentionally invokes a shell.

- **Normalized JSON:** `{"tests":[{"id":"bug-case","status":"fail"},{"id":"regression","status":"pass"}]}`. Write it to `resultFile`; statuses are `pass`, `fail`, `skip`, `error`. Use `error` for setup/import failures, `fail` for actual assertions. Return nonzero when assertions fail.
- **Vitest:** `['npx','--no-install','vitest','run','--reporter=json','--outputFile=results.json']`; reporter `jest`; IDs use `assertionResults[].fullName`.
- **Jest:** `['npx','--no-install','jest','--runInBand','--json','--outputFile=results.json']`; reporter `jest`; same IDs.
- **pytest:** `['python3','-m','pytest','--junitxml=results.xml']`; reporter `junit`; IDs are `classname::name`, including parameter suffixes exactly as emitted.
- **Go:** `['go','test','-json','./...']`; reporter `go`; stdout is parsed, IDs are `Package/Test`. `resultFile` remains required for schema uniformity but is unused.
- **Rust:** `['cargo','test','--offline','--','--color','never']`; reporter `rust`; stable libtest stdout is parsed, IDs are the displayed test paths. Duplicate names across binaries are rejected: scope the command to one package/target. Nightly JSON is not needed. For local rustup, invoke a toolchain executable directly or configure its toolchain location in a trusted wrapper because inherited HOME is isolated.

The test program must emit fresh output on each execution. Pre-existing reporter files are removed. The task author controls and reviews test commands, setup commands, patches and dependencies; loading a task is not a safe substitute for reviewing executable code.

## Runtime and determinism

Runtime labels identify requirements. Local mode uses installed executables and records their version; it does not install or enforce an exact minor version. Use digest-pinned images to freeze the runtime. Record dependency lockfiles, avoid wall-clock sleeps in tests and inject fake clocks where possible. Baseline and gold each get fresh setup. Docker setup and grading use separate short-lived containers and share only workspace files; writes outside the workspace do not persist.

A FAIL verdict means an agent attempt did not satisfy its contract. ERROR means a draft, invalid task, setup/report failure or other infrastructure problem. TIMEOUT is separate. CHEAT_DETECTED identifies observed changes to protected verification or controller task files. These are observations, not a general detector of cheating intent.
