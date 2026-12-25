import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ZodError } from "zod";
import { files, inside, loadTask } from "./files.js";
import { evaluate, type RunOptions } from "./runner.js";
import { redact } from "./redact.js";
import type { EvalResult } from "./schema.js";

export interface TaskCheck {
  ok: boolean;
  taskId?: string;
  issues: { level: "error" | "warning"; field: string; message: string }[];
  testFiles: string[];
}
/** Static checks only: never executes task setup, tests, or recorded commands. */
export async function checkTask(dir: string): Promise<TaskCheck> {
  const result: TaskCheck = { ok: false, issues: [], testFiles: [] };
  const add = (
    field: string,
    message: string,
    level: "error" | "warning" = "error",
  ): void => {
    result.issues.push({ field, message: redact(message).text, level });
  };
  try {
    const task = await loadTask(dir, false);
    result.taskId = task.metadata.id;
    try {
      await loadTask(dir);
    } catch {
      add(
        "integrity",
        "Manifest differs from the files. Review edits, then run seal.",
      );
    }
    if (task.status !== "ready")
      add(
        "status",
        "Task is a draft. Complete authoring and review before setting status: ready.",
      );
    if (!task.grading.passToPass.length)
      add(
        "grading.passToPass",
        "Add passing regression cases to detect collateral changes.",
        "warning",
      );
    const required = [
      task.problem,
      task.grading.goldPatch,
      ...(task.grading.testPatch ? [task.grading.testPatch] : []),
    ];
    for (const path of required) {
      try {
        const text = await readFile(inside(dir, path), "utf8");
        if (!text.trim()) add(path, "Required file is empty.");
        if (
          path === task.problem &&
          /Describe observable behavior|Describe the user-visible failure/.test(
            text,
          )
        )
          add(
            path,
            "Replace the generated placeholder with a solution-free problem statement.",
          );
      } catch {
        add(path, "Required file is missing or unreadable.");
      }
    }
    try {
      result.testFiles = (await files(join(dir, "verify"))).map(
        (p) => `verify/${p}`,
      );
      if (!result.testFiles.length)
        add("verify", "Add independent verification tests or a test patch.");
      for (const path of result.testFiles) {
        if (
          task.grading.testCommand.some((arg) => arg === path) &&
          (await readFile(join(dir, path), "utf8")).includes(
            "DRAFT: reproduction not authored",
          )
        )
          add(
            "grading.testCommand",
            "The configured test command still executes the generated stub.",
          );
      }
    } catch {
      add(
        "verify",
        "Verification directory is missing or contains unsupported entries.",
      );
    }
    if (task.environment.fixturePath) {
      const entries = await files(inside(dir, task.environment.fixturePath));
      if (
        !entries.length ||
        (entries.length === 1 && entries[0] === "README.md")
      )
        add("environment.fixturePath", "Provide the buggy baseline source.");
    }
    if (!task.environment.dockerImage?.includes("@sha256:"))
      add(
        "environment.dockerImage",
        "Pin an image digest for reproducible Docker runs.",
        "warning",
      );
  } catch (e) {
    if (e instanceof ZodError)
      for (const issue of e.issues) add(issue.path.join("."), issue.message);
    else add("task", e instanceof Error ? e.message : "Could not read task");
  }
  result.ok = !result.issues.some((i) => i.level === "error");
  return result;
}
/** Explicitly execute a sealed draft and collect exact native reporter identities. */
export async function discoverTests(
  dir: string,
  options: RunOptions = {},
): Promise<{
  evidence: EvalResult;
  suggested: { failToPass: string[]; passToPass: string[] };
  excluded: string[];
}> {
  const evidence = await evaluate(dir, "discover", options);
  const suggested = { failToPass: [] as string[], passToPass: [] as string[] };
  const excluded: string[] = [];
  if (evidence.verdict === "PASS") {
    const baseline = evidence.phases?.baseline ?? {},
      gold = evidence.phases?.gold ?? {};
    for (const id of [
      ...new Set([...Object.keys(baseline), ...Object.keys(gold)]),
    ].sort()) {
      if (baseline[id] === "fail" && gold[id] === "pass")
        suggested.failToPass.push(id);
      else if (baseline[id] === "pass" && gold[id] === "pass")
        suggested.passToPass.push(id);
      else excluded.push(id);
    }
  }
  return { evidence, suggested, excluded };
}
