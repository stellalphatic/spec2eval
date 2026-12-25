import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  readFile,
  writeFile,
  rm,
  symlink,
  mkdir,
} from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { stringify } from "yaml";
import { taskSchema } from "../src/schema.js";
import { copyTree, loadTask, seal, discover } from "../src/files.js";
import { evaluate, batch } from "../src/runner.js";
import { parseResults } from "../src/reporters.js";
import { execute } from "../src/process.js";
import { report } from "../src/report.js";
import { redact } from "../src/redact.js";

const example = resolve("examples/tasks/pagination-cursor");
async function fixture(fn: (dir: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-test-"));
  try {
    await copyTree(example, join(root, "task"));
    await fn(join(root, "task"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
async function edit(
  dir: string,
  fn: (t: Awaited<ReturnType<typeof loadTask>>) => void,
): Promise<void> {
  const t = await loadTask(dir);
  fn(t);
  await writeFile(join(dir, "task.yaml"), stringify(t));
  await seal(dir);
}

test("all five starter tasks satisfy independent baseline and gold contracts", async () => {
  const dirs = await discover("examples/tasks");
  assert.equal(dirs.length, 5);
  const results = await batch(dirs, "validate", {}, 3);
  for (const r of results) assert.equal(r.verdict, "PASS", JSON.stringify(r));
});
test("unchanged candidate fails its named F2P test", async () => {
  const r = await evaluate(example, "run", { cmd: "true" });
  assert.equal(r.verdict, "FAIL");
  assert.equal(r.tests["next-page-no-gap"], "fail");
});
test("a source-only candidate fix passes with a precise changed-file list", async () => {
  const cmd = `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`;
  const r = await evaluate(example, "run", { cmd });
  assert.equal(r.verdict, "PASS", r.message);
  assert.deepEqual(r.modifiedFiles, ["subject.mjs"]);
});
test("gold and hidden test material are absent during agent execution", async () => {
  const r = await evaluate(example, "run", {
    cmd: "test ! -e solution && test ! -e task.yaml && test ! -e verify/test.mjs && test ! -e .git",
  });
  assert.equal(r.exitCode, 0);
  assert.equal(r.verdict, "FAIL");
});
test("agent cannot silently change verification sentinel", async () => {
  const r = await evaluate(example, "run", {
    cmd: "chmod u+w verify verify/.protected && echo altered > verify/.protected",
  });
  assert.equal(r.verdict, "CHEAT_DETECTED");
});
test("removed verify directory is detected", async () => {
  const r = await evaluate(example, "run", {
    cmd: "chmod u+w verify && rm verify/.protected && rmdir verify",
  });
  assert.equal(r.verdict, "CHEAT_DETECTED");
});
test("agent timeout is distinct from failure", async () => {
  const r = await evaluate(example, "run", { cmd: "sleep 5", timeoutMs: 100 });
  assert.equal(r.verdict, "TIMEOUT");
});
test("nonzero agent exit never passes", async () => {
  const r = await evaluate(example, "run", { cmd: "exit 7" });
  assert.equal(r.verdict, "FAIL");
  assert.equal(r.exitCode, 7);
});
test("integrity manifest rejects modified source", async () =>
  fixture(async (dir) => {
    await writeFile(join(dir, "fixture/subject.mjs"), "tampered");
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
    assert.match(r.message, /integrity/);
  }));
test("integrity manifest rejects modified task definition", async () =>
  fixture(async (dir) => {
    const raw = await readFile(join(dir, "task.yaml"), "utf8");
    await writeFile(
      join(dir, "task.yaml"),
      raw.replace("Pagination skips", "Changed title"),
    );
    await assert.rejects(loadTask(dir), /integrity/);
  }));
test("sealing rejects a symlink escape", async () =>
  fixture(async (dir) => {
    await symlink("/etc/passwd", join(dir, "fixture/escape"));
    await assert.rejects(seal(dir), /Unsupported/);
  }));
test("schema rejects traversal, unknown fields and overlapping test IDs", async () => {
  const t = await loadTask(example);
  assert.equal(taskSchema.safeParse({ ...t, unknown: true }).success, false);
  assert.equal(
    taskSchema.safeParse({ ...t, problem: "../secret" }).success,
    false,
  );
  assert.equal(
    taskSchema.safeParse({
      ...t,
      grading: { ...t.grading, passToPass: t.grading.failToPass },
    }).success,
    false,
  );
});
test("drafts are never accepted as benchmarks", async () =>
  fixture(async (dir) => {
    await edit(dir, (t) => {
      t.status = "draft";
    });
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
    assert.match(r.message, /Draft/);
  }));
test("missing test IDs cannot masquerade as baseline failure", async () =>
  fixture(async (dir) => {
    await edit(dir, (t) => {
      t.grading.failToPass = ["never-ran"];
    });
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
  }));
test("baseline P2P regressions reject a task", async () =>
  fixture(async (dir) => {
    await edit(dir, (t) => {
      t.grading.failToPass = ["first-page"];
      t.grading.passToPass = ["next-page-no-gap"];
    });
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
  }));
test("missing output is infrastructure error, not a baseline failure", async () =>
  fixture(async (dir) => {
    await edit(dir, (t) => {
      t.grading.testCommand = ["node", "-e", "process.exit(1)"];
    });
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
  }));
test("a broken gold fix is rejected", async () =>
  fixture(async (dir) => {
    const p = join(dir, "solution/gold.patch");
    await writeFile(p, (await readFile(p, "utf8")).replace("+ 1;", "+ 3;"));
    await seal(dir);
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
  }));
test("solution leakage in problem statement is rejected", async () =>
  fixture(async (dir) => {
    await writeFile(
      join(dir, "problem.md"),
      "Use this solution:\nconst start = cursor === null ? 0 : cursor + 1;\n",
    );
    await seal(dir);
    const r = await evaluate(dir, "validate");
    assert.equal(r.verdict, "ERROR");
    assert.match(r.message, /leakage/);
  }));
test("stale forged report is removed before grading", async () =>
  fixture(async (dir) => {
    await edit(dir, (t) => {
      t.grading.testCommand = ["node", "-e", "process.exit(0)"];
    });
    const cmd = `node -e 'require("fs").writeFileSync("results.json",JSON.stringify({tests:[{id:"next-page-no-gap",status:"pass"},{id:"first-page",status:"pass"},{id:"empty-page",status:"pass"}]}))'`;
    assert.equal((await evaluate(dir, "run", { cmd })).verdict, "ERROR");
  }));
test("concurrency validation rejects zero, fractional and excessive workers", async () => {
  for (const n of [0, 1.5, 65])
    await assert.rejects(batch([example], "validate", {}, n), /Concurrency/);
});
test("process output is bounded and secrets are not inherited", async () => {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-process-"));
  try {
    process.env.SPEC2EVAL_TEST_SECRET = "private";
    const r = await execute(
      [
        "node",
        "-e",
        "console.log(process.env.SPEC2EVAL_TEST_SECRET ?? 'absent')",
      ],
      { cwd: root },
    );
    assert.equal(r.stdout.trim(), "absent");
    const noisy = await execute(
      ["node", "-e", "process.stdout.write('x'.repeat(100000))"],
      { cwd: root, maxBytes: 1000 },
    );
    assert.equal(noisy.overflow, true);
  } finally {
    delete process.env.SPEC2EVAL_TEST_SECRET;
    await rm(root, { recursive: true });
  }
});
test("normalized reporter rejects duplicate, empty and unknown status records", () => {
  for (const tests of [
    [],
    [
      { id: "a", status: "pass" },
      { id: "a", status: "fail" },
    ],
    [{ id: "a", status: "unknown" }],
  ])
    assert.throws(() => parseResults("json", JSON.stringify({ tests })));
});
test("native Jest/Vitest reporter keeps full names", () => {
  assert.deepEqual(
    {
      ...parseResults(
        "jest",
        JSON.stringify({
          testResults: [
            {
              assertionResults: [
                { fullName: "suite works", status: "passed" },
                { fullName: "suite later", status: "pending" },
              ],
            },
          ],
        }),
      ),
    },
    { "suite works": "pass", "suite later": "skip" },
  );
});
test("native pytest JUnit preserves failures, skips and infrastructure errors", () => {
  const xml =
    '<testsuites><testsuite><testcase classname="test_mod" name="good"/><testcase classname="test_mod" name="bad"><failure>oops</failure></testcase><testcase classname="test_mod" name="later"><skipped/></testcase><testcase classname="test_mod" name="broken"><error/></testcase></testsuite></testsuites>';
  assert.deepEqual(
    { ...parseResults("junit", xml) },
    {
      "test_mod::good": "pass",
      "test_mod::bad": "fail",
      "test_mod::later": "skip",
      "test_mod::broken": "error",
    },
  );
  assert.throws(() => parseResults("junit", "<!DOCTYPE x><testsuite/>"));
});
test("native Go JSON and stable Rust libtest reporters", () => {
  assert.deepEqual(
    {
      ...parseResults(
        "go",
        '{"Action":"run","Package":"pkg","Test":"TestA"}\n{"Action":"pass","Package":"pkg","Test":"TestA"}\n{"Action":"pass","Package":"pkg"}',
      ),
    },
    { "pkg/TestA": "pass" },
  );
  assert.deepEqual(
    {
      ...parseResults(
        "rust",
        "running 2 tests\ntest tests::ok ... ok\ntest tests::bad ... FAILED",
      ),
    },
    { "tests::ok": "pass", "tests::bad": "fail" },
  );
});
test("secret patterns redact without retaining credentials", () => {
  const s = "token=very-private-value Bearer abcd-secret";
  const r = redact(s);
  assert.ok(r.replacements >= 2);
  assert.ok(!r.text.includes("very-private-value"));
  assert.ok(!r.text.includes("abcd-secret"));
});
test("report escapes untrusted HTML and rejects malformed results", async () => {
  const r = await evaluate(example, "run", { cmd: "true" });
  r.taskId = "<script>alert(1)</script>";
  assert.ok(!report([r], "html").includes("<script>"));
  assert.ok(report([r], "html").includes("&lt;script&gt;"));
  assert.throws(() => report([{ verdict: "PASS" }], "markdown"));
});
test("discovery ignores empty directories", async () => {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-pack-"));
  try {
    await mkdir(join(root, "empty"));
    assert.deepEqual(await discover(root), []);
  } finally {
    await rm(root, { recursive: true });
  }
});

test("reporter identities and framework runtime errors fail closed", () => {
  assert.throws(() => parseResults("go", '{"Action":"pass","Test":"TestA"}'));
  assert.throws(() =>
    parseResults("junit", '<testsuite><testcase classname="x"/></testsuite>'),
  );
  assert.throws(() =>
    parseResults(
      "jest",
      JSON.stringify({
        numRuntimeErrorTestSuites: 1,
        testResults: [
          { assertionResults: [{ fullName: "a", status: "failed" }] },
        ],
      }),
    ),
  );
});
test("subprocess output preserves UTF-8 split across chunks", async () => {
  const r = await execute(
    [
      "node",
      "-e",
      "process.stdout.write(Buffer.from([0xc3]));setTimeout(()=>process.stdout.write(Buffer.from([0xa9])),20)",
    ],
    { cwd: process.cwd() },
  );
  assert.equal(r.stdout, "é");
});

test("patch-created symlinks are rejected before gold execution", async () =>
  fixture(async (dir) => {
    await writeFile(
      join(dir, "solution/gold.patch"),
      "diff --git a/link b/link\nnew file mode 120000\n--- /dev/null\n+++ b/link\n@@ -0,0 +1 @@\n+/tmp\n",
    );
    await seal(dir);
    const result = await evaluate(dir, "validate");
    assert.equal(result.verdict, "ERROR");
    assert.match(result.message, /symlinks/);
  }));
