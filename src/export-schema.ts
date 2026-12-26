import { writeFile, mkdir } from "node:fs/promises";
import { z } from "zod";
import { taskSchema, resultSchema } from "./schema.js";
import { profilesSchema } from "./profiles.js";
import { runManifestSchema } from "./experiments.js";
await mkdir("schema", { recursive: true });
await writeFile(
  "schema/task-v1.schema.json",
  JSON.stringify(z.toJSONSchema(taskSchema), null, 2) + "\n",
);
for (const [name, schema] of [
  ["agent-profiles-v1", profilesSchema],
  ["run-v1", runManifestSchema],
  ["result-v1", resultSchema],
] as const)
  await writeFile(
    `schema/${name}.schema.json`,
    JSON.stringify(z.toJSONSchema(schema), null, 2) + "\n",
  );
