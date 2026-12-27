# Contributing

Help turn real engineering failures into sealed, reviewable evaluation tasks.

## Pick a useful change

Read the [architecture decisions](docs/architecture-decisions.md), [task authoring guide](docs/task-authoring.md), [roadmap](docs/roadmap.md) and [security policy](SECURITY.md). Prefer a small docs, example, fixture, or test change for a first pull request. Schema, threat-model, and sealing changes need an architecture decision and migration notes.

Use issues for bugs and scoped proposals. Until GitHub Discussions are enabled, ask usage questions with the question issue form. Maintainers can adapt the [scoped first-issue drafts](docs/good-first-issues.md); these are proposals, not already-open issues.

## Set up

Use Node.js 24 (or 22.13+ within Node 22), Git and Python 3.12+. Source Commander 15 and ESLint 10 raise the minimum beyond the published 0.4.0 package's Node 22 floor; see the [dependency review](docs/dependency-review.md). Windows contributors should use the [WSL 2 setup](docs/first-run.md#windows-wsl-2). Native Windows is not supported.

```sh
git clone --branch main https://github.com/stellalphatic/spec2eval.git
cd spec2eval
npm ci
npm run check
npm run format:check
```

Linux RSS tests require GNU Time at `/usr/bin/time` (Ubuntu: `sudo apt-get install time`).

Container integration checks use `SPEC2EVAL_DOCKER_TESTS=1 npm test`. Native framework checks use `SPEC2EVAL_NATIVE_TESTS=1 npm test` with pytest, Go and Rust installed.

## Development rules

Keep changes focused and include tests for observable behavior. Use strict types and document public interfaces. Do not weaken fail-to-pass checks to make a fixture pass. Task changes must be reviewed, explicitly re-sealed and independently validated. Imports from git history, pull requests, or AgentTape recordings remain drafts until an author supplies independent tests and a gold fix.

Create branches such as `feat/task-import`, `feat/starter-tasks` or `fix/reporter-identities`. Explain the trigger, resulting behavior and validation in the PR. Prefer squash merges. Repository owner `stellalphatic` leads architecture and releases; collaborator work should appear under its actual authenticated contributor. Never invent commit authorship or co-author trailers. Agent-assisted work should be described accurately in PRs.

Do not commit credentials, raw private tapes, generated caches or unreviewed proprietary code. Use existing GitHub CLI or connector authentication. See [SECURITY.md](SECURITY.md), [SUPPORT.md](SUPPORT.md) and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).

By contributing, you agree that your contribution is licensed under Apache-2.0.
