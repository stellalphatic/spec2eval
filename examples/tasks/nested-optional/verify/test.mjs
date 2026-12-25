import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import * as subject from '../subject.mjs';
const tests=[];
async function check(id, fn) {
  try { await fn(); tests.push({id,status:'pass'}); }
  catch (error) { tests.push({id,status:error instanceof assert.AssertionError ? 'fail' : 'error'}); }
}
await check('explicit-null-rejected', () => assert.equal(subject.validProfile({address:null}),false));
await check('omitted-optional', () => assert.equal(subject.validProfile({}),true));
await check('valid-nested', () => assert.equal(subject.validProfile({address:{city:'Lahore'}}),true));
await check('invalid-nested', () => assert.equal(subject.validProfile({address:{city:12}}),false));
await check('invalid-container-types', () => {
  for(const address of [0,false,'city',[]]) assert.equal(subject.validProfile({address}),false);
  for(const value of [null,[],false,'profile']) assert.equal(subject.validProfile(value),false);
});
await writeFileSync('results.json',JSON.stringify({tests}));
process.exitCode=tests.every(t=>t.status==='pass')?0:1;
