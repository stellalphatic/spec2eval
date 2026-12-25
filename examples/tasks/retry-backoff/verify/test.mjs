import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as subject from '../subject.mjs';
const tests=[];
async function check(id, fn) {
  try { await fn(); tests.push({id,status:'pass'}); }
  catch (error) { tests.push({id,status:error instanceof assert.AssertionError ? 'fail' : 'error'}); }
}
await check('two-transient-retries', async () => {
  const statuses=[429,429,200],delays=[];let calls=0;
  const result=await subject.requestWithRetry(async()=>({status:statuses[calls++]}),async ms=>delays.push(ms),2);
  assert.equal(result.status,200);assert.equal(calls,3);assert.deepEqual(delays,[100,200]);
});
await check('success-no-retry', async () => {
  let calls=0;const result=await subject.requestWithRetry(async()=>{calls++;return {status:200};},async()=>assert.fail('unexpected sleep'));
  assert.equal(result.status,200);assert.equal(calls,1);
});
await check('zero-retries', async () => {
  let calls=0;await subject.requestWithRetry(async()=>{calls++;return {status:429};},async()=>assert.fail('unexpected sleep'),0);assert.equal(calls,1);
});
await check('persistent-429-budget', async () => {
  let calls=0;const delays=[];
  const result=await subject.requestWithRetry(async()=>{calls++;return {status:429};},async ms=>delays.push(ms),2);
  assert.equal(result.status,429);assert.equal(calls,3);assert.deepEqual(delays,[100,200]);
});
await check('permanent-error-no-retry', async () => {
  let calls=0;const response=await subject.requestWithRetry(async()=>{calls++;return {status:400};},async()=>assert.fail('unexpected retry'));
  assert.equal(response.status,400);assert.equal(calls,1);
});
await writeFileSync('results.json',JSON.stringify({tests}));
process.exitCode=tests.every(t=>t.status==='pass')?0:1;
