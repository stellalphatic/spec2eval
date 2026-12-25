import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as subject from '../subject.mjs';
const tests=[];
async function check(id, fn) {
  try { await fn(); tests.push({id,status:'pass'}); }
  catch (error) { tests.push({id,status:error instanceof assert.AssertionError ? 'fail' : 'error'}); }
}
await check('next-page-no-gap', () => {
  const first=subject.page([10,20,30,40],null,2);
  assert.deepEqual(subject.page([10,20,30,40],first.cursor,2).values,[30,40]);
});
await check('first-page', () => assert.deepEqual(subject.page([10,20,30],null,2),{values:[10,20],cursor:1}));
await check('empty-page', () => assert.deepEqual(subject.page([],null,2),{values:[],cursor:null}));
await check('complete-traversal', () => {
  const items=[0,1,2,3,4,5,6], seen=[];
  let cursor=null;
  do {const response=subject.page(items,cursor,2);seen.push(...response.values);cursor=response.cursor;} while(cursor!==null);
  assert.deepEqual(seen,items);
});
await check('oversized-page', () => assert.deepEqual(subject.page([1,2],null,10),{values:[1,2],cursor:null}));
await writeFileSync('results.json',JSON.stringify({tests}));
process.exitCode=tests.every(t=>t.status==='pass')?0:1;
