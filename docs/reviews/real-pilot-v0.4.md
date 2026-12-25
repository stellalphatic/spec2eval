# Real-model pilot: measured results and what they mean

Completed 2026-12-26 in the user's timezone. **Both configurations solved 0 of 10 tasks.** There were 20 completed model attempts, zero runner/verification errors and zero paid provider requests. These results establish that the real-model evaluation path runs; they do not establish that these configurations are useful bug fixers or that the two models have equal general coding ability.

## Configurations and protocol

- Qwen2.5-Coder-0.5B-Instruct Q4_K_M and Qwen2.5-Coder-1.5B-Instruct Q4_K_M, each at the immutable model revision and SHA-256 in `scripts/local-pilot/assets.json`.
- Same pinned llama.cpp runtime, generic AST source retrieval, 20,000-character context budget, 8,192-token context, 1,536 maximum generated tokens, temperature 0, seed 42 and one fresh turn per task.
- Ten public more-itertools bugfix tasks, with the same sealed versions and baseline/reference-fix validation. The models saw exported baseline source and prompts, not withheld reference patches or tests.
- Generated responses were applied as exact replacements inside offline non-root gVisor containers, with separate verifier containers. No paid endpoint or provider credential was available to this path.
- No response was repaired by a human. A controller profile-name bug was fixed after inference; the original model responses were regraded without resampling. Byte comparison verified the candidate JSON files were unchanged.

The [original inference workflow](https://github.com/waqas-rashid1/spec2eval/actions/runs/51839786370) contains all 20 completed generations and the profile-load failure. The [successful grading and comparison workflow](https://github.com/waqas-rashid1/spec2eval/actions/runs/51840906833) contains the preserved responses, successful baseline/reference checks, two complete saved runs and the comparison. See [machine-readable evidence](../verification/v04-real-pilot.json) for model pins, per-task diagnostics and artifact hashes.

## Observations

**0.5B configuration:** 10 failures, no completed bugfixes. Six responses did not identify source text that occurred exactly once; two were invalid JSON; two produced no-op replacements. No candidate source file changed. Sequential model generation across the ten tasks took 231,805 ms; saved candidate replay/grading took 7,670 ms.

**1.5B configuration:** 10 failures, no completed bugfixes. Five responses violated the required edit-object structure and one was invalid JSON. Four produced source changes that failed the required tests. Sequential model generation took 886,232 ms; saved candidate replay/grading took 6,609 ms.

These timings exclude worker provisioning, model download and initial baseline/reference validation. The ordinary comparison report's duration fields cover candidate replay/grading, not inference. CPU hardware and load were not controlled as a performance experiment; do not turn these timings into a general speed ranking.

Fourteen of twenty responses failed the adapter contract, two were no-ops and four changed source without satisfying the tests. The measured system is the **model plus retrieval/prompt/edit adapter**. The result cannot isolate model reasoning ability from interface adherence or source-selection quality.

## Practical implications

Spec2Eval can now produce a negative, inspectable result against real inference instead of only a deterministic demonstration. In this pilot, it identifies that the selected configurations should not be adopted for autonomous bug fixing.

The next experiment should pre-register an improved agent protocol—such as constrained structured generation, tighter source retrieval and a bounded edit/test loop—then evaluate both configurations again and retain the first pilot. Do not silently replace the unsuccessful responses or present a later best-of-many sample as the original result. Larger models can be evaluated through the same workflow when suitable hardware or explicitly budgeted provider access exists.

There is one greedy sample per task and the corpus is neither random nor diverse. No justified IID confidence interval, significance result, broad coding ranking or useful pass@k estimate follows from these measurements. Unknown training contamination and missing independent human corpus approval remain limitations. The detailed [implementation review](v0.4.md) also records the remaining hostile-candidate oracle and positive-dollar billing boundaries.
