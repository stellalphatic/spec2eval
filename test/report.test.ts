import test from "node:test";
import assert from "node:assert/strict";
import { report, summarize } from "../src/report.js";
import type { EvalResult, Verdict } from "../src/schema.js";
const result = (
  verdict: Verdict,
  durationMs: number,
  costUsd: number | null = null,
): EvalResult => ({
  taskId: "example",
  verdict,
  durationMs,
  exitCode: 0,
  modifiedFiles: ["source.ts"],
  diffSummary: "1 modified",
  costUsd,
  runtime: "node22",
  message: "Done",
  tests: { bug: "pass" },
});
test("report summary counts all verdicts with nearest-rank percentiles", () => {
  const summary = summarize([
    result("PASS", 10),
    result("FAIL", 20),
    result("TIMEOUT", 30),
    result("ERROR", 40),
    result("CHEAT_DETECTED", 50),
  ]);
  assert.deepEqual(summary.verdicts, {
    PASS: 1,
    FAIL: 1,
    TIMEOUT: 1,
    ERROR: 1,
    CHEAT_DETECTED: 1,
  });
  assert.equal(summary.p50DurationMs, 30);
  assert.equal(summary.p95DurationMs, 50);
  assert.equal(summary.totalDurationMs, 150);
  assert.equal(summary.modifiedFileCount, 5);
});
test("partial costs are explicit and missing cost never becomes zero", () => {
  const values = [result("PASS", 10, 0.25), result("FAIL", 20)];
  assert.equal(summarize(values).knownCostUsd, 0.25);
  assert.match(report(values, "markdown"), /partial total/);
  assert.match(report([result("FAIL", 20)], "html"), /Cost: not reported/);
});
test("reports escape every user-controlled detail and markdown cell", () => {
  const r = result("ERROR", 10);
  r.taskId = "a|b\n[click](javascript:alert(1))";
  r.message = "<img src=x onerror=alert(1)>";
  r.runtime = "<script>bad()</script>";
  r.modifiedFiles = ["</code><script>bad()</script>"];
  const html = report([r], "html");
  assert.ok(!html.includes("<script>"));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;img"));
  const md = report([r], "markdown");
  assert.ok(md.includes("a\\|b"));
  assert.ok(!md.includes("[click]"));
});
test("empty or non-finite result sets are rejected", () => {
  assert.throws(() => summarize([]));
  assert.throws(() => summarize([result("PASS", Number.NaN)]));
});
