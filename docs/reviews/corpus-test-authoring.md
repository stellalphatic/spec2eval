# Corpus test authoring after the 0.5 audit

These are agent-authored changes, not independent maintainer approval. The harness-only audit's **7 PASS / 3 ERROR** remains valid for its recorded file hashes. The revised packs now validate **10 PASS** locally and in Docker. Neither result is an agent score. Historical model runs remain **0/10** and were not rerun against these revisions.

## Reviewable changes

Only seven test methods across three packs were authored. Each pack retains a reversible `provenance/test-authoring.patch` against the pinned upstream tests, and `provenance/source.json` records its status. The generator applies exactly these patches. Fixture source, upstream gold patches, test identities and F2P/P2P membership are unchanged. The explicit CLI `seal` operation updates the three manifests; evaluation does not repair them.

- **mi-empty-interleave / InterleaveEvenlyTests.test_no_iterables:** check both omitted lengths and an explicit empty list in separate subtests. The known baseline indexes a nonexistent element and raises `IndexError`; that particular subject behavior is an assertion failure. Returning any nonempty result also fails. Other exceptions still escape as errors.
- **mi-falsey-exception / OneTests and OnlyTests.test_falsy_custom_exception:** observe either the intended custom exception or the known erroneous default `ValueError`, then assert the exact supplied instance was raised. Absence of an exception fails. Unexpected exceptions remain errors. `one` still checks both too-short and too-long inputs.
- **mi-falsey-exception / OneTests and OnlyTests.test_too_long_does_not_evaluate_repr:** use an instrumented object whose `repr` records calls instead of deliberately crashing. Assert the configured exception is raised and the call list stays empty. This directly checks the no-`repr` requirement, rather than allowing the test double to generate an infrastructure error.
- **mi-large-range / NumericRangeTests.test_eq_above_maxsize and test_hash_above_maxsize:** explicitly fail if subject equality, hashing or interchangeable dictionary-key lookup raises the known `OverflowError`. Continue comparing equality/hash values with Python's built-in range, including unequal and negative-step cases. Retain the assertion that `len` itself may raise `OverflowError`. Other exceptions remain errors.

The harness has no exception allowlist or catch-all conversion. Narrow handling belongs to each authored behavioral assertion, not the result adapter. A general `RuntimeError`, import failure or unexpected exception cannot satisfy the baseline contract.

## Executable review evidence

`test/corpus-authoring.test.ts` checks every changed F2P identity fails on the original source and passes with the unchanged upstream reference fix. It reverses and reapplies every authoring patch to check provenance completeness. Mutations cover nonempty empty-input results, ignored custom exceptions, always-equal ranges and constant hashes; separate injected runtime errors verify ERROR survives in all three tasks. `test/audit.test.ts` continues to prove baseline exceptions produce evaluation ERROR and preserves the oracle-forgery regressions.

`node scripts/check-pilot-contract.mjs` and the same command with `--docker` validate all ten packs. The package smoke test requires ten passing contracts in the installed tarball. A fresh upstream clone rebuilt all ten successfully; fixture, verification, gold-patch and authoring-patch bytes and grading contracts match the checked-in packs. [Recorded evidence](../verification/corpus-authored.json) includes runtimes and the exact revised test, harness, provenance and task-file digests; the [prior audit evidence](../verification/post-v05-audit.json) is retained separately.

## Independent review still needed

A maintainer other than the author should inspect each problem statement, pinned parent/fix and coverage mapping. For all ten tasks, confirm the gold patch changes only the intended behavior, the F2P assertions represent the problem, P2P coverage protects existing behavior, and tests do not leak into the candidate workspace. Review the literal-overlap exceptions in each task's provenance. Re-run validation from a clean checkout and record reviewer identity and commit. No such reviewer sign-off is claimed here.

This remains a public, single-library convenience sample. Passing baseline/reference checks does not establish corpus diversity, lack of training contamination, or resistance to malicious candidates. Local mode is not a sandbox; Docker/gVisor do not authenticate same-interpreter assertions. The opt-in Node starter oracle is deliberately separate from these Python task tests and does not solve hostile grading.
