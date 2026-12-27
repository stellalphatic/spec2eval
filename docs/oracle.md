# Opt-in Node starter external assertions (unreleased source)

Published 0.5.0 uses the in-process reporters. This source change adds a narrow opt-in protocol for `async-cache`, `nested-optional`, `pagination-cursor` and `retry-backoff`. It is not available for arbitrary tasks, Python starters or saved profile experiments. Default grading stays unchanged.

```sh
npm ci && npm run build
node dist/cli.js validate examples/tasks/pagination-cursor --external-oracle
node dist/cli.js run examples/tasks/pagination-cursor --external-oracle --cmd true --json --out unchanged.json
# The unchanged candidate fails and exits 1.
# Add --docker --offline-only with the task image preloaded for container execution.
```

The controller invokes a candidate observation program in a separate process using the existing local/Docker/gVisor driver. That program calls the starter functions and emits bounded JSON values; expected values and assertions stay in the controller. The grader mounts only an empty protected verification directory, not the legacy assertion files. The controller validates exact identities and strict record shapes, compares values, and writes the reporter file into a private temporary directory outside the candidate workspace. It does not pass the result path to the candidate or read candidate-written `results.json`. Reports record `measurements.oracle` and traces omit raw observations.

Malformed, missing, duplicate or unexpected observations and candidate exceptions are ERROR. A killed/overflowing process cannot pass; a timeout stays TIMEOUT. Valid unequal observations fail their named test. Baseline F2P failures, baseline P2P passes and a fully passing gold remain required. Measurements cannot change verdicts. Unsupported contracts are rejected rather than silently using the legacy oracle.

Regression tests run all four starter baseline/gold contracts, unchanged candidates and fixture fixes locally and in opt-in Docker tests. They also preserve an explicit demonstration that patching `node:assert` in candidate code can forge a legacy PASS. The same assertion patch leaves incorrect values and FAIL under the external mode. Writing the legacy reporter path cannot satisfy the external protocol.

**Limits:** the candidate still controls its outputs and can fabricate expected observations; this is not proof of actual internal behavior. Local mode is not an OS sandbox and a same-user process can interfere with controller files/processes. Docker/gVisor isolate filesystem access but do not make protocols inherently unforgeable. General adversarial oracles, stronger protocols and independent corpus review remain necessary. Hidden tests and gold stay withheld during the agent phase; the observation program is exposed only during grading.
