import { mkdir, readFile, writeFile, rm, rename } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canonical, inside, files, loadTask, sha256 } from "./files.js";
import { loadRun, runManifestSchema, type SavedRun } from "./experiments.js";
import { resultSchema } from "./schema.js";
import { redact } from "./redact.js";
import { openBudget } from "./budget.js";

export const shardSchema = z
  .strictObject({
    index: z.number().int().min(1),
    count: z.number().int().min(1).max(10000),
    taskSetHash: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .refine((s) => s.index <= s.count, "Shard index exceeds count");

export async function selectShard(
  dirs: string[],
  index: number,
  count: number,
) {
  const tasks = await Promise.all(
    dirs.map(async (path) => {
      const task = await loadTask(path);
      return { path, id: task.metadata.id, version: sha256(canonical(task)) };
    }),
  );
  tasks.sort((a, b) => a.id.localeCompare(b.id, "en"));
  if (new Set(tasks.map((t) => t.id)).size !== tasks.length)
    throw new Error("Duplicate task IDs");
  const shard = shardSchema.parse({
    index,
    count,
    taskSetHash: sha256(
      canonical(tasks.map(({ id, version }) => ({ id, version }))),
    ),
  });
  if (count > tasks.length) throw new Error("Shard count exceeds task count");
  return {
    dirs: tasks.filter((_, i) => i % count === index - 1).map((t) => t.path),
    shard,
  };
}

/** Merge whole task shards only. Never treat a missing shard as a complete run. */
export async function mergeRuns(
  dirs: string[],
  out: string,
): Promise<SavedRun> {
  if (!dirs.length) throw new Error("No shard runs supplied");
  const runs = await Promise.all(dirs.map(loadRun));
  const first = runs[0]!.manifest;
  if (!first.shard || runs.length !== first.shard.count)
    throw new Error("All shards are required");
  const compatibility = (m: typeof first) =>
    canonical({
      version: m.spec2evalVersion,
      controller: m.controller,
      agent: m.agent,
      seed: m.seed,
      attempts: m.attemptsPerTask,
      concurrency: m.concurrency,
      docker: m.docker,
      measureMemory: !!m.measureMemory,
      sandboxRuntime: m.sandboxRuntime,
      maxRunCostUsd: m.maxRunCostUsd,
    });
  const seen = new Set<number>(),
    taskIds = new Set<string>();
  for (const run of runs) {
    const m = run.manifest,
      shard = m.shard;
    if (
      !run.complete ||
      !shard ||
      shard.count !== first.shard.count ||
      shard.taskSetHash !== first.shard.taskSetHash ||
      seen.has(shard.index) ||
      compatibility(m) !== compatibility(first)
    )
      throw new Error("Incomplete, duplicate or incompatible shard runs");
    seen.add(shard.index);
    for (const task of m.tasks) {
      if (taskIds.has(task.id)) throw new Error("Duplicate task across shards");
      taskIds.add(task.id);
    }
  }
  const tasks = runs
    .flatMap((r) => r.manifest.tasks)
    .sort((a, b) => a.id.localeCompare(b.id, "en"));
  if (
    sha256(canonical(tasks.map(({ id, version }) => ({ id, version })))) !==
    first.shard.taskSetHash
  )
    throw new Error("Merged task set does not match the planned shards");
  const taskIndex = new Map(tasks.map((t, i) => [t.id, i]));
  for (const run of runs)
    for (const t of run.manifest.tasks)
      if (
        taskIndex.get(t.id)! % first.shard.count !==
        run.manifest.shard!.index - 1
      )
        throw new Error("Task is assigned to the wrong shard");
  const validation = [];
  for (let i = 0; i < runs.length; i++) {
    const entries = z
      .array(z.strictObject({ taskVersion: z.string(), result: resultSchema }))
      .parse(
        JSON.parse(await readFile(join(dirs[i]!, "validation.json"), "utf8")),
      );
    const expected = runs[i]!.manifest.tasks;
    if (
      entries.length !== expected.length ||
      new Set(entries.map((v) => v.result.taskId)).size !== entries.length ||
      entries.some(
        (v) =>
          !expected.some(
            (t) => t.id === v.result.taskId && t.version === v.taskVersion,
          ) || v.result.verdict !== "PASS",
      )
    )
      throw new Error("Invalid shard validation evidence");
    validation.push(...entries);
  }
  validation.sort((a, b) =>
    a.result.taskId.localeCompare(b.result.taskId, "en"),
  );
  const manifest = runManifestSchema.parse({
    ...first,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    tasks,
    shard: undefined,
    ...(first.maxRunCostUsd !== undefined
      ? { maxRunCostUsd: first.maxRunCostUsd * runs.length }
      : {}),
  });
  const attempts = runs
    .flatMap((r) => r.attempts)
    .sort(
      (a, b) =>
        a.result.taskId.localeCompare(b.result.taskId, "en") ||
        a.index - b.index,
    );
  out = resolve(out);
  await mkdir(dirname(out), { recursive: true });
  await mkdir(out, { mode: 0o700 });
  try {
    const save = async (name: string, data: unknown) =>
      writeFile(join(out, name), JSON.stringify(data, null, 2) + "\n", {
        flag: "wx",
        mode: 0o600,
      });
    await save("run.json", manifest);
    await save("validation.json", validation);
    if (first.maxRunCostUsd !== undefined) {
      const ledgers = [];
      for (const dir of dirs) {
        if (first.maxRunCostUsd > 0)
          await openBudget(
            dir,
            first.maxRunCostUsd,
            first.agent.profile.maxCostUsd!,
          );
        const ledger = await readFile(join(dir, "budget.jsonl"), "utf8");
        if (first.maxRunCostUsd === 0 && ledger !== "")
          throw new Error(
            "Zero-dollar runs must have an empty reservation ledger",
          );
        ledgers.push(ledger);
      }
      await writeFile(join(out, "budget.jsonl"), ledgers.join(""), {
        flag: "wx",
        mode: 0o600,
      });
    }
    await writeFile(
      join(out, "attempts.jsonl"),
      attempts.map((a) => JSON.stringify(a) + "\n").join(""),
      { flag: "wx", mode: 0o600 },
    );
    await save(
      "results.json",
      attempts.map((a) => a.result),
    );
    await save(
      "merged-from.json",
      runs.map((r, i) => ({
        runId: r.manifest.id,
        directory: resolve(dirs[i]!),
        shard: r.manifest.shard,
      })),
    );
    await save("status.json", {
      runId: manifest.id,
      complete: true,
      completed: attempts.length,
      expected: attempts.length,
    });
    return await loadRun(out);
  } catch (e) {
    await rm(out, { recursive: true, force: true });
    throw e;
  }
}

/** Agent view contains baseline and prompt only; private view includes grading and gold. */
export async function exportDataset(
  dirs: string[],
  out: string,
  options: { view: "agent" | "private"; license: string; sourceUrl: string },
) {
  if (!["agent", "private"].includes(options.view))
    throw new Error("View must be agent or private");
  if (!options.license.trim() || options.license.length > 200)
    throw new Error("Declare a reviewed license");
  const url = new URL(options.sourceUrl);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new Error("Source URL must be public HTTPS without credentials");
  if (!dirs.length) throw new Error("No tasks to export");
  const ids = new Set<string>();
  for (const dir of dirs)
    if (
      resolve(out) === resolve(dir) ||
      resolve(out).startsWith(resolve(dir) + "/")
    )
      throw new Error("Export must be outside task packs");
  const temporary = `${resolve(out)}.${randomUUID()}.tmp`;
  await mkdir(dirname(resolve(out)), { recursive: true });
  // Reserve destination so exports never overwrite prior artifacts.
  const { open } = await import("node:fs/promises");
  const reservation = await open(out, "wx", 0o600);
  await reservation.close();
  let bytes = 0;
  try {
    const handle = await open(temporary, "wx", 0o600);
    try {
      for (const dir of dirs) {
        const task = await loadTask(dir);
        if (task.status !== "ready" || !task.environment.fixturePath)
          throw new Error("Export requires ready fixture-backed tasks");
        if (ids.has(task.metadata.id)) throw new Error("Duplicate task ID");
        ids.add(task.metadata.id);
        const root =
          options.view === "agent"
            ? inside(dir, task.environment.fixturePath)
            : dir;
        const content: Record<string, string> = Object.create(null) as Record<
          string,
          string
        >;
        for (const path of await files(root)) {
          if (
            options.view === "agent" &&
            /^(?:verify|solution|\.git|TASK\.md)(?:\/|$)/.test(path)
          )
            throw new Error(
              "Reserved private path in baseline; refusing agent export",
            );
          const data = await readFile(join(root, path));
          const value = new TextDecoder("utf-8", { fatal: true }).decode(data);
          if (redact(value).replacements)
            throw new Error(
              "Secret-like content in dataset; review source before export",
            );
          content[path] = value;
        }
        const problem = await readFile(inside(dir, task.problem), "utf8");
        const record = {
          schemaVersion: 1,
          view: options.view,
          taskId: task.metadata.id,
          taskVersion: sha256(canonical(task)),
          title: task.metadata.title,
          problem,
          license: options.license,
          sourceUrl: options.sourceUrl,
          files: content,
        };
        const line = JSON.stringify(record) + "\n";
        if (redact(line).replacements)
          throw new Error("Secret-like content in dataset metadata");
        bytes += Buffer.byteLength(line);
        if (bytes > 512 * 1024 * 1024)
          throw new Error("Dataset export exceeds 512 MiB");
        await handle.writeFile(line);
      }
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, out);
    return {
      path: resolve(out),
      tasks: ids.size,
      bytes,
      view: options.view,
      warning:
        "License and redistribution permission are caller-reviewed. Agent view omits withheld files, not accidental solution text in authored baselines. Review before sharing.",
    };
  } catch (e) {
    await rm(temporary, { force: true });
    await rm(out, { force: true });
    throw e;
  }
}
