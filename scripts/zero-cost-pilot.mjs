import { mkdir, readFile, copyFile, writeFile } from "node:fs/promises";
import { resolve, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { stringify } from "yaml";
import { discover } from "../dist/files.js";
import { exportDataset } from "../dist/distribution.js";
import { experiment } from "../dist/experiments.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const [destination, modelName, assetsPath, sandboxRuntime = "runsc"] =
  process.argv.slice(2);
if (
  !destination ||
  !modelName ||
  !assetsPath ||
  !["runc", "runsc"].includes(sandboxRuntime)
)
  throw new Error(
    "Usage: node scripts/zero-cost-pilot.mjs NEW_OUTPUT qwen-0.5b|qwen-1.5b ASSET_CACHE [runsc|runc]",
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
const agent = join(out, "agent");
await mkdir(agent);
await copyFile(
  join(root, "scripts/local-pilot/apply-candidate.py"),
  join(agent, "apply-candidate.py"),
);
await copyFile(
  join(out, "inference/candidates.json"),
  join(agent, "candidates.json"),
);
const profilesFile = join(agent, "profiles.yaml");
await writeFile(
  profilesFile,
  stringify({
    schemaVersion: 1,
    profiles: {
      [modelName]: {
        command: [
          "python3",
          "{profileDir}/apply-candidate.py",
          "{profileDir}/candidates.json",
        ],
        model: config.models[modelName].name,
        configuration: {
          modelSha256: config.models[modelName].sha256,
          runtimeArchiveSha256: config.runtime.sha256,
          sampling: JSON.stringify(config.sampling),
          adapter: "single-turn-exact-replacement-v1",
          providerSpendUsd: 0,
          timing:
            "Inference measured separately in inference/inference.json; run records offline replay and grading",
        },
        inputs: ["apply-candidate.py", "candidates.json"],
        timeoutMs: 30000,
      },
    },
  }),
  { mode: 0o600 },
);
const run = await experiment(tasks, {
  out: join(out, "run"),
  profilesFile,
  agent: modelName,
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
