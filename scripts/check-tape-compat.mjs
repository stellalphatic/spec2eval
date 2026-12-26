// Reproduce the current importer boundary without changing the dependency pin.
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, access } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { fromTape } from "../dist/generators.js";
import { loadTask } from "../dist/files.js";

const packageDir = resolve(process.argv[2] ?? "");
assert.equal(
  JSON.parse(await readFile(join(packageDir, "package.json"), "utf8")).version,
  "0.2.0",
  "Pass the installed @agent-tape/core@0.2.0 directory",
);
const core = await import(
  pathToFileURL(join(packageDir, "dist/index.js")).href
);
const scratch = await mkdtemp(join(tmpdir(), "spec2eval-tape-compat-"));
try {
  for (const kind of ["basic", "agent-name", "chain", "sidecar"]) {
    const tape = await core.record(
      async (session) => {
        await session.wrapShell("synthetic-test", async () => {
          throw Error("synthetic failure");
        })({ command: "npm test", gitSha: "a".repeat(40) });
      },
      "synthetic-snapshot",
      kind === "agent-name" ? "synthetic-agent" : undefined,
    );
    const path = join(scratch, `${kind}.tape.jsonl`);
    await core.writeTape(path, tape, {
      chain: kind === "chain",
      deduplicate: kind === "sidecar",
      blobThreshold: 1,
    });
    assert.ok((await core.readTape(path)).result.failure);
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
      await assert.rejects(
        fromTape(path, out),
        /Unexpected or missing tape record fields/,
      );
      await assert.rejects(access(out));
    }
    console.log(
      `${kind}: valid 0.2.0 tape; importer ${kind === "basic" ? "accepts draft" : "rejects before publication"}`,
    );
  }
} finally {
  await rm(scratch, { recursive: true, force: true });
}
