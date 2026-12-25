import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { preparePilotProfile } from "./pilot-profile.mjs";
import { loadTask, canonical, sha256 } from "../dist/files.js";
import { loadProfile } from "../dist/profiles.js";

test("pinned decimal model names produce valid profiles and reject mismatched inference", async () => {
  const dir = await mkdtemp(join(tmpdir(), "spec2eval-pilot-profile-"));
  try {
    const config = JSON.parse(
      await readFile("scripts/local-pilot/assets.json", "utf8"),
    );
    const taskDir = resolve("pilot/more-itertools/mi-empty-interleave");
    const task = await loadTask(taskDir);
    const key = sha256(await readFile(join(taskDir, task.problem)));
    for (const modelName of Object.keys(config.models)) {
      const record = {
        [key]: {
          taskId: task.metadata.id,
          taskVersion: sha256(canonical(task)),
          response: '{"edits":[]}',
        },
      };
      await writeFile(join(dir, "candidates.json"), JSON.stringify(record));
      await writeFile(
        join(dir, "inference.json"),
        JSON.stringify({
          model: config.models[modelName],
          runtime: config.runtime,
          sampling: config.sampling,
          providerSpendUsd: 0,
        }),
      );
      const args = {
        tasks: [taskDir],
        inferenceDir: dir,
        agentDir: join(dir, modelName),
        adapterPath: resolve("scripts/local-pilot/apply-candidate.py"),
        config,
        modelName,
      };
      const profile = await preparePilotProfile(args);
      assert.ok(
        (await loadProfile(profile.profilesFile, profile.agent)).fingerprint,
      );
      assert.match(profile.agent, /^[a-z0-9-]+$/);
      record[key].taskVersion = "0".repeat(64);
      await writeFile(join(dir, "candidates.json"), JSON.stringify(record));
      await assert.rejects(
        preparePilotProfile({
          ...args,
          agentDir: join(dir, modelName + "-bad"),
        }),
        /version.*mismatch/,
      );
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
