#!/usr/bin/env node
import { Command } from "commander";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { init, fromTape, fromGit } from "./generators.js";
import { discover, seal } from "./files.js";
import { batch } from "./runner.js";
import { report } from "./report.js";
import { redact } from "./redact.js";

const cli = new Command()
  .name("spec2eval")
  .description("Sealed coding evaluation tasks from real failures")
  .version("0.1.0");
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
  .requiredOption("--out <dir>")
  .option("--json")
  .action(
    async (
      repo: string,
      o: { commit: string; out: string; json?: boolean },
    ) => {
      await fromGit(repo, o.commit, o.out);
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
    .option("--docker", "Use offline, resource-limited containers")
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
        concurrency: string;
        timeout?: string;
      },
    ) => {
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
          ...(timeoutMs ? { timeoutMs } : {}),
        },
        Number(o.concurrency),
      );
      if (o.out)
        await writeFile(o.out, JSON.stringify(results, null, 2) + "\n");
      output(
        o.json
          ? results
          : results
              .map(
                (r) =>
                  `${r.verdict.padEnd(14)} ${r.taskId} (${r.durationMs} ms) — ${r.message}`,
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
      const content = report(
        JSON.parse(await readFile(path, "utf8")),
        o.format,
      );
      if (o.out) await writeFile(o.out, content);
      output(o.json ? { format: o.format, content } : content, !!o.json);
    },
  );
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
