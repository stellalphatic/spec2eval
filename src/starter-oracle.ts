import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { type Task } from "./schema.js";

// Trusted expectations never enter the candidate process. This protocol still
// observes candidate-controlled values: it is not a proof against spoofed I/O.
type Case = { id: string; body: string; expected: unknown };
const suites: Record<string, Case[]> = {
  "pagination-cursor": [
    {
      id: "next-page-no-gap",
      body: "const f=s.page([10,20,30,40],null,2); return s.page([10,20,30,40],f.cursor,2).values",
      expected: [30, 40],
    },
    {
      id: "first-page",
      body: "return s.page([10,20,30],null,2)",
      expected: { values: [10, 20], cursor: 1 },
    },
    {
      id: "empty-page",
      body: "return s.page([],null,2)",
      expected: { values: [], cursor: null },
    },
    {
      id: "complete-traversal",
      body: "const items=[0,1,2,3,4,5,6],seen=[]; let cursor=null,n=0; do {const r=s.page(items,cursor,2); seen.push(...r.values); cursor=r.cursor; if(++n>10) throw Error('nontermination');} while(cursor!==null); return seen",
      expected: [0, 1, 2, 3, 4, 5, 6],
    },
    {
      id: "oversized-page",
      body: "return s.page([1,2],null,10)",
      expected: { values: [1, 2], cursor: null },
    },
  ],
  "nested-optional": [
    {
      id: "explicit-null-rejected",
      body: "return s.validProfile({address:null})",
      expected: false,
    },
    {
      id: "omitted-optional",
      body: "return s.validProfile({})",
      expected: true,
    },
    {
      id: "valid-nested",
      body: "return s.validProfile({address:{city:'Lahore'}})",
      expected: true,
    },
    {
      id: "invalid-nested",
      body: "return s.validProfile({address:{city:12}})",
      expected: false,
    },
    {
      id: "invalid-container-types",
      body: "return [...[0,false,'city',[]].map(address=>s.validProfile({address})),...[null,[],false,'profile'].map(value=>s.validProfile(value))]",
      expected: Array(8).fill(false),
    },
  ],
  "async-cache": [
    {
      id: "concurrent-miss",
      body: "const c=s.createCache();let calls=0;const load=async()=>{calls++;await Promise.resolve();return 42;};return [await Promise.all([c('x',load),c('x',load)]),calls]",
      expected: [[42, 42], 1],
    },
    {
      id: "cached-hit",
      body: "const c=s.createCache();return [await c('x',async()=>7),await c('x',async()=>9)]",
      expected: [7, 7],
    },
    {
      id: "failed-load-retry",
      body: "const c=s.createCache();let rejected=false;try{await c('x',async()=>{throw Error('temporary')})}catch{rejected=true}return [rejected,await c('x',async()=>8)]",
      expected: [true, 8],
    },
    {
      id: "different-keys-independent",
      body: "const c=s.createCache();return Promise.all([c('a',async()=>1),c('b',async()=>2)])",
      expected: [1, 2],
    },
    {
      id: "concurrent-rejection-coalesced",
      body: "const c=s.createCache();let calls=0;const load=async()=>{calls++;throw Error('temporary')};const r=await Promise.allSettled([c('x',load),c('x',load)]);return [r.map(x=>x.status),calls]",
      expected: [["rejected", "rejected"], 1],
    },
  ],
  "retry-backoff": [
    {
      id: "two-transient-retries",
      body: "const statuses=[429,429,200],delays=[];let calls=0;const r=await s.requestWithRetry(async()=>({status:statuses[calls++]}),async ms=>delays.push(ms),2);return [r.status,calls,delays]",
      expected: [200, 3, [100, 200]],
    },
    {
      id: "success-no-retry",
      body: "let calls=0,sleeps=0;const r=await s.requestWithRetry(async()=>{calls++;return {status:200}},async()=>sleeps++);return [r.status,calls,sleeps]",
      expected: [200, 1, 0],
    },
    {
      id: "zero-retries",
      body: "let calls=0,sleeps=0;await s.requestWithRetry(async()=>{calls++;return {status:429}},async()=>sleeps++,0);return [calls,sleeps]",
      expected: [1, 0],
    },
    {
      id: "persistent-429-budget",
      body: "let calls=0;const delays=[];const r=await s.requestWithRetry(async()=>{calls++;return {status:429}},async ms=>delays.push(ms),2);return [r.status,calls,delays]",
      expected: [429, 3, [100, 200]],
    },
    {
      id: "permanent-error-no-retry",
      body: "let calls=0,sleeps=0;const r=await s.requestWithRetry(async()=>{calls++;return {status:400}},async()=>sleeps++);return [r.status,calls,sleeps]",
      expected: [400, 1, 0],
    },
  ],
};
function cases(task: Task): Case[] {
  const suite = suites[task.metadata.id];
  if (
    !suite ||
    !task.environment.runtime.startsWith("node") ||
    task.grading.reporter !== "json" ||
    task.grading.testPatch ||
    !isDeepStrictEqual(
      [...task.grading.failToPass, ...task.grading.passToPass].sort(),
      suite.map((c) => c.id).sort(),
    )
  )
    throw new Error(
      "External oracle supports only the four Node starter contracts",
    );
  return suite;
}
export function starterOracleCommand(task: Task): string[] {
  const suite = cases(task);
  return [
    "node",
    "--input-type=module",
    "-e",
    `import * as s from './subject.mjs';
const observations=[];
${suite.map((c) => `try { observations.push({id:${JSON.stringify(c.id)},value:await (async()=>{${c.body}})()}); } catch { observations.push({id:${JSON.stringify(c.id)},error:true}); }`).join("\n")}
process.stdout.write(JSON.stringify(observations));`,
  ];
}
const observationSchema = z
  .array(
    z.union([
      z.strictObject({ id: z.string(), value: z.json() }),
      z.strictObject({ id: z.string(), error: z.literal(true) }),
    ]),
  )
  .max(32);
export function starterOracleReport(
  task: Task,
  stdout: string,
): { tests: { id: string; status: "pass" | "fail" | "error" }[] } {
  const suite = cases(task);
  const observations = observationSchema.parse(JSON.parse(stdout));
  if (
    !isDeepStrictEqual(
      observations.map((o) => o.id).sort(),
      suite.map((c) => c.id).sort(),
    )
  )
    throw new Error("Missing, duplicate or unexpected oracle observations");
  return {
    tests: suite.map((c) => {
      const observed = observations.find((o) => o.id === c.id)!;
      return {
        id: c.id,
        status:
          "error" in observed
            ? "error"
            : isDeepStrictEqual(observed.value, c.expected)
              ? "pass"
              : "fail",
      };
    }),
  };
}
