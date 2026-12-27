import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { copyTree, loadTask } from "../src/files.js";
import { execute } from "../src/process.js";

const mutations = {
  "mi-empty-interleave": [
    [
      "wrong empty result",
      "test_more.mi.interleave_evenly = lambda *a, **k: iter([1])",
      "fail",
    ],
    [
      "unexpected runtime error",
      "test_more.mi.interleave_evenly = crash",
      "error",
    ],
  ],
  "mi-falsey-exception": [
    [
      "ignore custom exception",
      "test_more.mi.one = default_error\ntest_more.mi.only = default_error",
      "fail",
    ],
    [
      "unexpected runtime error",
      "test_more.mi.one = crash\ntest_more.mi.only = crash",
      "error",
    ],
  ],
  "mi-large-range": [
    [
      "all ranges equal",
      "test_more.mi.numeric_range.__eq__ = lambda *a: True",
      "fail",
    ],
    [
      "constant hash",
      "test_more.mi.numeric_range.__hash__ = lambda *a: 0",
      "fail",
    ],
    [
      "unexpected equality error",
      "test_more.mi.numeric_range.__eq__ = crash",
      "error",
    ],
    [
      "unexpected hashing error",
      "test_more.mi.numeric_range.__hash__ = crash",
      "error",
    ],
  ],
} as const;

for (const [id, cases] of Object.entries(mutations)) {
  test(`authored corpus contract rejects mutants and preserves errors: ${id}`, async () => {
    const dir = join("pilot/more-itertools", id);
    const task = await loadTask(dir);
    const root = await mkdtemp(join(tmpdir(), "spec2eval-authored-"));
    try {
      await copyTree(join(dir, "fixture"), root);
      await copyTree(join(dir, "verify"), join(root, "verify"));
      const original = await readFile(
        join(root, "verify/test_more.py"),
        "utf8",
      );
      const patch = join(dir, "provenance/test-authoring.patch");
      await writeFile(join(root, "authoring.patch"), await readFile(patch));
      // Reversibility proves provenance contains the complete test-only delta.
      let applied = await execute(
        ["git", "apply", "--reverse", "authoring.patch"],
        { cwd: root },
      );
      assert.equal(applied.exitCode, 0, applied.stderr);
      applied = await execute(["git", "apply", "authoring.patch"], {
        cwd: root,
      });
      assert.equal(applied.exitCode, 0, applied.stderr);
      assert.equal(
        await readFile(join(root, "verify/test_more.py"), "utf8"),
        original,
      );
      const harness = (
        await readFile(join(dir, "verify/run.py"), "utf8")
      ).split("suite =")[0]!;
      async function observe(code: string) {
        await writeFile(
          join(root, "verify/probe.py"),
          harness +
            `
def crash(*a, **k): raise RuntimeError('unexpected infrastructure failure')
def default_error(*a, **k): raise k.get('too_long') or k.get('too_short') or ValueError('ignored custom exception')
${code}
suite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromName(name) for name in ${JSON.stringify(task.grading.failToPass)})
r = Results()
suite.run(r)
print(json.dumps(r.outcomes))
`,
        );
        const result = await execute(["python3", "-B", "verify/probe.py"], {
          cwd: root,
        });
        assert.equal(result.exitCode, 0, result.stderr);
        return JSON.parse(result.stdout) as Record<string, string>;
      }
      const baseline = await observe("");
      assert.deepEqual(
        Object.keys(baseline).sort(),
        [...task.grading.failToPass].sort(),
      );
      assert.ok(
        Object.values(baseline).every((status) => status === "fail"),
        JSON.stringify(baseline),
      );
      await writeFile(
        join(root, "gold.patch"),
        await readFile(join(dir, "solution/gold.patch")),
      );
      applied = await execute(["git", "apply", "gold.patch"], { cwd: root });
      assert.equal(applied.exitCode, 0, applied.stderr);
      const gold = await observe("");
      assert.ok(
        Object.values(gold).every((status) => status === "pass"),
        JSON.stringify(gold),
      );
      for (const [label, code, status] of cases) {
        const outcomes = await observe(code);
        assert.ok(
          Object.values(outcomes).includes(status),
          `${label}: ${JSON.stringify(outcomes)}`,
        );
        if (status === "fail")
          assert.ok(
            !Object.values(outcomes).includes("error"),
            `${label}: ${JSON.stringify(outcomes)}`,
          );
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
}
