import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { evaluate, batch } from "../src/runner.js";
import { discover } from "../src/files.js";
const enabled = process.env.SPEC2EVAL_DOCKER_TESTS === "1";
const example = resolve("examples/tasks/pagination-cursor");
test(
  "Docker: all five baseline/gold contracts",
  { skip: !enabled },
  async () => {
    for (const r of await batch(
      await discover("examples/tasks"),
      "validate",
      { docker: true },
      2,
    ))
      assert.equal(r.verdict, "PASS", JSON.stringify(r));
  },
);
test(
  "Docker: agent can edit source and pass in a separate verifier",
  { skip: !enabled },
  async () => {
    const r = await evaluate(example, "run", {
      docker: true,
      cmd: `node -e "const fs=require('fs');fs.writeFileSync('subject.mjs',fs.readFileSync('subject.mjs','utf8').replace('cursor + 2','cursor + 1'))"`,
    });
    assert.equal(r.verdict, "PASS", JSON.stringify(r));
  },
);
test(
  "Docker: protected verification is read-only and host pack is absent",
  { skip: !enabled },
  async () => {
    const r = await evaluate(example, "run", {
      docker: true,
      cmd: `test ! -e '${example}/solution/gold.patch' && test ! -e verify/test.mjs && test ! -e /var/run/docker.sock && test "$(id -u)" != 0 && ! touch verify/new-file`,
    });
    assert.equal(r.exitCode, 0, JSON.stringify(r));
    assert.equal(r.verdict, "FAIL", JSON.stringify(r));
  },
);
