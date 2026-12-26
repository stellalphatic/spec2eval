import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, readdir, appendFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { resultSchema, type EvalResult } from "../src/schema.js";
import {
  newMeasurements,
  observeProcess,
  writeRunTrace,
  MAX_TRACE_BYTES,
  MAX_TRACE_RECORD_BYTES,
} from "../src/measurements.js";
import { evaluate } from "../src/runner.js";
import { execute } from "../src/process.js";
import { report, summarize } from "../src/report.js";
import { copyTree, seal } from "../src/files.js";

const example = resolve("examples/tasks/pagination-cursor");
const fix = `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`;
const legacy = (): EvalResult => ({
  taskId: "example",
  verdict: "FAIL",
  durationMs: 12,
  exitCode: 1,
  modifiedFiles: [],
  diffSummary: "",
  costUsd: null,
  runtime: "node22",
  message: "private message",
  tests: { bug: "fail" },
});
async function scratch(fn: (root: string) => Promise<void>): Promise<void> {
  const root = await mkdtemp(join(tmpdir(), "spec2eval-measurements-"));
  try {
    await fn(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test("legacy results remain readable; optional measurements stay strict and nullable", () => {
  const r = legacy();
  assert.deepEqual(resultSchema.parse(r), r);
  assert.match(report([r], "markdown"), /Sandbox: unknown/);
  assert.match(report([r], "html"), /setup: unknown/);
  r.measurements = newMeasurements(false);
  assert.deepEqual(resultSchema.parse(r), r);
  for (const extra of [
    { unexpected: true },
    { stdoutBytes: -1 },
    { peakMemoryBytes: 1 },
    { phases: { ...r.measurements.phases, extra: 1 } },
  ]) {
    assert.equal(
      resultSchema.safeParse({
        ...r,
        measurements: { ...r.measurements, ...extra },
      }).success,
      false,
    );
  }
  assert.equal(summarize([r]).p95DurationMs, 12);
  assert.equal(summarize([r]).costReportedAttempts, 0);
  assert.match(report([r], "markdown"), /Cost: not reported/);
  assert.equal(r.costUsd, null);
});

test("requesting a container runtime without Docker fails before execution", async () => {
  const r = await evaluate(example, "run", {
    cmd: fix,
    sandboxRuntime: "runsc",
  });
  assert.equal(r.verdict, "ERROR");
  assert.match(r.message, /requires Docker/);
  assert.deepEqual(r.measurements!.phases, {
    setup: null,
    agent: null,
    grade: null,
  });
  assert.equal(r.measurements!.stdoutBytes, null);
});

test("controller counts bytes rather than decoded characters", async () => {
  const r = await execute(
    ["node", "-e", "process.stdout.write('é');process.stderr.write('🙂')"],
    { cwd: process.cwd() },
  );
  assert.equal(r.stdoutBytes, 2);
  assert.equal(r.stderrBytes, 4);
});

test("local fix records phases and identities without claiming container evidence", async () => {
  const r = await evaluate(example, "run", { cmd: fix });
  assert.equal(r.verdict, "PASS", r.message);
  resultSchema.parse(r);
  const m = r.measurements!;
  assert.equal(m.sandbox, "local");
  assert.match(m.taskDefinition!, /^[a-f0-9]{64}$/);
  assert.ok(m.baseline);
  assert.equal(m.image, null);
  assert.equal(m.peakMemoryBytes, null);
  for (const phase of ["setup", "agent", "grade"] as const)
    assert.ok(m.phases[phase]! > 0);
  assert.ok(m.stdoutBytes! > 0);
  assert.ok(
    m.commands.every(
      (c) => c.oomKilled === null && c.containerExitCode === null,
    ),
  );
  assert.match(report([r], "html"), /Sandbox: local/);
  assert.match(report([r], "markdown"), /agent: [\d.]+ ms/);
});

test("timeout and output overflow retain their verdicts and controller evidence", async () => {
  const timeout = await evaluate(example, "run", {
    cmd: "sleep 5",
    agentTimeoutMs: 100,
  });
  assert.equal(timeout.verdict, "TIMEOUT");
  assert.equal(timeout.measurements!.timedOut, true);
  assert.equal(timeout.measurements!.phases.grade, null);
  const overflow = await evaluate(example, "run", {
    cmd: `node -e "process.stdout.write('x'.repeat(4*1024*1024))"`,
  });
  assert.equal(overflow.verdict, "ERROR");
  assert.equal(overflow.measurements!.outputOverflow, true);
  assert.ok(overflow.measurements!.stdoutBytes! > 2 * 1024 * 1024);
});

test("cancelled commands that never started leave phase times unknown", async () => {
  const r = await evaluate(example, "run", {
    cmd: "true",
    signal: AbortSignal.abort(),
  });
  assert.equal(r.verdict, "ERROR");
  assert.equal(r.measurements!.cancelled, true);
  assert.deepEqual(r.measurements!.phases, {
    setup: null,
    agent: null,
    grade: null,
  });
  assert.equal(r.measurements!.stdoutBytes, null);
});

test("unknown command bytes stay unknown and command records are bounded", () => {
  const m = newMeasurements(false);
  observeProcess(m, "setup", 1);
  const r = {
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    overflow: false,
    durationMs: 2,
    stdoutBytes: 0,
    stderrBytes: 0,
    oomKilled: true,
    containerExitCode: 137,
  };
  for (let i = 0; i < 70; i++) observeProcess(m, "agent", 2, r);
  assert.equal(m.stdoutBytes, null);
  assert.equal(m.phases.agent, 140);
  assert.equal(m.commands.length, 64);
  assert.equal(m.commandsTruncated, true);
  assert.ok(
    m.commands.every(
      (c) => c.oomKilled === null && c.containerExitCode === null,
    ),
  );
});

test("traces exclude private command output, hidden bodies, gold patches and redact metadata", async () =>
  scratch(async (root) => {
    const task = join(root, "task");
    await copyTree(example, task);
    const hidden = "HIDDEN_BODY_MUST_NOT_BE_STORED";
    await appendFile(
      join(task, "verify/test.mjs"),
      `\nconsole.log('${hidden}');\n`,
    );
    await seal(task);
    const secret = "github_pat_not_a_real_credential_for_test";
    const r = await evaluate(task, "run", {
      cmd: `${fix}; printf '${secret}'`,
    });
    assert.equal(r.verdict, "PASS", r.message);
    r.modifiedFiles.push(`logs/${secret}.txt`);
    r.measurements!.source = {
      kind: "agenttape",
      reference: `tapes/${secret}.json`,
      contextDigest: null,
    };
    const path = join(root, "results.json.trace.jsonl");
    await writeRunTrace(path, [{ result: r }]);
    const raw = await readFile(path, "utf8");
    assert.ok(!raw.includes(secret));
    assert.ok(!raw.includes(hidden));
    assert.ok(
      !raw.includes(await readFile(join(task, "solution/gold.patch"), "utf8")),
    );
    assert.ok(
      !raw.includes(await readFile(join(task, "verify/test.mjs"), "utf8")),
    );
    assert.ok(!raw.includes("cursor + 1"));
    assert.ok(raw.includes("[REDACTED]"));
    const entry = JSON.parse(raw.split("\n")[0]!);
    assert.equal(entry.outputIncluded, false);
    assert.equal(entry.source.kind, "agenttape");
    assert.ok(entry.stdoutBytes > secret.length);
    assert.ok(
      entry.tests.some((t: { id: string }) => t.id === "next-page-no-gap"),
    );
  }));

test("trace record and file caps report truncation, preserve unknowns and clean failed writes", async () =>
  scratch(async (root) => {
    const r = legacy();
    r.modifiedFiles = Array.from(
      { length: 200 },
      (_, i) => `${i}-${"x".repeat(800)}`,
    );
    r.tests = Object.fromEntries(r.modifiedFiles.map((id) => [id, "fail"]));
    const path = join(root, "trace.jsonl");
    const regular = legacy();
    regular.modifiedFiles = Array.from(
      { length: 64 },
      (_, i) => `${i}-${"y".repeat(500)}`,
    );
    await writeRunTrace(path, [
      { result: r },
      ...Array.from({ length: 150 }, () => ({ result: regular })),
    ]);
    const raw = await readFile(path, "utf8");
    assert.ok(Buffer.byteLength(raw) <= MAX_TRACE_BYTES);
    const lines = raw.trim().split("\n");
    assert.ok(
      lines.every(
        (line) => Buffer.byteLength(line) + 1 <= MAX_TRACE_RECORD_BYTES,
      ),
    );
    const summary = JSON.parse(lines.at(-1)!);
    assert.equal(summary.truncated, true);
    assert.ok(summary.recordsOmitted > 0);
    const first = JSON.parse(lines[0]!);
    assert.equal(first.stdoutBytes, null);
    assert.equal(first.sandbox, null);
    assert.equal(first.truncated, true);
    function* broken() {
      yield { result: r };
      throw new Error("failed input");
    }
    await assert.rejects(
      writeRunTrace(join(root, "broken.jsonl"), broken()),
      /failed input/,
    );
    assert.deepEqual(await readdir(root), ["trace.jsonl"]);
  }));

test("run CLI persists traces and preserves non-PASS exit code; check emits no trace", async () =>
  scratch(async (root) => {
    const cli = resolve("dist/cli.js");
    for (const [cmd, expected] of [
      [fix, 0],
      ["true", 1],
      ["sleep 5", 1],
    ] as const) {
      const out = join(root, `results-${expected}-${cmd.length}.json`);
      const r = await execute(
        [
          "node",
          cli,
          "run",
          example,
          "--cmd",
          cmd,
          "--timeout",
          "1000",
          "--out",
          out,
          "--json",
        ],
        { cwd: root, timeoutMs: 30000 },
      );
      assert.equal(r.exitCode, expected, r.stderr);
      const results = JSON.parse(r.stdout);
      assert.equal(results[0].measurements.sandbox, "local");
      if (cmd === "sleep 5") assert.equal(results[0].verdict, "TIMEOUT");
      const trace = JSON.parse(
        (await readFile(`${out}.trace.jsonl`, "utf8")).split("\n")[0]!,
      );
      assert.equal(trace.verdict, results[0].verdict);
      assert.equal(trace.timedOut, results[0].measurements.timedOut);
    }
    const before = await readdir(root);
    const check = await execute(["node", cli, "check", example, "--json"], {
      cwd: root,
    });
    assert.equal(check.exitCode, 0, check.stderr);
    assert.deepEqual(await readdir(root), before);
  }));
