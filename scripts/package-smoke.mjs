import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const packed = JSON.parse(
  execFileSync("npm", ["pack", "--json"], { cwd: root, encoding: "utf8" }),
);
if (
  packed[0].files.some(({ path }) => /(?:^|\/)__pycache__\/|\.pyc$/.test(path))
)
  throw new Error("Package must not contain machine-generated Python bytecode");
const temporary = await mkdtemp(join(tmpdir(), "spec2eval-package-"));
try {
  execFileSync(
    "npm",
    [
      "install",
      "--ignore-scripts",
      "--prefer-offline",
      "--no-audit",
      "--no-fund",
      join(root, packed[0].filename),
    ],
    { cwd: temporary, stdio: "inherit" },
  );
  const pkg = join(temporary, "node_modules/spec2eval");
  execFileSync(
    process.execPath,
    ["--test", join(pkg, "scripts/test-pilot-profile.mjs")],
    { cwd: pkg, stdio: "inherit" },
  );
  execFileSync("python3", [join(pkg, "scripts/local-pilot/test_adapter.py")], {
    cwd: pkg,
    stdio: "inherit",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
  });
  execFileSync(
    process.execPath,
    [join(pkg, "dist/cli.js"), "validate", join(pkg, "examples/tasks")],
    { cwd: temporary, stdio: "inherit" },
  );
  const pilot = spawnSync(
    process.execPath,
    [
      join(pkg, "dist/cli.js"),
      "validate",
      join(pkg, "pilot/more-itertools"),
      "--concurrency",
      "3",
      "--json",
    ],
    { cwd: temporary, encoding: "utf8" },
  );
  assert.equal(pilot.status, 0, pilot.stderr || pilot.stdout);
  const results = JSON.parse(pilot.stdout);
  assert.equal(results.length, 10);
  for (const result of results) {
    assert.equal(result.verdict, "PASS", JSON.stringify(result));
  }
  console.log("Packaged authored corpus: 10 PASS; CLI exits 0");
  execFileSync(
    process.execPath,
    [
      join(pkg, "dist/cli.js"),
      "doctor",
      "--profiles",
      join(pkg, "examples/agents/profiles.yaml"),
      "--agent",
      "demo-fixer",
      "--smoke",
    ],
    { cwd: temporary, stdio: "inherit" },
  );
} finally {
  await rm(temporary, { recursive: true, force: true });
}
