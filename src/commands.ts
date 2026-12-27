import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { Command } from "commander";
import { parse, stringify } from "yaml";
import { checkTask, discoverTests } from "./authoring.js";
import { compareDirectories, comparisonReport } from "./compare.js";
import { discover, loadTask } from "./files.js";
import { doctor, loadProfile, profilesSchema } from "./profiles.js";
import { experiment, resumeExperiment, type SavedRun } from "./experiments.js";
import { selectShard } from "./distribution.js";
import { redact } from "./redact.js";

type Output = (value: unknown, json: boolean) => void;
function integer(
  value: string,
  min: number,
  max: number,
  name: string,
): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`${name} must be ${min}–${max}`);
  return n;
}
async function cancellable<T>(
  fn: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const cancel = (): void => {
    controller.abort();
    process.exitCode = 130;
  };
  process.once("SIGINT", cancel);
  process.once("SIGTERM", cancel);
  try {
    return await fn(controller.signal);
  } finally {
    process.removeListener("SIGINT", cancel);
    process.removeListener("SIGTERM", cancel);
  }
}
function runSummary(run: SavedRun, dir: string): Record<string, unknown> {
  return {
    runId: run.manifest.id,
    directory: resolve(dir),
    complete: run.complete,
    completedAttempts: run.attempts.length,
    expectedAttempts: run.manifest.tasks.length * run.manifest.attemptsPerTask,
    passed: run.attempts.filter((a) => a.result.verdict === "PASS").length,
  };
}
export function experimentCommands(cli: Command, output: Output): void {
  const agents = cli
    .command("agent")
    .description("Create and inspect reusable agent profiles");
  agents
    .command("init")
    .argument("[file]", "YAML profile file", "spec2eval.agents.yaml")
    .option("--name <name>", "Profile name", "candidate")
    .option("--command <json>", "Installed agent command as a JSON argv array")
    .option(
      "--model <name>",
      "Pinned model identifier (metadata; command must apply it)",
    )
    .option("--env <names...>", "Credential variable names, never values")
    .option(
      "--input <paths...>",
      "Files to fingerprint relative to the profile",
    )
    .option("--json")
    .action(
      async (
        file: string,
        o: {
          json?: boolean;
          name: string;
          command?: string;
          model?: string;
          env?: string[];
          input?: string[];
        },
      ) => {
        const config = profilesSchema.parse({
          schemaVersion: 1,
          profiles: {
            [o.command ? o.name : "noop"]: {
              command: o.command
                ? JSON.parse(o.command)
                : ["node", "-e", "process.exit(0)"],
              ...(o.model ? { model: o.model } : {}),
              env: o.env ?? [],
              inputs: o.input ?? [],
            },
          },
        });
        if (redact(JSON.stringify(config)).replacements)
          throw new Error(
            "Profile contains secret-like literals; pass environment variable names instead",
          );
        await writeFile(file, stringify(config), { flag: "wx", mode: 0o600 });
        output(
          {
            created: resolve(file),
            message: o.command
              ? "Profile created. Run doctor before executing the agent; model metadata must also be applied by the command."
              : "Replace the no-op command with your configured agent; never put credentials in this file",
          },
          !!o.json,
        );
      },
    );
  agents
    .command("list")
    .option("--profiles <file>", "Profile file", "spec2eval.agents.yaml")
    .option("--json")
    .action(async (o: { profiles: string; json?: boolean }) => {
      const config = profilesSchema.parse(
        parse(await readFile(o.profiles, "utf8"), { maxAliasCount: 0 }),
      );
      output({ profiles: Object.keys(config.profiles).sort() }, !!o.json);
    });
  cli
    .command("doctor")
    .description(
      "Check agent configuration; --smoke executes the agent and may incur provider costs",
    )
    .requiredOption("--agent <name>")
    .option("--profiles <file>", "Profile file", "spec2eval.agents.yaml")
    .option("--smoke", "Ask the agent to complete a small TASK.md task")
    .option("--json")
    .action(
      async (o: {
        agent: string;
        profiles: string;
        smoke?: boolean;
        json?: boolean;
      }) => {
        const result = await doctor(
          await loadProfile(o.profiles, o.agent),
          !!o.smoke,
        );
        output(result, !!o.json);
        if (!result.ok) process.exitCode = 1;
      },
    );
  cli
    .command("check")
    .argument("<dir>")
    .description("Check task authoring without executing task code")
    .option("--json")
    .action(async (dir: string, o: { json?: boolean }) => {
      const dirs = await discover(resolve(dir));
      if (!dirs.length) throw new Error("No tasks discovered");
      const results = await Promise.all(dirs.map(checkTask));
      output(results, !!o.json);
      if (results.some((r) => !r.ok)) process.exitCode = 1;
    });
  cli
    .command("discover-tests")
    .argument("<dir>")
    .description(
      "Execute a reviewed, sealed draft and suggest exact baseline/gold test IDs",
    )
    .option("--docker")
    .option("--out <file>", "Save observations outside the task pack")
    .option("--json")
    .action(
      async (
        dir: string,
        o: { docker?: boolean; out?: string; json?: boolean },
      ) => {
        if (
          o.out &&
          (resolve(o.out) === resolve(dir) ||
            resolve(o.out).startsWith(resolve(dir) + "/"))
        )
          throw new Error(
            "Save discovery evidence outside the sealed task pack",
          );
        const result = await cancellable((signal) =>
          discoverTests(dir, { signal, ...(o.docker ? { docker: true } : {}) }),
        );
        if (o.out)
          await writeFile(o.out, JSON.stringify(result, null, 2) + "\n");
        output(result, !!o.json);
        if (
          result.evidence.verdict !== "PASS" ||
          !result.suggested.failToPass.length ||
          result.excluded.length
        )
          process.exitCode ||= 1;
      },
    );
  cli
    .command("experiment")
    .argument("<dir>")
    .description(
      "Validate tasks, run a named agent repeatedly, and save resumable results",
    )
    .requiredOption("--agent <name>")
    .requiredOption("--out <directory>")
    .option("--profiles <file>", "Profile file", "spec2eval.agents.yaml")
    .option(
      "--measure-memory",
      "Measure trusted Linux local commands with GNU Time",
    )
    .option("--offline-only", "Require offline Docker and a zero-dollar budget")
    .option("--attempts <n>", "Attempts per task", "1")
    .option("--concurrency <n>", "Parallel attempts", "1")
    .option("--seed <n>", "Requested seed schedule", "0")
    .option(
      "--max-run-cost-usd <amount>",
      "Scheduling cap; positive amounts require profile maxCostUsd, zero requires offline Docker",
    )
    .option(
      "--docker",
      "Run offline profile and verifier in separate containers",
    )
    .option(
      "--sandbox-runtime <name>",
      "runc or installed runsc; requires --docker",
    )
    .option("--shard <index/count>", "Run one deterministic whole-task shard")
    .option("--task <ids...>", "Select task IDs")
    .option("--json")
    .action(
      async (
        dir: string,
        o: {
          agent: string;
          out: string;
          profiles: string;
          attempts: string;
          concurrency: string;
          seed: string;
          maxRunCostUsd?: string;
          offlineOnly?: boolean;
          measureMemory?: boolean;
          docker?: boolean;
          sandboxRuntime?: string;
          shard?: string;
          task?: string[];
          json?: boolean;
        },
      ) => {
        if (
          o.offlineOnly &&
          o.maxRunCostUsd !== undefined &&
          Number(o.maxRunCostUsd) !== 0
        )
          throw new Error("Offline-only mode requires a zero-dollar budget");
        let dirs = await discover(resolve(dir));
        if (o.task) {
          const requested = new Set(o.task),
            selected: string[] = [];
          for (const d of dirs)
            if (requested.delete((await loadTask(d)).metadata.id))
              selected.push(d);
          if (requested.size)
            throw new Error(
              `Unknown selected task IDs: ${[...requested].join(", ")}`,
            );
          dirs = selected;
        }
        if (o.sandboxRuntime && !["runc", "runsc"].includes(o.sandboxRuntime))
          throw new Error("Sandbox runtime must be runc or runsc");
        let shard: SavedRun["manifest"]["shard"];
        if (o.shard) {
          if (!/^\d+\/\d+$/.test(o.shard))
            throw new Error("Shard must be index/count");
          const [index, count] = o.shard.split("/").map(Number);
          const selected = await selectShard(dirs, index!, count!);
          dirs = selected.dirs;
          shard = selected.shard;
        }
        const run = await cancellable((signal) =>
          experiment(dirs, {
            out: o.out,
            profilesFile: o.profiles,
            agent: o.agent,
            attempts: integer(o.attempts, 1, 100, "Attempts"),
            concurrency: integer(o.concurrency, 1, 16, "Concurrency"),
            seed: integer(o.seed, 0, 0xffffffff, "Seed"),
            ...(o.offlineOnly ? { maxRunCostUsd: 0 } : {}),
            ...(o.measureMemory ? { measureMemory: true } : {}),
            ...(o.maxRunCostUsd !== undefined
              ? { maxRunCostUsd: Number(o.maxRunCostUsd) }
              : {}),
            signal,
            ...(o.docker ? { docker: true } : {}),
            ...(o.sandboxRuntime
              ? { sandboxRuntime: o.sandboxRuntime as "runc" | "runsc" }
              : {}),
            ...(shard ? { shard } : {}),
          }),
        );
        output(runSummary(run, o.out), !!o.json);
        if (
          !run.complete ||
          run.attempts.some((a) => a.result.verdict !== "PASS")
        )
          process.exitCode ||= 1;
      },
    );
  cli
    .command("resume")
    .argument("<run-directory>")
    .description(
      "Resume unfinished attempts with unchanged tasks and agent settings",
    )
    .option(
      "--profiles <file>",
      "Relocated profile file with identical configuration and declared inputs",
    )
    .option(
      "--recover-lock",
      "Recover a lock only if its same-host process has exited",
    )
    .option("--json")
    .action(
      async (
        dir: string,
        o: { profiles?: string; recoverLock?: boolean; json?: boolean },
      ) => {
        const run = await cancellable((signal) =>
          resumeExperiment(dir, {
            signal,
            ...(o.profiles ? { profilesFile: o.profiles } : {}),
            ...(o.recoverLock ? { recoverLock: true } : {}),
          }),
        );
        output(runSummary(run, dir), !!o.json);
        if (
          !run.complete ||
          run.attempts.some((a) => a.result.verdict !== "PASS")
        )
          process.exitCode ||= 1;
      },
    );
  cli
    .command("compare")
    .argument("<before>")
    .argument("<after>")
    .description(
      "Compare complete runs on identical task versions; exit 1 for regressions above the threshold or invalid attempts",
    )
    .option("--format <format>", "markdown, html, or json", "markdown")
    .option("--json")
    .option("--out <file>")
    .option("--max-regressions <n>", "Allowed regressed tasks", "0")
    .action(
      async (
        before: string,
        after: string,
        o: {
          format: string;
          json?: boolean;
          out?: string;
          maxRegressions: string;
        },
      ) => {
        const format = o.json ? "json" : o.format;
        if (format !== "markdown" && format !== "html" && format !== "json")
          throw new Error("Format must be markdown, html, or json");
        const threshold = integer(
          o.maxRegressions,
          0,
          10000,
          "Maximum regressions",
        );
        const comparison = await compareDirectories(before, after);
        const content =
          format === "json"
            ? JSON.stringify(comparison, null, 2) + "\n"
            : comparisonReport(comparison, format);
        if (o.out) await writeFile(o.out, content);
        output(format === "json" ? comparison : content, format === "json");
        if (comparison.regressions > threshold || comparison.invalidAttempts)
          process.exitCode = 1;
      },
    );
}
