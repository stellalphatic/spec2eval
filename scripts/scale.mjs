import { mkdir, writeFile, rm, mkdtemp } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir, cpus } from "node:os";
import { randomUUID } from "node:crypto";
import { canonical, sha256 } from "../dist/files.js";
import { loadProfile } from "../dist/profiles.js";
import { loadRun } from "../dist/experiments.js";
import { compareRuns } from "../dist/compare.js";
import { VERSION } from "../dist/version.js";

const out = resolve(process.argv[2] ?? "runs/scale.json");
const agent = await loadProfile("examples/agents/profiles.yaml", "demo-noop");
const root = await mkdtemp(join(tmpdir(), "spec2eval-scale-"));
const measurements = [];
try {
  for (const n of [100, 1000, 10000]) {
    const dir = join(root, String(n));
    await mkdir(dir);
    const timestamp = new Date().toISOString();
    const tasks = Array.from({ length: n }, (_, i) => ({
      id: `synthetic-${i}`,
      path: `/synthetic/${i}`,
      version: sha256(String(i)),
      baseCommit: `snapshot:${sha256(String(i))}`,
      runtime: "node22",
      image: null,
    }));
    const manifest = {
      schemaVersion: 1,
      id: randomUUID(),
      createdAt: timestamp,
      spec2evalVersion: VERSION,
      controller: {
        node: process.versions.node,
        platform: process.platform,
        arch: process.arch,
      },
      profilesFile: agent.path,
      agent: {
        name: agent.name,
        profile: agent.profile,
        inputDigests: agent.inputDigests,
        fingerprint: agent.fingerprint,
      },
      tasks,
      attemptsPerTask: 1,
      concurrency: 1,
      seed: 0,
      docker: false,
    };
    await writeFile(join(dir, "run.json"), JSON.stringify(manifest));
    const events = tasks.map((t) => ({
      id: `${t.id}:1`,
      taskVersion: t.version,
      index: 1,
      requestedSeed: Number.parseInt(sha256(`0:${t.id}:1`).slice(0, 8), 16),
      startedAt: timestamp,
      completedAt: timestamp,
      result: {
        taskId: t.id,
        verdict: "FAIL",
        durationMs: 0,
        exitCode: 1,
        modifiedFiles: [],
        diffSummary: "Synthetic event for artifact-processing measurement",
        costUsd: null,
        runtime: "synthetic",
        message: "No agent executed",
        tests: {},
      },
    }));
    await writeFile(
      join(dir, "validation.json"),
      JSON.stringify(
        events.map((e) => ({
          taskVersion: e.taskVersion,
          result: {
            ...e.result,
            verdict: "PASS",
            message: "Synthetic validation record; no task executed",
          },
        })),
      ),
    );
    await writeFile(
      join(dir, "attempts.jsonl"),
      events.map((e) => JSON.stringify(e) + "\n").join(""),
    );
    const start = performance.now();
    const run = await loadRun(dir);
    const loaded = performance.now();
    const comparison = compareRuns(run, run);
    const compared = performance.now();
    if (
      !run.complete ||
      comparison.tasks.length !== n ||
      comparison.regressions
    )
      throw new Error("Scale verification failed");
    measurements.push({
      tasks: n,
      events: n,
      loadMs: loaded - start,
      compareMs: compared - loaded,
      processRssBytes: process.memoryUsage().rss,
      manifestDigest: sha256(canonical(manifest)),
    });
  }
  const report = {
    measuredAt: new Date().toISOString(),
    node: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0]?.model,
    measurementKind: "synthetic-artifact-processing",
    measurements,
    limitations:
      "Measures parsing, validation and comparison of synthetic records only. It does not execute agents or tasks, measure distributed throughput, or demonstrate sandbox capacity. RSS includes the Node process and prior measurements.",
  };
  await mkdir(resolve(out, ".."), { recursive: true });
  await writeFile(out, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(report, null, 2));
} finally {
  await rm(root, { recursive: true, force: true });
}
