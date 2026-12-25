// Trusted workflow code. Fetches source as data; never checks out or executes PR code.
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { execFileSync } from "node:child_process";
import { stringify } from "yaml";
import { parsePullRequest } from "../dist/readiness-commands.js";
import { fromGit } from "../dist/generators.js";
import { loadTask, seal } from "../dist/files.js";

const url = process.env.SPEC2EVAL_PR_URL;
if (!url) throw new Error("SPEC2EVAL_PR_URL is required");
const p = parsePullRequest(url);
async function get(path) {
  const response = await fetch(
    `https://api.github.com/repos/${p.owner}/${p.repo}/${path}`,
    {
      headers: { Accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!response.ok)
    throw new Error(`GitHub lookup failed (${response.status})`);
  const raw = await response.text();
  if (raw.length > 2 * 1024 * 1024) throw new Error("Metadata exceeds limit");
  return JSON.parse(raw);
}
const metadata = await get(`pulls/${p.number}`);
if (metadata.merged !== true)
  throw new Error("Only merged PRs can be imported");
const commits = await get(`pulls/${p.number}/commits?per_page=100`);
if (!Array.isArray(commits) || !commits.length)
  throw new Error("Missing commits");
const sha = commits.length === 1 ? commits[0].sha : metadata.merge_commit_sha;
if (typeof sha !== "string" || !/^[a-f0-9]{40}$/.test(sha))
  throw new Error("Invalid commit");
const scratch = await mkdtemp(join(tmpdir(), "spec2eval-pr-"));
const out = resolve(process.argv[2] ?? "runs/pr-draft");
try {
  const git = (args) =>
    execFileSync("git", args, {
      cwd: scratch,
      timeout: 120000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        PATH: process.env.PATH,
        HOME: scratch,
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_TERMINAL_PROMPT: "0",
      },
    });
  git(["init", "--quiet"]);
  git([
    "-c",
    "protocol.file.allow=never",
    "fetch",
    "--quiet",
    "--depth=2",
    "--no-tags",
    "--",
    `https://github.com/${p.owner}/${p.repo}.git`,
    sha,
  ]);
  await fromGit(scratch, sha, out);
  const task = await loadTask(out);
  task.provenance.importedFrom = url;
  await writeFile(join(out, "task.yaml"), stringify(task));
  await seal(out);
  // This file lives next to the pack, never changes the sealed grading evidence.
  await mkdir(resolve(out, ".."), { recursive: true });
  await writeFile(
    out + "-review.json",
    JSON.stringify(
      {
        status: "draft",
        url,
        commit: sha,
        sourceExecuted: false,
        maintainerReview: "required",
        required: [
          "Review license and attribution",
          "Write a solution-free problem",
          "Review test oracle and source/test split",
          "Run discover-tests in isolation",
          "Review F2P/P2P identities before marking ready",
        ],
      },
      null,
      2,
    ) + "\n",
    { flag: "wx" },
  );
  console.log(
    JSON.stringify({ directory: out, status: "draft", sourceExecuted: false }),
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
