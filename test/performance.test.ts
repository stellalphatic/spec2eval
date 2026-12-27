import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import { mkdtemp, writeFile, rm, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import {
  assessPerformance,
  performancePolicySchema,
} from "../src/performance.js";
import { execute } from "../src/process.js";
import { evaluate } from "../src/runner.js";
import {
  newMeasurements,
  observeProcess,
  writeRunTrace,
} from "../src/measurements.js";
import { report } from "../src/report.js";
import { dashboardScript } from "../src/dashboard.js";
import { resultSchema, type EvalResult } from "../src/schema.js";
const result = (): EvalResult => ({
  taskId: "example",
  verdict: "PASS",
  durationMs: 12,
  exitCode: 0,
  modifiedFiles: [],
  diffSummary: "",
  costUsd: null,
  runtime: "node",
  message: "",
  tests: { bug: "pass" },
});

test("performance limits retain functional failure and reject unknown evidence", () => {
  const r = result();
  assert.equal(
    assessPerformance([r], { schemaVersion: 1, maxDurationMs: 12 }).passed,
    true,
  );
  assert.equal(
    assessPerformance([r], { schemaVersion: 1, maxDurationMs: 11 }).passed,
    false,
  );
  const unknown = assessPerformance([r], {
    schemaVersion: 1,
    maxAgentMs: 1000,
  });
  assert.equal(unknown.passed, false);
  assert.equal(unknown.attempts[0]!.status, "UNKNOWN");
  for (const verdict of [
    "FAIL",
    "ERROR",
    "TIMEOUT",
    "CHEAT_DETECTED",
  ] as const) {
    r.verdict = verdict;
    assert.equal(
      assessPerformance([r], { schemaVersion: 1, maxDurationMs: 1000 })
        .attempts[0]!.status,
      "FAIL",
    );
    assert.equal(r.verdict, verdict);
  }
  for (const policy of [
    { schemaVersion: 1 },
    { schemaVersion: 1, maxDurationMs: -1 },
    { schemaVersion: 1, maxDurationMs: 10, other: 1 },
    { schemaVersion: 1, maxPeakMemoryBytes: 100 },
  ])
    assert.equal(performancePolicySchema.safeParse(policy).success, false);
});

test("RSS requires explicit scope and missing command evidence invalidates aggregate", () => {
  const r = result();
  r.measurements = newMeasurements(false);
  observeProcess(r.measurements, "agent", 12, {
    exitCode: 0,
    stdout: "",
    stderr: "",
    timedOut: false,
    overflow: false,
    durationMs: 12,
    peakMemoryBytes: 4096,
    memoryMethod: "linux-gnu-time-maxrss",
  });
  assert.equal(resultSchema.parse(r).measurements?.peakMemoryBytes, 4096);
  const policy = {
    schemaVersion: 1,
    maxPeakMemoryBytes: 4096,
    memoryMethod: "linux-gnu-time-maxrss",
  };
  assert.equal(assessPerformance([r], policy).passed, true);
  observeProcess(r.measurements, "grade", 1);
  assert.equal(r.measurements.peakMemoryBytes, null);
  assert.equal(assessPerformance([r], policy).passed, false);
});

test(
  "actual Linux RSS is collected; timeout evidence stays unknown",
  { skip: process.platform !== "linux" },
  async () => {
    const p = await execute(
      [
        process.execPath,
        "-e",
        "const b=Buffer.alloc(32*1024*1024,1); console.log(b.length)",
      ],
      { cwd: process.cwd(), measureMemory: true },
    );
    assert.equal(p.exitCode, 0, p.stderr);
    assert.equal(p.memoryMethod, "linux-gnu-time-maxrss");
    assert.ok(p.peakMemoryBytes! >= 32 * 1024 * 1024);
    const timeout = await execute(
      [process.execPath, "-e", "setInterval(()=>{},1000)"],
      { cwd: process.cwd(), measureMemory: true, timeoutMs: 100 },
    );
    assert.equal(timeout.timedOut, true);
    assert.equal(timeout.peakMemoryBytes, null);
  },
);

test("offline-only fails before local commands or credential-bearing Docker setup", async () => {
  const task = resolve("examples/tasks/pagination-cursor");
  for (const opts of [
    { offlineOnly: true, cmd: "touch SHOULD_NOT_RUN" },
    {
      offlineOnly: true,
      docker: true,
      cmd: "true",
      agentEnv: { API_KEY: "private" },
    },
  ]) {
    const r = await evaluate(task, "run", opts);
    assert.equal(r.verdict, "ERROR");
    assert.equal(r.measurements?.commands.length, 0);
    assert.match(r.message, /requires Docker|forbids credentials/);
  }
});

test("assessment CLI exits 1 on missing metrics and never rewrites source results", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec2eval-policy-"));
  try {
    const data = JSON.stringify([result()]);
    await writeFile(join(dir, "results.json"), data);
    await writeFile(
      join(dir, "policy.json"),
      JSON.stringify({ schemaVersion: 1, maxAgentMs: 100 }),
    );
    const p = await execute(
      [
        process.execPath,
        resolve("dist/cli.js"),
        "assess",
        join(dir, "results.json"),
        "--policy",
        join(dir, "policy.json"),
        "--json",
      ],
      { cwd: dir },
    );
    assert.equal(p.exitCode, 1, p.stderr);
    assert.equal(JSON.parse(p.stdout).attempts[0].status, "UNKNOWN");
    assert.equal(await readFile(join(dir, "results.json"), "utf8"), data);
    const r = result();
    r.measurements = newMeasurements(false);
    await writeRunTrace(join(dir, "trace"), [{ result: r }]);
    assert.equal(
      JSON.parse((await readFile(join(dir, "trace"), "utf8")).split("\n")[0]!)
        .peakMemoryBytes,
      null,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("dashboard filters/sorts without changing all-attempt statistics or executing result strings", () => {
  const controls = Object.fromEntries(
    [
      "task-filter",
      "verdict-filter",
      "driver-filter",
      "duration-order",
      "visible-count",
    ].map((id) => [
      id,
      {
        value:
          id === "task-filter"
            ? ""
            : id === "duration-order"
              ? "original"
              : "all",
        textContent: "",
        listeners: {} as Record<string, () => void>,
        addEventListener(event: string, fn: () => void) {
          this.listeners[event] = fn;
        },
      },
    ]),
  );
  const rows = [
    {
      dataset: {
        task: "alpha",
        verdict: "PASS",
        driver: "local",
        duration: "20",
      },
      hidden: false,
    },
    {
      dataset: {
        task: "beta",
        verdict: "FAIL",
        driver: "docker-runc",
        duration: "10",
      },
      hidden: false,
    },
  ];
  const body = {
    children: [...rows],
    appendChild(row: (typeof rows)[number]) {
      this.children = this.children.filter((r) => r !== row);
      this.children.push(row);
    },
  };
  runInNewContext(dashboardScript, {
    document: {
      getElementById: (id: string) => (id === "attempts" ? body : controls[id]),
    },
  });
  controls["duration-order"]!.value = "ascending";
  controls["duration-order"]!.listeners.change!();
  assert.equal(body.children[0]!.dataset.task, "beta");
  controls["verdict-filter"]!.value = "PASS";
  controls["verdict-filter"]!.listeners.change!();
  assert.equal(rows[1]!.hidden, true);
  assert.match(controls["visible-count"]!.textContent, /1 of 2/);
  controls["task-filter"]!.value = "missing";
  controls["task-filter"]!.listeners.input!();
  assert.ok(rows.every((r) => r.hidden));
  const r = result();
  r.taskId = '"><img src=x onerror=alert(1)>';
  r.message = "</script><script>bad()</script>";
  const html = report([r], "html");
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<script>bad"));
  assert.ok(
    html.includes(
      `script-src 'sha256-${createHash("sha256").update(dashboardScript).digest("base64")}'`,
    ),
  );
  assert.match(html, /default-src 'none'/);
});

test(
  "full local evaluation records scoped RSS and keeps the functional verdict",
  { skip: process.platform !== "linux" },
  async () => {
    const r = await evaluate(
      resolve("examples/tasks/pagination-cursor"),
      "run",
      {
        measureMemory: true,
        cmd: `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`,
      },
    );
    assert.equal(r.verdict, "PASS", r.message);
    assert.ok(r.measurements!.peakMemoryBytes! > 0);
    assert.equal(r.measurements!.memoryMethod, "linux-gnu-time-maxrss");
    assert.equal(resultSchema.parse(r).verdict, "PASS");
  },
);
