import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoreRecords} from '../Common/modules/core-records.mjs';

const core=createCoreRecords({
  makeActivityId(){throw new Error('Unexpected replacement of an existing ID')},
  recordRevision:row=>row._syncRev||0,
  entryManualField:(row,key)=>!!(row.manualFields?.[key]||row.timeOverrides?.[key])
});
const legacy={flight:'MAC458',instructionType:'TRI',trainingSector:0,instructorFlightTime:'01:20',instructorExaminer:false,multiCrew:null};
const record={id:'legacy-1',std:'08:00',scheduleTotal:120,credit:0,manualFields:{credit:true},_syncRev:7};

test('legacy fields survive normalization and JSON round trips without adding fields to newer records',()=>{
  const source={...record,...legacy},original=structuredClone(source);
  const normalized=core.normalizeCoreActivity(source);
  assert.deepEqual(source,original);
  assert.equal(normalized.id,record.id);
  assert.equal(normalized._syncRev,7);
  assert.equal(normalized.schedOut,'08:00');
  assert.equal(normalized.schedBlock,120);
  assert.deepEqual(core.normalizeCoreActivity(JSON.parse(JSON.stringify(normalized))),normalized);
  const modern=core.normalizeCoreActivity(record);
  for(const [key,value] of Object.entries(legacy)){
    assert.deepEqual(normalized[key],value);
    assert.equal(Object.hasOwn(modern,key),false);
  }
});

test('retained fields do not break an authority tie or change the duplicate winner',()=>{
  const first=core.normalizeCoreActivity({...record,reg:'FIRST'});
  const second={...first,id:'legacy-2',reg:'SECOND',...legacy};
  assert.equal(core.activityAuthorityScore(first),core.activityAuthorityScore(second));
  for(const merge of [core.mergeCoreActivities,core.mergeDuplicateEntries]){
    const result=merge(first,second);
    assert.equal(result.id,first.id);
    assert.equal(result.reg,'FIRST');
    for(const [key,value] of Object.entries(legacy))assert.deepEqual(result[key],value);
    const newer={...second,credit:80,manualFields:{},_updatedAt:'2026-12-01T12:00:00Z'};
    assert.equal(merge(first,newer).credit,0);
  }
});
