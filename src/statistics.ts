import type { SavedRun } from "./experiments.js";

function counts(n: number, successes: number): void {
  if (
    !Number.isSafeInteger(n) ||
    n < 1 ||
    !Number.isSafeInteger(successes) ||
    successes < 0 ||
    successes > n
  )
    throw new Error(
      "Expected integer counts with 0 <= successes <= n and n > 0",
    );
}

/** Two-sided 95% Wilson score interval for independent Bernoulli trials. */
export function wilson95(n: number, successes: number): [number, number] {
  counts(n, successes);
  const z = 1.959963984540054,
    p = successes / n,
    z2 = z * z;
  const center = (p + z2 / (2 * n)) / (1 + z2 / n);
  const radius =
    (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return [Math.max(0, center - radius), Math.min(1, center + radius)];
}

/** Unbiased pass@k estimator, only meaningful for iid samples of one fixed task. */
export function passAtK(n: number, successes: number, k: number): number {
  counts(n, successes);
  if (!Number.isSafeInteger(k) || k < 1 || k > n)
    throw new Error("k must be an integer between 1 and the sample count");
  if (n - successes < k) return 1;
  let miss = 1;
  for (let i = 0; i < k; i++) miss *= (n - successes - i) / (n - i);
  return 1 - miss;
}

export function runStatistics(
  run: SavedRun,
  options: { iid?: boolean; k?: number[] } = {},
) {
  if (!run.complete) throw new Error("Statistics require a complete run");
  const ks = [...new Set(options.k ?? [1])];
  for (const k of ks) passAtK(run.manifest.attemptsPerTask, 0, k);
  const tasks = run.manifest.tasks.map((task) => {
    const attempts = run.attempts.filter((a) => a.result.taskId === task.id);
    const n = attempts.length;
    if (n !== run.manifest.attemptsPerTask)
      throw new Error("Incomplete task samples");
    const successes = attempts.filter(
      (a) => a.result.verdict === "PASS",
    ).length;
    const invalid = attempts.filter((a) =>
      ["ERROR", "CHEAT_DETECTED"].includes(a.result.verdict),
    ).length;
    const infer = !!options.iid && invalid === 0;
    return {
      taskId: task.id,
      n,
      successes,
      invalid,
      observedRate: successes / n,
      wilson95: infer ? wilson95(n, successes) : null,
      passAtK: infer
        ? Object.fromEntries(
            ks.map((k) => [String(k), passAtK(n, successes, k)]),
          )
        : null,
    };
  });
  const invalidAttempts = tasks.reduce((n, t) => n + t.invalid, 0);
  return {
    runId: run.manifest.id,
    iidAssumptionDeclared: !!options.iid,
    invalidAttempts,
    tasks,
    macroPassAtK:
      options.iid && invalidAttempts === 0
        ? Object.fromEntries(
            ks.map((k) => [
              String(k),
              tasks.reduce((n, t) => n + t.passAtK![String(k)]!, 0) /
                tasks.length,
            ]),
          )
        : null,
    warnings: [
      "IID is a caller-declared sampling assumption, not something Spec2Eval verifies. Repeated seeds, deterministic agents, adaptive attempts and shared state can invalidate it.",
      "Intervals apply separately to each fixed task, are not simultaneous bounds, and do not quantify generalization to unseen tasks. No significance test between configurations is performed.",
      "Invalid attempts suppress inference for their task and the aggregate; they are never silently dropped. Timeouts count as failures.",
      ...(!options.iid
        ? [
            "Inference disabled: declare --iid only with a justified independent, identically distributed sampling protocol.",
          ]
        : []),
    ],
  };
}
