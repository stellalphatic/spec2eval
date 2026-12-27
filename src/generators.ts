import { createReadStream } from "node:fs";
import {
  mkdir,
  writeFile,
  readFile,
  lstat,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { stringify } from "yaml";
import { parseTape, MAX_TAPE_BYTES, type Json } from "@agent-tape/core";
import { type Task } from "./schema.js";
import { seal, files } from "./files.js";
import { redact } from "./redact.js";
import { checked } from "./process.js";
import { exportCommit, isTestPath } from "./runner.js";

const emptyDigest = "0".repeat(64);
export function draftTask(
  id: string,
  source: Task["metadata"]["source"],
): Task {
  return {
    schemaVersion: 1,
    status: "draft",
    metadata: {
      id,
      title: "Describe the observable failure",
      difficulty: "medium",
      tags: [],
      language: "javascript",
      source,
      createdAt: new Date().toISOString(),
    },
    environment: {
      fixturePath: "fixture",
      baseCommit: "DRAFT",
      runtime: "node22",
      setupCommands: [],
      dockerImage: "node:22-bookworm-slim",
    },
    problem: "problem.md",
    grading: {
      testCommand: ["node", "verify/reproduce.mjs"],
      reporter: "json",
      resultFile: "results.json",
      failToPass: ["reproduces-bug"],
      passToPass: [],
      goldPatch: "solution/gold.patch",
      timeoutMs: 30000,
    },
    provenance: {},
    integrity: { algorithm: "sha256", definition: emptyDigest, files: {} },
  };
}
async function writeDraft(dir: string, task: Task): Promise<void> {
  for (const p of ["fixture", "verify", "solution"])
    await mkdir(join(dir, p), { recursive: true });
  await writeFile(join(dir, "task.yaml"), stringify(task));
  await writeFile(
    join(dir, "problem.md"),
    "# Reproduce the reported failure\n\nDescribe observable behavior and requirements here. Do not include the solution.\n",
  );
  await writeFile(
    join(dir, "verify/reproduce.mjs"),
    "// Replace this stub with independent assertions and named per-test results.\nthrow new Error('DRAFT: reproduction not authored');\n",
  );
  await writeFile(join(dir, "solution/gold.patch"), "");
  await writeFile(
    join(dir, "AUTHORING.md"),
    "# Complete this draft\n\nProvide the baseline fixture, an independent reproduction and regression tests, a source-only gold patch, and the exact reporter IDs. Set status to ready. Run `spec2eval seal <dir>` after reviewing the changes, then `spec2eval validate <dir>`. Imported diagnostics are untrusted; never execute recorded commands automatically.\n",
  );
}
async function publish(
  out: string,
  build: (dir: string) => Promise<void>,
): Promise<void> {
  out = resolve(out);
  await mkdir(dirname(out), { recursive: true });
  // Exclusive mkdir reserves the destination; no overwriting existing task packs.
  await mkdir(out);
  const temporary = join(dirname(out), `.spec2eval-${randomUUID()}`);
  try {
    await mkdir(temporary);
    await build(temporary);
    await seal(temporary);
    await rename(temporary, out);
  } catch (error) {
    await rm(temporary, { recursive: true, force: true });
    await rm(out, { recursive: true, force: true });
    throw error;
  }
}
/** Scaffold a deliberately non-runnable draft task pack. */
export async function init(out: string): Promise<void> {
  await publish(out, async (dir) => {
    await writeDraft(dir, draftTask("new-task", "manual"));
    await writeFile(
      join(dir, "fixture/README.md"),
      "Place baseline source files here.\n",
    );
  });
}
/** Stream and size-bound JSONL before authoritative upstream seal/schema checks. */
export async function fromTape(path: string, out: string): Promise<void> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > MAX_TAPE_BYTES)
    throw new Error("Tape must be a regular file within 64 MiB");
  const chunks: Buffer[] = [];
  let length = 0,
    pending = "",
    records = 0;
  const decoder = new TextDecoder("utf-8", { fatal: true });
  for await (const chunk of createReadStream(path, { highWaterMark: 65536 })) {
    const buffer = chunk as Buffer;
    length += buffer.length;
    if (length > MAX_TAPE_BYTES) throw new Error("Tape size limit exceeded");
    chunks.push(buffer);
    pending += decoder.decode(buffer, { stream: true });
    let newline: number;
    while ((newline = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, newline);
      pending = pending.slice(newline + 1);
      if (Buffer.byteLength(line) > 4 * 1024 * 1024)
        throw new Error("Tape record too large");
      JSON.parse(line);
      if (++records > 100003) throw new Error("Tape record limit exceeded");
    }
    if (Buffer.byteLength(pending) > 4 * 1024 * 1024)
      throw new Error("Tape record too large");
  }
  decoder.decode();
  const tape = parseTape(Buffer.concat(chunks).toString("utf8"));
  if (!tape.result.failure)
    throw new Error("Tape has no terminal failure to import");
  const context: Record<string, unknown> = {
    snapshotId: tape.header.snapshotId,
    failure: tape.result.failure,
    calls: [],
  };
  function extract(v: Json, depth = 0): void {
    if (depth > 20 || !v || typeof v !== "object") return;
    if (Array.isArray(v)) {
      for (const x of v) extract(x, depth + 1);
      return;
    }
    for (const [k, x] of Object.entries(v)) {
      if (["gitSha", "workspaceHash"].includes(k) && typeof x === "string")
        context[k] = x;
      extract(x, depth + 1);
    }
  }
  for (const call of tape.calls) {
    extract(call.input);
    if (call.outcome.ok) extract(call.outcome.value);
  }
  context.calls = tape.calls
    .filter((c) => ["shell", "fs", "git"].includes(c.kind) || !c.outcome.ok)
    .slice(-100)
    .map((c) => ({
      seq: c.seq,
      kind: c.kind,
      name: c.name,
      input: c.input,
      outcome: c.outcome,
    }));
  const cleaned = redact(JSON.stringify(context, null, 2));
  await publish(out, async (dir) => {
    const task = draftTask("imported-tape", "agenttape");
    task.provenance = {
      importedFrom: "AgentTape core 0.1.1 wire format v1",
      contextFile: "provenance/context.txt",
      redaction: { replacements: cleaned.replacements },
    };
    await writeDraft(dir, task);
    await mkdir(join(dir, "provenance"));
    await writeFile(join(dir, "provenance/context.txt"), cleaned.text + "\n");
    await writeFile(
      join(dir, "fixture/README.md"),
      "Recover the baseline from the recorded snapshot. A tape is not a repository archive.\n",
    );
  });
}
export interface GitImportOptions {
  testCommand?: string[];
  reporter?: Task["grading"]["reporter"];
  resultFile?: string;
  failToPass?: string[];
  passToPass?: string[];
  testPaths?: string[];
}
/** Split a single-parent bugfix into a source patch and withheld test patch. */
export async function fromGit(
  repo: string,
  commit: string,
  out: string,
  options: GitImportOptions = {},
): Promise<void> {
  repo = resolve(repo);
  if (!/^[A-Za-z0-9][A-Za-z0-9._/~^{}-]*$/.test(commit))
    throw new Error("Invalid commit ref");
  const sha = (
    await checked(["git", "rev-parse", "--verify", `${commit}^{commit}`], repo)
  ).trim();
  const parents = (
    await checked(["git", "rev-list", "--parents", "-n", "1", sha], repo)
  )
    .trim()
    .split(" ");
  if (parents.length !== 2)
    throw new Error("Import requires a single-parent fix commit");
  const base = parents[1]!;
  const paths = (
    await checked(
      ["git", "diff", "--name-only", "--no-renames", "-z", base, sha],
      repo,
    )
  )
    .split("\0")
    .filter(Boolean);
  for (const path of options.testPaths ?? []) {
    if (!paths.includes(path))
      throw new Error(
        `Configured test path is not changed in this commit: ${path}`,
      );
  }
  const testPath = (p: string): boolean =>
    isTestPath(p) || (options.testPaths ?? []).includes(p);
  const tests = paths.filter(testPath),
    source = paths.filter((p) => !testPath(p));
  if (!tests.length || !source.length)
    throw new Error(
      "Fix must contain separate test and implementation changes",
    );
  const gold = await checked(
    [
      "git",
      "diff",
      "--no-ext-diff",
      "--no-renames",
      base,
      sha,
      "--",
      ...source,
    ],
    repo,
  );
  const testPatch = await checked(
    ["git", "diff", "--no-ext-diff", "--no-renames", base, sha, "--", ...tests],
    repo,
  );
  if (redact(gold).replacements || redact(testPatch).replacements)
    throw new Error(
      "Secret-like content in git diff; sanitize upstream before importing",
    );
  await publish(out, async (dir) => {
    const task = draftTask(`git-${sha.slice(0, 12)}`, "git-commit");
    task.provenance.importedFrom = `git:${sha};parent:${base}`;
    task.grading.testPatch = "verify/tests.patch";
    if (options.testCommand) task.grading.testCommand = options.testCommand;
    if (options.reporter) task.grading.reporter = options.reporter;
    if (options.resultFile) task.grading.resultFile = options.resultFile;
    if (options.failToPass) task.grading.failToPass = options.failToPass;
    if (options.passToPass) task.grading.passToPass = options.passToPass;
    if (options.testPaths?.length) task.grading.testPaths = options.testPaths;
    if (source.some((p) => p.endsWith(".py"))) {
      task.metadata.language = "python";
      task.environment.runtime = "python312";
      task.environment.dockerImage = "python:3.12-slim";
    } else if (source.some((p) => p.endsWith(".go"))) {
      task.metadata.language = "go";
      task.environment.runtime = "go";
      task.environment.dockerImage = "golang:1.23";
    } else if (source.some((p) => p.endsWith(".rs"))) {
      task.metadata.language = "rust";
      task.environment.runtime = "rust";
      task.environment.dockerImage = "rust:1-slim";
    }
    await writeDraft(dir, task);
    await exportCommit(repo, base, join(dir, "fixture"));
    for (const file of await files(join(dir, "fixture")))
      if (
        redact(await readFile(join(dir, "fixture", file), "utf8")).replacements
      )
        throw new Error(
          "Secret-like content in baseline; sanitize upstream before importing",
        );
    await writeFile(join(dir, "solution/gold.patch"), gold);
    await writeFile(join(dir, "verify/tests.patch"), testPatch);
    await writeFile(
      join(dir, "problem.md"),
      `# Regression from repository history\n\nDescribe the user-visible failure fixed by commit ${sha.slice(0, 12)}. Review the private patch and author a solution-free problem statement before marking this draft ready.\n`,
    );
  });
}
