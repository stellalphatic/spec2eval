# Contributing

Use Node.js 22+, Git and Python 3.12+. Run `npm ci`, `npm run check` and `npm run format:check` before opening a PR. Container integration checks use `SPEC2EVAL_DOCKER_TESTS=1 npm test`; native framework checks use `SPEC2EVAL_NATIVE_TESTS=1 npm test` with pytest, Go and Rust installed.

Keep changes focused and include tests for observable behavior. Use strict types and document public interfaces. Do not weaken fail-to-pass checks to make a fixture pass. Schema or threat-model changes need an architecture decision and migration notes. Task changes must be reviewed, explicitly re-sealed and independently validated.

Create branches such as `feat/task-import`, `feat/starter-tasks` or `fix/reporter-identities`. Explain the trigger, resulting behavior and validation in the PR. Prefer squash merges. Repository owner `stellalphatic` leads architecture and releases; collaborator work should appear under its actual authenticated contributor. Never invent commit authorship or co-author trailers. Agent-assisted work should be described accurately in PRs.

Do not commit credentials, raw private tapes, generated caches or unreviewed proprietary code. Use existing GitHub CLI or connector authentication. See [SECURITY.md](SECURITY.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

By contributing, you agree that your contribution is licensed under Apache-2.0.
