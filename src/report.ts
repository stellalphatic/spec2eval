import { createHash } from "node:crypto";
import { dashboardScript, dashboardControls } from "./dashboard.js";
import { z } from "zod";
import { resultSchema, type EvalResult, type Verdict } from "./schema.js";
const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const escapeMarkdown = (s: string): string =>
  escapeHtml(s)
    .replace(/[|\\`[\]*_]/g, "\\$&")
    .replace(/[\r\n]/g, " ");
const resultList = z.array(resultSchema).min(1);
export interface ReportSummary {
  attempts: number;
  verdicts: Record<Verdict, number>;
  totalDurationMs: number;
  p50DurationMs: number;
  p95DurationMs: number;
  knownCostUsd: number;
  costReportedAttempts: number;
  modifiedFileCount: number;
}
/** Aggregate attempts without treating missing costs as zero or estimating pass@k. */
export function summarize(input: unknown): ReportSummary {
  const results = resultList.parse(input),
    durations = results.map((r) => r.durationMs).sort((a, b) => a - b);
  const summary: ReportSummary = {
    attempts: results.length,
    verdicts: { PASS: 0, FAIL: 0, TIMEOUT: 0, ERROR: 0, CHEAT_DETECTED: 0 },
    totalDurationMs: 0,
    p50DurationMs: durations[Math.ceil(results.length * 0.5) - 1]!,
    p95DurationMs: durations[Math.ceil(results.length * 0.95) - 1]!,
    knownCostUsd: 0,
    costReportedAttempts: 0,
    modifiedFileCount: 0,
  };
  for (const r of results) {
    summary.verdicts[r.verdict]++;
    summary.totalDurationMs += r.durationMs;
    summary.modifiedFileCount += r.modifiedFiles.length;
    if (r.costUsd !== null) {
      summary.costReportedAttempts++;
      summary.knownCostUsd += r.costUsd;
    }
  }
  return summary;
}
function costLabel(s: ReportSummary): string {
  return s.costReportedAttempts === 0
    ? "not reported"
    : `$${s.knownCostUsd.toFixed(4)} reported for ${s.costReportedAttempts}/${s.attempts} attempts${s.costReportedAttempts < s.attempts ? " (partial total)" : ""}`;
}
function testCounts(r: EvalResult): string {
  const statuses = Object.values(r.tests);
  return `${statuses.filter((s) => s === "pass").length}/${statuses.length} passing`;
}
export function measurementLabel(r: EvalResult): string {
  const m = r.measurements;
  const phase = (key: "setup" | "agent" | "grade"): string =>
    m?.phases[key] == null ? "unknown" : `${m.phases[key].toFixed(2)} ms`;
  return `Sandbox: ${m?.sandbox ?? "unknown"}; offline-only: ${m?.offlineOnly ?? "unknown"}; setup: ${phase("setup")}; agent: ${phase("agent")}; grade: ${phase("grade")}; stdout: ${m?.stdoutBytes ?? "unknown"} bytes; stderr: ${m?.stderrBytes ?? "unknown"} bytes; max RSS: ${m?.peakMemoryBytes ?? "unknown"} bytes (${m?.memoryMethod ?? "unknown method"})`;
}
/** Render validated results without trusting model-generated HTML or Markdown. */
export function report(input: unknown, format: "markdown" | "html"): string {
  const results = resultList.parse(input),
    summary = summarize(results);
  const headline = `${summary.verdicts.PASS}/${summary.attempts} attempts passed. Total task time: ${(summary.totalDurationMs / 1000).toFixed(2)} s.`;
  const latency = `Latency (nearest-rank): p50 ${summary.p50DurationMs} ms; p95 ${summary.p95DurationMs} ms.`;
  const verdicts = Object.entries(summary.verdicts)
    .map(([v, n]) => `${v}: ${n}`)
    .join(" · ");
  if (format === "markdown")
    return `# Spec2Eval results\n\n${headline}\n\n${latency}\n\n${verdicts}\n\nCost: ${costLabel(summary)}.\n\n| Task | Verdict | Duration (ms) | Tests | Changed files |\n| --- | --- | ---: | --- | ---: |\n${results.map((r) => `| ${escapeMarkdown(r.taskId)} | ${r.verdict} | ${r.durationMs} | ${testCounts(r)} | ${r.modifiedFiles.length} |`).join("\n")}\n\n## Attempt details\n\n${results.map((r) => `- **${escapeMarkdown(r.taskId)}**: ${escapeMarkdown(r.message)}. ${escapeMarkdown(measurementLabel(r))}. Exit: ${r.exitCode === null ? "unavailable" : r.exitCode}. Diff: ${escapeMarkdown(r.diffSummary || "none")}.`).join("\n")}\n\nSingle-attempt outcomes; these are not pass@k estimates. Infrastructure errors and timeouts remain visible. Total task time is summed duration, not batch wall time.\n`;
  const scriptHash = createHash("sha256")
    .update(dashboardScript)
    .digest("base64");
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'sha256-${scriptHash}'; base-uri 'none'; form-action 'none'"><title>Spec2Eval results</title><style>body{font:16px system-ui;max-width:1100px;margin:4rem auto;padding:0 1rem;color:#182435}table{border-collapse:collapse;width:100%}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}th{background:#eef3f8}details{margin:1rem 0;padding:1rem;background:#f5f7fa}code{overflow-wrap:anywhere}.table-wrap{overflow-x:auto}</style><main><h1>Spec2Eval results</h1><p>${headline}</p><p>${latency}</p><p>${verdicts}</p><p>Cost: ${costLabel(summary)}</p>${dashboardControls}<div class="table-wrap"><table><caption>All recorded attempts, including infrastructure outcomes</caption><thead><tr><th scope="col">Task</th><th scope="col">Verdict</th><th scope="col">Duration (ms)</th><th scope="col">Sandbox</th><th scope="col">Phases / evidence</th><th scope="col">Tests</th><th scope="col">Changed files</th></tr></thead><tbody id="attempts">${results.map((r) => `<tr data-task="${escapeHtml(r.taskId)}" data-verdict="${r.verdict}" data-driver="${r.measurements?.sandbox ?? "unknown"}" data-duration="${r.durationMs}"><td>${escapeHtml(r.taskId)}</td><td>${r.verdict}</td><td>${r.durationMs}</td><td>${r.measurements?.sandbox ?? "unknown"}</td><td>${escapeHtml(measurementLabel(r))}</td><td>${testCounts(r)}</td><td>${r.modifiedFiles.length}</td></tr>`).join("")}</tbody></table></div><h2>Attempt details</h2>${results.map((r) => `<details><summary>${escapeHtml(r.taskId)} — ${r.verdict}</summary><p>${escapeHtml(r.message)}</p><p>Exit: ${r.exitCode === null ? "unavailable" : r.exitCode}. ${escapeHtml(r.diffSummary || "No source diff recorded.")}</p><p>Runtime: <code>${escapeHtml(r.runtime)}</code></p><p>${escapeHtml(measurementLabel(r))}</p><ul>${r.modifiedFiles.map((f) => `<li><code>${escapeHtml(f)}</code></li>`).join("")}</ul></details>`).join("")}<p>Single-attempt outcomes; not pass@k estimates. Total task time is summed duration, not batch wall time.</p></main><script type="text/javascript">${dashboardScript}</script></html>\n`;
}
