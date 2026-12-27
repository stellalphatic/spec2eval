import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { evaluate } from "../src/runner.js";
import { resultSchema } from "../src/schema.js";

const enabled =
  process.env.SPEC2EVAL_DOCKER_TESTS === "1" &&
  process.env.SPEC2EVAL_SANDBOX_RUNTIME === "runsc";
test(
  "gVisor: real candidate and grader retain driver and terminal-state evidence",
  { skip: !enabled },
  async () => {
    const r = await evaluate(
      resolve("examples/tasks/pagination-cursor"),
      "run",
      {
        docker: true,
        sandboxRuntime: "runsc",
        cmd: `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`,
      },
    );
    assert.equal(r.verdict, "PASS", JSON.stringify(r));
    resultSchema.parse(r);
    const m = r.measurements!;
    assert.equal(m.sandbox, "docker-runsc");
    for (const phase of ["setup", "agent", "grade"] as const) {
      assert.ok(m.phases[phase]! > 0);
      assert.ok(m.commands.some((c) => c.phase === phase));
    }
    assert.ok(
      m.commands.every(
        (c) => c.containerExitCode === 0 && c.oomKilled === false,
      ),
    );
    assert.equal(m.peakMemoryBytes, null);
    assert.equal(m.timedOut, false);
  },
);
