import {
  lstat,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  truncate,
  writeFile,
  mkdtemp,
} from "node:fs/promises";
import { hostname, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { canonical, inside, loadTask, sha256 } from "./files.js";
import {
  agentProfileSchema,
  loadProfile,
  profileEnvironment,
  sanitize,
  type LoadedProfile,
} from "./profiles.js";
import { evaluate, type RunOptions } from "./runner.js";
import { resultSchema, type EvalResult } from "./schema.js";
import { VERSION } from "./version.js";
import { writeRunTrace } from "./measurements.js";
import { openBudget } from "./budget.js";

const digest = z.string().regex(/^[a-f0-9]{64}$/);
const taskRefSchema = z.strictObject({
  id: z.string(),
  path: z.string(),
  version: digest,
  baseCommit: z.string(),
  runtime: z.string(),
  image: z.string().nullable(),
});
export const runManifestSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    id: z.string().uuid(),
    createdAt: z.iso.datetime(),
    spec2evalVersion: z.string(),
    controller: z.strictObject({
      node: z.string(),
      platform: z.string(),
      arch: z.string(),
    }),
    profilesFile: z.string(),
    agent: z.strictObject({
      name: z.string(),
      profile: agentProfileSchema,
      inputDigests: z.record(z.string(), digest),
      fingerprint: digest,
    }),
    tasks: z.array(taskRefSchema).min(1).max(10000),
    attemptsPerTask: z.number().int().min(1).max(100),
    concurrency: z.number().int().min(1).max(16),
    seed: z.number().int().min(0).max(0xffffffff),
    docker: z.boolean(),
    measureMemory: z.boolean().optional(),
    maxRunCostUsd: z.number().nonnegative().max(1000000).optional(),
    sandboxRuntime: z.enum(["runc", "runsc"]).optional(),
    shard: z
      .strictObject({
        index: z.number().int().positive(),
        count: z.number().int().min(1).max(10000),
        taskSetHash: digest,
      })
      .refine((s) => s.index <= s.count)
      .optional(),
  })
  .superRefine((m, c) => {
    if (m.measureMemory && m.docker)
      c.addIssue({
        code: "custom",
        message: "RSS collection requires local execution",
      });
    if (m.sandboxRuntime && !m.docker)
      c.addIssue({
        code: "custom",
        message: "Sandbox runtime requires Docker",
      });
    if (
      m.maxRunCostUsd !== undefined &&
      m.maxRunCostUsd > 0 &&
      m.agent.profile.maxCostUsd === undefined
    )
      c.addIssue({
        code: "custom",
        message:
          "Run reservation budget requires an agent-enforced per-attempt maxCostUsd",
      });
    if (
      m.maxRunCostUsd === 0 &&
      (!m.docker ||
        m.agent.profile.env.length ||
        (m.agent.profile.maxCostUsd ?? 0) > 0)
    )
      c.addIssue({
        code: "custom",
        message:
          "A zero-dollar run requires offline Docker, no credentials, and no positive agent budget",
      });
    if (
      new Set(m.tasks.map((t) => t.id)).size !== m.tasks.length ||
      m.tasks.length * m.attemptsPerTask > 10000
    )
      c.addIssue({
        code: "custom",
        message:
          "Task IDs must be unique; experiments support at most 10,000 attempts",
      });
    if (
      sha256(
        canonical({
          name: m.agent.name,
          profile: m.agent.profile,
          inputDigests: m.agent.inputDigests,
        }),
      ) !== m.agent.fingerprint
    )
      c.addIssue({ code: "custom", message: "Agent fingerprint mismatch" });
  });
export const attemptSchema = z.strictObject({
  id: z.string(),
  taskVersion: digest,
  index: z.number().int().positive(),
  requestedSeed: z.number().int().min(0).max(0xffffffff),
  startedAt: z.iso.datetime(),
  completedAt: z.iso.datetime(),
  result: resultSchema,
});
export type RunManifest = z.infer<typeof runManifestSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export interface SavedRun {
  manifest: RunManifest;
  attempts: Attempt[];
  complete: boolean;
  interruptedTail: boolean;
}

async function boundedRead(
  path: string,
  max = 128 * 1024 * 1024,
): Promise<string> {
  const s = await lstat(path);
  if (!s.isFile() || s.size > max)
    throw new Error(`Not a regular file within size limit: ${path}`);
  return readFile(path, "utf8");
}
async function atomicJson(path: string, data: unknown): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, JSON.stringify(data, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  await rename(temporary, path);
}
function seedFor(m: RunManifest, taskId: string, index: number): number {
  return Number.parseInt(
    sha256(`${m.seed}:${taskId}:${index}`).slice(0, 8),
    16,
  );
}
export async function loadRun(dir: string): Promise<SavedRun> {
  const manifest = runManifestSchema.parse(
    JSON.parse(await boundedRead(join(dir, "run.json"), 16 * 1024 * 1024)),
  );
  const raw = await boundedRead(join(dir, "attempts.jsonl"));
  const boundary = raw.lastIndexOf("\n") + 1;
  const interruptedTail = boundary !== raw.length;
  const attempts: Attempt[] = [];
  const seen = new Set<string>();
  const taskById = new Map(manifest.tasks.map((t) => [t.id, t]));
  for (const line of raw.slice(0, boundary).split("\n").filter(Boolean)) {
    const attempt = attemptSchema.parse(JSON.parse(line));
    const task = taskById.get(attempt.result.taskId);
    if (
      !task ||
      task.version !== attempt.taskVersion ||
      attempt.index > manifest.attemptsPerTask ||
      attempt.id !== `${task.id}:${attempt.index}` ||
      attempt.requestedSeed !== seedFor(manifest, task.id, attempt.index) ||
      seen.has(attempt.id)
    )
      throw new Error("Attempt log contains mismatched or duplicate records");
    if (Date.parse(attempt.completedAt) < Date.parse(attempt.startedAt))
      throw new Error("Invalid attempt timestamps");
    seen.add(attempt.id);
    attempts.push(attempt);
  }
  // A syntactically complete log is not evidence of a validated benchmark.
  if (attempts.length) {
    const validation = z
      .array(z.strictObject({ taskVersion: digest, result: resultSchema }))
      .parse(JSON.parse(await boundedRead(join(dir, "validation.json"))));
    const validated = new Set<string>();
    if (
      validation.length !== manifest.tasks.length ||
      validation.some((v) => {
        const expected = taskById.get(v.result.taskId);
        if (
          !expected ||
          expected.version !== v.taskVersion ||
          v.result.verdict !== "PASS" ||
          validated.has(v.result.taskId)
        )
          return true;
        validated.add(v.result.taskId);
        return false;
      })
    )
      throw new Error("Missing or invalid baseline/gold validation evidence");
    if (manifest.maxRunCostUsd !== undefined) {
      if (manifest.maxRunCostUsd === 0) {
        if (
          (await boundedRead(join(dir, "budget.jsonl"), 8 * 1024 * 1024)) !== ""
        )
          throw new Error(
            "Zero-dollar runs require an empty reservation ledger",
          );
      } else {
        const budget = await openBudget(
          dir,
          manifest.maxRunCostUsd,
          manifest.agent.profile.maxCostUsd!,
        );
        if (attempts.some((a) => !budget.reservedAttempts.has(a.id)))
          throw new Error(
            "Completed attempt lacks a durable budget reservation",
          );
      }
    }
  }
  return {
    manifest,
    attempts,
    interruptedTail,
    complete:
      !interruptedTail &&
      attempts.length === manifest.tasks.length * manifest.attemptsPerTask,
  };
}
async function lockRun(
  dir: string,
  recover: boolean,
): Promise<() => Promise<void>> {
  const path = join(dir, ".lock");
  if (recover) {
    try {
      const owner = z
        .object({ host: z.string(), pid: z.number().int().positive() })
        .parse(JSON.parse(await boundedRead(path, 4096)));
      if (owner.host !== hostname())
        throw new Error(
          "Lock belongs to another host; verify that its process has stopped before removing .lock manually",
        );
      let alive = true;
      try {
        process.kill(owner.pid, 0);
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ESRCH") alive = false;
      }
      if (alive) throw new Error("Experiment is locked by a live process");
      await rm(path);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  const handle = await open(path, "wx", 0o600).catch(() => {
    throw new Error(
      "Experiment is locked; use --recover-lock only after its prior process has stopped",
    );
  });
  await handle.writeFile(
    JSON.stringify({ host: hostname(), pid: process.pid }),
  );
  await handle.close();
  return () => rm(path);
}
async function taskRef(path: string): Promise<RunManifest["tasks"][number]> {
  const task = await loadTask(path);
  if (task.status !== "ready")
    throw new Error(
      `Task ${task.metadata.id} is a draft; run check and complete authoring first`,
    );
  return {
    id: task.metadata.id,
    path: resolve(path),
    version: sha256(canonical(task)),
    baseCommit: task.environment.baseCommit,
    runtime: task.environment.runtime,
    image: task.environment.dockerImage ?? null,
  };
}
function cleanResult(value: unknown, env: Record<string, string>): unknown {
  if (typeof value === "string") return sanitize(value, env);
  if (Array.isArray(value)) return value.map((v) => cleanResult(v, env));
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [
        sanitize(k, env),
        cleanResult(v, env),
      ]),
    );
  return value;
}
export interface ExperimentOptions {
  measureMemory?: boolean;
  out: string;
  profilesFile: string;
  agent: string;
  attempts?: number;
  concurrency?: number;
  seed?: number;
  docker?: boolean;
  maxRunCostUsd?: number;
  sandboxRuntime?: "runc" | "runsc";
  shard?: RunManifest["shard"];
  signal?: AbortSignal;
}
/** Create a new no-clobber experiment; completed attempts are durable JSONL records. */
export async function experiment(
  dirs: string[],
  options: ExperimentOptions,
): Promise<SavedRun> {
  const agent = await loadProfile(options.profilesFile, options.agent);
  profileEnvironment(agent);
  if (options.docker && agent.profile.env.length)
    throw new Error(
      "Offline Docker experiments do not accept credential environment variables",
    );
  if (options.sandboxRuntime && !options.docker)
    throw new Error("Sandbox runtime requires --docker");
  const manifest = runManifestSchema.parse({
    schemaVersion: 1,
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    spec2evalVersion: VERSION,
    controller: {
      node: process.versions.node,
      platform: process.platform,
      arch: process.arch,
    },
    profilesFile: resolve(options.profilesFile),
    agent: {
      name: agent.name,
      profile: agent.profile,
      inputDigests: agent.inputDigests,
      fingerprint: agent.fingerprint,
    },
    tasks: await Promise.all(dirs.map(taskRef)),
    attemptsPerTask: options.attempts ?? 1,
    concurrency: options.concurrency ?? 1,
    seed: options.seed ?? 0,
    docker: !!options.docker,
    ...(options.measureMemory ? { measureMemory: true } : {}),
    ...(options.maxRunCostUsd !== undefined
      ? { maxRunCostUsd: options.maxRunCostUsd }
      : {}),
    ...(options.sandboxRuntime
      ? { sandboxRuntime: options.sandboxRuntime }
      : {}),
    ...(options.shard ? { shard: options.shard } : {}),
  });
  const dir = resolve(options.out);
  for (const t of manifest.tasks)
    if (dir === t.path || dir.startsWith(t.path + "/"))
      throw new Error("Experiment output must be outside task packs");
  await mkdir(dirname(dir), { recursive: true });
  await mkdir(dir, { mode: 0o700 });
  const unlock = await lockRun(dir, false);
  try {
    await atomicJson(join(dir, "run.json"), manifest);
    await writeFile(join(dir, "attempts.jsonl"), "", {
      flag: "wx",
      mode: 0o600,
    });
    if (manifest.maxRunCostUsd !== undefined)
      await writeFile(join(dir, "budget.jsonl"), "", {
        flag: "wx",
        mode: 0o600,
      });
    return await executeRun(dir, agent, options.signal);
  } finally {
    await unlock();
  }
}
export async function resumeExperiment(
  dir: string,
  options: {
    profilesFile?: string;
    recoverLock?: boolean;
    signal?: AbortSignal;
  } = {},
): Promise<SavedRun> {
  const unlock = await lockRun(dir, !!options.recoverLock);
  try {
    const saved = await loadRun(dir);
    if (
      saved.manifest.spec2evalVersion !== VERSION ||
      canonical(saved.manifest.controller) !==
        canonical({
          node: process.versions.node,
          platform: process.platform,
          arch: process.arch,
        })
    )
      throw new Error(
        "Controller version/runtime changed; start a new experiment",
      );
    const agent = await loadProfile(
      options.profilesFile ?? saved.manifest.profilesFile,
      saved.manifest.agent.name,
    );
    if (agent.fingerprint !== saved.manifest.agent.fingerprint)
      throw new Error(
        "Agent profile or declared inputs changed; start a new experiment",
      );
    return await executeRun(dir, agent, options.signal);
  } finally {
    await unlock();
  }
}
async function executeRun(
  dir: string,
  agent: LoadedProfile,
  signal?: AbortSignal,
): Promise<SavedRun> {
  let saved = await loadRun(dir);
  const m = saved.manifest,
    secrets = profileEnvironment(agent);
  if (m.docker && agent.profile.env.length)
    throw new Error("Offline Docker experiments do not accept credentials");
  for (const t of m.tasks)
    if ((await taskRef(t.path)).version !== t.version)
      throw new Error(`Task ${t.id} changed; start a new experiment`);
  if (saved.interruptedTail) {
    const raw = await boundedRead(join(dir, "attempts.jsonl"));
    await truncate(
      join(dir, "attempts.jsonl"),
      Buffer.byteLength(raw.slice(0, raw.lastIndexOf("\n") + 1)),
    );
    saved = await loadRun(dir);
  }
  const opts: RunOptions = {
    docker: m.docker,
    offlineOnly: m.maxRunCostUsd === 0,
    ...(m.measureMemory ? { measureMemory: true } : {}),
    ...(m.sandboxRuntime ? { sandboxRuntime: m.sandboxRuntime } : {}),
    ...(signal ? { signal } : {}),
  };
  const validationPath = join(dir, "validation.json");
  const validationSchema = z.array(
    z.strictObject({ taskVersion: digest, result: resultSchema }),
  );
  let validation: z.infer<typeof validationSchema>;
  try {
    validation = validationSchema.parse(
      JSON.parse(await boundedRead(validationPath)),
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    validation = [];
    for (const t of m.tasks) {
      if (signal?.aborted) return saved;
      const result = await evaluate(t.path, "validate", opts);
      if (signal?.aborted) return saved;
      validation.push({ taskVersion: t.version, result });
    }
    await atomicJson(validationPath, validation);
  }
  if (
    validation.length !== m.tasks.length ||
    validation.some(
      (v, i) =>
        v.taskVersion !== m.tasks[i]!.version ||
        v.result.taskId !== m.tasks[i]!.id ||
        v.result.verdict !== "PASS",
    )
  )
    throw new Error(
      "Baseline/gold validation failed; inspect validation.json, repair the task, then start a new experiment",
    );
  const done = new Set(saved.attempts.map((a) => a.id));
  const budget =
    m.maxRunCostUsd !== undefined && m.maxRunCostUsd > 0
      ? await openBudget(dir, m.maxRunCostUsd, m.agent.profile.maxCostUsd!)
      : undefined;
  const jobs = m.tasks
    .flatMap((task) =>
      Array.from({ length: m.attemptsPerTask }, (_, i) => ({
        task,
        index: i + 1,
      })),
    )
    .filter(({ task, index }) => !done.has(`${task.id}:${index}`));
  const log = await open(join(dir, "attempts.jsonl"), "a", 0o600);
  let cursor = 0,
    persistence = Promise.resolve(),
    failed = false;
  let logBytes = (await log.stat()).size;
  try {
    const workers = Array.from(
      { length: Math.min(m.concurrency, jobs.length) },
      async () => {
        while (!failed && !signal?.aborted && cursor < jobs.length) {
          const { task, index } = jobs[cursor++]!;
          try {
            if (
              (await loadProfile(agent.path, agent.name)).fingerprint !==
              agent.fingerprint
            )
              throw new Error(
                "Agent profile or declared inputs changed during the experiment",
              );
            if ((await taskRef(task.path)).version !== task.version)
              throw new Error(`Task ${task.id} changed during the experiment`);
            const requestedSeed = seedFor(m, task.id, index),
              startedAt = new Date().toISOString();
            await budget?.reserve(`${task.id}:${index}`);
            const inputDir = m.docker
              ? await mkdtemp(join(tmpdir(), "spec2eval-agent-inputs-"))
              : undefined;
            let result: EvalResult;
            try {
              if (inputDir)
                for (const path of Object.keys(agent.inputDigests)) {
                  const source = inside(dirname(agent.path), path),
                    target = inside(inputDir, path);
                  const bytes = await readFile(source);
                  if (sha256(bytes) !== agent.inputDigests[path])
                    throw new Error("Agent input changed during copy");
                  await mkdir(dirname(target), { recursive: true });
                  await writeFile(target, bytes, { mode: 0o444 });
                }
              result = await evaluate(task.path, "run", {
                ...opts,
                agentCommand: inputDir
                  ? agent.command.map((a) =>
                      a.replaceAll(dirname(agent.path) + "/", "/agent-inputs/"),
                    )
                  : agent.command,
                ...(inputDir ? { agentInputs: inputDir } : {}),
                agentTimeoutMs: agent.profile.timeoutMs,
                agentEnv: {
                  ...secrets,
                  SPEC2EVAL_SEED: String(requestedSeed),
                  SPEC2EVAL_ATTEMPT: String(index),
                  SPEC2EVAL_USAGE_FILE: ".spec2eval-usage.json",
                },
                usageFile: ".spec2eval-usage.json",
              });
            } finally {
              if (inputDir)
                await rm(inputDir, { recursive: true, force: true });
            }
            if (signal?.aborted) return;
            if (
              (await loadProfile(agent.path, agent.name)).fingerprint !==
              agent.fingerprint
            )
              throw new Error(
                "Agent profile or declared inputs changed during the experiment",
              );
            if (
              m.maxRunCostUsd === 0 &&
              result.costUsd !== null &&
              result.costUsd !== 0
            ) {
              result.verdict = "ERROR";
              result.message =
                "Reported cost conflicts with the zero-dollar offline execution policy";
            }
            if (
              agent.profile.maxCostUsd !== undefined &&
              result.costUsd !== null &&
              result.costUsd > agent.profile.maxCostUsd
            ) {
              result.verdict = "ERROR";
              result.message =
                "Agent-reported cost exceeded the configured agent-enforced budget";
            }
            const cleaned = resultSchema.parse(cleanResult(result, secrets));
            // Task identity is controller-owned, not agent output.
            cleaned.taskId = task.id;
            const attempt = attemptSchema.parse({
              id: `${task.id}:${index}`,
              taskVersion: task.version,
              index,
              requestedSeed,
              startedAt,
              completedAt: new Date().toISOString(),
              result: cleaned,
            });
            const line = JSON.stringify(attempt) + "\n";
            persistence = persistence.then(async () => {
              logBytes += Buffer.byteLength(line);
              if (logBytes > 128 * 1024 * 1024)
                throw new Error("Experiment log size limit exceeded");
              await log.writeFile(line);
              await log.sync();
            });
            await persistence;
          } catch (e) {
            failed = true;
            throw e;
          }
        }
      },
    );
    const states = await Promise.allSettled(workers);
    const rejection = states.find((s) => s.status === "rejected");
    if (rejection?.status === "rejected") throw rejection.reason;
    await persistence;
  } finally {
    await log.close();
  }
  const final = await loadRun(dir);
  await atomicJson(
    join(dir, "results.json"),
    final.attempts.map((a) => a.result),
  );
  await writeRunTrace(
    join(dir, "results.json.trace.jsonl"),
    final.attempts.map((a) => ({ result: a.result, attemptId: a.id })),
  );
  await atomicJson(join(dir, "status.json"), {
    runId: m.id,
    complete: final.complete,
    completed: final.attempts.length,
    expected: m.tasks.length * m.attemptsPerTask,
    updatedAt: new Date().toISOString(),
  });
  return final;
}

export function runResults(run: SavedRun): EvalResult[] {
  return run.attempts.map((a) => a.result);
}
