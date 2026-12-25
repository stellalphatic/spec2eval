import { mkdir, readFile } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { discover, copyTree, manifest } from "../dist/files.js";
import { exportDataset } from "../dist/distribution.js";
import { experiment } from "../dist/experiments.js";
import { preparePilotProfile } from "./pilot-profile.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [
  destination,
  modelName,
  assetsPath,
  sandboxRuntime = "runsc",
  replayFrom,
] = process.argv.slice(2);
if (
  !destination ||
  !modelName ||
  !assetsPath ||
  !["runc", "runsc"].includes(sandboxRuntime)
)
  throw new Error(
    "Usage: node scripts/zero-cost-pilot.mjs NEW_OUTPUT qwen-0.5b|qwen-1.5b ASSET_CACHE [runsc|runc] [EXISTING_INFERENCE_DIRECTORY]",
  );
const config = JSON.parse(
  await readFile(join(root, "scripts/local-pilot/assets.json"), "utf8"),
);
if (!Object.hasOwn(config.models, modelName))
  throw new Error("Unknown pinned model");
const out = resolve(destination),
  assets = resolve(assetsPath);
await mkdir(dirname(out), { recursive: true });
await mkdir(out, { mode: 0o700 });
const tasks = await discover(join(root, "pilot/more-itertools"));
const dataset = join(out, "agent.jsonl");
await exportDataset(tasks, dataset, {
  view: "agent",
  license: "MIT",
  sourceUrl: "https://github.com/more-itertools/more-itertools",
});
if (replayFrom) {
  const source = resolve(replayFrom);
  await manifest(source);
  await copyTree(source, join(out, "inference"));
} else {
  execFileSync(
    "python3",
    [join(root, "scripts/local-pilot/download.py"), assets, modelName],
    { stdio: "inherit" },
  );
  execFileSync(
    "python3",
    [
      join(root, "scripts/local-pilot/infer.py"),
      dataset,
      assets,
      modelName,
      join(out, "inference"),
    ],
    { stdio: "inherit" },
  );
}
const profile = await preparePilotProfile({
  tasks,
  inferenceDir: join(out, "inference"),
  agentDir: join(out, "agent"),
  adapterPath: join(root, "scripts/local-pilot/apply-candidate.py"),
  config,
  modelName,
});
const run = await experiment(tasks, {
  out: join(out, "run"),
  ...profile,
  docker: true,
  sandboxRuntime,
  maxRunCostUsd: 0,
  attempts: 1,
  concurrency: 1,
  seed: 42,
});
const counts = Object.fromEntries(
  ["PASS", "FAIL", "TIMEOUT", "ERROR", "CHEAT_DETECTED"].map((v) => [
    v,
    run.attempts.filter((a) => a.result.verdict === v).length,
  ]),
);
console.log(
  JSON.stringify({
    complete: run.complete,
    model: modelName,
    providerSpendUsd: 0,
    counts,
  }),
);
// Model failures are observations; infrastructure errors make the worker fail.
if (!run.complete || counts.ERROR || counts.CHEAT_DETECTED)
  process.exitCode = 1;
