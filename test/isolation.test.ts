import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { dockerExecute } from "../src/process.js";

test(
  "sandbox rejects network, root writes, protected-file writes and host socket access",
  { skip: process.env.SPEC2EVAL_DOCKER_TESTS !== "1" },
  async () => {
    const root = await mkdtemp(join(tmpdir(), "spec2eval-isolation-"));
    try {
      const workspace = join(root, "workspace"),
        verify = join(root, "verify");
      await mkdir(workspace);
      await mkdir(verify);
      await writeFile(join(verify, "protected.txt"), "controller-owned");
      const runtime = process.env.SPEC2EVAL_SANDBOX_RUNTIME ?? "runc";
      if (runtime !== "runsc" && runtime !== "runc")
        throw new Error("Invalid sandbox runtime");
      const script = `import os,pathlib,socket
assert os.getuid() != 0
assert not pathlib.Path('/var/run/docker.sock').exists()
assert not pathlib.Path('/workspace/solution').exists()
for p in ['/etc/spec2eval-probe','/workspace/verify/protected.txt']:
    try:
        pathlib.Path(p).write_text('tampered')
    except OSError:
        pass
    else:
        raise AssertionError('Write boundary failed: '+p)
s=socket.socket()
s.settimeout(1)
try:
    s.connect(('1.1.1.1',443))
except OSError:
    pass
else:
    raise AssertionError('Network boundary failed')
finally:
    s.close()
assert pathlib.Path('/workspace/verify/protected.txt').read_text() == 'controller-owned'
print('isolation probes passed')`;
      const result = await dockerExecute({
        offlineOnly: true,
        image:
          "python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76",
        workspace,
        verify,
        runtime,
        timeoutMs: 30000,
        argv: ["python3", "-c", script],
      });
      assert.equal(result.exitCode, 0, result.stderr);
      assert.match(result.stdout, /isolation probes passed/);
      assert.equal(result.oomKilled, false);
      assert.equal(result.containerExitCode, 0);
      assert.ok(result.stdoutBytes! > 0);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  },
);
