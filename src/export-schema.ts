import { writeFile, mkdir } from "node:fs/promises";
import { z } from "zod";
import { taskSchema } from "./schema.js";
await mkdir("schema", { recursive: true });
await writeFile(
  "schema/task-v1.schema.json",
  JSON.stringify(z.toJSONSchema(taskSchema), null, 2) + "\n",
);
