import test from "node:test";
import assert from "node:assert/strict";
import {
  matchingRun,
  hasSuccessfulMacJob,
} from "./verify-canonical-runtime.mjs";
const sha = "a".repeat(40);
const run = {
  id: 1,
  head_sha: sha,
  head_repository: { full_name: "stellalphatic/spec2eval" },
  event: "push",
  head_branch: "main",
  path: ".github/workflows/runtime-verification.yml",
  status: "completed",
  conclusion: "success",
};
test("mirror evidence requires the exact canonical main commit and successful workflow", () => {
  assert.equal(matchingRun([run], sha), run);
  for (const changed of [
    { head_sha: "b".repeat(40) },
    { head_repository: { full_name: "other/repo" } },
    { event: "pull_request" },
    { head_branch: "other" },
    { path: "other.yml" },
    { status: "queued" },
    { conclusion: "failure" },
    { id: "1" },
  ])
    assert.equal(matchingRun([{ ...run, ...changed }], sha), undefined);
  assert.throws(() => matchingRun([run], "main"));
});
test("skipped, pending or failed macOS jobs are not execution evidence", () => {
  assert.equal(
    hasSuccessfulMacJob([
      { name: "macos", status: "completed", conclusion: "success" },
    ]),
    true,
  );
  for (const job of [
    { name: "gvisor", status: "completed", conclusion: "success" },
    { name: "macos", status: "completed", conclusion: "skipped" },
    { name: "macos", status: "queued", conclusion: null },
    { name: "macos", status: "completed", conclusion: "failure" },
  ])
    assert.equal(hasSuccessfulMacJob([job]), false);
});
