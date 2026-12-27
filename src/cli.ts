#!/usr/bin/env node
import { Command } from "commander";
import { lstat, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { init, fromTape, fromGit } from "./generators.js";
import { discover, seal } from "./files.js";
import { batch } from "./runner.js";
import { report, measurementLabel } from "./report.js";
import { assessPerformance } from "./performance.js";
import { writeRunTrace } from "./measurements.js";
import { redact } from "./redact.js";
import { experimentCommands } from "./commands.js";
import { readinessCommands } from "./readiness-commands.js";
import { loadRun, runResults } from "./experiments.js";
import { VERSION } from "./version.js";
import { z } from "zod";
import { taskSchema } from "./schema.js";

const cli = new Command()
  .name("spec2eval")
  .description("Sealed coding evaluation tasks from real failures")
  .version(VERSION);
cli
  .configureOutput({
    writeErr: (s) => {
      if (!process.argv.includes("--json")) process.stderr.write(s);
    },
  })
  .exitOverride();
const output = (data: unknown, json: boolean): void => {
  process.stdout.write(
    json
      ? JSON.stringify(data, null, 2) + "\n"
      : typeof data === "string"
        ? data + "\n"
        : JSON.stringify(data, null, 2) + "\n",
  );
};
readinessCommands(cli, output);
cli
  .command("init")
  .argument("[dir]", "New task directory", "my-task")
  .option("--json", "Machine-readable output")
  .action(async (dir: string, o: { json?: boolean }) => {
    await init(dir);
    output({ created: resolve(dir), status: "draft" }, !!o.json);
  });
cli
  .command("from-tape")
  .argument("<tape>")
  .requiredOption("--out <dir>")
  .option("--json")
  .action(async (path: string, o: { out: string; json?: boolean }) => {
    await fromTape(path, o.out);
    output({ created: resolve(o.out), status: "draft" }, !!o.json);
  });
cli
  .command("from-git")
  .argument("<repo>")
  .requiredOption("--commit <sha>")
  .option(
    "--test-path <paths...>",
    "Additional exact changed file paths to classify as tests",
  )
  .option("--test-command <json>", "Test command as a JSON argv array")
  .option("--reporter <name>", "json, jest, junit, go, or rust")
  .option("--result-file <path>", "Native reporter output path")
  .requiredOption("--out <dir>")
  .option("--json")
  .action(
    async (
      repo: string,
      o: {
        commit: string;
        out: string;
        json?: boolean;
        testPath?: string[];
        testCommand?: string;
        reporter?: string;
        resultFile?: string;
      },
    ) => {
      const grading = taskSchema.shape.grading.shape;
      await fromGit(repo, o.commit, o.out, {
        ...(o.testPath
          ? { testPaths: z.array(z.string()).parse(o.testPath) }
          : {}),
        ...(o.testCommand
          ? {
              testCommand: grading.testCommand.parse(JSON.parse(o.testCommand)),
            }
          : {}),
        ...(o.reporter ? { reporter: grading.reporter.parse(o.reporter) } : {}),
        ...(o.resultFile
          ? { resultFile: grading.resultFile.parse(o.resultFile) }
          : {}),
      });
      output({ created: resolve(o.out), status: "draft" }, !!o.json);
    },
  );
cli
  .command("seal")
  .argument("<dir>")
  .description(
    "Explicitly accept reviewed task content and rebuild its integrity manifest",
  )
  .option("--json")
  .action(async (dir: string, o: { json?: boolean }) => {
    const t = await seal(dir);
    output(
      {
        taskId: t.metadata.id,
        definition: t.integrity.definition,
        status: t.status,
      },
      !!o.json,
    );
  });
for (const mode of ["validate", "run"] as const) {
  const command = cli
    .command(mode)
    .argument("<dir>")
    .option("--json")
    .option("--out <file>", "Save JSON results")
    .option(
      "--docker",
      "Use network-disabled containers; missing images may be pulled",
    )
    .option(
      "--external-oracle",
      "Opt-in controller assertions for the four Node starters",
    )
    .option(
      "--offline-only",
      "Require Docker, local fixtures, and preloaded images; no paid API access",
    )
    .option(
      "--measure-memory",
      "Measure Linux local command maximum RSS with GNU Time",
    )
    .option(
      "--sandbox-runtime <name>",
      "runc or installed runsc; requires Docker",
    )
    .option("--concurrency <n>", "Maximum simultaneous tasks", "1")
    .option("--timeout <ms>", "Override per-command timeout");
  if (mode === "run")
    command.requiredOption(
      "--cmd <command>",
      "Agent shell command; executed inside candidate workspace",
    );
  command.action(
    async (
      dir: string,
      o: {
        cmd?: string;
        json?: boolean;
        out?: string;
        docker?: boolean;
        offlineOnly?: boolean;
        measureMemory?: boolean;
        externalOracle?: boolean;
        sandboxRuntime?: string;
        concurrency: string;
        timeout?: string;
      },
    ) => {
      if (o.sandboxRuntime && !["runc", "runsc"].includes(o.sandboxRuntime))
        throw new Error("Unknown sandbox runtime");
      const dirs = await discover(resolve(dir));
      if (!dirs.length) throw new Error("No tasks discovered");
      const timeoutMs = o.timeout ? Number(o.timeout) : undefined;
      if (
        timeoutMs !== undefined &&
        (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 3600000)
      )
        throw new Error("Timeout must be 100–3600000 ms");
      const results = await batch(
        dirs,
        mode,
        {
          ...(o.cmd ? { cmd: o.cmd } : {}),
          ...(o.docker ? { docker: true } : {}),
          ...(o.offlineOnly ? { offlineOnly: true } : {}),
          ...(o.measureMemory ? { measureMemory: true } : {}),
          ...(o.externalOracle ? { externalOracle: true } : {}),
          ...(o.sandboxRuntime
            ? { sandboxRuntime: o.sandboxRuntime as "runc" | "runsc" }
            : {}),
          ...(timeoutMs ? { timeoutMs } : {}),
        },
        Number(o.concurrency),
      );
      if (o.out) {
        await writeFile(o.out, JSON.stringify(results, null, 2) + "\n");
        if (mode === "run")
          await writeRunTrace(
            `${o.out}.trace.jsonl`,
            results.map((result) => ({ result })),
          );
      }
      output(
        o.json
          ? results
          : results
              .map(
                (r) =>
                  `${r.verdict.padEnd(14)} ${r.taskId} (${r.durationMs} ms) — ${r.message}; ${measurementLabel(r)}`,
              )
              .join("\n"),
        !!o.json,
      );
      if (results.some((r) => r.verdict !== "PASS")) process.exitCode = 1;
    },
  );
}
cli
  .command("report")
  .argument("<results>")
  .option("--format <format>", "markdown or html", "markdown")
  .option("--out <file>")
  .option("--json")
  .action(
    async (
      path: string,
      o: { format: string; out?: string; json?: boolean },
    ) => {
      if (o.format !== "markdown" && o.format !== "html")
        throw new Error("Format must be markdown or html");
      let results: unknown;
      if ((await lstat(path)).isDirectory()) {
        const saved = await loadRun(path);
        if (!saved.complete)
          throw new Error(
            "Experiment is incomplete; resume before rendering its final report",
          );
        results = runResults(saved);
      } else results = JSON.parse(await readFile(path, "utf8"));
      const content = report(results, o.format);
      if (o.out) await writeFile(o.out, content);
      output(o.json ? { format: o.format, content } : content, !!o.json);
    },
  );
cli
  .command("assess")
  .description(
    "Check saved run measurements against explicit limits without changing verdicts",
  )
  .argument("<results>")
  .requiredOption("--policy <file>", "Strict JSON performance policy")
  .option("--out <file>")
  .option("--json")
  .action(
    async (
      path: string,
      o: { policy: string; out?: string; json?: boolean },
    ) => {
      let results: unknown;
      if ((await lstat(path)).isDirectory()) {
        const saved = await loadRun(path);
        if (!saved.complete)
          throw new Error(
            "Experiment is incomplete; resume before assessing performance",
          );
        results = runResults(saved);
      } else results = JSON.parse(await readFile(path, "utf8"));
      const assessment = assessPerformance(
        results,
        JSON.parse(await readFile(o.policy, "utf8")),
      );
      if (o.out)
        await writeFile(o.out, JSON.stringify(assessment, null, 2) + "\n", {
          flag: "wx",
        });
      output(assessment, !!o.json);
      if (!assessment.passed) process.exitCode = 1;
    },
  );
experimentCommands(cli, output);
try {
  await cli.parseAsync();
} catch (error) {
  const e = error as Error & { code?: string; exitCode?: number };
  if (e.code === "commander.helpDisplayed" || e.code === "commander.version")
    process.exitCode = 0;
  else {
    const message = redact(e.message).text;
    if (process.argv.includes("--json")) output({ error: message }, true);
    else process.stderr.write(`Error: ${message}\n`);
    process.exitCode = e.exitCode || 1;
  }
}
