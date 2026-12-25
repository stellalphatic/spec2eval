# Roadmap and v0.3 status

## Implemented and verified

- Reusable local agent profiles, configurable scaffolding, input fingerprints, doctor and opt-in smoke checks.
- Static authoring checks, exact test-path imports, draft PR import and execution-based F2P/P2P ID discovery.
- Ten real MIT-licensed more-itertools bugfix tasks, pinned parent/fix commits, original regression tests, licenses and baseline/reference-fix evidence: 18 F2P and 117 P2P identities, passing locally and in Docker.
- Durable repeated experiments, cancellation, guarded resume, comparisons and CI regression thresholds.
- Offline Docker profile execution with isolated declared inputs and explicit installed-runsc selection. Standard runc is tested; gVisor provisioning is not implemented or tested on the current host.
- Per-task Wilson intervals and unbiased pass@k under an explicit caller-declared IID assumption, with invalid-sample suppression.
- Durable conservative run-budget reservations independent of agent-reported usage. Provider billing enforcement remains external.
- Deterministic task sharding, strict full-coverage merge, agent/private JSONL export and synthetic scaling scripts. These are building blocks, not a managed distributed queue.
- Package smoke tests, manual provenance release automation and a complete pilot tutorial.

## Required before a real performance claim

1. Independent maintainer review of the ten-task corpus; diversify beyond one public Python library and assess possible contamination.
2. Two pinned real-agent configurations, usable credentials and an explicitly authorized total spending limit. No real-agent benchmark has been run.
3. Run matched experiments, inspect failures/invalid attempts, retain inputs and document sampling assumptions before statistical interpretation.

## Remaining engineering and deployment gaps

- Provisioned remote VM/gVisor workers, network allowlists, credential brokers, external assertions and hostile-agent isolation tests.
- Independent provider billing enforcement with trusted usage/pricing and an exclusive constrained gateway; scheduling reservations alone are insufficient.
- Queue-backed worker orchestration, cross-worker aggregate resource limits and real-agent scale measurements at 100/1,000/10,000 tasks. Record-processing and synthetic no-op execution measurements are labeled separately.
- Self-contained source archives, signed task provenance and stronger dependency/runtime reproducibility.
- Installed GitHub bot automation, deeper multi-commit task minimization and AgentTape migrations. Current PR import remains a draft command.
- Parquet exports and optional dataset-hosting integration. JSONL export is implemented without automatic publication.
- npm ownership/trusted publisher configuration and actual publication. The current environment has no authenticated npm publisher.

See [pilot workflows](pilot.md) and [release setup](releasing.md).
