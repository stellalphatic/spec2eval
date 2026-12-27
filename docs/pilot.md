# Pilot authoring, statistics and distribution

For the v0.4 real local-model workflow, managed queue and remote gVisor workers, see [zero-cost operation](zero-cost-pilot.md).

The source contains ten real bugfix tasks in `pilot/more-itertools`. Each uses a pinned upstream parent, upstream tests, a source-only upstream reference patch, and MIT license copies. Historical validation reported ten passes with 18 F2P and 117 P2P identities using a harness that incorrectly mapped unittest errors to failures. Correcting that harness yielded **7 PASS / 3 ERROR**; that [audit evidence](verification/post-v05-audit.json) remains unchanged.

Explicit authoring patches now express the intended behavior of `mi-empty-interleave`, `mi-falsey-exception` and `mi-large-range` as assertions. Unexpected exceptions still report ERROR. Actual validation of these revised packs yields **10 PASS** locally and in Docker, with the same 18 F2P and 117 P2P identities. See the [authoring rationale and review packet](reviews/corpus-test-authoring.md) and [new evidence](verification/corpus-authored.json). CI checks all ten baseline/reference contracts and mutation regressions; this is not a successful agent comparison.

This is a convenience sample from one public Python library. Related tasks are not independent domains; fixes may already be in model training data. The assertions were agent-authored and checked; independent maintainer review remains necessary. The v0.4 workflow supplies two pinned local-model configurations. Performance claims must refer to completed run evidence.

## Run the real corpus

```sh
npm ci
npm run build
npm run validate:pilot
node dist/cli.js validate pilot/more-itertools --docker --concurrency 3
```

To reconstruct it, clone `https://github.com/more-itertools/more-itertools.git` and run `node scripts/build-real-pilot.mjs /path/to/clone /new/output/directory`. The generator uses ten full commit hashes, copies license text, applies the three explicit `provenance/test-authoring.patch` files to upstream tests, runs the test classes and records observed F2P/P2P IDs. It fails if a patch cannot apply or a contract does not validate. It never downloads or invokes an AI agent. Review the generator and task provenance before running imported code.

The literal leakage scanner found legitimate overlap: an error message added in one function already existed in a different baseline function. Such cases have exact path/snippet-hash exceptions and a recorded pinned-parent explanation under `provenance.allowedBaselineOverlaps`. Prompt exceptions are forbidden. These declarations need review alongside the source.

## Configure agents with less manual editing

```sh
node dist/cli.js agent init candidate.yaml --name candidate --command '["node","{profileDir}/wrapper.mjs"]' --model PINNED_MODEL --input wrapper.mjs --env PROVIDER_API_KEY
node dist/cli.js doctor --profiles candidate.yaml --agent candidate
```

The wrapper must implement the TASK.md contract and actually apply the model/settings. No provider credential is bundled. `doctor --smoke` invokes the agent and may cost money. Use the existing [experiment tutorial](experiments.md) for wrapper, environment and resume details. Before a real pilot, select two pinned configurations and a provider-side spending cap; do not infer permission to spend from the existence of credentials.

## Offline isolated profile experiments

```sh
node dist/cli.js experiment examples/tasks --profiles examples/agents/profiles.yaml --agent demo-fixer --docker --out runs/container-demo
# On a dedicated worker with gVisor already installed and registered:
node dist/cli.js experiment TASKS --profiles AGENTS.yaml --agent AGENT --docker --sandbox-runtime runsc --out runs/gvisor
```

Each task still needs an appropriate pinned image containing its runtime and the chosen agent executable/dependencies. Only declared profile inputs are copied into a read-only `/agent-inputs` mount. `{profileDir}` command references are mapped there. Inputs outside this declaration are unavailable. Shell scripts should be launched through their interpreter. Setup, agent and grading use separate containers; the original task pack and Docker socket are not mounted.

This mode is offline and rejects credential variables. It is useful for agents baked into images, not cloud-API agents. `runsc` is selected explicitly and errors if unavailable; the developer host and ordinary CI exercise runc; the optional v0.4 workflow provisions remote gVisor workers. Run the controller on a dedicated worker with local Docker; remote Docker bind mounts are unsupported. A hostile-agent service still needs independent assertions, controlled network access, provider isolation and operational hardening.

## Statistical reports

```sh
node dist/cli.js stats runs/candidate --json
# Only after documenting a justified IID sampling protocol:
node dist/cli.js stats runs/candidate --iid --k 1,3 --out stats.json --json
```

Without `--iid`, reports contain observed counts and no inferential estimates. With it, the tool computes per-task 95% Wilson score intervals and the unbiased estimate `1 - C(n-c,k)/C(n,k)` for `1 <= k <= n`. It reports the equally weighted task mean of pass@k. ERROR/CHEAT_DETECTED suppress that task's inference and the aggregate; timeouts count as failures. Missing tasks/attempts are rejected. The IID assertion is recorded in the statistics output, not automatically established by seeds or repetition.

Intervals describe a fixed task's success probability under the declared protocol. They are not simultaneous bounds, a difference-significance test, or uncertainty about performance on unseen repositories. Repeated deterministic runs must not be presented as independent stochastic evidence. Formula references: [NIST Wilson score interval](https://www.itl.nist.gov/div898/software/dataplot/refman1/auxillar/propconf.htm), [HumanEval pass@k implementation](https://github.com/openai/human-eval/blob/master/human_eval/evaluation.py).

## Conservative run spending reservations

A profile can specify `maxCostUsd` paired with agent-supported `budgetArgs` containing `{budgetUsd}`. Add `--max-run-cost-usd 10` to the experiment to bound controller scheduling reservations.

Before every agent launch, including retries, the controller reserves the entire per-attempt cap in a flushed `budget.jsonl`. Concurrent launches serialize these reservations. Reservations are never refunded based on agent-reported cheap/zero costs, failures or cancellation. Exhaustion stops new launches and keeps completed attempts; missing or torn ledgers refuse to resume. Every shard has its own specified cap; budget across shards is the sum, not a shared global allowance. Merging preserves and sums the ledgers/caps.

This closes a scheduling gap, **not the independent billing gap**. The actual monetary bound still depends on each agent/provider enforcing the per-attempt cap. A provider-controlled gateway with independently verified prices/usage, exclusive credentials and network enforcement is not implemented. Do not describe this feature as an independent billing hard cap.

## Shard work across compatible workers

```sh
node dist/cli.js experiment TASKS --agent candidate --attempts 3 --seed 42 --shard 1/2 --out runs/shard-1
node dist/cli.js experiment TASKS --agent candidate --attempts 3 --seed 42 --shard 2/2 --out runs/shard-2
node dist/cli.js merge-runs runs/shard-1 runs/shard-2 --out runs/combined
```

Shards use sorted task IDs, a shared task-set/version hash and whole tasks. Each worker needs the same packs, declared agent inputs, tool/controller runtime, concurrency and settings. Transfer the resulting directories and merge all shards. Missing/duplicate shards, overlaps, changed task sets, mismatched settings and invalid baseline/gold evidence are rejected. The merged run records its source run IDs and is accepted by report/compare/stats. Original paths may differ across hosts; merged reports need no source access, but resume still needs source paths. There is no queue, worker provisioning, cross-worker global resource cap or credential management service.

`node scripts/scale.mjs OUTPUT.json` measures parsing/comparison of 100, 1,000 and 10,000 synthetic saved events. `node scripts/scale-execution.mjs 100 OUTPUT_DIRECTORY` actually validates and runs repeated copies of one tiny fixture against a no-op agent. The JSON artifacts label these separately. Neither demonstrates real-agent quality or production-scale distributed capacity.

## Export and import

```sh
node dist/cli.js export-dataset pilot/more-itertools --view agent --license MIT --source-url https://github.com/more-itertools/more-itertools --out agent-tasks.jsonl
node dist/cli.js export-dataset pilot/more-itertools --view private --license MIT --source-url https://github.com/more-itertools/more-itertools --out private-tasks.jsonl
node dist/cli.js from-pr https://github.com/OWNER/REPO/pull/NUMBER --repo /path/to/checkout --out tasks/new-draft
```

Agent JSONL contains the prompt, baseline text files, content version and attribution; it omits withheld tests, gold and private task metadata. Private JSONL includes the full pack and must stay private unless deliberately reviewed. Export refuses existing output, invalid UTF-8 and recognized secret-like content. Licenses and redistribution rights are caller-reviewed; a declared license is not automatically verified. No upload, Parquet writer or Hugging Face account integration is performed.

PR import reads public GitHub metadata and a local checkout. For a one-commit PR it uses that commit; for multi-commit PRs it tries the merged commit, or accepts `--commit` selecting a reviewed full SHA from the first 100 PR commits. Existing git-import restrictions still apply. The result is always a draft, and no PR commands or code are executed by import. This is an import command, not an installed GitHub bot.

## Remaining external work

- Choose and authorize two real agents/models and a total spending limit; configure their credentials locally. Then run the corpus and compare real results.
- Obtain independent maintainer review, diversify beyond one public repository, and investigate unexpected results before performance claims.
- Provision and test dedicated VM/gVisor workers and a provider gateway before hostile/cloud-agent evaluations.
- Finish GitHub release-environment protections before the next release. npm trusted publishing is configured; ownership remains `waqas-rashid` by maintainer choice. Version 0.5.0 is published and freshly installed from npm in the [recorded verification](verification/v05-publication.json). No OIDC publication is claimed. See [release steps](releasing.md).
