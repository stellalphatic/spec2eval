// Reproduce the current importer boundary without changing the dependency pin.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, access, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fromTape } from "../dist/generators.js";
import { loadTask } from "../dist/files.js";

const packageDir = resolve(process.argv[2] ?? "");
assert.equal(
  JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")).version,
  "0.3.0",
  "Pass the installed @agent-tape/core@0.3.0 directory",
);
const core = await import(
  pathToFileURL(join(packageDir, "dist/index.js")).href
);
const scratch = await mkdtemp(join(tmpdir(), "spec2eval-tape-compat-"));
try {
  for (const kind of [
    "basic",
    "agent-name",
    "chain",
    "sidecar",
    "structural-v2",
    "scrubbed",
    "incomplete",
    "zstd",
  ]) {
    let tape = await core.record(
      async (session) => {
        await session.wrapShell("synthetic-test", async () => {
          throw Error("synthetic failure");
        })({ command: "npm test", gitSha: "a".repeat(40) });
      },
      "synthetic-snapshot",
      kind === "agent-name" ? "synthetic-agent" : undefined,
    );
    if (kind === "structural-v2") {
      const run = await new core.Session({
        mode: "live",
        structuralVersion: 2,
      }).run(async (session) => {
        await session.wrapShell("synthetic-test", async () => {
          throw Error("synthetic failure");
        })({ command: "npm test" });
      });
      tape = run.tape;
    }
    if (kind === "scrubbed") tape = core.scrubTape(tape);
    if (kind === "incomplete") tape.header.incomplete = true;
    const original = join(scratch, `${kind}.tape.jsonl`);
    const path = kind === "zstd" ? original + ".zst" : original;
    await core.writeTape(original, tape, {
      chain: kind === "chain",
      deduplicate: kind === "sidecar",
      blobThreshold: 1,
    });
    assert.ok((await core.readTape(original)).result.failure);
    if (kind === "zstd") {
      await core.archiveTape(original, path);
      const restored = join(scratch, "restored.tape.jsonl");
      await core.restoreArchive(path, restored);
      assert.ok((await core.readTape(restored)).result.failure);
    }
    const originalBytes = await readFile(path);
    const out = join(scratch, `${kind}-task`);
    if (kind === "basic") {
      await fromTape(path, out);
      assert.equal((await loadTask(out)).status, "draft");
      const context = JSON.parse(
        await readFile(join(out, "provenance/context.txt"), "utf8"),
      );
      assert.equal(context.snapshotId, "synthetic-snapshot");
      assert.equal(context.gitSha, "a".repeat(40));
    } else {
      await assert.rejects(fromTape(path, out));
      await assert.rejects(access(out));
    }
    assert.deepEqual(
      await readFile(path),
      originalBytes,
      "import must not rewrite source",
    );
    console.log(
      `${kind}: valid 0.3.0 tape; importer ${kind === "basic" ? "accepts draft" : "rejects before publication"}`,
    );
  }
  // An oversized complete record must fail before upstream parsing/publication.
  const oversized = join(scratch, "oversized.tape.jsonl");
  await writeFile(
    oversized,
    JSON.stringify("x".repeat(4 * 1024 * 1024)) + "\n",
  );
  await assert.rejects(
    fromTape(oversized, join(scratch, "oversized-task")),
    /record too large/,
  );
  await assert.rejects(access(join(scratch, "oversized-task")));
} finally {
  await rm(scratch, { recursive: true, force: true });
}
