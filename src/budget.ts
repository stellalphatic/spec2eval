import { open, readFile, lstat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const reservationSchema = z.strictObject({
  attemptId: z.string().min(1),
  reservedMicrousd: z.number().int().positive().safe(),
  createdAt: z.iso.datetime(),
});
function micros(usd: number): number {
  const value = Math.ceil(usd * 1e6);
  if (!Number.isFinite(usd) || usd <= 0 || !Number.isSafeInteger(value))
    throw new Error(
      "Budget must be positive and representable in microdollars",
    );
  return value;
}

/** Controller-owned scheduling reservations. This is NOT provider billing enforcement.
 * Never refund unknown, failed, interrupted, or self-reported-cheap attempts.
 * Caller holds the run lock; serialized reservations are flushed before launch.
 */
export async function openBudget(
  dir: string,
  totalUsd: number,
  perAttemptUsd: number,
) {
  const limit = Math.floor(totalUsd * 1e6),
    perAttempt = micros(perAttemptUsd);
  micros(totalUsd);
  if (limit < 1)
    throw new Error("Total budget must be at least one microdollar");
  const path = join(dir, "budget.jsonl");
  let spent = 0;
  const reservedAttempts = new Set<string>();
  try {
    const stat = await lstat(path);
    if (!stat.isFile() || stat.size > 8 * 1024 * 1024)
      throw new Error("Invalid budget ledger");
    const raw = await readFile(path, "utf8");
    if (raw && !raw.endsWith("\n"))
      throw new Error(
        "Torn budget ledger; refusing to assume unrecorded spending is free",
      );
    for (const line of raw.split("\n").filter(Boolean)) {
      const r = reservationSchema.parse(JSON.parse(line));
      reservedAttempts.add(r.attemptId);
      if (r.reservedMicrousd !== perAttempt)
        throw new Error(
          "Budget reservation does not match the configured attempt cap",
        );
      spent += r.reservedMicrousd;
      if (!Number.isSafeInteger(spent) || spent > limit)
        throw new Error(
          "Budget ledger exceeds the configured reservation limit",
        );
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT")
      throw new Error(
        "Missing budget ledger; refusing to assume prior spending is free",
        { cause: e },
      );
    throw e;
  }
  let queue = Promise.resolve();
  return {
    reservedAttempts: reservedAttempts as ReadonlySet<string>,
    reserve(attemptId: string): Promise<void> {
      const next = queue.then(async () => {
        if (spent + perAttempt > limit)
          throw new Error(
            "Run reservation budget exhausted; completed attempts are saved. Reservations do not independently enforce provider billing.",
          );
        const handle = await open(path, "a", 0o600);
        try {
          await handle.writeFile(
            JSON.stringify({
              attemptId,
              reservedMicrousd: perAttempt,
              createdAt: new Date().toISOString(),
            }) + "\n",
          );
          await handle.sync();
          spent += perAttempt;
          reservedAttempts.add(attemptId);
        } finally {
          await handle.close();
        }
      });
      // Keep a failed ledger permanently closed within this controller.
      queue = next;
      return next;
    },
  };
}
