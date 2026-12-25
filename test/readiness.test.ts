import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { stringify } from "yaml";
import { passAtK, wilson95, runStatistics } from "../src/statistics.js";
import { experiment } from "../src/experiments.js";
import { exportDataset, selectShard, mergeRuns } from "../src/distribution.js";
import { copyTree, loadTask, seal, sha256 } from "../src/files.js";
import { evaluate } from "../src/runner.js";
import { parsePullRequest } from "../src/readiness-commands.js";
import { openBudget } from "../src/budget.js";

const example = resolve("examples/tasks/pagination-cursor"),
  profiles = resolve("examples/agents/profiles.yaml");
async function scratch(fn: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-readiness-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
test("statistics match hand-calculated probabilities and Wilson reference values", () => {
  assert.equal(passAtK(4, 2, 2), 5 / 6);
  assert.equal(passAtK(4, 0, 4), 0);
  assert.equal(passAtK(4, 4, 1), 1);
  assert.equal(passAtK(10, 3, 1), 0.30000000000000004);
  for (const args of [
    [0, 0, 1],
    [4, 2, 5],
    [4, 5, 1],
    [4, -1, 1],
    [4, 1, 1.2],
  ])
    assert.throws(() => passAtK(args[0]!, args[1]!, args[2]!));
  const [low, high] = wilson95(20, 17);
  assert.ok(Math.abs(low - 0.639581) < 0.00001);
  assert.ok(Math.abs(high - 0.947631) < 0.00001);
  assert.ok(wilson95(10, 0)[0] >= 0);
  assert.ok(wilson95(10, 10)[1] <= 1);
});
test("inference requires explicit IID and suppresses invalid samples", () =>
  scratch(async (root) => {
    const run = await experiment([example], {
      out: join(root, "run"),
      profilesFile: profiles,
      agent: "demo-fixer",
      attempts: 2,
    });
    assert.equal(runStatistics(run).macroPassAtK, null);
    assert.equal(
      runStatistics(run, { iid: true, k: [1, 2] }).macroPassAtK!["2"],
      1,
    );
    run.attempts[0]!.result.verdict = "ERROR";
    const stats = runStatistics(run, { iid: true });
    assert.equal(stats.invalidAttempts, 1);
    assert.equal(stats.tasks[0]!.wilson95, null);
    assert.equal(stats.macroPassAtK, null);
    assert.throws(() => runStatistics({ ...run, complete: false }), /complete/);
  }));
test("shards are stable, exhaustive, merged only with full coverage and compatible configs", () =>
  scratch(async (root) => {
    const paths = [example, resolve("examples/tasks/async-cache")];
    const a = await selectShard(paths, 1, 2),
      b = await selectShard(paths.toReversed(), 2, 2);
    assert.equal(a.shard.taskSetHash, b.shard.taskSetHash);
    assert.notEqual(a.dirs[0], b.dirs[0]);
    await assert.rejects(selectShard(paths, 0, 2));
    await assert.rejects(selectShard(paths, 1, 3));
    const dirs = [];
    for (const selected of [a, b]) {
      const out = join(root, `shard-${selected.shard.index}`);
      dirs.push(out);
      await experiment(selected.dirs, {
        out,
        profilesFile: profiles,
        agent: "demo-fixer",
        shard: selected.shard,
      });
    }
    await assert.rejects(
      mergeRuns([dirs[0]!], join(root, "missing")),
      /All shards/,
    );
    await assert.rejects(
      mergeRuns([dirs[0]!, dirs[0]!], join(root, "duplicate")),
      /duplicate/,
    );
    const merged = await mergeRuns(dirs, join(root, "merged"));
    assert.equal(merged.complete, true);
    assert.equal(merged.manifest.shard, undefined);
    assert.equal(merged.attempts.length, 2);
    assert.deepEqual(merged.attempts.map((a) => a.result.taskId).sort(), [
      "async-cache",
      "pagination-cursor",
    ]);
    await assert.rejects(mergeRuns(dirs, join(root, "merged")));
  }));
test("agent dataset exports omit private grading, solution and source-commit metadata", () =>
  scratch(async (root) => {
    const out = join(root, "agent.jsonl"),
      options = {
        view: "agent" as const,
        license: "Apache-2.0",
        sourceUrl: "https://github.com/stellalphatic/spec2eval",
      };
    await exportDataset([example], out, options);
    const record = JSON.parse(await readFile(out, "utf8"));
    assert.ok(record.files["subject.mjs"]);
    assert.ok(record.problem);
    assert.equal(record.view, "agent");
    for (const key of Object.keys(record.files))
      assert.ok(
        !key.startsWith("verify/") &&
          !key.startsWith("solution/") &&
          key !== "task.yaml",
      );
    assert.equal(record.grading, undefined);
    assert.equal(record.provenance, undefined);
    await assert.rejects(exportDataset([example], out, options));
    const privateOut = join(root, "private.jsonl");
    await exportDataset([example], privateOut, { ...options, view: "private" });
    assert.ok(
      JSON.parse(await readFile(privateOut, "utf8")).files[
        "solution/gold.patch"
      ],
    );
    await assert.rejects(
      exportDataset(
        [example, example],
        join(root, "duplicates.jsonl"),
        options,
      ),
      /Duplicate/,
    );
    await assert.rejects(readFile(join(root, "duplicates.jsonl")), {
      code: "ENOENT",
    });
  }));
test("literal source overlap exceptions are exact and never apply to prompts", () =>
  scratch(async (root) => {
    const dir = join(root, "task");
    await copyTree(example, dir);
    const task = await loadTask(dir);
    const snippet = "const start = cursor === null ? 0 : cursor + 1;";
    await writeFile(join(dir, "fixture/reference.txt"), snippet);
    await seal(dir);
    assert.match((await evaluate(dir, "validate")).message, /leakage/);
    task.provenance.allowedBaselineOverlaps = [
      {
        path: "reference.txt",
        snippetSha256: sha256(snippet),
        reason: "Reviewed exact baseline overlap",
      },
    ];
    await writeFile(join(dir, "task.yaml"), stringify(task));
    await seal(dir);
    assert.equal((await evaluate(dir, "validate")).verdict, "PASS");
    await writeFile(join(dir, "problem.md"), snippet);
    await seal(dir);
    assert.match((await evaluate(dir, "validate")).message, /leakage/);
  }));
test("PR URL parser rejects alternate hosts and path/credential injection", () => {
  assert.deepEqual(parsePullRequest("https://github.com/a/b/pull/12"), {
    owner: "a",
    repo: "b",
    number: "12",
  });
  for (const url of [
    "http://github.com/a/b/pull/1",
    "https://github.com@evil.test/a/b/pull/1",
    "https://evil.test/a/b/pull/1",
    "https://github.com/a/b/pull/1?x=y",
  ])
    assert.throws(() => parsePullRequest(url));
});
test(
  "offline profile experiments isolate inputs and retain resume metadata",
  { skip: process.env.SPEC2EVAL_DOCKER_TESTS !== "1" },
  () =>
    scratch(async (root) => {
      const out = join(root, "run");
      const run = await experiment([example], {
        out,
        profilesFile: profiles,
        agent: "demo-fixer",
        docker: true,
      });
      assert.equal(run.complete, true);
      assert.equal(
        run.attempts[0]!.result.verdict,
        "PASS",
        run.attempts[0]!.result.message,
      );
      assert.equal(run.attempts[0]!.result.costUsd, 0);
      assert.equal(run.manifest.docker, true);
    }),
);

test("controller reservations serialize concurrent launches and never refund reported spend", () =>
  scratch(async (root) => {
    await writeFile(join(root, "budget.jsonl"), "");
    const ledger = await openBudget(root, 2, 1);
    const states = await Promise.allSettled([
      ledger.reserve("a:1"),
      ledger.reserve("b:1"),
      ledger.reserve("c:1"),
    ]);
    assert.equal(states.filter((s) => s.status === "fulfilled").length, 2);
    assert.equal(states.filter((s) => s.status === "rejected").length, 1);
    const resumed = await openBudget(root, 2, 1);
    await assert.rejects(resumed.reserve("a:1"), /exhausted/);
    const lines = await readFile(join(root, "budget.jsonl"), "utf8");
    assert.equal(lines.trim().split("\n").length, 2);
    await writeFile(join(root, "budget.jsonl"), lines + '{"partial":');
    await assert.rejects(openBudget(root, 2, 1), /Torn/);
    await rm(join(root, "budget.jsonl"));
    await assert.rejects(openBudget(root, 2, 1), /Missing/);
  }));

test("run budget stops scheduling before additional agent calls", () =>
  scratch(async (root) => {
    const profile = join(root, "profiles.yaml");
    await writeFile(
      profile,
      stringify({
        schemaVersion: 1,
        profiles: {
          limited: {
            command: ["node", "-e", "process.exit(0)"],
            maxCostUsd: 1,
            budgetArgs: ["--", "{budgetUsd}"],
          },
        },
      }),
    );
    const out = join(root, "run");
    await assert.rejects(
      experiment([example], {
        out,
        profilesFile: profile,
        agent: "limited",
        attempts: 2,
        maxRunCostUsd: 1,
      }),
      /exhausted/,
    );
    const events = (await readFile(join(out, "attempts.jsonl"), "utf8"))
      .trim()
      .split("\n");
    assert.equal(events.length, 1);
    assert.equal(JSON.parse(events[0]!).index, 1);
  }));
