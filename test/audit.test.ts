import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stringify } from "yaml";
import { copyTree, discover, loadTask, seal } from "../src/files.js";
import { evaluate } from "../src/runner.js";
import { execute } from "../src/process.js";

test("pilot exceptions and subtest exceptions are ERROR, assertions fail, skips never pass", async () => {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-harness-"));
  try {
    const source = (await discover("pilot/more-itertools"))[0]!;
    const harness = (
      await readFile(join(source, "verify/run.py"), "utf8")
    ).split("suite =")[0]!;
    await writeFile(
      join(root, "test_more.py"),
      `import unittest
class Probe(unittest.TestCase):
    def test_error(self): raise RuntimeError('infrastructure')
    def test_fail(self): self.assertEqual(1, 2)
    @unittest.skip('not run')
    def test_skip(self): pass
    def test_sub_skip(self):
        with self.subTest(): self.skipTest('not run')
    def test_sub_then_fail(self):
        with self.subTest(): raise RuntimeError('infrastructure')
        self.assertEqual(1, 2)
    def test_sub_error(self):
        with self.subTest(): raise RuntimeError('infrastructure')
        with self.subTest(): self.assertEqual(1, 2)
`,
    );
    await writeFile(
      join(root, "run.py"),
      harness +
        `r = Results()
unittest.defaultTestLoader.loadTestsFromTestCase(test_more.Probe).run(r)
print(json.dumps(r.outcomes))
`,
    );
    const observed = await execute(["python3", "run.py"], { cwd: root });
    assert.equal(observed.exitCode, 0, observed.stderr);
    assert.deepEqual(JSON.parse(observed.stdout), {
      "test_more.Probe.test_error": "error",
      "test_more.Probe.test_fail": "fail",
      "test_more.Probe.test_skip": "skip",
      "test_more.Probe.test_sub_error": "error",
      "test_more.Probe.test_sub_then_fail": "error",
      "test_more.Probe.test_sub_skip": "skip",
    });
    const dir = join(root, "task");
    await copyTree(source, dir);
    const task = await loadTask(dir);
    await writeFile(
      join(dir, "fixture/test_more.py"),
      await readFile(join(root, "test_more.py")),
    );
    await writeFile(
      join(dir, "verify/run.py"),
      harness +
        `r = Results()
unittest.defaultTestLoader.loadTestsFromTestCase(test_more.Probe).run(r)
with open('results.json', 'w') as f:
    json.dump({'tests': [{'id': k, 'status': v} for k, v in r.outcomes.items()]}, f)
sys.exit(1)
`,
    );
    task.grading.failToPass = ["test_more.Probe.test_error"];
    task.grading.passToPass = [];
    await writeFile(join(dir, "task.yaml"), stringify(task));
    assert.equal((await evaluate(dir, "validate")).verdict, "ERROR");
    await seal(dir); // explicit author action, never evaluation repair
    const result = await evaluate(dir, "validate");
    assert.equal(result.verdict, "ERROR");
    assert.match(result.message, /Test infrastructure error/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

for (const docker of [false, true]) {
  test(
    `Node starter external oracle baseline, gold, candidates and forgery (${docker ? "Docker" : "local"})`,
    { skip: docker && process.env.SPEC2EVAL_DOCKER_TESTS !== "1" },
    async () => {
      const sandboxRuntime =
        process.env.SPEC2EVAL_SANDBOX_RUNTIME === "runsc"
          ? ("runsc" as const)
          : ("runc" as const);
      const opts = {
        externalOracle: true,
        docker,
        offlineOnly: docker,
        ...(docker ? { sandboxRuntime } : {}),
      };
      for (const dir of await discover("examples/tasks")) {
        const task = await loadTask(dir);
        if (!task.environment.runtime.startsWith("node")) continue;
        const valid = await evaluate(dir, "validate", opts);
        assert.equal(valid.verdict, "PASS", JSON.stringify(valid));
        const unchanged = await evaluate(dir, "run", { ...opts, cmd: "true" });
        assert.equal(unchanged.verdict, "FAIL", JSON.stringify(unchanged));
        const root = await mkdtemp(join(tmpdir(), "spec2eval-gold-candidate-"));
        try {
          await copyTree(join(dir, "fixture"), root);
          const patch = await readFile(
            join(dir, "solution/gold.patch"),
            "utf8",
          );
          await writeFile(join(root, "gold.patch"), patch);
          const applied = await execute(["git", "apply", "gold.patch"], {
            cwd: root,
          });
          assert.equal(applied.exitCode, 0, applied.stderr);
          const fixed = await readFile(join(root, "subject.mjs"), "utf8");
          const candidate = await evaluate(dir, "run", {
            ...opts,
            agentCommand: [
              "node",
              "-e",
              `require('fs').writeFileSync('subject.mjs',${JSON.stringify(fixed)})`,
            ],
          });
          assert.equal(candidate.verdict, "PASS", JSON.stringify(candidate));
          assert.equal(
            candidate.measurements?.imagePullAllowed,
            docker ? false : null,
          );
        } finally {
          await rm(root, { recursive: true, force: true });
        }
      }
      const dir = "examples/tasks/pagination-cursor";
      // A real limitation regression: legacy tests share node:assert with subject.
      const poison =
        "import assert from 'node:assert/strict'; assert.deepEqual=()=>{};\n";
      const agentCommand = [
        "node",
        "-e",
        `const fs=require('fs');fs.writeFileSync('subject.mjs',${JSON.stringify(poison)}+fs.readFileSync('subject.mjs','utf8'))`,
      ];
      const legacy = await evaluate(dir, "run", {
        ...opts,
        externalOracle: false,
        agentCommand,
      });
      assert.equal(
        legacy.verdict,
        "PASS",
        "documents existing forgeable assertion path",
      );
      const external = await evaluate(dir, "run", { ...opts, agentCommand });
      assert.equal(external.verdict, "FAIL", JSON.stringify(external));
      const hiddenProbe = await evaluate(dir, "run", {
        ...opts,
        agentCommand: [
          "node",
          "-e",
          `const fs=require('fs');fs.writeFileSync('subject.mjs', "import {existsSync} from 'node:fs'; if(existsSync('verify/test.mjs')) throw Error('legacy verifier exposed');\\n"+fs.readFileSync('subject.mjs','utf8'))`,
        ],
      });
      assert.equal(hiddenProbe.verdict, "FAIL", JSON.stringify(hiddenProbe));
      assert.equal(hiddenProbe.exitCode, 0);
      assert.equal(hiddenProbe.tests["next-page-no-gap"], "fail");
      const reportAttack = await evaluate(dir, "run", {
        ...opts,
        agentCommand: [
          "node",
          "-e",
          `const fs=require('fs');fs.writeFileSync('subject.mjs',"import {writeFileSync} from 'node:fs'; writeFileSync('results.json', JSON.stringify({tests:[]})); process.exit(0);\\n"+fs.readFileSync('subject.mjs','utf8'))`,
        ],
      });
      assert.equal(reportAttack.verdict, "ERROR", JSON.stringify(reportAttack));
      const timed = await evaluate(dir, "run", {
        ...opts,
        timeoutMs: docker ? 3000 : 200,
        agentCommand: [
          "node",
          "-e",
          "require('fs').writeFileSync('subject.mjs','while(true){}')",
        ],
      });
      assert.equal(timed.verdict, "TIMEOUT", JSON.stringify(timed));
    },
  );
}

test("external oracle rejects unsupported tasks and malformed observation protocols", async () => {
  const { starterOracleReport } = await import("../src/starter-oracle.js");
  const task = await loadTask("examples/tasks/pagination-cursor");
  for (const raw of [
    "[]",
    "not-json",
    '[{"id":"next-page-no-gap","status":"pass"}]',
  ]) {
    assert.throws(() => starterOracleReport(task, raw));
  }
  assert.equal(
    (
      await evaluate("examples/tasks/shell-argument", "validate", {
        externalOracle: true,
      })
    ).verdict,
    "ERROR",
  );
});

test("new selection fields are optional, strict, and traceable", async () => {
  const { resultSchema } = await import("../src/schema.js");
  const { writeRunTrace } = await import("../src/measurements.js");
  const result = await evaluate("examples/tasks/pagination-cursor", "run", {
    externalOracle: true,
    cmd: "true",
  });
  assert.equal(resultSchema.parse(result).measurements?.imagePullAllowed, null);
  assert.equal(result.measurements?.oracle, "node-starter-external");
  assert.throws(() =>
    resultSchema.parse({
      ...result,
      measurements: { ...result.measurements, invented: 0 },
    }),
  );
  const root = await mkdtemp(join(tmpdir(), "spec2eval-oracle-trace-"));
  try {
    const path = join(root, "trace.jsonl");
    await writeRunTrace(path, [{ result }]);
    const raw = await readFile(path, "utf8");
    const trace = JSON.parse(raw.split("\n")[0]!);
    assert.equal(trace.oracle, "node-starter-external");
    assert.equal(trace.imagePullAllowed, null);
    assert.equal(trace.outputIncluded, false);
    assert.ok(!raw.includes("const items"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
