import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as subject from '../subject.mjs';
const tests=[];
async function check(id, fn) {
  try { await fn(); tests.push({id,status:'pass'}); }
  catch (error) { tests.push({id,status:error instanceof assert.AssertionError ? 'fail' : 'error'}); }
}
await check('concurrent-miss', async () => {
  const cache=subject.createCache(); let calls=0;
  const load=async()=>{calls++;await Promise.resolve();return 42;};
  const values=await Promise.all([cache('x',load),cache('x',load)]);
  assert.deepEqual(values,[42,42]); assert.equal(calls,1);
});
await check('cached-hit', async () => {
  const cache=subject.createCache(); assert.equal(await cache('x',async()=>7),7);
  assert.equal(await cache('x',async()=>9),7);
});
await check('failed-load-retry', async () => {
  const cache=subject.createCache(); await assert.rejects(cache('x',async()=>{throw Error('temporary');}));
  assert.equal(await cache('x',async()=>8),8);
});
await writeFileSync('results.json',JSON.stringify({tests}));
process.exitCode=tests.every(t=>t.status==='pass')?0:1;
