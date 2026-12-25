import { z } from "zod";
import { resultSchema } from "./schema.js";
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
/** Render validated results without trusting model-generated HTML or Markdown. */
export function report(input: unknown, format: "markdown" | "html"): string {
  const results = z.array(resultSchema).min(1).parse(input),
    passed = results.filter((r) => r.verdict === "PASS").length,
    total = results.reduce((n, r) => n + r.durationMs, 0);
  if (format === "markdown")
    return `# Spec2Eval results\n\n${passed}/${results.length} passed. Total task time: ${(total / 1000).toFixed(2)} s. Cost: not reported.\n\n| Task | Verdict | Duration (ms) | Changed files |\n| --- | --- | ---: | ---: |\n${results.map((r) => `| ${escapeMarkdown(r.taskId)} | ${r.verdict} | ${r.durationMs} | ${r.modifiedFiles.length} |`).join("\n")}\n\nSingle-attempt outcomes; these are not pass@k estimates.\n`;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Spec2Eval results</title><style>body{font:16px system-ui;max-width:960px;margin:4rem auto;padding:0 1rem;color:#182435}table{border-collapse:collapse;width:100%}td,th{padding:12px;text-align:left;border-bottom:1px solid #ddd}th{background:#eef3f8}</style><h1>Spec2Eval results</h1><p>${passed}/${results.length} passed · ${(total / 1000).toFixed(2)} seconds · Cost not reported</p><table><thead><tr><th>Task</th><th>Verdict</th><th>Duration (ms)</th><th>Changed files</th></tr></thead><tbody>${results.map((r) => `<tr><td>${escapeHtml(r.taskId)}</td><td>${r.verdict}</td><td>${r.durationMs}</td><td>${r.modifiedFiles.length}</td></tr>`).join("")}</tbody></table><p>Single-attempt outcomes; not pass@k estimates.</p></html>\n`;
}
