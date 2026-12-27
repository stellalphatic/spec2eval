# Roadmap and v0.5 status

## Implemented and verified

- Reusable local agent profiles, configurable scaffolding, input fingerprints, doctor and opt-in smoke checks.
- Static authoring checks, exact test-path imports, draft PR import and execution-based F2P/P2P ID discovery.
- Ten real MIT-licensed more-itertools bugfix tasks, pinned parent/fix commits, upstream regression tests with explicit authoring patches for three contracts, licenses and baseline/reference-fix evidence: 18 F2P and 117 P2P identities. The harness-only audit yielded 7 PASS / 3 ERROR; the authored contracts now validate 10/10 locally and in Docker. CI also rejects incorrect mutations and checks unexpected exceptions remain errors.
- Durable repeated experiments, cancellation, guarded resume, comparisons and CI regression thresholds.
- Offline Docker profile execution with isolated declared inputs and explicit installed-runsc selection. Standard runc is tested locally; the v0.4 remote pilot provisions pinned gVisor on ephemeral GitHub VMs and verifies its isolation probes.
- Per-task Wilson intervals and unbiased pass@k under an explicit caller-declared IID assumption, with invalid-sample suppression.
- Durable conservative run-budget reservations independent of agent-reported usage. Provider billing enforcement remains external.
- Deterministic task sharding, strict full-coverage merge, agent/private JSONL export and synthetic scaling scripts. These are building blocks, not a managed distributed queue.
- Published npm engine `spec2eval@0.5.0`, fresh registry install and exact tarball integrity verification, package smoke tests and a complete pilot tutorial. OIDC release automation still requires account-side setup.

## v0.5 additions

Published `spec2eval@0.5.0` is verified against the exact CI artifact, with a fresh registry installation and end-to-end fixture/policy checks; see [publication evidence](verification/v05-publication.json).

- Optional controller measurements and bounded metadata traces, with old-result compatibility, nullable unknowns and per-container state inspected before removal. See [measurement scope and migration](measurements.md). F2P/P2P verdicts and local/Docker/gVisor drivers are unchanged; these records do not prove that tests cannot be gamed.
- Offline-only zero-dollar execution, saved-run performance policies, scoped Linux RSS collection and an offline filterable report dashboard; see [limits and usage](performance.md).
- Aggregate container peak, candidate algorithm benchmarks, Firecracker/Microsandbox adapters, live forks/snapshots, eBPF, secret brokers, general hosted workers, hosted dashboards/OpenTelemetry exporters and `spec2eval gate` remain separate work.

## Required before a real performance claim

1. Independent maintainer review of the ten-task corpus; diversify beyond one public Python library and assess possible contamination.
2. Expand beyond the completed two-configuration, zero-dollar pilot before making broader performance claims. Both small-model configurations solved 0/10 tasks; the records support that narrow observation.
3. Use an appropriate repeated-sampling design and document assumptions before statistical interpretation. The completed pilot retained and inspected every response, but one greedy sample per task does not justify IID confidence intervals or useful pass@k estimates.

## v0.4 additions

- A reproducible two-model local-inference pilot, at an explicit $0 provider budget, with raw generation evidence and isolated candidate replay.
- GitHub-hosted ephemeral gVisor workers, managed bounded batch scheduling, isolation probes and report collection.
- Label-triggered and manual merged-PR draft import automation without executing imported source.
- Stronger manifest/input/run/budget checks and a [detailed implementation review](reviews/v0.4.md).

See [zero-cost operation](zero-cost-pilot.md) for the exact supported workflow and execution evidence. The [completed pilot](reviews/real-pilot-v0.4.md) provides actual cloud-worker evidence: 20 real model attempts, zero runner errors, and 0/10 tasks solved by each configuration.

## Remaining boundaries requiring separate evidence or access

- Independent human maintainer approval and a more diverse task corpus; the implementation review is not that approval.
- Paid-provider billing enforcement through an exclusive trusted gateway. The supported zero-dollar local-model path avoids paid API calls entirely.
- A general multitenant worker service beyond the managed 100-entry batch queue, external assertion protocols resistant to malicious candidate/report forgery, and demonstrated large-scale real-agent throughput.
- Human-approved npm ownership handover and account-side trusted-publisher configuration. The default branch is now `main`; the npm org exists but does not own the package. See [maintainer facts](maintainers.md).
- Parquet hosting, signed task provenance and deeper multi-commit minimization remain optional distribution/authoring extensions.

See [pilot workflows](pilot.md) and [release setup](releasing.md).

## Post-0.5 audit source work

See [the oracle boundary](oracle.md) and [updated tape compatibility](suite.md#agenttape-030-compatibility-decision). The opt-in Node starter protocol separates assertions from candidate code but does not establish hostile-grading security. The three rejected corpus tasks now have explicit, regression-checked authoring patches; independent human review is still pending. WSL 2 remains unverified without a real host. npm trusted publishing is configured, but GitHub release-environment protections and private vulnerability reporting are blocked by the current PAT permissions. npm ownership is unchanged by maintainer choice; independent review and corpus diversity remain open; see [maintainer facts](maintainers.md).
