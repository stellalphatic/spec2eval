import { z } from "zod";

const safePath = z
  .string()
  .min(1)
  .max(1024)
  .refine(
    (v) =>
      !v.startsWith("/") &&
      !v.includes("\\") &&
      v.split("/").every((p) => p !== ".." && p !== "." && p !== "") &&
      !v.includes("\0"),
    "Expected a portable relative path",
  );
const digest = z.string().regex(/^[a-f0-9]{64}$/);
const command = z.array(z.string().max(8192)).min(1).max(128);
const ids = z.array(z.string().min(1).max(1024)).max(10000);
/** Canonical v1 task definition. Unknown fields fail closed. */
export const taskSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    status: z.enum(["draft", "ready"]),
    metadata: z.strictObject({
      id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/),
      title: z.string().min(1).max(240),
      difficulty: z.enum(["easy", "medium", "hard"]),
      tags: z.array(z.string().max(80)).max(50),
      language: z.enum(["typescript", "javascript", "python", "go", "rust"]),
      source: z.enum(["agenttape", "git-commit", "manual"]),
      createdAt: z.iso.datetime(),
    }),
    environment: z
      .strictObject({
        fixturePath: safePath.optional(),
        repoUrl: z
          .url()
          .refine(
            (v) =>
              v.startsWith("https://") &&
              !new URL(v).username &&
              !new URL(v).password,
          )
          .optional(),
        baseCommit: z
          .string()
          .regex(/^(?:[a-f0-9]{40}|snapshot:[a-f0-9]{64}|DRAFT)$/),
        runtime: z.enum(["node22", "node24", "python312", "go", "rust"]),
        setupCommands: z.array(command).max(20),
        dockerImage: z
          .string()
          .regex(/^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,250}$/)
          .optional(),
      })
      .refine(
        (e) =>
          Number(Boolean(e.fixturePath)) + Number(Boolean(e.repoUrl)) === 1,
        "Exactly one baseline source is required",
      ),
    problem: safePath,
    grading: z
      .strictObject({
        testCommand: command,
        reporter: z.enum(["json", "jest", "junit", "go", "rust"]),
        resultFile: safePath,
        failToPass: ids.min(1),
        passToPass: ids,
        goldPatch: safePath,
        testPatch: safePath.optional(),
        testPaths: z.array(safePath).max(1000).optional(),
        timeoutMs: z.number().int().min(100).max(3600000),
      })
      .refine(
        (g) =>
          new Set([...g.failToPass, ...g.passToPass]).size ===
          g.failToPass.length + g.passToPass.length,
        "Test IDs must be unique and disjoint",
      ),
    provenance: z.strictObject({
      allowedBaselineOverlaps: z
        .array(
          z.strictObject({
            path: safePath.refine(
              (p) => p !== "TASK.md",
              "Problem prompts cannot allow solution overlap",
            ),
            snippetSha256: digest,
            reason: z.string().min(1).max(500),
          }),
        )
        .max(100)
        .optional(),
      importedFrom: z.string().max(1024).optional(),
      contextFile: safePath.optional(),
      redaction: z
        .strictObject({ replacements: z.number().int().nonnegative() })
        .optional(),
    }),
    integrity: z.strictObject({
      algorithm: z.literal("sha256"),
      definition: digest,
      files: z.record(safePath, digest),
    }),
  })
  .superRefine((t, c) => {
    if (t.status === "ready" && t.environment.baseCommit === "DRAFT")
      c.addIssue({
        code: "custom",
        message: "Ready task requires a pinned baseline",
      });
    if (
      t.environment.fixturePath &&
      !["DRAFT"].includes(t.environment.baseCommit) &&
      !t.environment.baseCommit.startsWith("snapshot:")
    )
      c.addIssue({
        code: "custom",
        message: "Fixtures require snapshot digest",
      });
    if (
      t.environment.repoUrl &&
      t.environment.baseCommit.startsWith("snapshot:")
    )
      c.addIssue({ code: "custom", message: "Repository requires git commit" });
    if (!t.grading.goldPatch.startsWith("solution/"))
      c.addIssue({
        code: "custom",
        message: "Gold patch must be in solution/",
      });
    if (t.grading.testPatch && !t.grading.testPatch.startsWith("verify/"))
      c.addIssue({ code: "custom", message: "Test patch must be in verify/" });
  });
export type Task = z.infer<typeof taskSchema>;
export type Verdict = "PASS" | "FAIL" | "TIMEOUT" | "ERROR" | "CHEAT_DETECTED";
const measuredNumber = z.number().finite().nonnegative();
const measuredBytes = measuredNumber.int().nullable();
export const commandMeasurementSchema = z.strictObject({
  phase: z.enum(["setup", "agent", "grade"]),
  durationMs: measuredNumber,
  stdoutBytes: measuredBytes,
  stderrBytes: measuredBytes,
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  outputOverflow: z.boolean(),
  cancelled: z.boolean(),
  oomKilled: z.boolean().nullable(),
  containerExitCode: z.number().int().nullable(),
  peakMemoryBytes: measuredBytes.optional(),
  memoryMethod: z.literal("linux-gnu-time-maxrss").nullable().optional(),
});
export const measurementsSchema = z
  .strictObject({
    sandbox: z.enum(["local", "docker-runc", "docker-runsc"]),
    offlineOnly: z.boolean().optional(),
    imagePullAllowed: z.boolean().nullable().optional(),
    oracle: z.enum(["in-process", "node-starter-external"]).optional(),
    phases: z.strictObject({
      setup: measuredNumber.nullable(),
      agent: measuredNumber.nullable(),
      grade: measuredNumber.nullable(),
    }),
    stdoutBytes: measuredBytes,
    stderrBytes: measuredBytes,
    timedOut: z.boolean(),
    outputOverflow: z.boolean(),
    cancelled: z.boolean(),
    peakMemoryBytes: measuredBytes,
    memoryMethod: z.literal("linux-gnu-time-maxrss").nullable().optional(),
    taskDefinition: digest.nullable(),
    baseline: z.string().nullable(),
    image: z.string().nullable(),
    source: z
      .strictObject({
        kind: z.enum(["agenttape", "git-commit", "manual"]),
        reference: z.string().nullable(),
        contextDigest: digest.nullable(),
      })
      .nullable(),
    commands: z.array(commandMeasurementSchema).max(64),
    commandsTruncated: z.boolean(),
  })
  .refine(
    (m) =>
      (m.peakMemoryBytes === null ||
        (m.sandbox === "local" &&
          m.memoryMethod === "linux-gnu-time-maxrss")) &&
      m.commands.every(
        (c) =>
          c.peakMemoryBytes == null ||
          (m.sandbox === "local" && c.memoryMethod === "linux-gnu-time-maxrss"),
      ),
    "Numeric memory requires a documented local collector",
  );
export type Measurements = z.infer<typeof measurementsSchema>;
export const resultSchema = z.strictObject({
  taskId: z.string(),
  verdict: z.enum(["PASS", "FAIL", "TIMEOUT", "ERROR", "CHEAT_DETECTED"]),
  durationMs: z.number().nonnegative(),
  exitCode: z.number().int().nullable(),
  modifiedFiles: z.array(z.string()),
  diffSummary: z.string(),
  costUsd: z.number().nonnegative().nullable(),
  runtime: z.string(),
  message: z.string(),
  tests: z.record(z.string(), z.enum(["pass", "fail", "skip", "error"])),
  measurements: measurementsSchema.optional(),
  phases: z
    .record(
      z.string(),
      z.record(z.string(), z.enum(["pass", "fail", "skip", "error"])),
    )
    .optional(),
});
export type EvalResult = z.infer<typeof resultSchema>;
