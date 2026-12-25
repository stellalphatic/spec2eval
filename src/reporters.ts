import { XMLParser, XMLValidator } from "fast-xml-parser";
import { z } from "zod";
import type { Task } from "./schema.js";
export type TestStatus = "pass" | "fail" | "skip" | "error";
const normalized = z.strictObject({
  tests: z
    .array(
      z.strictObject({
        id: z.string().min(1),
        status: z.enum(["pass", "fail", "skip", "error"]),
      }),
    )
    .min(1),
});
const object = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("Malformed reporter object");
  return v as Record<string, unknown>;
};
const array = (v: unknown): unknown[] =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];
/** Normalize native reporter identities. Duplicates and zero tests are invalid. */
export function parseResults(
  format: Task["grading"]["reporter"],
  text: string,
): Record<string, TestStatus> {
  const out: Record<string, TestStatus> = Object.create(null) as Record<
    string,
    TestStatus
  >;
  const add = (id: unknown, status: TestStatus): void => {
    if (typeof id !== "string" || !id || Object.hasOwn(out, id))
      throw new Error("Missing or duplicate test ID");
    out[id] = status;
  };
  if (format === "json")
    for (const t of normalized.parse(JSON.parse(text)).tests)
      add(t.id, t.status);
  if (format === "jest") {
    const data = object(JSON.parse(text));
    if (
      typeof data.numRuntimeErrorTestSuites === "number" &&
      data.numRuntimeErrorTestSuites > 0
    )
      throw new Error("Jest runtime error suites");
    if (!Array.isArray(data.testResults))
      throw new Error("Missing testResults");
    for (const suite of data.testResults)
      for (const raw of array(object(suite).assertionResults)) {
        const t = object(raw),
          s = t.status;
        add(
          t.fullName,
          s === "passed"
            ? "pass"
            : s === "failed"
              ? "fail"
              : s === "pending" || s === "todo" || s === "skipped"
                ? "skip"
                : "error",
        );
      }
  }
  if (format === "go")
    for (const line of text.trim().split("\n")) {
      const t = object(JSON.parse(line));
      if (t.Test && ["pass", "fail", "skip"].includes(String(t.Action))) {
        if (
          typeof t.Package !== "string" ||
          !t.Package ||
          typeof t.Test !== "string"
        )
          throw new Error("Missing Go package/test identity");
        add(`${t.Package}/${t.Test}`, t.Action as TestStatus);
      }
    }
  if (format === "rust")
    for (const line of text.split("\n")) {
      const m = /^test (\S+) \.\.\. (ok|FAILED|ignored)(?:\s.*)?$/.exec(line);
      if (m)
        add(m[1], m[2] === "ok" ? "pass" : m[2] === "FAILED" ? "fail" : "skip");
    }
  if (format === "junit") {
    if (
      /<!DOCTYPE|<!ENTITY/i.test(text) ||
      XMLValidator.validate(text) !== true
    )
      throw new Error("Invalid or unsafe JUnit XML");
    const root = object(
      new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: "@_",
        processEntities: false,
      }).parse(text),
    );
    function suites(v: unknown): void {
      for (const raw of array(v)) {
        const s = object(raw);
        for (const rawTest of array(s.testcase)) {
          const t = object(rawTest);
          if (typeof t["@_name"] !== "string" || !t["@_name"])
            throw new Error("Missing JUnit test name");
          add(
            `${String(t["@_classname"] ?? "")}::${String(t["@_name"] ?? "")}`,
            "error" in t
              ? "error"
              : "failure" in t
                ? "fail"
                : "skipped" in t
                  ? "skip"
                  : "pass",
          );
        }
        suites(s.testsuite);
      }
    }
    if (root.testsuites) suites(object(root.testsuites).testsuite);
    else suites(root.testsuite);
  }
  if (Object.keys(out).length === 0) throw new Error("No test results");
  return out;
}
