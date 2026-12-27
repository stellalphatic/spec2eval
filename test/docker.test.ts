import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { evaluate, batch } from "../src/runner.js";
import { discover } from "../src/files.js";
const enabled = process.env.SPEC2EVAL_DOCKER_TESTS === "1";
const example = resolve("examples/tasks/pagination-cursor");
test(
  "Docker: all five baseline/gold contracts",
  { skip: !enabled },
  async () => {
    for (const r of await batch(
      await discover("examples/tasks"),
      "validate",
      { docker: true },
      2,
    ))
      assert.equal(r.verdict, "PASS", JSON.stringify(r));
  },
);
test(
  "Docker: agent can edit source and pass in a separate verifier",
  { skip: !enabled },
  async () => {
    const r = await evaluate(example, "run", {
      docker: true,
      offlineOnly: true,
      cmd: `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`,
    });
    assert.equal(r.verdict, "PASS", JSON.stringify(r));
    assert.equal(r.measurements!.sandbox, "docker-runc");
    assert.equal(r.measurements!.offlineOnly, true);
    assert.ok(
      r.measurements!.commands.every(
        (c) => c.oomKilled === false && c.containerExitCode === 0,
      ),
    );
    assert.ok(r.measurements!.image);
  },
);
test(
  "Docker: protected verification is read-only and host pack is absent",
  { skip: !enabled },
  async () => {
    const r = await evaluate(example, "run", {
      docker: true,
      cmd: `test ! -e '${example}/solution/gold.patch' && test ! -e verify/test.mjs && test ! -e /var/run/docker.sock && test "$(id -u)" != 0 && ! touch verify/new-file`,
    });
    assert.equal(r.exitCode, 0, JSON.stringify(r));
    assert.equal(r.verdict, "FAIL", JSON.stringify(r));
  },
);

test(
  "Docker: command failure, timeout and OOM preserve runtime evidence",
  { skip: !enabled },
  async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { dockerExecute } = await import("../src/process.js");
    const workspace = await mkdtemp(
      join(tmpdir(), "spec2eval-docker-measure-"),
    );
    const image =
      "python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76";
    try {
      const failure = await dockerExecute({
        image,
        workspace,
        timeoutMs: 30000,
        argv: ["python3", "-c", "raise SystemExit(7)"],
      });
      assert.equal(failure.exitCode, 7);
      assert.equal(failure.containerExitCode, 7);
      assert.equal(failure.oomKilled, false);
      const timeout = await dockerExecute({
        image,
        workspace,
        timeoutMs: 1000,
        argv: ["python3", "-c", "import time; time.sleep(30)"],
      });
      assert.equal(timeout.timedOut, true);
      // The client was killed; a still-running container has no terminal evidence.
      assert.equal(timeout.containerExitCode, null);
      assert.equal(timeout.oomKilled, null);
      const oom = await dockerExecute({
        image,
        workspace,
        timeoutMs: 30000,
        argv: ["python3", "-c", "x = bytearray(2 * 1024 * 1024 * 1024)"],
      });
      assert.equal(oom.timedOut, false);
      assert.equal(oom.oomKilled, true);
      assert.equal(oom.containerExitCode, 137);
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  },
);

test(
  "Docker: an unavailable requested runsc runtime fails without runc fallback",
  { skip: !enabled },
  async (t) => {
    const { execute } = await import("../src/process.js");
    const info = await execute(
      ["docker", "info", "--format", "{{json .Runtimes}}"],
      { cwd: process.cwd() },
    );
    assert.equal(info.exitCode, 0, info.stderr);
    if (Object.hasOwn(JSON.parse(info.stdout), "runsc")) {
      t.skip("runsc is installed; this check specifically covers its absence");
      return;
    }
    const r = await evaluate(example, "run", {
      docker: true,
      sandboxRuntime: "runsc",
      cmd: "true",
    });
    assert.equal(r.verdict, "ERROR");
    assert.equal(r.measurements!.sandbox, "docker-runsc");
    assert.equal(r.measurements!.phases.agent, null);
    assert.ok(
      r.measurements!.commands.every((c) => c.containerExitCode === null),
    );
  },
);

test(
  "Docker: inspection failure leaves evidence null, preserves exit and still removes container",
  { skip: !enabled },
  async () => {
    const { mkdtemp, writeFile, readFile, rm } =
      await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { dockerExecute, execute } = await import("../src/process.js");
    const workspace = await mkdtemp(
      join(tmpdir(), "spec2eval-inspect-failure-"),
    );
    const oldPath = process.env.PATH;
    try {
      const located = await execute(["sh", "-c", "command -v docker"], {
        cwd: workspace,
      });
      assert.equal(located.exitCode, 0);
      const docker = located.stdout.trim();
      const log = join(workspace, "calls.jsonl");
      // Only inspection is fault-injected. Run/removal use the actual daemon.
      await writeFile(
        join(workspace, "docker"),
        `#!${process.execPath}
const fs = require('fs'), cp = require('child_process');
const args = process.argv.slice(2);
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + '\\n');
if (args[0] === 'inspect') process.exit(1);
const r = cp.spawnSync(${JSON.stringify(docker)}, args, { stdio: 'inherit' });
process.exit(r.status ?? 1);
`,
        { mode: 0o700 },
      );
      process.env.PATH = `${workspace}:${oldPath}`;
      const r = await dockerExecute({
        image:
          "python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76",
        workspace,
        timeoutMs: 30000,
        argv: ["python3", "-c", "raise SystemExit(7)"],
      });
      assert.equal(r.exitCode, 7);
      assert.equal(r.oomKilled, null);
      assert.equal(r.containerExitCode, null);
      const calls: string[][] = (await readFile(log, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.deepEqual(
        calls.map((args) => args[0]),
        ["run", "inspect", "rm"],
      );
      const name = calls[0]![calls[0]!.indexOf("--name") + 1]!;
      assert.equal(calls[1]!.at(-1), name);
      assert.equal(calls[2]!.at(-1), name);
      const gone = await execute([docker, "inspect", name], { cwd: workspace });
      assert.notEqual(gone.exitCode, 0);
    } finally {
      if (oldPath === undefined) delete process.env.PATH;
      else process.env.PATH = oldPath;
      await rm(workspace, { recursive: true, force: true });
    }
  },
);

test(
  "Docker offline-only refuses missing images without pulling",
  { skip: !enabled },
  async () => {
    const { mkdtemp, rm } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { join } = await import("node:path");
    const { randomUUID } = await import("node:crypto");
    const { dockerExecute } = await import("../src/process.js");
    const workspace = await mkdtemp(join(tmpdir(), "spec2eval-offline-"));
    try {
      const r = await dockerExecute({
        workspace,
        image: `spec2eval-missing-${randomUUID()}:absent`,
        argv: ["true"],
        offlineOnly: true,
        timeoutMs: 10000,
      });
      assert.notEqual(r.exitCode, 0);
      assert.equal(r.timedOut, false);
      assert.match(r.stderr, /No such image/);
      assert.doesNotMatch(
        r.stderr,
        /Pulling|pull access denied|Unable to find image.*locally/,
      );
    } finally {
      await rm(workspace, { recursive: true, force: true });
    }
  },
);
