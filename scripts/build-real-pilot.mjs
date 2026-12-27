import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { stringify } from "yaml";
import { checked } from "../dist/process.js";
import { draftTask } from "../dist/generators.js";
import { seal, sha256 } from "../dist/files.js";
import { discoverTests } from "../dist/authoring.js";
import { evaluate } from "../dist/runner.js";

// Real upstream commits; selected test classes include both the regression and
// existing passing cases. No model-generated reference solutions are used.
const cases = [
  [
    "seek-past-end",
    "9cb9bf106364ece6ec66890398dc82a723c850de",
    ["SeekableTest"],
    "Relative seeking after seeking beyond the end should stay relative to the requested position, including when the iterable was already exhausted. Preserve normal seeking, peeking and bounded-cache behavior.",
  ],
  [
    "replace-empty",
    "af341af7fd98bd77246930eed7260ee64f83201e",
    ["ReplaceTests"],
    "Replacing windows in an empty iterable must yield no values and never invoke the predicate, regardless of window size. Preserve replacement behavior on nonempty inputs.",
  ],
  [
    "falsey-key",
    "71e070b35d8c136484e91189719c2a4eccd36fc3",
    ["AllUniqueTests"],
    "all_unique must honor a callable key even when the callable itself has a false truth value. Preserve behavior with ordinary keys, no key, and unhashable items.",
  ],
  [
    "falsey-validator",
    "67fcf640477c78605580f5ee703a54c73c1e7a8a",
    ["BucketTests"],
    "bucket must honor a supplied callable validator even if the validator has a false truth value. Rejected keys should not expose values through lookup, membership or iteration.",
  ],
  [
    "zero-cache-peek",
    "6b1907de293a655fb77881bf81948f95fd15bd7c",
    ["SeekableTest"],
    "Peeking or checking the truth value of a seekable iterator with maxlen=0 must not discard its next element. Repeated peeks should return the same element; preserve normal bounded-cache behavior.",
  ],
  [
    "negative-sliced",
    "958990e22c4ab6daf434d89cf2b86d7a4a7a9e3c",
    ["SlicedTests"],
    "sliced must reject negative chunk sizes with ValueError in both ordinary and strict modes. Zero and positive sizes must retain their existing behavior.",
  ],
  [
    "empty-split",
    "ce676d24136e6efa932df8a4f3bf4801b89e1dd0",
    ["SplitBeforeTest", "SplitAfterTest", "SplitWhenTests"],
    "split_before, split_after and split_when should yield no groups for empty input, including maxsplit=0. Preserve grouping behavior and split limits for nonempty input.",
  ],
  [
    "empty-interleave",
    "f51a53bfd2fe9504063a33ef5f4a73e30d82d0e2",
    ["InterleaveEvenlyTests"],
    "interleave_evenly should accept an empty collection of iterables and produce an empty iterator, both with omitted lengths and an explicit empty lengths list. Preserve nonempty interleaving.",
  ],
  [
    "large-range",
    "c629214760c78c0a2235e896d335cccfb3a64466",
    ["NumericRangeTests"],
    "Equality and hashing of numeric_range should work when its length exceeds sys.maxsize, consistently with built-in range. Equal ranges must work as interchangeable dictionary keys. Calling len may still raise OverflowError.",
  ],
  [
    "falsey-exception",
    "def2dabea858b6ecb84ee0c52e6e07929f2c409c",
    ["OneTests", "OnlyTests"],
    "one and only must raise a supplied custom exception even if its instance has a false truth value. When a custom exception is supplied, failing repr methods on input items must not replace that exception. Preserve default exceptions and successful singleton behavior.",
  ],
];

const repo = resolve(process.argv[2] ?? ""),
  out = resolve(process.argv[3] ?? "");
if (process.argv.length !== 4)
  throw new Error(
    "Usage: node scripts/build-real-pilot.mjs /path/to/more-itertools /new/output-directory",
  );
await mkdir(out); // refuse existing output, including partially built pilots
const evidence = [];
for (const [id, commit, classes, prompt] of cases) {
  const base = (await checked(["git", "rev-parse", `${commit}^`], repo)).trim();
  const dir = join(out, `mi-${id}`);
  for (const p of [
    "fixture/more_itertools",
    "verify",
    "solution",
    "provenance",
  ])
    await mkdir(join(dir, p), { recursive: true });
  const tree = (
    await checked(
      ["git", "ls-tree", "-r", "--name-only", base, "more_itertools"],
      repo,
    )
  )
    .trim()
    .split("\n");
  for (const path of tree.filter((p) => p.endsWith(".py")))
    await writeFile(
      join(dir, "fixture", path),
      await checked(["git", "show", `${base}:${path}`], repo),
    );
  const license = await checked(["git", "show", `${commit}:LICENSE`], repo);
  await writeFile(join(dir, "fixture/LICENSE"), license);
  await writeFile(join(dir, "verify/LICENSE"), license);
  await writeFile(
    join(dir, "verify/test_more.py"),
    await checked(["git", "show", `${commit}:tests/test_more.py`], repo),
  );
  // Preserve upstream tests plus an explicit, reviewable authoring patch.
  let testAuthoring;
  const authoredPatch = new URL(
    `../pilot/more-itertools/mi-${id}/provenance/test-authoring.patch`,
    import.meta.url,
  );
  const hasAuthoring = await access(authoredPatch).then(
    () => true,
    (error) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );
  if (hasAuthoring) {
    const patchPath = join(dir, "provenance/test-authoring.patch");
    await writeFile(patchPath, await readFile(authoredPatch));
    await checked(["git", "apply", patchPath], dir);
    testAuthoring = {
      patch: "provenance/test-authoring.patch",
      reason:
        "Explicit behavior assertions for known product failures; unexpected exceptions remain errors. See docs/reviews/corpus-test-authoring.md.",
      review:
        "Agent-authored and regression-checked; independent maintainer review pending",
    };
  }
  await writeFile(
    join(dir, "solution/gold.patch"),
    await checked(
      [
        "git",
        "diff",
        "--no-ext-diff",
        "--no-renames",
        base,
        commit,
        "--",
        "more_itertools",
      ],
      repo,
    ),
  );
  await writeFile(
    join(dir, "problem.md"),
    `# ${id.replaceAll("-", " ")}\n\n${prompt}\n\nEdit the Python package in more_itertools/.\n`,
  );
  const attribution = {
    repository: "https://github.com/more-itertools/more-itertools",
    commit,
    base,
    license: "MIT",
    sourceFiles: tree.filter((p) => p.endsWith(".py")),
    tests: "tests/test_more.py",
    ...(testAuthoring ? { testAuthoring } : {}),
    classes,
    review:
      "Automated baseline/gold validation plus source/test inspection; independent maintainer review pending",
    limitations:
      "Single-project convenience sample; public fixes may be in model training data; related tasks are not independent benchmark domains",
  };
  await writeFile(
    join(dir, "provenance/source.json"),
    JSON.stringify(attribution, null, 2) + "\n",
  );
  // unittest handles subtests; retain a failure even if stopTest follows it.
  await writeFile(
    join(dir, "verify/run.py"),
    `import json, os, sys, unittest\nsys.path.insert(0, os.getcwd())\nimport test_more\nclass Results(unittest.TestResult):\n    def __init__(self):\n        super().__init__()\n        self.outcomes = {}\n    def startTest(self, test):\n        super().startTest(test)\n        self.outcomes[test.id()] = 'pass'\n    def addFailure(self, test, err):\n        super().addFailure(test, err)\n        if self.outcomes.get(test.id()) != 'error': self.outcomes[test.id()] = 'fail'\n    def addError(self, test, err):\n        super().addError(test, err)\n        self.outcomes[test.id()] = 'error'\n    def addSkip(self, test, reason):\n        super().addSkip(test, reason)\n        parent = getattr(test, 'test_case', test)\n        if self.outcomes.get(parent.id()) not in ('error', 'fail'): self.outcomes[parent.id()] = 'skip'\n    def addSubTest(self, test, subtest, err):\n        super().addSubTest(test, subtest, err)\n        if err is not None:\n            status = 'fail' if issubclass(err[0], test.failureException) else 'error'\n            if self.outcomes.get(test.id()) != 'error': self.outcomes[test.id()] = status\nsuite = unittest.TestSuite(unittest.defaultTestLoader.loadTestsFromTestCase(getattr(test_more, name)) for name in ${JSON.stringify(classes)})\nr = Results()\nsuite.run(r)\nwith open('results.json', 'w') as f:\n    json.dump({'tests': [{'id': k, 'status': v} for k, v in sorted(r.outcomes.items())]}, f)\nsys.exit(0 if r.wasSuccessful() else 1)\n`,
  );
  const task = draftTask(`mi-${id}`, "git-commit");
  task.metadata.title = id.replaceAll("-", " ");
  task.metadata.language = "python";
  task.metadata.tags = ["real-bugfix", "more-itertools", "pilot"];
  task.environment.runtime = "python312";
  task.environment.dockerImage =
    "python:3.12-slim@sha256:df5f432ededef71dda688441d1e57f631b2427541ac6cce5cf65da41745d3f76";
  task.grading.testCommand = ["python3", "verify/run.py"];
  task.provenance.importedFrom = `https://github.com/more-itertools/more-itertools/commit/${commit}`;
  task.provenance.contextFile = "provenance/source.json";
  // Exact source overlaps inherited from the pinned upstream baseline are
  // reviewed exceptions to the literal heuristic, never prompt exceptions.
  const needles = (await readFile(join(dir, "solution/gold.patch"), "utf8"))
    .split("\n")
    .filter((l) => l.startsWith("+") && !l.startsWith("+++"))
    .map((l) => l.slice(1).trim())
    .filter((l) => l.length >= 24);
  const overlaps = [];
  for (const path of tree.filter((p) => p.endsWith(".py"))) {
    const source = await readFile(join(dir, "fixture", path), "utf8");
    for (const snippet of new Set(needles))
      if (source.includes(snippet))
        overlaps.push({
          path,
          snippetSha256: sha256(snippet),
          reason: `Identical text already present in pinned upstream parent ${base}; not copied from the reference fix`,
        });
  }
  if (overlaps.length) task.provenance.allowedBaselineOverlaps = overlaps;
  await writeFile(join(dir, "task.yaml"), stringify(task));
  task.environment.baseCommit = (await seal(dir)).environment.baseCommit;
  const found = await discoverTests(dir);
  if (
    found.evidence.verdict !== "PASS" ||
    found.excluded.length ||
    !found.suggested.failToPass.length ||
    !found.suggested.passToPass.length
  )
    throw new Error(`${id}: discovery failed: ${JSON.stringify(found)}`);
  task.grading.failToPass = found.suggested.failToPass;
  task.grading.passToPass = found.suggested.passToPass;
  task.status = "ready";
  await writeFile(join(dir, "task.yaml"), stringify(task));
  await seal(dir);
  const validation = await evaluate(dir, "validate");
  evidence.push({ ...attribution, id: task.metadata.id, validation });
  await writeFile(
    join(out, "validation.json"),
    JSON.stringify(evidence, null, 2) + "\n",
  );
  console.log(
    `${task.metadata.id}: ${validation.verdict}; ${task.grading.failToPass.length} F2P, ${task.grading.passToPass.length} P2P`,
  );
  if (validation.verdict !== "PASS") throw new Error(validation.message);
}
await writeFile(
  join(out, "README.md"),
  "# Real bugfix pilot corpus\n\nTen MIT-licensed more-itertools bugfixes, pinned to their source commits. Each task includes upstream tests (with explicit provenance patches for three authored contracts), a source-only reference patch, license copies and provenance. validation.json records baseline/reference-fix evidence. These tasks are a single-project convenience sample, not a representative benchmark. Independent maintainer review and real-agent experiments remain required. No model performance is claimed.\n",
);
console.log(`Prepared ${evidence.length} real bugfix tasks in ${out}`);
