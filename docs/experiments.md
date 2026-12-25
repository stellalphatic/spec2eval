# Repeatable coding-agent experiments

Spec2Eval v0.3 supports reviewed task packs, local cooperative agent commands, and offline Docker profile experiments. It does not install an agent, choose a model, or supply cloud credentials. The experiment workflow validates every task's baseline/reference-fix contract before invoking an agent.

## 1. Try the complete offline workflow

From a built checkout, run `npm run demo`. The demo compares `demo-noop` and `demo-fixer` on five starter tasks, with two attempts per task. It writes `before/`, `after/`, `comparison.json`, `comparison.html`, and `results.html` under the printed output directory. The fixer contains known fixture edits; these are demonstration results, not evidence of AI ability.

The individual commands are:

```sh
node dist/cli.js doctor --profiles examples/agents/profiles.yaml --agent demo-fixer --smoke
node dist/cli.js experiment examples/tasks --profiles examples/agents/profiles.yaml --agent demo-noop --attempts 2 --seed 42 --out runs/before
node dist/cli.js experiment examples/tasks --profiles examples/agents/profiles.yaml --agent demo-fixer --attempts 2 --seed 42 --out runs/after
node dist/cli.js compare runs/before runs/after --format html --out comparison.html
node dist/cli.js report runs/after --format html --out results.html
```

The no-op experiment intentionally exits 1. Its completed failures are still valid comparison inputs. `npm run demo` handles expected outcomes for you and exits 0 only when the whole demonstration produces the expected results.

## 2. Configure a real agent once

`node dist/cli.js agent init` creates a no-clobber `spec2eval.agents.yaml`, ignored by Git. Replace the example with a profile for an installed agent or wrapper:

```yaml
schemaVersion: 1
profiles:
  candidate:
    command: [node, "{profileDir}/agent-wrapper.mjs"]
    model: your-model-version
    configuration:
      promptVersion: v1
      temperature: 0
    timeoutMs: 120000
    env: [PROVIDER_API_KEY]
    inputs: [agent-wrapper.mjs, prompt.txt]
```

The wrapper should read `TASK.md` from its current working directory and edit source files there. `command` is an argv array; there is no implicit shell. Use an executable on `PATH`, an absolute path, or `{profileDir}` for paths relative to the profile file. List prompt files, wrappers, and relevant agent lockfiles in `inputs`; their bytes are fingerprinted and checked before/after attempts and on resume. Avoid putting secrets in those files.

`model` and `configuration` are recorded metadata. Your command/wrapper must actually apply those settings; Spec2Eval cannot infer or enforce a remote provider's configuration. Pin your agent dependency/version and declare its configuration files as inputs. A remotely changing model or unrecorded external dependency can still change results.

Only environment variables explicitly listed in `env` are passed to the agent. Values come from the controller's environment, are not written into manifests, and are removed from saved result strings. They are not passed to setup commands or grading. `HOME` is the temporary workspace, so existing home-directory login state is not automatically available. Set credential variables through your terminal or secret manager; do not put values in argv, YAML, task files, or commits. Pattern redaction is an additional heuristic, not a guarantee against deliberate exfiltration.

```sh
node dist/cli.js agent list
node dist/cli.js doctor --agent candidate
node dist/cli.js doctor --agent candidate --smoke
```

The ordinary doctor checks configuration, declared files, executable availability, and required environment names. `--smoke` **executes the agent** and may incur provider costs. It asks the agent to create a small marker file from `TASK.md`.

## 3. Review and import your own bugfix

Choose a single-parent commit containing a source fix and separate tests. For a nonstandard test path, name the exact changed file:

```sh
node dist/cli.js from-git /absolute/path/to/repo --commit FIX_SHA --out tasks/my-bug --test-path checks/regression.mjs --test-command '["node","checks/regression.mjs"]' --reporter json --result-file results.json
node dist/cli.js check tasks/my-bug
```

The importer creates a draft and keeps implementation changes separate from tests. `--test-path` adds exact paths to the built-in classification rules; it is recorded in `grading.testPaths` and enforced when applying patches. A typo or path not changed by the commit is rejected.

`check` never executes task code. It reports missing files, placeholder prompts, empty gold patches, stale manifests, draft status, missing regression coverage, and unpinned images. Complete the prompt, baseline, test command, and independent verification tests. Review executable content before running the next command:

```sh
node dist/cli.js seal tasks/my-bug
node dist/cli.js discover-tests tasks/my-bug --out discovery.json
```

Discovery explicitly executes a **sealed draft**, in independent baseline and reference-fix workspaces, and reports observed native test IDs. Fail→pass pairs are F2P suggestions; pass→pass pairs are P2P suggestions. Missing, skipped, failing-on-gold, or otherwise unmatched IDs are excluded and cause a nonzero discovery exit. It never changes the task or marks it ready. Review these observations, copy the appropriate IDs into `task.yaml`, set `status: ready`, then:

```sh
node dist/cli.js seal tasks/my-bug
node dist/cli.js validate tasks/my-bug --json --out validation.json
```

Save observations outside the sealed task directory. The JSON Schema files describe structure; the runtime loader also checks semantic rules and integrity.

## 4. Save an experiment

```sh
node dist/cli.js experiment tasks --agent candidate --attempts 3 --seed 42 --concurrency 2 --out runs/before
```

Use `--task id-a id-b` to select task IDs. Each run directory is created exclusively; existing runs are never overwritten. Duplicate IDs fail before execution. Limits are 100 attempts per task, 16 concurrent attempts, and 10,000 total attempts.

The directory contains:

- `run.json`: run ID, creation time, Spec2Eval/controller versions, task content versions and source/runtime references, agent profile, declared input hashes, attempt count, seed schedule and concurrency.
- `validation.json`: observed baseline/reference-fix evidence for every task. Validation failure stops the experiment before agents run.
- `attempts.jsonl`: one flushed record per completed attempt, with timestamps, stable attempt ID, requested seed, result, runtime, and available cost.
- `results.json`: compatible result-array export for the existing report command.
- `status.json`: a convenience snapshot. The manifest and attempt log are authoritative after interruption.

Task packs remain at their recorded paths; the run is not a self-contained source archive. Keep the exact task packs and declared agent inputs alongside your experiment records. Hashes detect changed content relative to these local records; they do not authenticate a publisher or protect against a hostile local user.

Experiments can run locally or with `--docker`. Offline container profiles reject credential variables and mount declared inputs read-only. `--sandbox-runtime runsc` requires a preinstalled gVisor runtime; it never falls back silently. See [v0.3 pilot workflows](pilot.md) for limits and sharding.

## 5. Interrupt and resume

Ctrl+C/SIGTERM stops scheduling, kills active agent subprocess groups, and leaves completed attempts saved. In-flight attempts interrupted before durable completion are retried on resume; provider charges already incurred are not recovered or automatically deduplicated.

```sh
node dist/cli.js resume runs/before
```

Resume rejects changed tasks, agent profiles, declared inputs, Spec2Eval version, or controller Node/platform/architecture. Use a new run for changed configurations. `--profiles /new/location/profiles.yaml` may relocate an identical profile and its inputs. Other installed runtimes are recorded per attempt but are not guaranteed identical; pin your environment for stronger reproducibility.

A lock prevents two controllers from writing the same run. After a killed process, `--recover-lock` removes a lock only when it belongs to this host and its process no longer exists. A torn final JSONL fragment is truncated during resume; malformed complete records, duplicates, or mismatched identities are rejected. A completed run resumes as a no-op.

## 6. Compare and gate regressions

Run the second configuration into a different output directory, using the same tasks, attempt count, and seed:

```sh
node dist/cli.js compare runs/before runs/after --json --out comparison.json
node dist/cli.js compare runs/before runs/after --format html --out comparison.html --max-regressions 0
```

Comparison requires complete runs with identical task IDs/content versions and equal attempt/seed schedules. It reports per-task pass counts and observed rates, newly solved tasks, regressions, unchanged failures, duration percentiles, known cost and coverage. ERROR/CHEAT_DETECTED attempts make a task inconclusive and cause a nonzero CI exit; timeouts remain failed attempts. A regression is a lower observed number of passes, not a statistical significance claim.

Requested seeds are provided as `SPEC2EVAL_SEED`; the agent must honor them. Repeated samples are not assumed independent. The separate v0.3 `stats` command calculates per-task Wilson intervals and pass@k only with an explicit justified `--iid` declaration; comparison itself makes no significance claim. Changes in controller/runtime, concurrency, and timeout/budget settings are shown as warnings; assess fairness before interpreting results.

## Costs and budgets

A wrapper may write `{"costUsd": 0.012}` to the path in `SPEC2EVAL_USAGE_FILE` (`.spec2eval-usage.json`). Reports validate a finite nonnegative number, remove the file before grading, and label cost as agent-reported. Missing cost stays `null`; incomplete coverage produces an unknown comparison delta.

For an agent that already enforces its own spending cap, add:

```yaml
maxCostUsd: 1
budgetArgs: [--max-budget-usd, "{budgetUsd}"]
```

Use the flags actually supported by your agent. The pairing is required so a budget cannot silently become metadata only. Spec2Eval passes the configured limit to the agent and flags reported overruns, but **does not independently enforce or verify a provider's billing cap**. Timeout enforcement is local. Set provider-side limits before paid experiments; never assume missing usage reports mean no spend.

## CI and a real pilot

[The example workflow](../.github/workflows/benchmark.yml) runs a deterministic comparison and uploads reports. Adapt it for reviewed agent profiles on trusted branches, with explicitly scoped credentials. Do not run untrusted fork code with provider credentials. The main CI also exercises the complete offline workflow and installs the packed npm artifact in a clean temporary project.

The bundled `pilot/more-itertools` corpus provides ten real licensed bugfixes with recorded source commits, upstream tests and baseline/gold evidence. Obtain independent maintainer review and compare two pinned agent configurations with equal task sets and budgets. Inspect unexpected outcomes and repeat runs before publishing claims. This pilot requires source selection, agent access, and a spending decision; the bundled five-task demo is not a substitute for that evidence.
