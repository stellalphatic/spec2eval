# Roadmap and v0.2 status

## Implemented in the v0.2 source tree

- Reusable local agent profiles, explicit credential-variable names, declared input fingerprints, doctor and opt-in smoke checks.
- Static authoring checks, configurable exact test paths in git imports, and execution-based F2P/P2P ID suggestions from reviewed sealed drafts.
- Saved experiments with baseline/gold evidence, repeated attempts, requested seed schedules, durable incremental results, cancellation and guarded resume.
- Complete-run comparisons on matching task versions, observed success rates, per-task regressions, duration/cost coverage and CI thresholds.
- Offline deterministic demonstration, clean-package smoke tests, a regression workflow, a complete tutorial and manual release automation.

## Inputs needed to complete the first real pilot and release

- Select 10–20 authorized real bugfixes with source commits, licenses/attribution and independently reviewed tests. The current five starters and deterministic demo do not establish real-agent performance.
- Supply two pinned real-agent configurations and an explicit provider spending limit. Run matched experiments, inspect unexpected results and preserve the exact task packs/configuration inputs.
- Establish npm package ownership and trusted-publisher configuration, then publish the reviewed version. Prepared source/tarballs are not a published npm release.

## Subsequent work

1. **Statistical evaluation and pass@k.** Extend the recorded attempts with justified sampling protocols. Compute the unbiased estimator only when its assumptions are met; publish uncertainty and invalid-run counts. Repeated attempts alone do not establish independence or significance.
2. **Remote sandbox drivers.** Add an explicit driver interface and VM/gVisor-backed workers, network allowlists, per-agent credential injection and provider cleanup tests. Move trusted assertions to independently controlled processes or services.
3. **Reproducible environments.** Add dependency/image provenance, signed task-pack manifests, deterministic runtime compatibility checks, cache keys and source archive support for larger repositories. Current content hashes do not authenticate publishers.
4. **Dataset export.** Hugging Face JSONL/Parquet export with private/public artifact separation, versioned licenses, source attribution, redaction metadata and a no-gold agent-facing view.
5. **GitHub PR bot.** Generate draft tasks from selected bugfix PRs, show F2P/P2P evidence, require maintainer review, and avoid publishing hidden assertions or private source automatically.
6. **Richer importers.** AgentTape schema migration tests, explicit reproduction hints and task minimization. Never infer a trustworthy fix from a tape alone. Exact test-path rules and native reporter test discovery are implemented in v0.2.
7. **Measured scale.** Queue-backed jobs, task sharding, aggregate resource limits and runner-overhead benchmarks at 100/1,000/10,000 tasks. Local incremental output, resume and cancellation are implemented; current limits are not a demonstrated scaling claim.
8. **Release lifecycle.** The manual npm provenance workflow, changelog and compatibility policy are implemented. Trusted-publisher account setup and actual package publication remain maintainer actions; signed tags and automated changelog generation can follow.
