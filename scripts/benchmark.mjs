import { performance } from "node:perf_hooks";
import { cpus, platform, arch } from "node:os";
import { mkdir, writeFile } from "node:fs/promises";
import { execute } from "../dist/process.js";
import { batch } from "../dist/runner.js";
import { discover } from "../dist/files.js";

const samples = [];
for (let i = 0; i < 25; i++) {
  const started = performance.now();
  const r = await execute(["node", "-e", ""], { cwd: process.cwd() });
  if (r.exitCode !== 0) throw new Error("Subprocess benchmark failed");
  samples.push(performance.now() - started);
}
samples.sort((a, b) => a - b);
const tasks = await discover("examples/tasks"),
  batches = [];
for (const concurrency of [1, 3]) {
  const started = performance.now();
  const results = await batch(tasks, "validate", {}, concurrency);
  if (results.some((r) => r.verdict !== "PASS"))
    throw new Error("Task validation failed");
  batches.push({
    concurrency,
    wallMs: Math.round(performance.now() - started),
    sumTaskMs: results.reduce((n, r) => n + r.durationMs, 0),
    tasks: results.length,
  });
}
const output = {
  measuredAt: new Date().toISOString(),
  node: process.versions.node,
  os: `${platform()}/${arch()}`,
  cpu: cpus()[0]?.model,
  samples: samples.length,
  subprocessStartupMs: {
    p50: Number(samples[12].toFixed(2)),
    p95: Number(samples[23].toFixed(2)),
  },
  batches,
  notes:
    "Warm-host illustrative measurements, including Node startup. Not a pure controller-overhead benchmark or a 10,000-task scalability claim.",
};
await mkdir("docs/verification", { recursive: true });
await writeFile(
  "docs/verification/benchmark.json",
  JSON.stringify(output, null, 2) + "\n",
);
console.log(JSON.stringify(output, null, 2));
