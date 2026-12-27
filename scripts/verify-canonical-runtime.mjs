import { pathToFileURL } from "node:url";

const repository = "stellalphatic/spec2eval";
/** A mirror may reuse only actual successful macOS evidence for its exact commit. */
export function matchingRun(runs, sha) {
  if (!/^[a-f0-9]{40}$/.test(sha))
    throw new Error("Expected a full commit SHA");
  return runs.find(
    (r) =>
      r.head_sha === sha &&
      r.head_repository?.full_name === repository &&
      r.event === "push" &&
      r.head_branch === "main" &&
      r.path === ".github/workflows/runtime-verification.yml" &&
      r.status === "completed" &&
      r.conclusion === "success" &&
      Number.isSafeInteger(r.id),
  );
}
export function hasSuccessfulMacJob(jobs) {
  return jobs.some(
    (j) =>
      j.name === "macos" &&
      j.status === "completed" &&
      j.conclusion === "success",
  );
}
async function get(path) {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/${path}`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        ...(process.env.GH_TOKEN
          ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
          : {}),
      },
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok)
    throw new Error(`Canonical evidence API returned ${response.status}`);
  return response.json();
}
async function main() {
  const sha = process.env.EXPECTED_SHA ?? "";
  matchingRun([], sha);
  for (let attempt = 0; attempt < 30; attempt++) {
    const data = await get(
      `actions/workflows/runtime-verification.yml/runs?head_sha=${sha}&event=push&per_page=100`,
    );
    const run = matchingRun(data.workflow_runs, sha);
    if (run) {
      const jobs = await get(`actions/runs/${run.id}/jobs?per_page=100`);
      if (!hasSuccessfulMacJob(jobs.jobs))
        throw new Error("Canonical workflow lacks a successful macOS job");
      console.log(
        `Verified actual canonical macOS execution for identical commit ${sha}: https://github.com/${repository}/actions/runs/${run.id}`,
      );
      console.log(
        "This mirror reused canonical evidence; it did not execute macOS locally.",
      );
      return;
    }
    if (attempt < 29)
      await new Promise((resolve) => setTimeout(resolve, 10000));
  }
  throw new Error(
    "No successful canonical macOS evidence for this exact commit; refusing to substitute another revision",
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
