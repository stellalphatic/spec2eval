import { createHash } from "node:crypto";
import {
  lstat,
  readdir,
  readFile,
  mkdir,
  writeFile,
  chmod,
} from "node:fs/promises";
import { join, resolve, relative, dirname } from "node:path";
import { parse, stringify } from "yaml";
import { taskSchema, type Task } from "./schema.js";

export const sha256 = (data: string | Buffer): string =>
  createHash("sha256").update(data).digest("hex");
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  return JSON.stringify(value);
}
export function inside(root: string, path: string): string {
  const target = resolve(root, path),
    rel = relative(resolve(root), target);
  if (
    !rel ||
    rel.startsWith("../") ||
    rel === ".." ||
    rel.startsWith("/") ||
    path.includes("\\")
  )
    throw new Error("Unsafe path");
  return target;
}
/** Sorted regular files only; symlinks and special nodes are never followed. */
export async function files(
  root: string,
  prefix = "",
  limit = 20000,
): Promise<string[]> {
  const out: string[] = [];
  async function walk(sub: string): Promise<void> {
    const folder = join(root, sub);
    if (!(await lstat(folder)).isDirectory())
      throw new Error("Expected real directory");
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const rel = join(sub, entry.name);
      if (entry.isSymbolicLink() || (!entry.isDirectory() && !entry.isFile()))
        throw new Error(`Unsupported filesystem entry: ${rel}`);
      if (entry.isDirectory()) await walk(rel);
      else out.push(rel);
      if (out.length > limit) throw new Error("File count limit exceeded");
    }
  }
  await walk(prefix);
  return out.sort();
}
export async function manifest(root: string): Promise<Record<string, string>> {
  const result: Record<string, string> = Object.create(null) as Record<
    string,
    string
  >;
  let total = 0;
  for (const file of await files(root)) {
    const stat = await lstat(join(root, file));
    total += stat.size;
    if (total > 128 * 1024 * 1024 || stat.size > 16 * 1024 * 1024)
      throw new Error("Task/workspace size limit exceeded");
    result[file] = sha256(await readFile(join(root, file)));
  }
  return result;
}
export function definitionHash(task: Task): string {
  const { integrity: _integrity, ...body } = task;
  void _integrity;
  return sha256(canonical(body));
}
export async function loadTask(dir: string, verify = true): Promise<Task> {
  const stat = await lstat(join(dir, "task.yaml"));
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024)
    throw new Error("task.yaml must be a regular file within 2 MiB");
  const raw = await readFile(join(dir, "task.yaml"), "utf8");
  if (raw.length > 2 * 1024 * 1024)
    throw new Error("Task definition too large");
  const task = taskSchema.parse(parse(raw, { maxAliasCount: 0 }));
  if (verify) {
    const actual = await manifest(dir);
    delete actual["task.yaml"];
    if (
      canonical(actual) !== canonical(task.integrity.files) ||
      definitionHash(task) !== task.integrity.definition
    )
      throw new Error("Task integrity mismatch; review changes then seal");
  }
  return task;
}
/** Re-sealing is an explicit author action, never done during evaluation. */
export async function seal(dir: string): Promise<Task> {
  const task = await loadTask(dir, false);
  if (task.environment.fixturePath)
    task.environment.baseCommit = `snapshot:${sha256(canonical(await manifest(inside(dir, task.environment.fixturePath))))}`;
  const entries = await manifest(dir);
  delete entries["task.yaml"];
  task.integrity = {
    algorithm: "sha256",
    definition: definitionHash(task),
    files: entries,
  };
  await writeFile(join(dir, "task.yaml"), stringify(task));
  return task;
}
export async function copyTree(
  source: string,
  destination: string,
): Promise<void> {
  await mkdir(destination, { recursive: true });
  for (const file of await files(source)) {
    const dest = inside(destination, file);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, await readFile(join(source, file)), {
      mode: (await lstat(join(source, file))).mode & 0o777,
    });
  }
}
export async function readonly(root: string): Promise<void> {
  for (const f of await files(root)) await chmod(join(root, f), 0o444);
  async function directories(p: string): Promise<void> {
    for (const e of await readdir(p, { withFileTypes: true }))
      if (e.isDirectory()) await directories(join(p, e.name));
    await chmod(p, 0o555);
  }
  await directories(root);
}
export async function discover(dir: string): Promise<string[]> {
  try {
    await lstat(join(dir, "task.yaml"));
    return [resolve(dir)];
  } catch {
    /* pack */
  }
  const out: string[] = [];
  for (const e of (await readdir(dir, { withFileTypes: true })).sort((a, b) =>
    a.name.localeCompare(b.name),
  ))
    if (e.isDirectory()) out.push(...(await discover(join(dir, e.name))));
  return out;
}
