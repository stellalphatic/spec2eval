// Regression evidence, NOT a claim that the full corpus is ready to benchmark.
import assert from "node:assert/strict";
import { batch } from "../dist/runner.js";
import { discover } from "../dist/files.js";
const docker = process.argv.includes("--docker");
const rejected = new Set([
  "mi-empty-interleave",
  "mi-falsey-exception",
  "mi-large-range",
]);
const results = await batch(
  await discover("pilot/more-itertools"),
  "validate",
  { docker, offlineOnly: docker },
  3,
);
assert.equal(results.length, 10);
for (const result of results) {
  assert.equal(
    result.verdict,
    rejected.has(result.taskId) ? "ERROR" : "PASS",
    JSON.stringify(result),
  );
  if (rejected.has(result.taskId))
    assert.equal(result.message, "Test infrastructure error");
}
console.log(
  JSON.stringify(
    {
      label:
        "post-audit corpus contract regression: three tasks are not validation-ready",
      docker,
      results,
    },
    null,
    2,
  ),
);
