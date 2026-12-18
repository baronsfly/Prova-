import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {evaluateNqg} from '../quality/nqg.mjs';

const runner=readFileSync('quality/run.mjs','utf8');
const rules=JSON.parse(readFileSync('quality/nqg-rules.json','utf8'));

test('NQC runs NQG and cannot except it',()=>{
  assert.equal(runner.includes(rules.runnerMustContain),true);
  assert.equal(JSON.parse(readFileSync('quality/exceptions.json','utf8')).nqg,undefined);
  assert.equal(rules.exceptionsForbidden,true);
});

test('NQG passes the current Universal tree with fictional data only',()=>{
  const result=evaluateNqg();
  assert.equal(result.state,'PASS',result.detail);
  assert.equal(result.automatic.every(item=>item.state==='PASS'),true);
  assert.equal(result.behavioral.every(item=>item.enforcement==='behavioral'),true);
});

test('NQG fails when an internal storage key is changed',()=>{
  const main=readFileSync('Common/pilotlog-16.12.js','utf8').replaceAll('pilotlog9-authoritative-data','pilotlog9-other-data');
  const result=evaluateNqg({overlay:{'Common/pilotlog-16.12.js':main}});
  assert.equal(result.state,'FAIL');
  assert.equal(result.automatic.find(item=>item.id==='keys').state,'FAIL');
});

test('NQG fails when quality/run.mjs drops the gate',()=>{
  const result=evaluateNqg({overlay:{'quality/run.mjs':runner.replace(rules.runnerMustContain,"run('not-nqg',node,['quality/nqg.mjs']")}});
  assert.equal(result.state,'FAIL');
  assert.equal(result.automatic.find(item=>item.id==='gate').state,'FAIL');
});

test('NQG fails when exceptions.json tries to disable the gate',()=>{
  const result=evaluateNqg({overlay:{'quality/exceptions.json':'{"nqg":{"skip":true}}'}});
  assert.equal(result.state,'FAIL');
  assert.equal(result.automatic.find(item=>item.id==='gate').state,'FAIL');
});
