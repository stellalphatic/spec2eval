// Regression evidence, NOT a claim that the full corpus is ready to benchmark.
import assert from "node:assert/strict";
import { batch } from "../dist/runner.js";
import { discover } from "../dist/files.js";
const docker = process.argv.includes("--docker");
const results = await batch(
  await discover("pilot/more-itertools"),
  "validate",
  { docker, offlineOnly: docker },
  3,
);
assert.equal(results.length, 10);
for (const result of results) {
  assert.equal(result.verdict, "PASS", JSON.stringify(result));
}
console.log(
  JSON.stringify(
    {
      label:
        "post-authoring corpus baseline/reference contract regression; not model or independent-review evidence",
      docker,
      results,
    },
    null,
    2,
  ),
);
