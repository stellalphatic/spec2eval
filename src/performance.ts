import { z } from "zod";
import { resultSchema } from "./schema.js";

const limit = z.number().finite().nonnegative();
/** Limits describe an observed evaluation run, not candidate algorithm speed. */
export const performancePolicySchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    maxDurationMs: limit.optional(),
    maxAgentMs: limit.optional(),
    maxGradeMs: limit.optional(),
    maxStdoutBytes: limit.int().optional(),
    maxStderrBytes: limit.int().optional(),
    maxPeakMemoryBytes: limit.int().optional(),
    memoryMethod: z.literal("linux-gnu-time-maxrss").optional(),
  })
  .superRefine((p, c) => {
    if (!Object.keys(p).some((k) => k.startsWith("max")))
      c.addIssue({
        code: "custom",
        message: "At least one performance limit is required",
      });
    if ((p.maxPeakMemoryBytes !== undefined) !== (p.memoryMethod !== undefined))
      c.addIssue({
        code: "custom",
        message: "Memory limit requires its explicit collection method",
      });
  });
export function assessPerformance(input: unknown, policyInput: unknown) {
  const results = z.array(resultSchema).min(1).parse(input);
  const policy = performancePolicySchema.parse(policyInput);
  const attempts = results.map((r) => {
    const values = {
      maxDurationMs: r.durationMs,
      maxAgentMs: r.measurements?.phases.agent ?? null,
      maxGradeMs: r.measurements?.phases.grade ?? null,
      maxStdoutBytes: r.measurements?.stdoutBytes ?? null,
      maxStderrBytes: r.measurements?.stderrBytes ?? null,
      maxPeakMemoryBytes:
        r.measurements?.memoryMethod === policy.memoryMethod
          ? (r.measurements?.peakMemoryBytes ?? null)
          : null,
    };
    const checks = Object.entries(values).flatMap(([key, observed]) => {
      const maximum = policy[key as keyof typeof values];
      if (maximum === undefined) return [];
      return [
        {
          metric: key,
          maximum,
          observed,
          status:
            observed === null
              ? "UNKNOWN"
              : observed <= maximum
                ? "PASS"
                : "FAIL",
        },
      ];
    });
    const status =
      r.verdict !== "PASS" || checks.some((c) => c.status === "FAIL")
        ? "FAIL"
        : checks.some((c) => c.status === "UNKNOWN")
          ? "UNKNOWN"
          : "PASS";
    return { taskId: r.taskId, verdict: r.verdict, status, checks };
  });
  return {
    schemaVersion: 1,
    policy,
    passed: attempts.every((a) => a.status === "PASS"),
    attempts,
  };
}
