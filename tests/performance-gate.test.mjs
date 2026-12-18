import test from 'node:test';
import assert from 'node:assert/strict';
import {comparePerformance,median} from '../quality/performance-compare.mjs';
import {performanceDatabase,performanceFixtureHash} from '../quality/performance-fixture.mjs';

const database=performanceDatabase();
const fixtureHash=performanceFixtureHash(database);
const metrics={
  'M02.open.elapsedMs':{kind:'time',median:20},
  'M02.open.cpuMs':{kind:'time',median:18},
  'M02.write':{kind:'write',count:1,writeKind:'journal',bytes:1000}
};
const baseline={fixtureHash,activities:4000,metrics,reported:{'process.heapMiB':40}};

test('the fictional database is deterministic',()=>{
  assert.equal(database.records.length,4000);
  assert.equal(performanceFixtureHash(performanceDatabase()),fixtureHash);
  assert.equal(database.records.every(row=>row.dep==='AAAA'&&row.remarks.startsWith('fictional ')),true);
  assert.equal(median([3,1,2]),2);
});

test('a time within the floor or under 15 percent passes',()=>{
  const current={fixtureHash,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:24},'M02.open.cpuMs':{kind:'time',median:18.2}}};
  assert.equal(comparePerformance(baseline,current).state,'PASS');
  const withinFloor={fixtureHash,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:27.9}}};
  assert.equal(comparePerformance(baseline,withinFloor).state,'PASS');
});

test('time growth warns above 15 percent and fails above 30 percent',()=>{
  const long={fixtureHash,activities:4000,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:40},'M02.open.cpuMs':{kind:'time',median:40}},reported:baseline.reported};
  const warning={fixtureHash,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:48},'M02.open.cpuMs':{kind:'time',median:40}}};
  assert.equal(comparePerformance(long,warning).state,'WARNING');
  const failing={fixtureHash,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:40},'M02.open.cpuMs':{kind:'time',median:53}}};
  assert.equal(comparePerformance(long,failing).state,'FAIL');
  const exact={fixtureHash,metrics:{...metrics,'M02.open.elapsedMs':{kind:'time',median:48},'M02.open.cpuMs':{kind:'time',median:40}}};
  assert.equal(comparePerformance(long,exact).state,'WARNING');
});

test('an extra write or a larger snapshot fails and fewer writes pass',()=>{
  const extra={fixtureHash,metrics:{...metrics,'M02.write':{kind:'write',count:2,writeKind:'journal',bytes:1000}}};
  assert.equal(comparePerformance(baseline,extra).state,'FAIL');
  const snapshot={fixtureHash,metrics:{...metrics,'M02.write':{kind:'write',count:1,writeKind:'snapshot',bytes:1000}}};
  assert.equal(comparePerformance(baseline,snapshot).state,'FAIL');
  const larger={fixtureHash,metrics:{...metrics,'M02.write':{kind:'write',count:1,writeKind:'journal',bytes:1400}}};
  assert.equal(comparePerformance(baseline,larger).state,'FAIL');
  const smaller={fixtureHash,metrics:{...metrics,'M02.write':{kind:'write',count:1,writeKind:'journal',bytes:700}}};
  assert.equal(comparePerformance(baseline,smaller).state,'PASS');
});

test('reported memory does not decide and a different fixture is rejected',()=>{
  const memory={fixtureHash,metrics,reported:{'browser.heapMiB':800,'process.heapMiB':90}};
  assert.equal(comparePerformance(baseline,memory).state,'PASS');
  assert.match(comparePerformance(baseline,memory).detail,/reported/);
  assert.equal(comparePerformance(baseline,{fixtureHash:'other',metrics}).state,'FAIL');
  assert.equal(comparePerformance(null,{fixtureHash,metrics}).state,'FAIL');
});
