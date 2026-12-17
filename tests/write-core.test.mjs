import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoreRecords,createCoreActivityWriter} from '../Common/modules/core-records.mjs';
import {createDatabaseValues} from '../Common/modules/operational-persist.mjs';
import {createWriteCore} from '../Common/modules/write-core.mjs';
import {canonicalDutyType} from '../Common/modules/activity-types.mjs';

const typeIs=type=>row=>canonicalDutyType(row?.dutyType)===type;
const recordRevision=row=>Number(row?._syncRev)||0;
const core=createCoreRecords({
  makeActivityId:()=>{throw Error('unexpected new ID')},recordRevision,
  entryManualField:(row,key)=>row.manualFields?.[key]===true||row.timeOverrides?.[key]===true,
  canonicalDutyType,upper:value=>String(value||'').trim().toUpperCase(),
  isFlight:typeIs('Flight'),isDhd:typeIs('Positioning'),isSim:typeIs('Simulator'),
  isGround:typeIs('Ground Duty'),isStby:typeIs('Standby')
});

function harness(){
  let db={records:[],values:{},localForms:undefined,updatedAt:'2026-01-01T00:00:00.000Z'};
  let schedules=0,touches=0;
  const values=createDatabaseValues({
    getDatabase:()=>db,ensureDatabase:()=>db,
    businessKeys:new Set(['settings','trips']),arrayKeys:new Set(['trips']),
    collectionKeys:new Set(['trips']),touchOperationalDatabase:()=>{touches++;return true}
  });
  const activities=createCoreActivityWriter({
    coreRecords:core,recordRevision,getDatabase:()=>db,ensureDatabase:()=>db,
    recordsReplacing:()=>{},touchDatabase:()=>{touches++;return true},
    flushDatabase:async()=>true,refreshDuty:rows=>rows
  });
  const gateway=createWriteCore({
    values,activities,getDatabase:()=>db,
    touchDatabase:()=>{touches++;return true},
    schedulePersist:()=>{schedules++;return true}
  });
  return {db,gateway,schedules:()=>schedules,touches:()=>touches};
}

test('writeCore stores prepared activity without altering field values',()=>{
  const {db,gateway}=harness();
  const prepared={id:'a',dutyType:'Flight',credit:77,block:120,airTime:100,manualFields:{credit:true}};
  const saved=gateway.writeCore({kind:'activityUpsert',value:prepared});
  assert.equal(saved.credit,77);
  assert.equal(saved.block,120);
  assert.equal(saved.airTime,100);
  assert.equal(db.records[0].credit,77);
  assert.equal(db.records[0].manualFields.credit,true);
});

test('writeCore wrappers route create/edit/commit through the same gateway',()=>{
  const {db,gateway}=harness();
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:10});
  gateway.commitCoreActivities([{...db.records[0],credit:11}]);
  assert.equal(db.records[0].credit,11);
  assert.equal(db.records[0]._syncRev,2);
});

test('settings/values write does not rewrite activity records',()=>{
  const {db,gateway,touches}=harness();
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:42});
  const before=JSON.stringify(db.records);
  const touchBefore=touches();
  gateway.saveObject('settings',{timeGroups:{pic:{autoSync:true}}});
  assert.equal(JSON.stringify(db.records),before);
  assert.deepEqual(db.values.settings,{timeGroups:{pic:{autoSync:true}}});
  assert.ok(touches()>touchBefore);
});

test('localForms put/delete go through writeCore without second calc',()=>{
  const {db,gateway,schedules}=harness();
  gateway.putLocalForm('a',{input:{remarks:'draft'}});
  assert.equal(db.localForms.a.input.remarks,'draft');
  assert.equal(schedules(),1);
  gateway.deleteLocalForm('a');
  assert.equal(db.localForms.a,undefined);
  assert.equal(schedules(),1);
});

test('writeCore rejects unknown kinds and preserves manual delete guard',()=>{
  const {gateway}=harness();
  assert.throws(()=>gateway.writeCore({kind:'recalculate'}),/unsupported kind/);
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight'});
  assert.throws(()=>gateway.removeCoreActivities(()=>true),/manual/);
  gateway.removeCoreActivities(()=>true,{manual:true});
});

test('writeCore stamps createdAt on first insert only',()=>{
  const {db,gateway}=harness();
  const saved=gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:1});
  assert.equal(typeof saved.createdAt,'string');
  assert.ok(saved.createdAt.length>0);
  const first=saved.createdAt;
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:2,createdAt:'1999-01-01T00:00:00.000Z'});
  assert.equal(db.records[0].credit,2);
  assert.equal(db.records[0].createdAt,first);
});

test('writeCore blocks mutations of locked activities except unlock',()=>{
  const {db,gateway}=harness();
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:10,locked:false});
  gateway.upsertCoreActivity({...db.records[0],locked:true,credit:10});
  assert.equal(db.records[0].locked,true);
  const blocked=gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:99,locked:true});
  assert.equal(blocked.credit,10);
  assert.equal(db.records[0].credit,10);
  gateway.commitCoreActivities([{id:'a',dutyType:'Flight',credit:88,locked:true}]);
  assert.equal(db.records[0].credit,10);
  const unlocked=gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:10,locked:false},{unlock:true});
  assert.equal(unlocked.locked,false);
  gateway.upsertCoreActivity({id:'a',dutyType:'Flight',credit:11,locked:false});
  assert.equal(db.records[0].credit,11);
});
