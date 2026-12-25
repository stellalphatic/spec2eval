import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { copyTree, loadTask, seal } from "../dist/files.js";
import { experiment } from "../dist/experiments.js";

const count = Number(process.argv[2] ?? 100),
  out = resolve(process.argv[3] ?? `runs/execution-${count}`);
if (!Number.isInteger(count) || count < 1 || count > 10000)
  throw new Error("Count must be 1..10000");
await mkdir(out, { recursive: false });
const tasks = [];
for (let i = 0; i < count; i++) {
  const dir = join(out, "tasks", `task-${i}`);
  await copyTree("examples/tasks/pagination-cursor", dir);
  const task = await loadTask(dir);
  task.metadata.id = `scale-${String(i).padStart(5, "0")}`;
  await writeFile(join(dir, "task.yaml"), stringify(task));
  await seal(dir);
  tasks.push(dir);
}
const started = performance.now();
const run = await experiment(tasks, {
  out: join(out, "run"),
  profilesFile: resolve("examples/agents/profiles.yaml"),
  agent: "demo-noop",
  concurrency: 4,
});
const result = {
  measurementKind: "synthetic-local-execution",
  measuredAt: new Date().toISOString(),
  tasks: count,
  attempts: run.attempts.length,
  complete: run.complete,
  wallMs: performance.now() - started,
  concurrency: 4,
  node: process.versions.node,
  platform: process.platform,
  arch: process.arch,
  verdictCounts: Object.fromEntries(
    ["PASS", "FAIL", "ERROR", "TIMEOUT", "CHEAT_DETECTED"].map((v) => [
      v,
      run.attempts.filter((a) => a.result.verdict === v).length,
    ]),
  ),
  limitations:
    "Repeated copies of one tiny fixture and a deterministic no-op, including baseline/gold validation. Not real-agent performance, diverse tasks, remote execution, or production capacity. No paid APIs invoked.",
};
await writeFile(
  join(out, "measurement.json"),
  JSON.stringify(result, null, 2) + "\n",
);
console.log(JSON.stringify(result, null, 2));
if (!run.complete || run.attempts.some((a) => a.result.verdict !== "FAIL"))
  process.exitCode = 1;
