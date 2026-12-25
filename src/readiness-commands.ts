import { writeFile } from "node:fs/promises";
import { resolve, join } from "node:path";
import { Command } from "commander";
import { stringify } from "yaml";
import { discover, loadTask, seal } from "./files.js";
import { fromGit } from "./generators.js";
import { loadRun } from "./experiments.js";
import { runStatistics } from "./statistics.js";
import { mergeRuns, exportDataset } from "./distribution.js";

export function parsePullRequest(url: string) {
  const m =
    /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/pull\/([1-9][0-9]*)\/?$/.exec(
      url,
    );
  if (!m) throw new Error("Expected https://github.com/owner/repo/pull/number");
  return { owner: m[1]!, repo: m[2]!, number: m[3]! };
}

export function readinessCommands(
  cli: Command,
  output: (value: unknown, json: boolean) => void,
): void {
  cli
    .command("stats")
    .argument("<run-directory>")
    .option(
      "--iid",
      "Declare justified independent, identically distributed attempts",
    )
    .option("--k <values>", "Comma-separated pass@k sample sizes", "1")
    .option("--out <file>")
    .option("--json")
    .action(
      async (
        dir: string,
        o: { iid?: boolean; k: string; out?: string; json?: boolean },
      ) => {
        const result = runStatistics(await loadRun(dir), {
          iid: !!o.iid,
          k: o.k.split(",").map(Number),
        });
        if (o.out)
          await writeFile(o.out, JSON.stringify(result, null, 2) + "\n", {
            flag: "wx",
            mode: 0o600,
          });
        output(result, !!o.json);
        if (result.invalidAttempts) process.exitCode = 1;
      },
    );
  cli
    .command("merge-runs")
    .argument("<directories...>")
    .requiredOption("--out <directory>")
    .option("--json")
    .description(
      "Merge every compatible task shard into one complete saved run",
    )
    .action(async (dirs: string[], o: { out: string; json?: boolean }) => {
      const run = await mergeRuns(dirs, o.out);
      output(
        {
          directory: resolve(o.out),
          complete: run.complete,
          attempts: run.attempts.length,
        },
        !!o.json,
      );
      if (run.attempts.some((a) => a.result.verdict !== "PASS"))
        process.exitCode = 1;
    });
  cli
    .command("export-dataset")
    .argument("<task-directory>")
    .requiredOption("--out <file>")
    .requiredOption("--license <identifier>", "Reviewed redistribution license")
    .requiredOption(
      "--source-url <url>",
      "Public attribution URL without secrets",
    )
    .option("--view <view>", "agent or private JSONL", "agent")
    .option("--json")
    .action(
      async (
        dir: string,
        o: {
          out: string;
          license: string;
          sourceUrl: string;
          view: string;
          json?: boolean;
        },
      ) => {
        if (o.view !== "agent" && o.view !== "private")
          throw new Error("View must be agent or private");
        output(
          await exportDataset(await discover(dir), o.out, {
            license: o.license,
            sourceUrl: o.sourceUrl,
            view: o.view,
          }),
          !!o.json,
        );
      },
    );
  cli
    .command("from-pr")
    .argument("<github-url>")
    .requiredOption(
      "--repo <local-checkout>",
      "Checkout containing the merged commit",
    )
    .option(
      "--commit <sha>",
      "Select a reviewed full commit SHA from a multi-commit PR",
    )
    .requiredOption("--out <directory>")
    .option("--json")
    .description(
      "Import a public squash/rebase-merged PR as a draft; never executes PR code",
    )
    .action(
      async (
        url: string,
        o: { repo: string; out: string; json?: boolean; commit?: string },
      ) => {
        const p = parsePullRequest(url);
        const response = await fetch(
          `https://api.github.com/repos/${p.owner}/${p.repo}/pulls/${p.number}`,
          {
            headers: { Accept: "application/vnd.github+json" },
            signal: AbortSignal.timeout(15000),
          },
        );
        if (!response.ok)
          throw new Error(
            `GitHub PR lookup failed (${response.status}); public PR access required`,
          );
        const body = await response.text();
        if (body.length > 2 * 1024 * 1024)
          throw new Error("PR metadata too large");
        const data = JSON.parse(body) as {
          merged?: boolean;
          merge_commit_sha?: string;
          title?: string;
        };
        if (
          data.merged !== true ||
          !/^[a-f0-9]{40}$/.test(data.merge_commit_sha ?? "")
        )
          throw new Error("PR must be merged with an available commit");
        const commitsResponse = await fetch(
          `https://api.github.com/repos/${p.owner}/${p.repo}/pulls/${p.number}/commits?per_page=100`,
          {
            headers: { Accept: "application/vnd.github+json" },
            signal: AbortSignal.timeout(15000),
          },
        );
        if (!commitsResponse.ok)
          throw new Error(
            `GitHub commits lookup failed (${commitsResponse.status})`,
          );
        const commits = (await commitsResponse.json()) as { sha: string }[];
        if (!Array.isArray(commits) || !commits.length)
          throw new Error("PR has no available commits");
        const commit =
          o.commit ??
          (commits.length === 1 ? commits[0]!.sha : data.merge_commit_sha!);
        if (
          !/^[a-f0-9]{40}$/.test(commit) ||
          (o.commit && !commits.some((c) => c.sha === commit))
        )
          throw new Error(
            "Selected commit must belong to the PR's first 100 commits",
          );
        await fromGit(o.repo, commit, o.out);
        const task = await loadTask(o.out);
        task.provenance.importedFrom = url;
        // Title/body are untrusted; don't replace the solution-free authoring prompt.
        await writeFile(join(o.out, "task.yaml"), stringify(task));
        await seal(o.out);
        output(
          {
            directory: resolve(o.out),
            status: "draft",
            commit,
            message:
              "Review source attribution, author the problem and test command, then discover-tests. Multi-parent merges require --commit selecting a reviewed single-parent change.",
          },
          !!o.json,
        );
      },
    );
}
