import { mkdir, readFile, copyFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stringify } from "yaml";
import { canonical, loadTask, sha256 } from "../dist/files.js";
import { loadProfile } from "../dist/profiles.js";

/** Bind precomputed, unedited model responses to exactly the task versions being graded. */
export async function preparePilotProfile({
  tasks,
  inferenceDir,
  agentDir,
  adapterPath,
  config,
  modelName,
}) {
  if (!Object.hasOwn(config.models, modelName))
    throw new Error("Unknown pinned model");
  const name = modelName.replaceAll(".", "-");
  const records = JSON.parse(
    await readFile(join(inferenceDir, "candidates.json"), "utf8"),
  );
  const inference = JSON.parse(
    await readFile(join(inferenceDir, "inference.json"), "utf8"),
  );
  if (
    inference.model.sha256 !== config.models[modelName].sha256 ||
    inference.runtime.sha256 !== config.runtime.sha256 ||
    canonical(inference.sampling) !== canonical(config.sampling) ||
    inference.providerSpendUsd !== 0
  )
    throw new Error(
      "Inference configuration does not match the pinned zero-cost profile",
    );
  if (Object.keys(records).length !== tasks.length)
    throw new Error("Inference task coverage mismatch");
  for (const dir of tasks) {
    const task = await loadTask(dir);
    const problem = await readFile(join(dir, task.problem));
    const candidate = records[sha256(problem)];
    if (
      !candidate ||
      candidate.taskId !== task.metadata.id ||
      candidate.taskVersion !== sha256(canonical(task)) ||
      typeof candidate.response !== "string"
    )
      throw new Error("Inference task version or prompt mismatch");
  }
  await mkdir(agentDir, { mode: 0o700 });
  await copyFile(adapterPath, join(agentDir, "apply-candidate.py"));
  await copyFile(
    join(inferenceDir, "candidates.json"),
    join(agentDir, "candidates.json"),
  );
  const profilesFile = join(agentDir, "profiles.yaml");
  await writeFile(
    profilesFile,
    stringify({
      schemaVersion: 1,
      profiles: {
        [name]: {
          command: [
            "python3",
            "{profileDir}/apply-candidate.py",
            "{profileDir}/candidates.json",
          ],
          model: config.models[modelName].name,
          configuration: {
            modelSha256: config.models[modelName].sha256,
            runtimeArchiveSha256: config.runtime.sha256,
            inferenceMetadataSha256: sha256(canonical(inference)),
            sampling: JSON.stringify(config.sampling),
            adapter: "single-turn-exact-replacement-v1",
            providerSpendUsd: 0,
            timing:
              "Inference measured separately in inference/inference.json; run records offline replay and grading",
          },
          inputs: ["apply-candidate.py", "candidates.json"],
          timeoutMs: 30000,
        },
      },
    }),
    { mode: 0o600 },
  );
  await loadProfile(profilesFile, name); // Fail before expensive validation or worker dispatch.
  return { profilesFile, agent: name };
}
