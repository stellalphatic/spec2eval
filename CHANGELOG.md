# Changelog

## 0.2.0

- Reusable argv-based agent profiles, explicit environment-variable injection, declared input fingerprints, setup checks, and opt-in smoke tasks.
- Static task checks, native reporter ID discovery from sealed drafts, and configurable exact test paths for git imports.
- Versioned experiments with baseline/gold evidence, repeated attempts, seed schedules, bounded concurrency, durable JSONL records, cancellation and guarded resume.
- Comparisons on identical task versions, per-task regressions, invalid-attempt reporting, duration/cost coverage, escaped HTML/Markdown, and CI thresholds.
- Offline two-configuration demonstration, package installation smoke checks, regression workflow and manual release preparation/publishing workflow.
- Existing v1 task packs and legacy result arrays remain supported. New optional `grading.testPaths` requires the v0.2 reader when used.

Publication is separate from preparing this version. Real-agent pilot results are not bundled or claimed.

## 0.1.0

Initial task schema, AgentTape/git imports, baseline/gold validation, local/offline Docker execution, reporters, five starter fixtures and launch evidence.
