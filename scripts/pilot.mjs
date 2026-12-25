import { mkdir, writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { discover } from "../dist/files.js";
import {
  experiment,
  compareRuns,
  comparisonReport,
  report,
  runResults,
} from "../dist/index.js";
const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(process.argv[2] ?? `runs/demo-${Date.now()}`);
await mkdir(out, { recursive: true });
const tasks = await discover(join(root, "examples/tasks"));
const common = {
  profilesFile: join(root, "examples/agents/profiles.yaml"),
  attempts: 2,
  concurrency: 2,
  seed: 42,
};
const before = await experiment(tasks, {
  ...common,
  agent: "demo-noop",
  out: join(out, "before"),
});
const after = await experiment(tasks, {
  ...common,
  agent: "demo-fixer",
  out: join(out, "after"),
});
const comparison = compareRuns(before, after);
await writeFile(
  join(out, "comparison.json"),
  JSON.stringify(comparison, null, 2) + "\n",
);
await writeFile(
  join(out, "comparison.html"),
  comparisonReport(comparison, "html"),
);
await writeFile(join(out, "results.html"), report(runResults(after), "html"));
if (
  !before.complete ||
  !after.complete ||
  comparison.newlySolved !== tasks.length ||
  comparison.regressions ||
  comparison.invalidAttempts
)
  throw new Error(
    "Demo pipeline did not produce the expected fixture outcomes",
  );
console.log(
  JSON.stringify(
    {
      kind: "deterministic demonstration, not an AI benchmark",
      tasks: tasks.length,
      attemptsPerConfiguration: tasks.length * 2,
      newlySolved: comparison.newlySolved,
      output: out,
    },
    null,
    2,
  ),
);
