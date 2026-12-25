# A real pilot with a zero-dollar provider budget

This workflow uses Qwen2.5-Coder 0.5B and 1.5B Instruct Q4_K_M through a checksum-pinned llama.cpp CPU binary. It makes no paid API calls and receives no provider keys. `scripts/local-pilot/assets.json` pins model revisions, SHA-256 digests, runtime, decoding settings, context and output limits. The models are from [Qwen's official GGUF repositories](https://huggingface.co/Qwen/Qwen2.5-Coder-0.5B-Instruct-GGUF); the runtime is from [llama.cpp](https://github.com/ggml-org/llama.cpp/releases/tag/b13368).

The [completed pilot report](reviews/real-pilot-v0.4.md) records the observed results and limitations.

## What is being compared

Each configuration receives the same ten solution-free problem statements and baseline source. A generic Python AST retriever selects up to five definitions matching the prompt, within 20,000 characters. Each model gets one fresh greedy turn and returns exact text replacements. No model response is repaired by a human. Malformed or syntactically invalid replacements are failed attempts, not silently retried until they pass.

The trusted inference controller reads only the exported agent view and treats model text as data. It never executes generated commands or code. A small adapter applies replacements inside the offline evaluation sandbox, where hidden tests grade the resulting source. Model outputs cannot select arbitrary controller paths, rewrite tests or inject shell commands. This is a limited coding configuration, not a claim about a full interactive agent or a frontier model.

Raw prompts, responses, runtime logs, model pins and generation timings live under `inference/`. The saved run measures offline replay and grading duration; it does **not** include inference duration. Read both when reporting end-to-end performance. All ten tasks remain in the denominator, including malformed outputs. There is one greedy sample per task: do not declare IID, compute meaningful pass@k beyond the observed sample, or generalize to unrelated projects. Public-source training contamination is unknown.

## Run locally

Requires Linux x86_64, Node 22+, Python 3.12+, Docker and roughly 2 GB for model/runtime assets plus inference RAM. Model downloads have no API charge; ordinary connectivity, electricity and hardware costs are outside provider accounting.

```sh
npm ci
npm run build
docker pull python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76
node scripts/zero-cost-pilot.mjs runs/qwen-small qwen-0.5b /tmp/spec2eval-models runc
node scripts/zero-cost-pilot.mjs runs/qwen-medium qwen-1.5b /tmp/spec2eval-models runc
node dist/cli.js compare runs/qwen-small/run runs/qwen-medium/run --max-regressions 10 --format html --out comparison.html
```

Omit `runc` only when gVisor is already installed: the script defaults to `runsc` and never falls back silently. The CI installation script deliberately refuses to install on a developer host. Do not share a runtime cache with unrelated untrusted processes.

## Managed remote execution

Dispatch **Zero-cost remote pilot** from `main` in a public repository. It provisions two ephemeral standard GitHub-hosted Ubuntu VMs, installs pinned gVisor, runs isolation probes, downloads a pinned model on each worker, grades all ten tasks offline and compares the saved runs. No cloud account or long-lived worker is required. The workflow rejects private-repository execution. GitHub documents [standard public-repository runners as free](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

Maximum active matrix workers is two and each has a 90-minute timeout. Provider cost stays zero because inference uses local weights, while generated code has no network or credentials. This cap does not rely on a model's claimed bill. Artifacts omit weights and expire after one day; download the evidence promptly. Storage has its own account allowance, so this workflow does not promise to override the owner's account-wide storage billing policy.

GitHub owns scheduling, VM lifecycle, logs and artifacts. The workflow uses `queue: max`: one active run and up to 100 waiting runs, processed in order of entering the concurrency queue. Excess runs are canceled by GitHub. This is a [managed bounded FIFO batch queue](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency), not an autoscaling API or a general multitenant worker service. Re-dispatch creates a new independent run; it does not resume an expired VM. Existing task sharding/merge commands remain available for larger custom batches.

If inference completed but a controller/grading step failed, provide the original workflow ID in `replay_run`. The workflow downloads those original artifacts and regrades the same responses without invoking either model. It validates the original model/runtime pins, sampling, prompt hashes, task versions and full coverage. This is an infrastructure retry, not a best-of-N sampling procedure. Keep both workflow IDs in the report.

## Automatic PR drafts

The **PR to evaluation draft** workflow supports a public merged PR URL by manual dispatch. It also runs after a PR labeled `spec2eval-task` is merged in the installed repository. Workflow inputs are passed as environment data, validated and supplied as argv; PR code is fetched without checkout and is never executed. The job has read-only repository access and does not post comments, commit generated code or mark a task ready.

The artifact remains a draft with a review checklist. Unsupported multi-parent changes fail for explicit author review. A maintainer must review licensing, source/test separation, prompt, oracle and baseline/reference evidence. Workflow presence on a non-default branch alone does not activate event triggers; the repository owner must use `main` as the default branch or install the workflow on its default branch.

## Scope of dollar enforcement

`experiment ... --docker --max-run-cost-usd 0` rejects credentials and positive agent budgets, keeps networking disabled and rejects nonzero reported costs. This protects the execution path from paid API use. External precomputation must also be audited; the bundled pilot uses only local inference.

Positive budgets still use conservative durable reservations plus agent/provider caps. They are not a trusted provider billing gateway. Do not supply a paid provider key and infer that a positive scheduling cap is an independent account-wide spending guarantee.
