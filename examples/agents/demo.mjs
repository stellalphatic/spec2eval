// Deterministic, fixture-specific pipeline demonstration. This is not an AI agent.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
const prompt = readFileSync("TASK.md", "utf8");
if (prompt.includes("smoke-ok.txt")) {
  writeFileSync("smoke-ok.txt", "SPEC2EVAL_OK\n");
} else if (process.argv[2] === "fix") {
  if (existsSync("subject.mjs")) {
    let source = readFileSync("subject.mjs", "utf8");
    source = source
      .replace("cursor + 2", "cursor + 1")
      .replace("value.address == null", "value.address === undefined")
      .replace(
        "typeof value.address ===",
        "value.address !== null && typeof value.address ===",
      )
      .replace("retries >= maxRetries - 1", "retries >= maxRetries")
      .replace(
        "const value = await load();\n    values.set(key, value);\n    return value;",
        "const pending = Promise.resolve().then(load);\n    values.set(key, pending);\n    try { return await pending; } catch (error) { values.delete(key); throw error; }",
      );
    writeFileSync("subject.mjs", source);
  } else if (existsSync("subject.py")) {
    writeFileSync(
      "subject.py",
      readFileSync("subject.py", "utf8").replace(
        'return "\'" + value + "\'"',
        "return shlex.quote(value)",
      ),
    );
  }
}
if (process.env.SPEC2EVAL_USAGE_FILE)
  writeFileSync(
    process.env.SPEC2EVAL_USAGE_FILE,
    JSON.stringify({ costUsd: 0 }),
  );
