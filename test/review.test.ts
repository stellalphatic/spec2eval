import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { copyTree, loadTask, manifest, seal } from "../src/files.js";
import { loadProfile } from "../src/profiles.js";
import { experiment, loadRun } from "../src/experiments.js";
import { mergeRuns, selectShard } from "../src/distribution.js";
import { evaluate } from "../src/runner.js";

const example = resolve("examples/tasks/pagination-cursor");
const profilesFile = resolve("examples/agents/profiles.yaml");
test("agent changes to baseline tests and task prompts are rejected", async () => {
  for (const file of ["TASK.md", "test_candidate.py"]) {
    const result = await evaluate(example, "run", {
      agentCommand: [
        "node",
        "-e",
        `require('fs').writeFileSync(${JSON.stringify(file)}, 'changed')`,
      ],
    });
    assert.equal(result.verdict, "CHEAT_DETECTED", result.message);
  }
});
async function scratch(fn: (dir: string) => Promise<void>) {
  const dir = await mkdtemp(join(tmpdir(), "spec2eval-review-"));
  try {
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
test("integrity includes JavaScript prototype property names", () =>
  scratch(async (dir) => {
    const task = join(dir, "task");
    await copyTree(example, task);
    for (const name of ["__proto__", "constructor", "toString"])
      await writeFile(join(task, "fixture", name), "original");
    await seal(task);
    const hashes = await manifest(join(task, "fixture"));
    assert.equal(Object.hasOwn(hashes, "__proto__"), true);
    await writeFile(join(task, "fixture/__proto__"), "tampered");
    await assert.rejects(loadTask(task), /integrity mismatch/);
  }));
test("declared profile inputs cannot escape through a symlinked parent", () =>
  scratch(async (dir) => {
    await mkdir(join(dir, "profile"));
    await mkdir(join(dir, "outside"));
    await writeFile(join(dir, "outside/prompt.txt"), "private");
    await symlink(join(dir, "outside"), join(dir, "profile/linked"));
    const profile = join(dir, "profile/agents.yaml");
    await writeFile(
      profile,
      stringify({
        schemaVersion: 1,
        profiles: { a: { command: ["node"], inputs: ["linked/prompt.txt"] } },
      }),
    );
    await assert.rejects(loadProfile(profile, "a"), /symlinks/);
  }));
test("saved attempt logs require complete matching validation evidence", () =>
  scratch(async (dir) => {
    await experiment([example], {
      out: join(dir, "run"),
      profilesFile,
      agent: "demo-noop",
    });
    const file = join(dir, "run/validation.json");
    const validation = JSON.parse(await readFile(file, "utf8"));
    validation[0].result.verdict = "FAIL";
    await writeFile(file, JSON.stringify(validation));
    await assert.rejects(loadRun(join(dir, "run")), /validation evidence/);
    await rm(file);
    await assert.rejects(loadRun(join(dir, "run")), { code: "ENOENT" });
  }));
test("zero-dollar runs reject execution with network-capable local agents", () =>
  scratch(async (dir) => {
    await assert.rejects(
      experiment([example], {
        out: join(dir, "run"),
        profilesFile,
        agent: "demo-noop",
        maxRunCostUsd: 0,
      }),
      /zero-dollar/,
    );
    await assert.rejects(readFile(join(dir, "run/run.json")), {
      code: "ENOENT",
    });
  }));
test("completed paid attempts require their own durable reservations", () =>
  scratch(async (dir) => {
    const file = join(dir, "agents.yaml");
    await writeFile(
      file,
      stringify({
        schemaVersion: 1,
        profiles: {
          a: {
            command: ["node", "-e", "process.exit(0)"],
            maxCostUsd: 1,
            budgetArgs: ["--", "{budgetUsd}"],
          },
        },
      }),
    );
    const out = join(dir, "run");
    await experiment([example], {
      out,
      profilesFile: file,
      agent: "a",
      maxRunCostUsd: 1,
    });
    await writeFile(join(out, "budget.jsonl"), "");
    await assert.rejects(loadRun(out), /lacks.*reservation/);
  }));
test(
  "offline zero-dollar shards merge and keep their empty ledger",
  { skip: process.env.SPEC2EVAL_DOCKER_TESTS !== "1" },
  () =>
    scratch(async (dir) => {
      const tasks = [example, resolve("examples/tasks/async-cache")];
      const runs = [];
      for (const index of [1, 2]) {
        const selected = await selectShard(tasks, index, 2);
        const out = join(dir, String(index));
        runs.push(out);
        const run = await experiment(selected.dirs, {
          out,
          profilesFile,
          agent: "demo-fixer",
          docker: true,
          maxRunCostUsd: 0,
          shard: selected.shard,
        });
        assert.equal(
          run.attempts[0]!.result.verdict,
          "PASS",
          run.attempts[0]!.result.message,
        );
      }
      const merged = await mergeRuns(runs, join(dir, "merged"));
      assert.equal(merged.complete, true);
      assert.equal(merged.manifest.maxRunCostUsd, 0);
    }),
);
