import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir, homedir } from "node:os";
import { join } from "node:path";
import { execute } from "../src/process.js";
import { parseResults } from "../src/reporters.js";
const enabled = process.env.SPEC2EVAL_NATIVE_TESTS === "1";
async function scratch(fn: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-native-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
test(
  "Native pytest JUnit preserves real assertion outcomes",
  { skip: !enabled },
  async () =>
    scratch(async (root) => {
      await writeFile(
        join(root, "test_example.py"),
        "def test_good():\n    assert 1 == 1\ndef test_bug():\n    assert 1 == 2\n",
      );
      const r = await execute(
        ["python3", "-m", "pytest", "-q", "--junitxml=results.xml"],
        { cwd: root },
      );
      assert.equal(r.exitCode, 1, r.stderr);
      const parsed = parseResults(
        "junit",
        await readFile(join(root, "results.xml"), "utf8"),
      );
      assert.equal(parsed["test_example::test_good"], "pass");
      assert.equal(parsed["test_example::test_bug"], "fail");
    }),
);
test(
  "Native go test JSON preserves real assertion outcomes",
  { skip: !enabled },
  async () =>
    scratch(async (root) => {
      await writeFile(
        join(root, "go.mod"),
        "module example.test/spec2eval\n\ngo 1.22\n",
      );
      await writeFile(
        join(root, "example_test.go"),
        'package example\nimport "testing"\nfunc TestGood(t *testing.T) {}\nfunc TestBug(t *testing.T) { t.Fatal("expected failure") }\n',
      );
      const r = await execute(["go", "test", "-json", "./..."], {
        cwd: root,
        timeoutMs: 120000,
      });
      assert.equal(r.exitCode, 1, r.stderr);
      const parsed = parseResults("go", r.stdout);
      assert.equal(parsed["example.test/spec2eval/TestGood"], "pass");
      assert.equal(parsed["example.test/spec2eval/TestBug"], "fail");
    }),
);
test(
  "Native stable cargo test preserves real assertion outcomes",
  { skip: !enabled },
  async () =>
    scratch(async (root) => {
      await mkdir(join(root, "src"));
      await writeFile(
        join(root, "Cargo.toml"),
        '[package]\nname = "spec2eval-native"\nversion = "0.1.0"\nedition = "2021"\n',
      );
      await writeFile(
        join(root, "src/lib.rs"),
        "#[test]\nfn good() { assert_eq!(1,1); }\n#[test]\nfn bug() { assert_eq!(1,2); }\n",
      );
      // Rustup needs its installed toolchain, but the task workspace owns Cargo's cache.
      const env: Record<string, string> = {
        RUSTUP_HOME: process.env.RUSTUP_HOME ?? join(homedir(), ".rustup"),
      };
      const r = await execute(
        ["cargo", "test", "--offline", "--", "--color", "never"],
        { cwd: root, timeoutMs: 120000, env },
      );
      assert.equal(r.exitCode, 101, r.stderr);
      const parsed = parseResults("rust", r.stdout);
      assert.equal(parsed.good, "pass");
      assert.equal(parsed.bug, "fail");
    }),
);
