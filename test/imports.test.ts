import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { record, sealTape } from "@agent-tape/core";
import { fromTape, fromGit, init } from "../src/generators.js";
import { loadTask, files, seal } from "../src/files.js";
import { stringify } from "yaml";
import { discoverTests } from "../src/authoring.js";
import { evaluate } from "../src/runner.js";
import { execute, checked } from "../src/process.js";

async function scratch(fn: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-import-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
test("upstream AgentTape 0.1.1 roundtrip, context extraction and secret redaction", async () =>
  scratch(async (root) => {
    const tape = await record(async (session) => {
      const run = session.wrapShell("compile", async () => {
        throw Error("token=private-value");
      });
      await run({
        gitSha: "a".repeat(40),
        workspaceHash: "b".repeat(64),
        command: "npm test",
      });
    }, "snapshot-1");
    const path = join(root, "failure.tape.jsonl");
    await writeFile(path, sealTape(tape));
    await fromTape(path, join(root, "task"));
    const task = await loadTask(join(root, "task"));
    assert.equal(task.status, "draft");
    assert.ok(task.provenance.redaction!.replacements > 0);
    const context = await readFile(
      join(root, "task/provenance/context.txt"),
      "utf8",
    );
    assert.ok(context.includes("a".repeat(40)));
    assert.ok(!context.includes("private-value"));
    assert.ok(!context.includes("undefined"));
  }));
test("truncated or tampered tapes are rejected before publication", async () =>
  scratch(async (root) => {
    const t = await record(async () => {
      throw Error("fail");
    });
    for (const [name, text] of [
      ["truncated", sealTape(t).slice(0, -1)],
      ["tampered", sealTape(t).replace("fail", "changed")],
    ]) {
      const path = join(root, name!);
      await writeFile(path, text!);
      await assert.rejects(fromTape(path, join(root, `${name}-out`)));
    }
  }));
test("successful tapes are not imported as failures", async () =>
  scratch(async (root) => {
    const path = join(root, "success.tape.jsonl");
    await writeFile(path, sealTape(await record(async () => undefined)));
    await assert.rejects(
      fromTape(path, join(root, "task")),
      /no terminal failure/,
    );
  }));
test("scaffolding is sealed, draft and no-clobber", async () =>
  scratch(async (root) => {
    const out = join(root, "task");
    await init(out);
    assert.equal((await loadTask(out)).status, "draft");
    await assert.rejects(init(out));
    assert.equal((await loadTask(out)).status, "draft");
  }));
test("git import separates test changes, source fix and history-free baseline", async () =>
  scratch(async (root) => {
    const repo = join(root, "repo");
    await mkdir(repo);
    await checked(["git", "init", "-q"], repo);
    await checked(["git", "config", "user.name", "Fixture Author"], repo);
    await checked(
      ["git", "config", "user.email", "fixture@example.invalid"],
      repo,
    );
    await writeFile(join(repo, "lib.js"), "export const value = 1;\n");
    await mkdir(join(repo, "tests"));
    await writeFile(join(repo, "tests/value.test.js"), "// existing test\n");
    await checked(["git", "add", "."], repo);
    await checked(["git", "commit", "-qm", "base"], repo);
    await writeFile(join(repo, "lib.js"), "export const value = 2;\n");
    await writeFile(
      join(repo, "tests/value.test.js"),
      "// new regression test\n",
    );
    await checked(["git", "add", "."], repo);
    await checked(["git", "commit", "-qm", "fix"], repo);
    const out = join(root, "task");
    await fromGit(repo, "HEAD", out);
    const task = await loadTask(out);
    assert.equal(task.status, "draft");
    assert.ok(
      (await readFile(join(out, "solution/gold.patch"), "utf8")).includes(
        "lib.js",
      ),
    );
    assert.ok(
      !(await readFile(join(out, "solution/gold.patch"), "utf8")).includes(
        "value.test",
      ),
    );
    assert.ok(
      (await readFile(join(out, "verify/tests.patch"), "utf8")).includes(
        "value.test",
      ),
    );
    assert.equal(
      await readFile(join(out, "fixture/lib.js"), "utf8"),
      "export const value = 1;\n",
    );
    assert.ok(
      !(await files(join(out, "fixture"))).some((p) => p.includes(".git")),
    );
  }));
test("CLI JSON failures remain machine-readable and exit nonzero", async () =>
  scratch(async (root) => {
    const cli = join(process.cwd(), "dist/cli.js");
    const r = await execute(["node", cli, "run", root, "--json"], {
      cwd: root,
    });
    assert.notEqual(r.exitCode, 0);
    assert.equal(
      typeof (JSON.parse(r.stdout) as { error: string }).error,
      "string",
    );
    assert.equal(r.stderr, "");
  }));

test("custom test-path import and discovery reproduce a real git parent/fix pair", async () =>
  scratch(async (root) => {
    const repo = join(root, "repo");
    await mkdir(repo);
    await checked(["git", "init", "-q"], repo);
    await checked(["git", "config", "user.name", "Fixture Author"], repo);
    await checked(
      ["git", "config", "user.email", "fixture@example.invalid"],
      repo,
    );
    await writeFile(join(repo, "subject.mjs"), "export const value = 1;\n");
    await mkdir(join(repo, "checks"));
    await writeFile(join(repo, "checks/probe.mjs"), "// Baseline checks\n");
    await checked(["git", "add", "."], repo);
    await checked(["git", "commit", "-qm", "base"], repo);
    await writeFile(join(repo, "subject.mjs"), "export const value = 2;\n");
    await writeFile(
      join(repo, "checks/probe.mjs"),
      'import {value} from "../subject.mjs";\nimport {writeFileSync} from "node:fs";\nconst tests=[{id:"bug",status:value===2?"pass":"fail"},{id:"regression",status:typeof value==="number"?"pass":"fail"}];\nwriteFileSync("results.json",JSON.stringify({tests}));\nprocess.exitCode=tests.some(t=>t.status!=="pass")?1:0;\n',
    );
    await checked(["git", "add", "."], repo);
    await checked(["git", "commit", "-qm", "fix"], repo);
    await assert.rejects(
      fromGit(repo, "HEAD", join(root, "typo"), { testPaths: ["missing.mjs"] }),
      /not changed/,
    );
    const out = join(root, "task");
    await fromGit(repo, "HEAD", out, {
      testPaths: ["checks/probe.mjs"],
      testCommand: ["node", "checks/probe.mjs"],
      reporter: "json",
      resultFile: "results.json",
    });
    const discovered = await discoverTests(out);
    assert.equal(
      discovered.evidence.verdict,
      "PASS",
      discovered.evidence.message,
    );
    assert.deepEqual(discovered.suggested, {
      failToPass: ["bug"],
      passToPass: ["regression"],
    });
    const task = await loadTask(out);
    task.status = "ready";
    Object.assign(task.grading, discovered.suggested);
    await writeFile(
      join(out, "problem.md"),
      "The exported numeric value should be two.\n",
    );
    await writeFile(join(out, "task.yaml"), stringify(task));
    await seal(out);
    assert.equal((await evaluate(out, "validate")).verdict, "PASS");
  }));
