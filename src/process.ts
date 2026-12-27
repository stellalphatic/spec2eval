import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";

export interface ProcessResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  overflow: boolean;
  durationMs: number;
  cancelled?: boolean;
  stdoutBytes?: number;
  stderrBytes?: number;
  oomKilled?: boolean | null;
  containerExitCode?: number | null;
}
export interface ProcessOptions {
  cwd: string;
  timeoutMs?: number;
  env?: Record<string, string>;
  maxBytes?: number;
  signal?: AbortSignal;
}
/** Bounded subprocess execution, with process-group cleanup on POSIX. */
export async function execute(
  argv: string[],
  options: ProcessOptions,
): Promise<ProcessResult> {
  if (options.signal?.aborted)
    return {
      exitCode: null,
      stdout: "",
      stderr: "",
      timedOut: false,
      overflow: false,
      durationMs: 0,
      cancelled: true,
      stdoutBytes: 0,
      stderrBytes: 0,
    };
  const started = performance.now(),
    max = options.maxBytes ?? 2 * 1024 * 1024;
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH,
    LANG: "C.UTF-8",
    HOME: options.cwd,
    TMPDIR: "/tmp",
    ...options.env,
  };
  return new Promise((resolve, reject) => {
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd: options.cwd,
      env,
      detached: process.platform !== "win32",
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      bytes = 0,
      stdoutBytes = 0,
      stderrBytes = 0,
      timedOut = false,
      overflow = false;
    let cancelled = false;
    const kill = (): void => {
      try {
        if (child.pid && process.platform !== "win32")
          process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        /* already gone */
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, options.timeoutMs ?? 60000);
    const abort = (): void => {
      cancelled = true;
      kill();
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) abort();
    const outDecoder = new StringDecoder("utf8"),
      errDecoder = new StringDecoder("utf8");
    const collect =
      (isOut: boolean) =>
      (data: Buffer): void => {
        bytes += data.length;
        if (isOut) stdoutBytes += data.length;
        else stderrBytes += data.length;
        if (bytes > max) {
          overflow = true;
          kill();
          return;
        }
        if (isOut) stdout += outDecoder.write(data);
        else stderr += errDecoder.write(data);
      };
    child.stdout.on("data", collect(true));
    child.stderr.on("data", collect(false));
    child.on("error", (error) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      kill();
      reject(error);
    });
    child.on("exit", kill);
    child.on("close", (code) => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      kill();
      stdout += outDecoder.end();
      stderr += errDecoder.end();
      resolve({
        exitCode: code,
        stdout,
        stderr,
        timedOut,
        overflow,
        durationMs: performance.now() - started,
        cancelled,
        stdoutBytes,
        stderrBytes,
      });
    });
  });
}
export async function checked(
  argv: string[],
  cwd: string,
  timeoutMs = 60000,
): Promise<string> {
  const r = await execute(argv, { cwd, timeoutMs, maxBytes: 16 * 1024 * 1024 });
  if (r.exitCode !== 0 || r.timedOut || r.overflow)
    throw new Error(
      `Command failed: ${argv[0]} (${r.timedOut ? "timeout" : r.exitCode})`,
    );
  return r.stdout;
}
export interface ContainerOptions {
  image: string;
  workspace: string;
  verify?: string;
  timeoutMs: number;
  argv: string[];
  signal?: AbortSignal;
  runtime?: "runc" | "runsc";
  agentInputs?: string;
  metadataEnv?: Record<string, string>;
}
/** Separate non-root, offline container per command. Never mount a task pack. */
export async function dockerExecute(
  o: ContainerOptions,
): Promise<ProcessResult> {
  if (process.getuid?.() === 0)
    throw new Error("Docker runner requires a non-root host user");
  const name = `spec2eval-${randomUUID()}`;
  const args = [
    "docker",
    "run",
    "--runtime",
    o.runtime ?? "runc",
    "--name",
    name,
    "--network",
    "none",
    "--read-only",
    "--cap-drop",
    "ALL",
    "--security-opt",
    "no-new-privileges",
    "--pids-limit",
    "128",
    "--memory",
    "512m",
    "--cpus",
    "1",
    "--user",
    `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
    "--tmpfs",
    "/tmp:rw,nosuid,nodev,size=128m",
    "--mount",
    `type=bind,src=${o.workspace},dst=/workspace`,
    "--workdir",
    "/workspace",
    "--env",
    "HOME=/tmp",
    "--env",
    "PYTHONDONTWRITEBYTECODE=1",
  ];
  for (const [key, value] of Object.entries(o.metadataEnv ?? {})) {
    if (
      !["SPEC2EVAL_SEED", "SPEC2EVAL_ATTEMPT", "SPEC2EVAL_USAGE_FILE"].includes(
        key,
      )
    )
      throw new Error("Offline containers accept controller metadata only");
    args.push("--env", `${key}=${value}`);
  }
  if (o.agentInputs)
    args.push(
      "--mount",
      `type=bind,src=${o.agentInputs},dst=/agent-inputs,readonly`,
    );
  if (o.verify)
    args.push(
      "--mount",
      `type=bind,src=${o.verify},dst=/workspace/verify,readonly`,
    );
  args.push(o.image, ...o.argv);
  let result: ProcessResult | undefined;
  try {
    result = await execute(args, {
      cwd: o.workspace,
      timeoutMs: o.timeoutMs,
      ...(o.signal ? { signal: o.signal } : {}),
    });
    return result;
  } finally {
    if (result) {
      result.oomKilled = null;
      result.containerExitCode = null;
      try {
        const inspection = await execute(
          ["docker", "inspect", "--format", "{{json .State}}", name],
          { cwd: o.workspace, timeoutMs: 10000, maxBytes: 16384 },
        );
        if (
          inspection.exitCode === 0 &&
          !inspection.timedOut &&
          !inspection.overflow
        ) {
          const state: unknown = JSON.parse(inspection.stdout);
          if (
            state &&
            typeof state === "object" &&
            "Running" in state &&
            state.Running === false &&
            "Status" in state &&
            ["exited", "dead"].includes(String(state.Status)) &&
            "OOMKilled" in state &&
            typeof state.OOMKilled === "boolean" &&
            "ExitCode" in state &&
            Number.isInteger(state.ExitCode)
          ) {
            result.oomKilled = state.OOMKilled;
            result.containerExitCode = state.ExitCode as number;
          }
        }
      } catch {
        // Inspection is best-effort evidence, never a replacement verdict.
      }
    }
    await execute(["docker", "rm", "-f", name], {
      cwd: o.workspace,
      timeoutMs: 10000,
    }).catch(() => undefined);
  }
}
