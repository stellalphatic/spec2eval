import {
  access,
  lstat,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from "node:fs/promises";
import { constants } from "node:fs";
import { dirname, isAbsolute, join, resolve, delimiter } from "node:path";
import { tmpdir } from "node:os";
import { parse } from "yaml";
import { z } from "zod";
import { canonical, inside, sha256 } from "./files.js";
import { execute } from "./process.js";
import { redact } from "./redact.js";

const argv = z.array(z.string().min(1).max(8192)).min(1).max(128);
const reserved =
  /^(?:PATH|HOME|TMPDIR|ENV|BASH_ENV|NODE_OPTIONS|NODE_PATH|PYTHONPATH|PYTHONHOME|LD_.*|DYLD_.*|SPEC2EVAL_.*)$/;
export const agentProfileSchema = z
  .strictObject({
    command: argv,
    model: z.string().min(1).max(240).optional(),
    configuration: z
      .record(
        z.string(),
        z.union([z.string(), z.number(), z.boolean(), z.null()]),
      )
      .default({}),
    timeoutMs: z.number().int().min(100).max(3600000).default(60000),
    env: z
      .array(
        z
          .string()
          .regex(/^[A-Z][A-Z0-9_]*$/)
          .refine((s) => !reserved.test(s), "Reserved environment variable"),
      )
      .max(32)
      .default([]),
    inputs: z.array(z.string().min(1)).max(32).default([]),
    maxCostUsd: z.number().positive().optional(),
    budgetArgs: argv.optional(),
  })
  .superRefine((p, c) => {
    if (
      (p.maxCostUsd !== undefined) !== (p.budgetArgs !== undefined) ||
      (p.budgetArgs && !p.budgetArgs.some((a) => a.includes("{budgetUsd}")))
    )
      c.addIssue({
        code: "custom",
        message:
          "maxCostUsd requires budgetArgs containing {budgetUsd}; the agent must enforce this limit",
      });
    if (
      new Set(p.env).size !== p.env.length ||
      new Set(p.inputs).size !== p.inputs.length
    )
      c.addIssue({
        code: "custom",
        message: "Duplicate environment or input entry",
      });
  });
export const profilesSchema = z.strictObject({
  schemaVersion: z.literal(1),
  profiles: z.record(
    z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
    agentProfileSchema,
  ),
});
export type AgentProfile = z.infer<typeof agentProfileSchema>;
export interface LoadedProfile {
  path: string;
  name: string;
  profile: AgentProfile;
  command: string[];
  inputDigests: Record<string, string>;
  fingerprint: string;
}
export async function loadProfile(
  path: string,
  name: string,
): Promise<LoadedProfile> {
  const stat = await lstat(path);
  if (!stat.isFile() || stat.size > 1024 * 1024)
    throw new Error("Profiles must be a regular file within 1 MiB");
  const config = profilesSchema.parse(
    parse(await readFile(path, "utf8"), { maxAliasCount: 0 }),
  );
  if (!Object.hasOwn(config.profiles, name))
    throw new Error(`Unknown agent profile: ${name}`);
  const profile = config.profiles[name]!;
  if (redact(JSON.stringify(profile)).replacements)
    throw new Error(
      "Profile contains secret-like literals; use environment variable names instead",
    );
  const inputDigests: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  for (const input of profile.inputs) {
    const file = inside(dirname(resolve(path)), input);
    const base = await realpath(dirname(resolve(path)));
    if ((await realpath(file)) !== inside(base, input))
      throw new Error("Profile inputs cannot traverse symlinks");
    const s = await lstat(file);
    if (!s.isFile() || s.size > 16 * 1024 * 1024)
      throw new Error("Profile inputs must be regular files within 16 MiB");
    inputDigests[input] = sha256(await readFile(file));
  }
  const command = profile.command.map((part) =>
    part.replaceAll("{profileDir}", dirname(resolve(path))),
  );
  if (profile.budgetArgs)
    command.push(
      ...profile.budgetArgs.map((part) =>
        part.replaceAll("{budgetUsd}", String(profile.maxCostUsd)),
      ),
    );
  return {
    path: resolve(path),
    name,
    profile,
    command,
    inputDigests,
    fingerprint: sha256(canonical({ name, profile, inputDigests })),
  };
}
/** Resolve only explicitly named credentials. Never serialize this object. */
export function profileEnvironment(
  agent: LoadedProfile,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const name of agent.profile.env) {
    const value = process.env[name];
    if (!value) throw new Error(`Missing agent environment variable: ${name}`);
    env[name] = value;
  }
  return env;
}
export function sanitize(
  text: string,
  secrets: Record<string, string> = {},
): string {
  for (const secret of Object.values(secrets).sort(
    (a, b) => b.length - a.length,
  ))
    if (secret) text = text.split(secret).join("[REDACTED]");
  return redact(text).text;
}
export async function doctor(
  agent: LoadedProfile,
  smoke = false,
): Promise<{
  ok: boolean;
  checks: { name: string; ok: boolean; message: string }[];
}> {
  const checks: { name: string; ok: boolean; message: string }[] = [];
  let env: Record<string, string> = {};
  try {
    env = profileEnvironment(agent);
    checks.push({
      name: "environment",
      ok: true,
      message: "Required environment variables are present; values are omitted",
    });
  } catch (e) {
    checks.push({
      name: "environment",
      ok: false,
      message: (e as Error).message,
    });
  }
  const executable = agent.command[0]!;
  const candidates = isAbsolute(executable)
    ? [executable]
    : executable.includes("/")
      ? []
      : (process.env.PATH ?? "")
          .split(delimiter)
          .map((p) => join(p, executable));
  let found = false;
  for (const file of candidates) {
    try {
      await access(file, constants.X_OK);
      found = true;
      break;
    } catch {
      /* next PATH entry */
    }
  }
  checks.push({
    name: "command",
    ok: found,
    message: found
      ? "Agent executable found"
      : "Executable not found; use PATH or an absolute path / {profileDir}",
  });
  if (smoke && checks.every((c) => c.ok)) {
    const root = await mkdtemp(join(tmpdir(), "spec2eval-smoke-"));
    try {
      await writeFile(
        join(root, "TASK.md"),
        "Create a file named smoke-ok.txt containing exactly: SPEC2EVAL_OK\n",
      );
      const result = await execute(agent.command, {
        cwd: root,
        env,
        timeoutMs: agent.profile.timeoutMs,
      });
      let marker = "";
      const path = join(root, "smoke-ok.txt");
      try {
        const s = await lstat(path);
        if (s.isFile() && s.size < 1024) marker = await readFile(path, "utf8");
      } catch {
        /* no marker */
      }
      const ok =
        result.exitCode === 0 &&
        !result.timedOut &&
        !result.overflow &&
        marker.trim() === "SPEC2EVAL_OK";
      checks.push({
        name: "smoke",
        ok,
        message: ok
          ? "Agent completed the TASK.md smoke task"
          : "Agent did not complete the smoke task successfully",
      });
    } catch (e) {
      checks.push({
        name: "smoke",
        ok: false,
        message: sanitize((e as Error).message, env),
      });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
  return { ok: checks.every((c) => c.ok), checks };
}
