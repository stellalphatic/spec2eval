# Dependency review — 2026-12-26

Reviewed canonical `main` at `15b61e6` and the actual PR states. No dependency PR was merged or altered in this pass. The package version and AgentTape dependency are unchanged.

## PR #8: development group — closed without merging (2026-12-27)

[PR #8](https://github.com/stellalphatic/spec2eval/pull/8), head `8c49160740664e54f33afa43d4c0be0dacdec5f1`, proposes `@eslint/js` 10.0.1, ESLint 10.17.0 and TypeScript 7.1.2. Its [CI run](https://github.com/stellalphatic/spec2eval/actions/runs/51976361280) fails at `npm ci`, before lint/build/tests: `typescript-eslint@8.77.0` requires TypeScript `>=4.8.4 <6.1.0`, incompatible with 7.1.2. One quality job was canceled. Do not use `--force` or `--legacy-peer-deps` to call this combination verified.

ESLint 10 raises its Node requirement to `^20.19.0 || ^22.13.0 || >=24`, changes config lookup to start from each linted file, removes legacy eslintrc support and changes recommended rules. This repository already uses flat config, but that does not prove its TypeScript plugin/parser and rule set are compatible. See the [official migration guide](https://eslint.org/docs/latest/use/migrate-to-10.0.0).

Before merging, resolve the TypeScript peer mismatch (prefer a separately reviewed upgrade), confirm supported Node versions, then run clean install, lint, typecheck, build, tests and package smoke. This review inspected the diff, lockfile and failed CI logs; it did not execute the incompatible proposed toolchain or verify TypeScript 7 migration behavior.

## PR #9: Commander 15 — already merged

[PR #9](https://github.com/stellalphatic/spec2eval/pull/9) was merged before this session; canonical `main` now requests `commander@^15.1.0`. The immutable published `spec2eval@0.4.0` still requests Commander 14. This pass neither merges nor reverts #9.

[Commander 15](https://github.com/tj/commander.js/releases/tag/v15.0.0) is ESM-only, requires Node 22.12+, removes the old `commander/esm.mjs` export and changes defaults when both positive and negative forms of an option are defined. Spec2Eval is already ESM, imports from `commander`, and has no paired negated CLI options. Those observations reduce the relevant surface but do not replace CLI tests.

There is an existing release issue: `package.json` still declares Node `>=22`, which is broader than Commander 15 supports. Use Node 24 or 22.12+ for source development. Before the next release, either align the engine contract and CI minimum-version test or deliberately retain Commander 14. This docs-focused pass records the mismatch without changing dependencies, engines or the published release.

## AgentTape

The pin remains `@agent-tape/core@0.1.1`. See the [four-case compatibility probe and rationale](suite.md#agenttape-020-compatibility-decision). Basic 0.2.0 tapes import; metadata, chain and sidecar forms do not. No universal 0.2.0 compatibility claim is made.

## Follow-up — 2026-12-27

[PR #8](https://github.com/stellalphatic/spec2eval/pull/8) was closed without merging in favor of [PR #14](https://github.com/stellalphatic/spec2eval/pull/14). The compatible update adopts ESLint 10 with typescript-eslint 8.77 and retains TypeScript 5.9.3. It does not merge PR #8 or force its incompatible TypeScript 7 peer graph. Dependabot major TypeScript updates are held until the parser supports them. ESLint 10 adds `preserve-caught-error`; the missing-ledger error now preserves its cause. The source engine is aligned to `^22.13.0 || >=24.0.0`, and CI tests the explicit 22.13.0 floor plus Node 24. The immutable 0.4.0 package is unchanged. Clean installation, the full check gate and actual package smoke tests passed locally; CI covers the minimum Node floor, Node 24, native frameworks, Docker, gVisor and macOS.
