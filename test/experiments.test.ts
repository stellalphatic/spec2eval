import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  rm,
  writeFile,
  readFile,
  appendFile,
  mkdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { stringify } from "yaml";
import { loadProfile, doctor, profilesSchema } from "../src/profiles.js";
import { experiment, loadRun, resumeExperiment } from "../src/experiments.js";
import { compareRuns, comparisonReport } from "../src/compare.js";
import { checkTask, discoverTests } from "../src/authoring.js";
import { copyTree, loadTask, seal } from "../src/files.js";
import { init } from "../src/generators.js";
import { execute } from "../src/process.js";

const example = resolve("examples/tasks/pagination-cursor");
const profiles = resolve("examples/agents/profiles.yaml");
async function scratch(fn: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-experiment-test-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function profileFile(
  root: string,
  command: string[],
  extra: Record<string, unknown> = {},
): Promise<string> {
  const file = join(root, "agents.yaml");
  await writeFile(
    file,
    stringify({
      schemaVersion: 1,
      profiles: { custom: { command, ...extra } },
    }),
  );
  return file;
}
test("profiles reject unsafe environment names, secrets, and unsupported budgets", async () =>
  scratch(async (root) => {
    assert.equal(
      profilesSchema.safeParse({
        schemaVersion: 1,
        profiles: { x: { command: ["node"], env: ["NODE_OPTIONS"] } },
      }).success,
      false,
    );
    assert.equal(
      profilesSchema.safeParse({
        schemaVersion: 1,
        profiles: { x: { command: ["node"], maxCostUsd: 1 } },
      }).success,
      false,
    );
    const path = await profileFile(root, [
      "node",
      "-e",
      "token=very-private-value",
    ]);
    await assert.rejects(loadProfile(path, "custom"), /secret-like/);
    await profileFile(root, ["node"], {
      maxCostUsd: 1,
      budgetArgs: ["--max-cost", "{budgetUsd}"],
    });
    assert.deepEqual((await loadProfile(path, "custom")).command.slice(-2), [
      "--max-cost",
      "1",
    ]);
  }));
test("doctor checks executable and completes an explicit smoke task", async () => {
  assert.equal(
    (await doctor(await loadProfile(profiles, "demo-fixer"), true)).ok,
    true,
  );
});
test("profiles fingerprint declared inputs and report missing credentials by name", async () =>
  scratch(async (root) => {
    await writeFile(join(root, "prompt.txt"), "one");
    const path = await profileFile(root, ["node", "-e", "process.exit(0)"], {
      inputs: ["prompt.txt"],
      env: ["MISSING_SPEC2EVAL_CREDENTIAL"],
    });
    const a = await loadProfile(path, "custom");
    assert.equal((await doctor(a)).ok, false);
    await writeFile(join(root, "prompt.txt"), "two");
    assert.notEqual(
      (await loadProfile(path, "custom")).fingerprint,
      a.fingerprint,
    );
  }));
test("static task checks explain draft placeholders without executing code", async () =>
  scratch(async (root) => {
    const path = join(root, "task");
    await init(path);
    const checks = await checkTask(path);
    assert.equal(checks.ok, false);
    for (const field of [
      "status",
      "problem.md",
      "solution/gold.patch",
      "grading.testCommand",
      "environment.fixturePath",
    ])
      assert.ok(
        checks.issues.some((i) => i.field === field),
        field,
      );
    assert.equal((await checkTask(example)).ok, true);
  }));
test("test discovery observes exact F2P/P2P IDs without editing a sealed draft", async () =>
  scratch(async (root) => {
    const dir = join(root, "task");
    await copyTree(example, dir);
    const task = await loadTask(dir);
    task.status = "draft";
    task.grading.failToPass = ["placeholder"];
    await writeFile(join(dir, "task.yaml"), stringify(task));
    await seal(dir);
    const original = await readFile(join(dir, "task.yaml"), "utf8");
    const discovered = await discoverTests(dir);
    assert.equal(discovered.evidence.verdict, "PASS");
    assert.deepEqual(discovered.suggested.failToPass, [
      "complete-traversal",
      "next-page-no-gap",
    ]);
    assert.equal(discovered.suggested.passToPass.length, 3);
    assert.equal(await readFile(join(dir, "task.yaml"), "utf8"), original);
  }));
test("experiments persist validation, repeated attempts and comparison outcomes", async () =>
  scratch(async (root) => {
    const common = {
      profilesFile: profiles,
      attempts: 2,
      concurrency: 2,
      seed: 31,
    };
    const before = await experiment([example], {
      ...common,
      agent: "demo-noop",
      out: join(root, "before"),
    });
    const after = await experiment([example], {
      ...common,
      agent: "demo-fixer",
      out: join(root, "after"),
    });
    assert.equal(before.complete, true);
    assert.equal(after.complete, true);
    assert.equal(after.attempts.length, 2);
    assert.ok(
      after.attempts.every(
        (a) => a.result.verdict === "PASS" && a.result.costUsd === 0,
      ),
    );
    assert.ok(
      after.attempts.every(
        (a) => !a.result.modifiedFiles.includes(".spec2eval-usage.json"),
      ),
    );
    assert.notEqual(
      after.attempts[0]!.requestedSeed,
      after.attempts[1]!.requestedSeed,
    );
    const trace = (
      await readFile(join(root, "after/results.json.trace.jsonl"), "utf8")
    )
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.equal(trace.filter((r) => r.type === "evaluation").length, 2);
    assert.equal(trace[0].sandbox, "local");
    assert.ok(trace[0].attemptId);
    const mismatched = structuredClone(after);
    mismatched.attempts[0]!.result.measurements!.sandbox = "docker-runsc";
    mismatched.manifest.concurrency = before.manifest.concurrency + 1;
    mismatched.manifest.measureMemory = true;
    const warnings = compareRuns(before, mismatched).warnings.join("\n");
    assert.match(warnings, /Sandbox modes or runtimes differ/);
    assert.match(warnings, /Concurrency differs/);
    assert.match(warnings, /Memory collection settings differ/);
    for (const a of mismatched.attempts) delete a.result.measurements;
    assert.match(
      compareRuns(before, mismatched).warnings.join("\n"),
      /measurement.*incomplete/i,
    );
    const c = compareRuns(before, after);
    assert.equal(c.newlySolved, 1);
    assert.equal(c.regressions, 0);
    assert.equal(c.costDeltaUsd, 0);
    assert.equal(compareRuns(after, before).regressions, 1);
    assert.equal(
      JSON.parse(await readFile(join(root, "after/validation.json"), "utf8"))[0]
        .result.verdict,
      "PASS",
    );
    const bytes = await readFile(join(root, "after/attempts.jsonl"), "utf8");
    assert.equal(
      (await resumeExperiment(join(root, "after"))).attempts.length,
      2,
    );
    assert.equal(
      await readFile(join(root, "after/attempts.jsonl"), "utf8"),
      bytes,
    );
    await assert.rejects(
      experiment([example], {
        ...common,
        agent: "demo-fixer",
        out: join(root, "after"),
      }),
    );
  }));
test("resume repairs only a torn final record and does not duplicate completed attempts", async () =>
  scratch(async (root) => {
    const out = join(root, "run");
    const first = await experiment([example], {
      profilesFile: profiles,
      agent: "demo-fixer",
      out,
      attempts: 2,
    });
    const lines = (await readFile(join(out, "attempts.jsonl"), "utf8"))
      .trimEnd()
      .split("\n");
    await writeFile(join(out, "attempts.jsonl"), lines[0] + '\n{"id":"partial');
    assert.equal((await loadRun(out)).complete, false);
    const resumed = await resumeExperiment(out);
    assert.equal(resumed.complete, true);
    assert.equal(resumed.attempts.length, 2);
    assert.deepEqual(resumed.attempts[0], first.attempts[0]);
    await appendFile(join(out, "attempts.jsonl"), "not-json\n");
    await assert.rejects(resumeExperiment(out));
  }));
test("resume rejects changed task versions, changed profiles and live locks", async () =>
  scratch(async (root) => {
    const taskPath = join(root, "task");
    await copyTree(example, taskPath);
    const path = await profileFile(root, ["node", "-e", "process.exit(0)"]);
    const out = join(root, "run");
    await experiment([taskPath], { profilesFile: path, agent: "custom", out });
    await writeFile(
      join(out, ".lock"),
      JSON.stringify({
        host: (await import("node:os")).hostname(),
        pid: process.pid,
      }),
    );
    await assert.rejects(
      resumeExperiment(out, { recoverLock: true }),
      /live process/,
    );
    await rm(join(out, ".lock"));
    await profileFile(root, ["node", "-e", "process.exit(1)"]);
    await assert.rejects(resumeExperiment(out), /profile.*changed/);
    await profileFile(root, ["node", "-e", "process.exit(0)"]);
    await appendFile(
      join(taskPath, "problem.md"),
      "\nAdditional requirement\n",
    );
    await seal(taskPath);
    await assert.rejects(resumeExperiment(out), /Task.*changed/);
  }));
test("comparison refuses changed task versions, incomplete runs and unequal samples", async () =>
  scratch(async (root) => {
    const run = await experiment([example], {
      profilesFile: profiles,
      agent: "demo-noop",
      out: join(root, "run"),
    });
    const other = structuredClone(run);
    other.manifest.tasks[0]!.version = "a".repeat(64);
    assert.throws(() => compareRuns(run, other), /versions differ/);
    assert.throws(
      () => compareRuns(run, { ...run, complete: false }),
      /complete runs/,
    );
    other.manifest.attemptsPerTask = 2;
    assert.throws(() => compareRuns(run, other), /equal attempt/);
    const c = compareRuns(run, run);
    c.before.agent = "<script>alert(1)</script>";
    assert.ok(!comparisonReport(c, "html").includes("<script>"));
  }));
test("invalid attempts remain inconclusive and unknown costs are never zero", async () =>
  scratch(async (root) => {
    const path = await profileFile(root, ["node", "-e", "process.exit(0)"]);
    const run = await experiment([example], {
      profilesFile: path,
      agent: "custom",
      out: join(root, "run"),
    });
    const other = structuredClone(run);
    other.attempts[0]!.result.verdict = "ERROR";
    const c = compareRuns(run, other);
    assert.equal(c.tasks[0]!.outcome, "inconclusive");
    assert.equal(c.invalidAttempts, 1);
    assert.equal(c.costDeltaUsd, null);
  }));
test("credentials reach only agent execution and are removed from saved output", async () =>
  scratch(async (root) => {
    const taskPath = join(root, "task");
    await copyTree(example, taskPath);
    const task = await loadTask(taskPath);
    task.environment.setupCommands = [
      ["node", "-e", "if(process.env.AGENT_TEST_CREDENTIAL) process.exit(9)"],
    ];
    await writeFile(join(taskPath, "task.yaml"), stringify(task));
    await seal(taskPath);
    process.env.AGENT_TEST_CREDENTIAL = "private-test-value-unique";
    try {
      const path = await profileFile(
        root,
        [
          "node",
          "-e",
          "require('fs').writeFileSync(process.env.AGENT_TEST_CREDENTIAL, 'test')",
        ],
        { env: ["AGENT_TEST_CREDENTIAL"] },
      );
      const run = await experiment([taskPath], {
        profilesFile: path,
        agent: "custom",
        out: join(root, "run"),
      });
      assert.equal(run.complete, true);
      assert.ok(!JSON.stringify(run).includes("private-test-value-unique"));
      assert.ok(
        !(await readFile(join(root, "run/attempts.jsonl"), "utf8")).includes(
          "private-test-value-unique",
        ),
      );
      assert.ok(run.attempts[0]!.result.modifiedFiles.includes("[REDACTED]"));
    } finally {
      delete process.env.AGENT_TEST_CREDENTIAL;
    }
  }));
test("cancellation terminates a running command promptly", async () =>
  scratch(async (root) => {
    const controller = new AbortController();
    const pending = execute(["node", "-e", "setInterval(()=>{},1000)"], {
      cwd: root,
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 100);
    const r = await pending;
    assert.equal(r.cancelled, true);
    assert.ok(r.durationMs < 3000);
  }));
test("cancelled experiments can resume without recording cancelled attempts as failures", async () =>
  scratch(async (root) => {
    const controller = new AbortController();
    controller.abort();
    const run = await experiment([example], {
      profilesFile: profiles,
      agent: "demo-fixer",
      out: join(root, "run"),
      signal: controller.signal,
    });
    assert.equal(run.complete, false);
    assert.equal(run.attempts.length, 0);
    assert.equal((await resumeExperiment(join(root, "run"))).complete, true);
  }));
test("experiment rejects duplicate task identities before creating output", async () =>
  scratch(async (root) => {
    await assert.rejects(
      experiment([example, example], {
        profilesFile: profiles,
        agent: "demo-noop",
        out: join(root, "run"),
      }),
      /unique/,
    );
  }));
test("CLI experiment/report/compare workflow and regression exit codes", async () =>
  scratch(async (root) => {
    const cli = resolve("dist/cli.js");
    const before = join(root, "before"),
      after = join(root, "after");
    const common = [
      "--profiles",
      profiles,
      "--task",
      "pagination-cursor",
      "--json",
    ];
    const b = await execute(
      [
        "node",
        cli,
        "experiment",
        resolve("examples/tasks"),
        "--agent",
        "demo-noop",
        "--out",
        before,
        ...common,
      ],
      { cwd: root },
    );
    assert.equal(b.exitCode, 1);
    assert.equal(JSON.parse(b.stdout).complete, true);
    const a = await execute(
      [
        "node",
        cli,
        "experiment",
        example,
        "--agent",
        "demo-fixer",
        "--out",
        after,
        ...common,
      ],
      { cwd: root },
    );
    assert.equal(a.exitCode, 0, a.stdout + a.stderr);
    const c = await execute(["node", cli, "compare", after, before, "--json"], {
      cwd: root,
    });
    assert.equal(c.exitCode, 1);
    assert.equal(JSON.parse(c.stdout).regressions, 1);
    const permitted = await execute(
      [
        "node",
        cli,
        "compare",
        after,
        before,
        "--max-regressions",
        "1",
        "--json",
      ],
      { cwd: root },
    );
    assert.equal(permitted.exitCode, 0);
    const rendered = await execute(
      [
        "node",
        cli,
        "report",
        after,
        "--format",
        "html",
        "--out",
        join(root, "report.html"),
      ],
      { cwd: root },
    );
    assert.equal(rendered.exitCode, 0);
    await mkdir(join(root, "empty"));
    const empty = await execute(
      [
        "node",
        cli,
        "experiment",
        join(root, "empty"),
        "--agent",
        "demo-noop",
        "--profiles",
        profiles,
        "--out",
        join(root, "empty-run"),
        "--json",
      ],
      { cwd: root },
    );
    assert.equal(empty.exitCode, 1);
    assert.ok(JSON.parse(empty.stdout).error);
  }));

test("usage parsing rejects invalid costs and flags reported budget overruns", async () =>
  scratch(async (root) => {
    const file = await profileFile(
      root,
      [
        "node",
        "-e",
        'require("fs").writeFileSync(process.env.SPEC2EVAL_USAGE_FILE,JSON.stringify({costUsd:2}))',
      ],
      { maxCostUsd: 1, budgetArgs: ["--", "--max-cost", "{budgetUsd}"] },
    );
    const overrun = await experiment([example], {
      profilesFile: file,
      agent: "custom",
      out: join(root, "overrun"),
    });
    assert.equal(overrun.attempts[0]!.result.verdict, "ERROR");
    assert.match(overrun.attempts[0]!.result.message, /exceeded/);
    assert.equal(overrun.attempts[0]!.result.costUsd, 2);
    await profileFile(root, [
      "node",
      "-e",
      'require("fs").writeFileSync(process.env.SPEC2EVAL_USAGE_FILE,JSON.stringify({costUsd:-1}))',
    ]);
    const invalid = await experiment([example], {
      profilesFile: file,
      agent: "custom",
      out: join(root, "invalid"),
    });
    assert.equal(invalid.attempts[0]!.result.verdict, "ERROR");
    assert.equal(invalid.attempts[0]!.result.costUsd, null);
  }));

test("resume rejects a changed declared input and corrupted complete records", async () =>
  scratch(async (root) => {
    const input = join(root, "prompt.txt");
    await writeFile(input, "v1");
    const file = await profileFile(root, ["node", "-e", "process.exit(0)"], {
      inputs: ["prompt.txt"],
    });
    const out = join(root, "run");
    await experiment([example], { profilesFile: file, agent: "custom", out });
    await writeFile(input, "v2");
    await assert.rejects(resumeExperiment(out), /inputs changed/);
    await writeFile(input, "v1");
    const line = await readFile(join(out, "attempts.jsonl"), "utf8");
    await appendFile(join(out, "attempts.jsonl"), line);
    await assert.rejects(loadRun(out), /duplicate/);
  }));

test("ready tasks with broken gold never invoke the agent", async () =>
  scratch(async (root) => {
    const dir = join(root, "task");
    await copyTree(example, dir);
    const gold = join(dir, "solution/gold.patch");
    await writeFile(
      gold,
      (await readFile(gold, "utf8")).replace("+ 1;", "+ 3;"),
    );
    await seal(dir);
    const marker = join(root, "executed");
    const path = await profileFile(root, [
      "node",
      "-e",
      `require('fs').writeFileSync(${JSON.stringify(marker)},'yes')`,
    ]);
    await assert.rejects(
      experiment([dir], {
        profilesFile: path,
        agent: "custom",
        out: join(root, "run"),
      }),
      /validation failed/,
    );
    await assert.rejects(readFile(marker), { code: "ENOENT" });
  }));
