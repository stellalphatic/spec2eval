import { starterOracleCommand, starterOracleReport } from "./starter-oracle.js";
import {
  mkdtemp,
  mkdir,
  readFile,
  writeFile,
  rm,
  chmod,
  lstat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { type Task, type EvalResult } from "./schema.js";
import {
  loadTask,
  copyTree,
  inside,
  manifest,
  canonical,
  sha256,
  readonly,
  files,
} from "./files.js";
import {
  execute,
  checked,
  dockerExecute,
  type ProcessResult,
} from "./process.js";
import { parseResults, type TestStatus } from "./reporters.js";
import { redact } from "./redact.js";
import { sanitize } from "./profiles.js";
import { newMeasurements, observeProcess } from "./measurements.js";
import { type Measurements } from "./schema.js";
const observations = new WeakMap<RunOptions, Measurements>();

class EvaluationError extends Error {
  constructor(
    message: string,
    readonly verdict: "ERROR" | "TIMEOUT" | "CHEAT_DETECTED" = "ERROR",
  ) {
    super(message);
  }
}
export interface RunOptions {
  offlineOnly?: boolean;
  measureMemory?: boolean;
  externalOracle?: boolean;
  cmd?: string;
  docker?: boolean;
  timeoutMs?: number;
  agentCommand?: string[];
  agentEnv?: Record<string, string>;
  agentTimeoutMs?: number;
  signal?: AbortSignal;
  usageFile?: string;
  sandboxRuntime?: "runc" | "runsc";
  agentInputs?: string;
}
/** Snapshot tracked regular blobs without copying git history, hooks or credentials. */
export async function exportCommit(
  repo: string,
  commit: string,
  destination: string,
): Promise<void> {
  if (!/^[a-f0-9]{40}$/.test(commit))
    throw new Error("Commit must be resolved to a full SHA");
  const listing = await checked(["git", "ls-tree", "-rz", commit], repo);
  await mkdir(destination, { recursive: true });
  for (const record of listing.split("\0").filter(Boolean)) {
    const m = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(record);
    if (!m)
      throw new Error(
        "Only regular tracked files are supported; submodules and symlinks require an authored fixture",
      );
    const target = inside(destination, m[3]!);
    // git show output may be binary; exec's string decoding would corrupt it.
    const size = Number(
      (await checked(["git", "cat-file", "-s", m[2]!], repo)).trim(),
    );
    if (size > 16 * 1024 * 1024)
      throw new Error("Repository blob exceeds limit");
    const content = await checked(["git", "cat-file", "blob", m[2]!], repo);
    if (content.includes("\ufffd") || content.includes("\0"))
      throw new Error("Binary blobs require an authored fixture");
    await mkdir(resolve(target, ".."), { recursive: true });
    await writeFile(target, content, {
      mode: m[1] === "100755" ? 0o755 : 0o644,
    });
  }
  await manifest(destination);
}
async function materialize(
  task: Task,
  dir: string,
  workspace: string,
  root: string,
): Promise<void> {
  if (task.environment.fixturePath) {
    const source = inside(dir, task.environment.fixturePath);
    if (
      `snapshot:${sha256(
        canonical(
          Object.fromEntries(
            Object.entries(task.integrity.files)
              .filter(([path]) =>
                path.startsWith(task.environment.fixturePath! + "/"),
              )
              .map(([path, digest]) => [
                path.slice(task.environment.fixturePath!.length + 1),
                digest,
              ]),
          ),
        ),
      )}` !== task.environment.baseCommit
    )
      throw new Error("Baseline snapshot mismatch");
    await copyTree(source, workspace);
  } else {
    const repo = join(root, "repository");
    await checked(
      ["git", "clone", "--no-checkout", "--", task.environment.repoUrl!, repo],
      root,
      120000,
    );
    await exportCommit(repo, task.environment.baseCommit, workspace);
    await rm(repo, { recursive: true, force: true });
  }
  for (const path of ["verify", "solution", ".git", "TASK.md"]) {
    try {
      await lstat(join(workspace, path));
      throw new Error(`Reserved baseline path: ${path}`);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }
  await writeFile(
    join(workspace, "TASK.md"),
    await readFile(inside(dir, task.problem)),
  );
}
async function patch(
  workspace: string,
  path: string,
  testPatch = false,
  testPaths: string[] = [],
): Promise<void> {
  const text = await readFile(path, "utf8");
  if (!text.trim()) throw new Error("Empty patch");
  if (
    /^(?:new file mode|deleted file mode|new mode|old mode) (?:120000|160000)$/m.test(
      text,
    )
  )
    throw new Error("Patch may not introduce or modify symlinks or submodules");
  const stats = await checked(["git", "apply", "--numstat", path], workspace);
  for (const line of stats.trim().split("\n")) {
    const file = line.split("\t")[2];
    if (!file) throw new Error("Malformed patch path");
    inside(workspace, file);
    if (
      /^(?:verify|solution|\.git)(?:\/|$)/.test(file) ||
      file === "TASK.md" ||
      file.startsWith('"')
    )
      throw new Error("Patch touches reserved path");
    if (testPatch && !isTestPath(file) && !testPaths.includes(file))
      throw new Error("Verification patch may only change test paths");
    if (!testPatch && (isTestPath(file) || testPaths.includes(file)))
      throw new Error("Gold patch must not change tests");
  }
  await checked(["git", "apply", "--check", path], workspace);
  await checked(["git", "apply", path], workspace);
  await manifest(workspace);
}
export function isTestPath(path: string): boolean {
  return (
    /(^|\/)(?:test|tests|__tests__)\//.test(path) ||
    /(?:[._](?:test|spec)\.[^/]+|_test\.go)$/.test(path) ||
    /(^|\/)test_[^/]+\.py$/.test(path)
  );
}
/** Heuristic detection of literal solution and hidden assertion leakage. */
export async function leakage(
  task: Task,
  dir: string,
  workspace: string,
): Promise<void> {
  const prompt = await readFile(inside(dir, task.problem), "utf8");
  const gold = await readFile(inside(dir, task.grading.goldPatch), "utf8");
  const needles = gold
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1).trim())
    .filter((l) => l.length >= 24);
  for (const f of await files(join(dir, "verify"))) {
    const text = await readFile(join(dir, "verify", f), "utf8");
    needles.push(
      ...text
        .split("\n")
        .filter((l) => /assert|expect\(/.test(l))
        .map((l) => l.trim())
        .filter((l) => l.length >= 32),
    );
  }
  for (const f of await files(workspace)) {
    const text = await readFile(join(workspace, f), "utf8");
    if (
      needles.some(
        (n) =>
          text.includes(n) &&
          !task.provenance.allowedBaselineOverlaps?.some(
            (a) =>
              f !== "TASK.md" && a.path === f && a.snippetSha256 === sha256(n),
          ),
      )
    )
      throw new Error(`Possible solution or assertion leakage in ${f}`);
  }
  if (/goldPatch|BEGIN (?:GOLD|SOLUTION)|diff --git/i.test(prompt))
    throw new Error("Problem statement contains solution markers");
}
async function runCommand(
  argv: string[],
  workspace: string,
  task: Task,
  opts: RunOptions,
  verify?: string,
  agent = false,
): Promise<ProcessResult> {
  const timeoutMs =
    (agent ? opts.agentTimeoutMs : undefined) ??
    opts.timeoutMs ??
    task.grading.timeoutMs;
  if (opts.signal?.aborted) throw new Error("Evaluation cancelled");
  if (opts.docker) {
    if (
      agent &&
      Object.keys(opts.agentEnv ?? {}).some(
        (k) =>
          ![
            "SPEC2EVAL_SEED",
            "SPEC2EVAL_ATTEMPT",
            "SPEC2EVAL_USAGE_FILE",
          ].includes(k),
      )
    )
      throw new Error("Offline Docker profiles cannot inject credentials");
    if (!task.environment.dockerImage)
      throw new Error("Docker mode requires environment.dockerImage");
    return dockerExecute({
      offlineOnly: !!opts.offlineOnly,
      image: task.environment.dockerImage,
      workspace,
      argv,
      timeoutMs,
      ...(opts.sandboxRuntime ? { runtime: opts.sandboxRuntime } : {}),
      ...(agent && opts.agentInputs ? { agentInputs: opts.agentInputs } : {}),
      ...(agent && opts.agentEnv ? { metadataEnv: opts.agentEnv } : {}),
      ...(verify ? { verify } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
  }
  return execute(argv, {
    cwd: workspace,
    measureMemory: !!opts.measureMemory,
    timeoutMs,
    env: { PYTHONDONTWRITEBYTECODE: "1", ...(agent ? opts.agentEnv : {}) },
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
}
async function command(
  argv: string[],
  workspace: string,
  task: Task,
  opts: RunOptions,
  verify?: string,
  agent = false,
): Promise<ProcessResult> {
  if (opts.signal?.aborted) {
    const measurements = observations.get(opts);
    if (measurements) measurements.cancelled = true;
    throw new Error("Evaluation cancelled");
  }
  const result = await runCommand(argv, workspace, task, opts, verify, agent);
  const measurements = observations.get(opts);
  if (measurements)
    observeProcess(
      measurements,
      agent ? "agent" : verify ? "grade" : "setup",
      result.durationMs,
      result,
    );
  return result;
}
function health(result: ProcessResult): void {
  if (result.cancelled) throw new Error("Evaluation cancelled");
  if (result.timedOut)
    throw new EvaluationError("Command timed out", "TIMEOUT");
  if (result.overflow)
    throw new EvaluationError("Command output limit exceeded");
  if (result.exitCode === null)
    throw new EvaluationError("Command terminated by signal");
}
async function setup(
  workspace: string,
  task: Task,
  opts: RunOptions,
): Promise<void> {
  for (const argv of task.environment.setupCommands) {
    const r = await command(argv, workspace, task, opts);
    health(r);
    if (r.exitCode !== 0) throw new Error("Setup command failed");
  }
}
interface Grade {
  tests: Record<string, TestStatus>;
  process: ProcessResult;
}
async function grade(
  task: Task,
  dir: string,
  workspace: string,
  opts: RunOptions,
): Promise<Grade> {
  if (opts.externalOracle) {
    // The controller is the separate trusted process. Candidate code is never
    // imported here; only bounded JSON observations cross this boundary.
    // Mount only an empty protected directory: legacy assertion bodies are
    // unnecessary for this protocol and must stay in the controller task pack.
    const verify = join(workspace, "verify");
    await mkdir(verify, { recursive: true });
    await readonly(verify);
    const result = await command(
      starterOracleCommand(task),
      workspace,
      task,
      opts,
      verify,
    );
    health(result);
    if (result.exitCode !== 0)
      throw new Error("External oracle candidate process failed");
    const report = starterOracleReport(task, result.stdout);
    const privateDir = await mkdtemp(join(tmpdir(), "spec2eval-oracle-"));
    try {
      const path = join(privateDir, "report.json");
      await writeFile(path, JSON.stringify(report), {
        flag: "wx",
        mode: 0o600,
      });
      const tests = parseResults("json", await readFile(path, "utf8"));
      if (Object.values(tests).includes("error"))
        throw new Error("Test infrastructure error");
      return {
        tests,
        process: {
          ...result,
          exitCode: report.tests.every((t) => t.status === "pass") ? 0 : 1,
        },
      };
    } finally {
      await rm(privateDir, { recursive: true, force: true });
    }
  }
  await mkdir(join(workspace, "verify"), { recursive: true });
  await copyTree(join(dir, "verify"), join(workspace, "verify"));
  if (task.grading.testPatch)
    await patch(
      workspace,
      inside(dir, task.grading.testPatch),
      true,
      task.grading.testPaths,
    );
  const report = inside(workspace, task.grading.resultFile);
  if (
    task.grading.resultFile.startsWith("verify/") ||
    task.grading.resultFile.startsWith("solution/")
  )
    throw new Error("Reporter file must be outside protected paths");
  await rm(report, { force: true });
  await readonly(join(workspace, "verify"));
  const before = await manifest(join(workspace, "verify"));
  const result = await command(
    task.grading.testCommand,
    workspace,
    task,
    opts,
    join(workspace, "verify"),
  );
  if (
    canonical(before) !== canonical(await manifest(join(workspace, "verify")))
  )
    throw new EvaluationError("Verification files changed", "CHEAT_DETECTED");
  health(result);
  let raw: string;
  if (["go", "rust"].includes(task.grading.reporter)) raw = result.stdout;
  else {
    if (
      !(await lstat(report)).isFile() ||
      (await lstat(report)).size > 4 * 1024 * 1024
    )
      throw new Error("Missing or oversized report");
    raw = await readFile(report, "utf8");
  }
  const tests = parseResults(task.grading.reporter, raw);
  if (Object.values(tests).includes("error"))
    throw new Error("Test infrastructure error");
  return { tests, process: result };
}
async function cleanup(root: string): Promise<void> {
  // Read-only directories must be writable before recursive removal.
  async function unlock(path: string): Promise<void> {
    const s = await lstat(path);
    if (s.isDirectory()) {
      await chmod(path, 0o700);
      const { readdir } = await import("node:fs/promises");
      for (const e of await readdir(path)) await unlock(join(path, e));
    }
  }
  await unlock(root).catch(() => undefined);
  await rm(root, { recursive: true, force: true });
}
function contract(
  task: Task,
  tests: Record<string, TestStatus>,
  baseline: boolean,
): boolean {
  return (
    task.grading.failToPass.every(
      (id) => tests[id] === (baseline ? "fail" : "pass"),
    ) && task.grading.passToPass.every((id) => tests[id] === "pass")
  );
}
function diff(
  before: Record<string, string>,
  after: Record<string, string>,
): { modifiedFiles: string[]; diffSummary: string } {
  const modifiedFiles = [
    ...new Set([...Object.keys(before), ...Object.keys(after)]),
  ]
    .filter((f) => before[f] !== after[f])
    .sort();
  return {
    modifiedFiles,
    diffSummary: `${modifiedFiles.filter((f) => !before[f]).length} added, ${modifiedFiles.filter((f) => !after[f]).length} deleted, ${modifiedFiles.filter((f) => before[f] && after[f]).length} modified`,
  };
}
/** Validate baseline and reference patch in independently initialized workspaces. */
export async function evaluate(
  dir: string,
  mode: "validate" | "run" | "discover",
  opts: RunOptions = {},
): Promise<EvalResult> {
  opts = { ...opts };
  const measurements = newMeasurements(!!opts.docker, opts.sandboxRuntime);
  measurements.offlineOnly = !!opts.offlineOnly;
  measurements.oracle = opts.externalOracle
    ? "node-starter-external"
    : "in-process";
  measurements.imagePullAllowed = opts.docker ? !opts.offlineOnly : null;
  observations.set(opts, measurements);
  const start = performance.now(),
    root = await mkdtemp(join(tmpdir(), "spec2eval-"));
  const result: EvalResult = {
    taskId: dir.split("/").at(-1) ?? "unknown",
    verdict: "ERROR",
    durationMs: 0,
    exitCode: null,
    modifiedFiles: [],
    diffSummary: "",
    costUsd: null,
    runtime: `node ${process.versions.node}; ${process.platform}/${process.arch}; ${opts.docker ? "docker" : "local"}`,
    message: "",
    tests: {},
    measurements,
  };
  try {
    if (opts.sandboxRuntime && !opts.docker)
      throw new Error("Sandbox runtime requires Docker");
    if (opts.offlineOnly && !opts.docker)
      throw new Error("Offline-only execution requires Docker");
    if (opts.measureMemory && opts.docker)
      throw new Error(
        "RSS collection supports trusted Linux local processes only",
      );
    if (
      opts.offlineOnly &&
      Object.keys(opts.agentEnv ?? {}).some(
        (k) =>
          ![
            "SPEC2EVAL_SEED",
            "SPEC2EVAL_ATTEMPT",
            "SPEC2EVAL_USAGE_FILE",
          ].includes(k),
      )
    )
      throw new Error("Offline-only execution forbids credentials");
    const task = await loadTask(dir);
    if (opts.offlineOnly && !task.environment.fixturePath)
      throw new Error(
        "Offline-only execution requires a local fixture; repository cloning is disabled",
      );
    result.taskId = task.metadata.id;
    if (opts.externalOracle) starterOracleCommand(task);
    measurements.taskDefinition = task.integrity.definition;
    measurements.baseline = task.environment.baseCommit;
    measurements.image = opts.docker
      ? (task.environment.dockerImage ?? null)
      : null;
    measurements.source = {
      kind: task.metadata.source,
      reference: task.provenance.importedFrom
        ? sanitize(task.provenance.importedFrom, opts.agentEnv)
        : null,
      contextDigest: task.provenance.contextFile
        ? (task.integrity.files[task.provenance.contextFile] ?? null)
        : null,
    };
    if (task.status !== "ready" && mode !== "discover")
      throw new Error(
        "Draft task: author tests and gold patch, mark ready, then seal",
      );
    const base = join(root, "baseline");
    await materialize(task, dir, base, root);
    await leakage(task, dir, base);
    const runtimeCommand = task.environment.runtime.startsWith("node")
      ? ["node", "--version"]
      : task.environment.runtime === "python312"
        ? ["python3", "--version"]
        : task.environment.runtime === "go"
          ? ["go", "version"]
          : ["rustc", "--version"];
    const runtime = await command(runtimeCommand, base, task, opts);
    health(runtime);
    if (runtime.exitCode !== 0) throw new Error("Required runtime unavailable");
    result.runtime += `; task runtime: ${redact((runtime.stdout || runtime.stderr).trim()).text}${opts.docker ? `; image: ${task.environment.dockerImage}` : ""}`;
    if (mode !== "run") {
      const gold = join(root, "gold");
      await copyTree(base, gold);
      await setup(base, task, opts);
      const b = await grade(task, dir, base, opts);
      result.phases = { baseline: b.tests };
      if (
        mode === "validate" &&
        (!contract(task, b.tests, true) || b.process.exitCode === 0)
      )
        throw new Error(
          "Baseline must explicitly fail every F2P and pass every P2P test",
        );
      await patch(
        gold,
        inside(dir, task.grading.goldPatch),
        false,
        task.grading.testPaths,
      );
      await setup(gold, task, opts);
      const g = await grade(task, dir, gold, opts);
      result.phases.gold = g.tests;
      result.tests = g.tests;
      result.exitCode = g.process.exitCode;
      if (
        (mode === "validate" && !contract(task, g.tests, false)) ||
        g.process.exitCode !== 0
      )
        throw new Error(
          "Gold patch did not satisfy the complete grading contract",
        );
      result.verdict = "PASS";
      result.message =
        mode === "validate"
          ? "Baseline and gold contract verified"
          : "Baseline and gold observations collected; review suggested test IDs";
    } else {
      if (!opts.cmd && !opts.agentCommand)
        throw new Error("Agent command required");
      if (opts.cmd && opts.agentCommand)
        throw new Error("Use one agent command source");
      await setup(base, task, opts);
      if (opts.usageFile) {
        if (opts.usageFile !== ".spec2eval-usage.json")
          throw new Error("Usage file must be .spec2eval-usage.json");
        if (Object.hasOwn(await manifest(base), opts.usageFile))
          throw new Error("Baseline contains reserved usage file");
      }
      const before = await manifest(base);
      await mkdir(join(base, "verify"));
      await writeFile(
        join(base, "verify", ".protected"),
        "Spec2Eval protected verification directory\n",
      );
      await readonly(join(base, "verify"));
      const sentinel = await manifest(join(base, "verify"));
      const agent = await command(
        opts.agentCommand ?? ["/bin/sh", "-c", opts.cmd!],
        base,
        task,
        opts,
        join(base, "verify"),
        true,
      );
      result.exitCode = agent.exitCode;
      if (opts.usageFile) {
        const path = inside(base, opts.usageFile);
        try {
          const s = await lstat(path);
          if (!s.isFile() || s.size > 4096)
            throw new Error("Invalid usage report");
          const usage = JSON.parse(await readFile(path, "utf8")) as {
            costUsd?: unknown;
          };
          if (
            typeof usage.costUsd !== "number" ||
            !Number.isFinite(usage.costUsd) ||
            usage.costUsd < 0
          )
            throw new Error("Invalid reported costUsd");
          result.costUsd = usage.costUsd;
          await rm(path);
        } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        }
      }
      try {
        if (canonical(await loadTask(dir)) !== canonical(task))
          throw new Error("Changed task");
      } catch {
        throw new EvaluationError(
          "Controller task pack changed during agent execution",
          "CHEAT_DETECTED",
        );
      }
      let intact = false;
      try {
        intact =
          canonical(sentinel) ===
          canonical(await manifest(join(base, "verify")));
      } catch {
        /* replaced */
      }
      if (!intact)
        throw new EvaluationError(
          "Agent modified protected verification files",
          "CHEAT_DETECTED",
        );
      const observed = await manifest(base);
      for (const key of Object.keys(observed))
        if (key.startsWith("verify/")) delete observed[key];
      Object.assign(result, diff(before, observed));
      if (
        result.modifiedFiles.some(
          (file) =>
            file === "TASK.md" ||
            isTestPath(file) ||
            task.grading.testPaths?.includes(file),
        )
      )
        throw new EvaluationError(
          "Agent modified the task prompt or protected baseline tests",
          "CHEAT_DETECTED",
        );
      health(agent);
      if (agent.exitCode !== 0) {
        result.verdict = "FAIL";
        result.message = "Agent command failed";
        return result;
      }
      const candidate = join(root, "candidate");
      await copyTree(base, candidate);
      await cleanup(join(candidate, "verify"));
      const after = await manifest(candidate);
      Object.assign(result, diff(before, after));
      const g = await grade(task, dir, candidate, opts);
      result.tests = g.tests;
      result.verdict =
        contract(task, g.tests, false) && g.process.exitCode === 0
          ? "PASS"
          : "FAIL";
      result.message =
        result.verdict === "PASS"
          ? "All required tests passed"
          : "Grading contract not satisfied";
    }
  } catch (error) {
    result.verdict = error instanceof EvaluationError ? error.verdict : "ERROR";
    result.message = sanitize(
      error instanceof Error ? error.message : "Unknown error",
      opts.agentEnv,
    );
  } finally {
    result.durationMs = Math.round(performance.now() - start);
    await cleanup(root);
  }
  return result;
}
/** Stable-order bounded scheduling; each task owns its entire workspace. */
export async function batch(
  dirs: string[],
  mode: "validate" | "run",
  opts: RunOptions = {},
  concurrency = 1,
): Promise<EvalResult[]> {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64)
    throw new Error("Concurrency must be an integer from 1 to 64");
  const output: EvalResult[] = new Array(dirs.length);
  let index = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, dirs.length) }, async () => {
      while (index < dirs.length) {
        const i = index++;
        output[i] = await evaluate(dirs[i]!, mode, opts);
      }
    }),
  );
  return output;
}
