import { open, rename, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { type EvalResult, type Measurements } from "./schema.js";
import { type ProcessResult } from "./process.js";
import { sanitize } from "./profiles.js";

export type Phase = "setup" | "agent" | "grade";
export function newMeasurements(
  docker: boolean,
  runtime: "runc" | "runsc" = "runc",
): Measurements {
  return {
    sandbox: docker
      ? runtime === "runsc"
        ? "docker-runsc"
        : "docker-runc"
      : "local",
    phases: { setup: null, agent: null, grade: null },
    stdoutBytes: null,
    stderrBytes: null,
    timedOut: false,
    outputOverflow: false,
    cancelled: false,
    peakMemoryBytes: null,
    taskDefinition: null,
    baseline: null,
    image: null,
    source: null,
    commands: [],
    commandsTruncated: false,
  };
}
export function observeProcess(
  measurements: Measurements,
  phase: Phase,
  durationMs: number,
  result?: ProcessResult,
  cancelled = false,
): void {
  measurements.phases[phase] = (measurements.phases[phase] ?? 0) + durationMs;
  for (const key of ["stdoutBytes", "stderrBytes"] as const) {
    // An unobserved command makes the total unknown; do not undercount it.
    if (
      result?.[key] !== undefined &&
      (measurements.commands.length === 0 || measurements[key] !== null)
    )
      measurements[key] = (measurements[key] ?? 0) + result[key];
    else measurements[key] = null;
  }
  const first = measurements.commands.length === 0;
  if (
    result?.peakMemoryBytes != null &&
    result.memoryMethod === "linux-gnu-time-maxrss" &&
    measurements.sandbox === "local" &&
    (first || measurements.peakMemoryBytes !== null)
  ) {
    measurements.peakMemoryBytes = Math.max(
      measurements.peakMemoryBytes ?? 0,
      result.peakMemoryBytes,
    );
    measurements.memoryMethod = result.memoryMethod;
  } else {
    measurements.peakMemoryBytes = null;
    measurements.memoryMethod = null;
  }
  measurements.timedOut ||= result?.timedOut ?? false;
  measurements.outputOverflow ||= result?.overflow ?? false;
  measurements.cancelled ||= result?.cancelled ?? cancelled;
  if (measurements.commands.length === 64) {
    measurements.commandsTruncated = true;
    return;
  }
  measurements.commands.push({
    phase,
    durationMs,
    peakMemoryBytes: result?.peakMemoryBytes ?? null,
    memoryMethod: result?.memoryMethod ?? null,
    stdoutBytes: result?.stdoutBytes ?? null,
    stderrBytes: result?.stderrBytes ?? null,
    exitCode: result?.exitCode ?? null,
    timedOut: result?.timedOut ?? false,
    outputOverflow: result?.overflow ?? false,
    cancelled: result?.cancelled ?? cancelled,
    oomKilled:
      measurements.sandbox === "local" ? null : (result?.oomKilled ?? null),
    containerExitCode:
      measurements.sandbox === "local"
        ? null
        : (result?.containerExitCode ?? null),
  });
}

export const MAX_TRACE_BYTES = 4 * 1024 * 1024;
export const MAX_TRACE_RECORD_BYTES = 64 * 1024;
type TraceEntry = { result: EvalResult; attemptId?: string };
/** Metadata only: never copy command text, process output, patches or messages. */
export async function writeRunTrace(
  path: string,
  entries: Iterable<TraceEntry>,
): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  const handle = await open(temporary, "wx", 0o600);
  let bytes = 0,
    written = 0,
    omitted = 0,
    truncated = false;
  try {
    for (const { result: r, attemptId } of entries) {
      let clipped = false;
      const text = (value: string): string => {
        const clean = sanitize(value);
        if (clean.length > 512) clipped = true;
        return clean.slice(0, 512);
      };
      const m = r.measurements;
      const record = {
        type: "evaluation",
        schemaVersion: 1,
        taskId: text(r.taskId),
        attemptId: attemptId === undefined ? null : text(attemptId),
        taskDefinition: m?.taskDefinition ?? null,
        baseline: m?.baseline ? text(m.baseline) : null,
        sandbox: m?.sandbox ?? null,
        offlineOnly: m?.offlineOnly ?? null,
        imagePullAllowed: m?.imagePullAllowed ?? null,
        oracle: m?.oracle ?? null,
        image: m?.image ? text(m.image) : null,
        source: m?.source
          ? {
              ...m.source,
              reference:
                m.source.reference === null ? null : text(m.source.reference),
            }
          : null,
        verdict: r.verdict,
        durationMs: r.durationMs,
        exitCode: r.exitCode,
        phases: m?.phases ?? null,
        stdoutBytes: m?.stdoutBytes ?? null,
        stderrBytes: m?.stderrBytes ?? null,
        timedOut: m?.timedOut ?? null,
        outputOverflow: m?.outputOverflow ?? null,
        cancelled: m?.cancelled ?? null,
        peakMemoryBytes: m?.peakMemoryBytes ?? null,
        memoryMethod: m?.memoryMethod ?? null,
        commands: m?.commands ?? null,
        changedFiles: r.modifiedFiles.slice(0, 128).map(text),
        tests: Object.entries(r.tests)
          .slice(0, 128)
          .map(([id, status]) => ({ id: text(id), status })),
        outputIncluded: false,
        outputTruncated: m?.outputOverflow ?? null,
        truncated: false,
      };
      record.truncated =
        clipped ||
        !!m?.commandsTruncated ||
        r.modifiedFiles.length > 128 ||
        Object.keys(r.tests).length > 128;
      let line = JSON.stringify(record) + "\n";
      if (Buffer.byteLength(line) > MAX_TRACE_RECORD_BYTES) {
        record.changedFiles = [];
        record.tests = [];
        record.truncated = true;
        line = JSON.stringify(record) + "\n";
      }
      truncated ||= record.truncated;
      const size = Buffer.byteLength(line);
      if (
        size > MAX_TRACE_RECORD_BYTES ||
        bytes + size > MAX_TRACE_BYTES - 1024
      ) {
        omitted++;
        truncated = true;
        continue;
      }
      await handle.writeFile(line);
      bytes += size;
      written++;
    }
    await handle.writeFile(
      JSON.stringify({
        type: "summary",
        recordsWritten: written,
        recordsOmitted: omitted,
        truncated,
        outputIncluded: false,
      }) + "\n",
    );
    await handle.sync();
    await handle.close();
    await rename(temporary, path);
  } finally {
    await handle.close();
    await rm(temporary, { force: true });
  }
}
