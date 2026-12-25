# v0.2 roadmap

1. **Repeated trials and pass@k.** Record attempt IDs, random seeds, agent/model configuration and budgets. Compute the unbiased estimator only when enough independent samples exist; publish uncertainty and invalid-run counts.
2. **Remote sandbox drivers.** Add an explicit driver interface and VM/gVisor-backed workers, network allowlists, per-agent credential injection and provider cleanup tests. Move trusted assertions to independently controlled processes or services.
3. **Reproducible environments.** Add dependency/image provenance, signed task-pack manifests, deterministic runtime compatibility checks, cache keys and source archive support for larger repositories. Current content hashes do not authenticate publishers.
4. **Dataset export.** Hugging Face JSONL/Parquet export with private/public artifact separation, versioned licenses, source attribution, redaction metadata and a no-gold agent-facing view.
5. **GitHub PR bot.** Generate draft tasks from selected bugfix PRs, show F2P/P2P evidence, require maintainer review, and avoid publishing hidden assertions or private source automatically.
6. **Richer importers.** AgentTape schema migration tests, explicit reproduction hints, test discovery, configurable test-path rules, native JUnit identities and task minimization. Never infer a trustworthy fix from a tape alone.
7. **Measured scale.** Queue-backed jobs, task sharding, resumable append-only result output, cancellation signals, aggregate resource limits and runner-overhead benchmarks at 100/1,000/10,000 tasks.
8. **Release automation.** npm trusted publishing with provenance, signed tags, generated changelog and compatibility policy. Package publication remains a separate maintainer release action.
