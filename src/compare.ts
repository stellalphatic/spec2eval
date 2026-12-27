import { loadRun, type SavedRun } from "./experiments.js";
import { canonical } from "./files.js";
import { summarize, type ReportSummary } from "./report.js";

export interface TaskComparison {
  taskId: string;
  taskVersion: string;
  beforePasses: number;
  afterPasses: number;
  attempts: number;
  beforeRate: number;
  afterRate: number;
  invalidAttempts: number;
  outcome:
    | "newly-solved"
    | "improved"
    | "regressed"
    | "unchanged-pass"
    | "unchanged-failure"
    | "unchanged-mixed"
    | "inconclusive";
}
export interface Comparison {
  before: { runId: string; agent: string; summary: ReportSummary };
  after: { runId: string; agent: string; summary: ReportSummary };
  tasks: TaskComparison[];
  regressions: number;
  newlySolved: number;
  invalidAttempts: number;
  costDeltaUsd: number | null;
  warnings: string[];
}
/** Compare complete paired attempts; never silently compare changed task versions. */
export function compareRuns(before: SavedRun, after: SavedRun): Comparison {
  if (!before.complete || !after.complete)
    throw new Error(
      "Comparison requires complete runs; resume unfinished experiments first",
    );
  if (
    before.manifest.attemptsPerTask !== after.manifest.attemptsPerTask ||
    before.manifest.seed !== after.manifest.seed
  )
    throw new Error(
      "Comparison requires equal attempt counts and seed schedules",
    );
  const left = new Map(before.manifest.tasks.map((t) => [t.id, t.version]));
  if (
    left.size !== after.manifest.tasks.length ||
    after.manifest.tasks.some((t) => left.get(t.id) !== t.version)
  )
    throw new Error(
      "Task sets or versions differ; rerun both configurations on the same task packs",
    );
  const beforeSummary = summarize(before.attempts.map((a) => a.result)),
    afterSummary = summarize(after.attempts.map((a) => a.result));
  const invalid = (r: string): boolean =>
    r === "ERROR" || r === "CHEAT_DETECTED";
  const group = (run: SavedRun) => {
    const map = new Map<string, SavedRun["attempts"]>();
    for (const a of run.attempts) {
      const list = map.get(a.result.taskId) ?? [];
      list.push(a);
      map.set(a.result.taskId, list);
    }
    return map;
  };
  const groupedBefore = group(before),
    groupedAfter = group(after);
  const tasks: TaskComparison[] = before.manifest.tasks.map((t) => {
    const b = groupedBefore.get(t.id) ?? [],
      a = groupedAfter.get(t.id) ?? [];
    const beforePasses = b.filter((x) => x.result.verdict === "PASS").length,
      afterPasses = a.filter((x) => x.result.verdict === "PASS").length;
    const invalidAttempts = [...b, ...a].filter((x) =>
      invalid(x.result.verdict),
    ).length;
    const outcome: TaskComparison["outcome"] = invalidAttempts
      ? "inconclusive"
      : afterPasses < beforePasses
        ? "regressed"
        : afterPasses > beforePasses
          ? beforePasses === 0
            ? "newly-solved"
            : "improved"
          : beforePasses === 0
            ? "unchanged-failure"
            : beforePasses === b.length
              ? "unchanged-pass"
              : "unchanged-mixed";
    return {
      taskId: t.id,
      taskVersion: t.version,
      beforePasses,
      afterPasses,
      attempts: b.length,
      beforeRate: beforePasses / b.length,
      afterRate: afterPasses / a.length,
      invalidAttempts,
      outcome,
    };
  });
  const warnings = [
    "Observed rates describe these attempts, not statistical significance. Requested seeds are reproducible only if the agent honors SPEC2EVAL_SEED.",
    "Reported costs are agent-supplied, not independently billed usage, even when every attempt reports a cost.",
  ];
  if (
    canonical(before.manifest.controller) !==
    canonical(after.manifest.controller)
  )
    warnings.push("Controller runtimes differ between runs.");
  if (before.manifest.spec2evalVersion !== after.manifest.spec2evalVersion)
    warnings.push("Spec2Eval versions differ between runs.");
  if (before.manifest.concurrency !== after.manifest.concurrency)
    warnings.push("Concurrency differs; latency is not directly comparable.");
  if (!!before.manifest.measureMemory !== !!after.manifest.measureMemory)
    warnings.push(
      "Memory collection settings differ; latency includes different instrumentation overhead.",
    );
  const drivers = (run: SavedRun): string =>
    canonical(
      [
        ...new Set(
          run.attempts.map((a) => a.result.measurements?.sandbox ?? "unknown"),
        ),
      ].sort(),
    );
  if (
    before.attempts.some((a) => !a.result.measurements) ||
    after.attempts.some((a) => !a.result.measurements)
  )
    warnings.push(
      "Sandbox measurement coverage is incomplete; observed drivers are unknown for some attempts.",
    );
  if (
    drivers(before) !== drivers(after) ||
    before.manifest.docker !== after.manifest.docker ||
    before.manifest.sandboxRuntime !== after.manifest.sandboxRuntime
  )
    warnings.push(
      "Sandbox modes or runtimes differ; isolation and timing are not directly comparable.",
    );
  if (
    before.manifest.agent.profile.maxCostUsd !==
      after.manifest.agent.profile.maxCostUsd ||
    before.manifest.agent.profile.timeoutMs !==
      after.manifest.agent.profile.timeoutMs
  )
    warnings.push("Agent timeout or budget settings differ.");
  const runtimes = (run: SavedRun): string =>
    canonical([...new Set(run.attempts.map((a) => a.result.runtime))].sort());
  if (runtimes(before) !== runtimes(after))
    warnings.push("Observed task runtimes differ between runs.");
  const fullCost =
    beforeSummary.costReportedAttempts === beforeSummary.attempts &&
    afterSummary.costReportedAttempts === afterSummary.attempts;
  if (!fullCost)
    warnings.push(
      "Cost coverage is incomplete; the cost delta is unknown. Reported costs are supplied by agents, not independently billed usage.",
    );
  return {
    before: {
      runId: before.manifest.id,
      agent: before.manifest.agent.name,
      summary: beforeSummary,
    },
    after: {
      runId: after.manifest.id,
      agent: after.manifest.agent.name,
      summary: afterSummary,
    },
    tasks,
    regressions: tasks.filter((t) => t.outcome === "regressed").length,
    newlySolved: tasks.filter((t) => t.outcome === "newly-solved").length,
    invalidAttempts: tasks.reduce((n, t) => n + t.invalidAttempts, 0),
    costDeltaUsd: fullCost
      ? afterSummary.knownCostUsd - beforeSummary.knownCostUsd
      : null,
    warnings,
  };
}
export async function compareDirectories(
  before: string,
  after: string,
): Promise<Comparison> {
  return compareRuns(await loadRun(before), await loadRun(after));
}
const html = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ]!,
  );
const md = (s: string): string =>
  html(s)
    .replace(/[|\\`[\]*_]/g, "\\$&")
    .replace(/[\r\n]/g, " ");
export function comparisonReport(
  c: Comparison,
  format: "markdown" | "html",
): string {
  const summary = `${c.newlySolved} newly solved tasks; ${c.regressions} regressed tasks; ${c.invalidAttempts} invalid attempts.`;
  const timing = `Total task time: ${c.before.summary.totalDurationMs} → ${c.after.summary.totalDurationMs} ms. p50: ${c.before.summary.p50DurationMs} → ${c.after.summary.p50DurationMs} ms. p95: ${c.before.summary.p95DurationMs} → ${c.after.summary.p95DurationMs} ms.`;
  const costs = `Reported cost: $${c.before.summary.knownCostUsd.toFixed(4)} (${c.before.summary.costReportedAttempts}/${c.before.summary.attempts} attempts) → $${c.after.summary.knownCostUsd.toFixed(4)} (${c.after.summary.costReportedAttempts}/${c.after.summary.attempts} attempts). Delta: ${c.costDeltaUsd === null ? "unknown" : `$${c.costDeltaUsd.toFixed(4)}`}.`;
  if (format === "markdown")
    return `# Spec2Eval comparison\n\n${md(c.before.agent)} → ${md(c.after.agent)}\n\n${summary}\n\n${timing}\n\n${costs}\n\n| Task | Before | After | Outcome |\n| --- | --- | --- | --- |\n${c.tasks.map((t) => `| ${md(t.taskId)} | ${t.beforePasses}/${t.attempts} | ${t.afterPasses}/${t.attempts} | ${t.outcome} |`).join("\n")}\n\n${c.warnings.map((w) => `- ${md(w)}`).join("\n")}\n`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Spec2Eval comparison</title><style>body{font:16px system-ui;max-width:1100px;margin:40px auto;padding:0 20px;color:#17243a}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:12px;border-bottom:1px solid #ddd}th{background:#f0f4f8}</style></head><body><h1>Spec2Eval comparison</h1><p>${html(c.before.agent)} → ${html(c.after.agent)}</p><p>${summary}</p><p>${timing}</p><p>${costs}</p><table><thead><tr><th>Task</th><th>Before</th><th>After</th><th>Outcome</th></tr></thead><tbody>${c.tasks.map((t) => `<tr><td>${html(t.taskId)}</td><td>${t.beforePasses}/${t.attempts}</td><td>${t.afterPasses}/${t.attempts}</td><td>${t.outcome}</td></tr>`).join("")}</tbody></table><ul>${c.warnings.map((w) => `<li>${html(w)}</li>`).join("")}</ul></body></html>\n`;
}
