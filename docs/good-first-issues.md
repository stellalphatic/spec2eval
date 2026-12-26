# First-issue drafts

These are issue texts for maintainer review, not claims that issues have been opened. Check for duplicates and agree scope before applying `good first issue`. Schema, sealing, cryptographic integrity, isolation and benchmark-validity work are deliberately excluded.

## Draft: explain the five verdicts with a small troubleshooting guide

**Problem:** A first-time user can read a result but may not know which next action fits `FAIL`, `ERROR`, `TIMEOUT` or `CHEAT_DETECTED`.

**Scope:** Add `docs/troubleshooting.md` and link it from `SUPPORT.md`. Use the current definitions in `src/schema.ts` and `docs/task-authoring.md`. Include one synthetic example and one next diagnostic step per verdict, plus the distinction between candidate failure and failed task validation. Do not imply `CHEAT_DETECTED` proves intent.

**Acceptance:** All five verdicts are explained; examples contain no private data; documented commands exist in `spec2eval --help`; neither code nor task seals change.

**Verification:** Run the first-run guide and compare its `PASS` JSON with the explanation. Run `spec2eval run tasks/pagination-cursor --cmd true --json --out noop.json` and confirm the documented `FAIL`/exit-code behavior. Review remaining examples against the schema, labeling illustrative examples as such.

## Draft: add a read-only result-summary example

**Problem:** Users integrating a single `run --json --out results.json` into scripts need a small example that counts verdicts without treating malformed data as success.

**Scope:** Add `examples/read-results.mjs` and a short invocation in `docs/first-run.md`. Read a supplied result-array path, count recognized verdicts, and report malformed input with a nonzero exit. Do not change evaluation, comparison or saved-run schemas. Do not imply verdict counts establish statistical confidence.

**Acceptance:** The example works on the first-run `results.json`, handles an empty array explicitly, rejects invalid JSON and unknown verdicts, and never modifies its input. It is clearly distinct from loading a saved experiment directory.

**Verification:** Demonstrate the example on a first-run result and synthetic malformed/unknown-verdict files. Add small focused tests for parsing/error behavior if the example is accepted for the package.

## Draft: add a guided tour of the pagination starter

**Problem:** New task authors need to understand which existing files are shown to a candidate and which stay with the controller.

**Scope:** Add `docs/starter-tour.md`, linked from `docs/task-authoring.md`, explaining the existing `examples/tasks/pagination-cursor` layout, observable defect, named tests, reference-fix validation and report. Refer to files rather than duplicating full source or patches.

**Acceptance:** The walkthrough uses the unmodified public fixture, distinguishes a known fixture fix from a model run, explains that local mode is not a sandbox, and links to the existing authoring and security docs. It changes no task contents, tests, manifests or solutions.

**Verification:** Run `spec2eval validate examples/tasks/pagination-cursor` from a source checkout and the published-package first-run commands. Confirm every linked path and test ID against the fixture.
