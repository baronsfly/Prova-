import test from 'node:test';
import assert from 'node:assert/strict';
import {createCoreRecords,createCoreActivityWriter} from '../Common/modules/core-records.mjs';
import {canonicalDutyType} from '../Common/modules/activity-types.mjs';
import {displayRows,editableRows} from '../Common/modules/activity-reads.mjs';

const typeIs=type=>row=>canonicalDutyType(row?.dutyType)===type;
const recordRevision=row=>Number(row?._syncRev)||0;
const core=createCoreRecords({
  makeActivityId:()=>{throw Error('unexpected new ID')},recordRevision,
  entryManualField:(row,key)=>row.manualFields?.[key]===true||row.timeOverrides?.[key]===true,
  canonicalDutyType,upper:value=>String(value||'').trim().toUpperCase(),
  isFlight:typeIs('Flight'),isDhd:typeIs('Positioning'),isSim:typeIs('Simulator'),
  isGround:typeIs('Ground Duty'),isStby:typeIs('Standby')
});

test('scheduled identity accepts a 15-minute midnight offset and rejects 16 minutes or ambiguity',()=>{
  const a={id:'a',date:'2026-12-01',dutyType:'Flight',dep:'CMN',arr:'BGY',schedOut:'23:55',schedIn:'02:00'};
  const b={...a,id:'b',schedOut:'00:10',schedIn:'02:15'};
  assert.equal(core.uniqueUnifiedFlightMatch([a],b),a);
  assert.equal(core.uniqueUnifiedFlightMatch([a,{...a,id:'c'}],b),null);
  assert.equal(core.scheduledFlightIdentityMatch(a,{...b,schedOut:'00:11'}),false);
  assert.equal(core.exactOperationalMatch({...a,logtenUniqueId:'one'},{...a,logtenUniqueId:'two'}),false);
  assert.deepEqual(core.normalizeCoreActivityRecords([a,b]).map(row=>row.id),['a','b']);
});

test('Core writes use the current database and propagate persistence failures without Payroll or Sync',async()=>{
  let db={records:[]},touches=0,flushes=0,fail=false;
  const writer=createCoreActivityWriter({coreRecords:core,recordRevision,getDatabase:()=>db,ensureDatabase:()=>db,
    recordsReplacing:(old,next,prior)=>{assert.equal(old,db.records);prior.clear()},
    touchDatabase:()=>{touches++;return true},flushDatabase:async()=>{flushes++;if(fail)throw Error('flush failed')},
    refreshDuty:rows=>rows});
  const first=writer.upsertCoreActivity({id:'a',credit:0,manualFields:{credit:true}});
  writer.upsertCoreActivity({id:'b',dutyType:'Ground Duty'});
  assert.equal(touches,2);
  const view=displayRows(db.records);
  assert.ok(Object.isFrozen(view[0]));
  const editable=editableRows(db.records);
  editable[0].credit=100;
  assert.equal(db.records[0].credit,0);
  assert.equal(writer.commitCoreActivities(db.records),false);
  assert.equal(touches,2);
  await writer.replaceEntryActivitiesDurable([{...first,remarks:'updated'}]);
  assert.equal(flushes,1);
  assert.equal(db.records.length,2);
  const edited=db.records.find(row=>row.id==='a');
  assert.equal(edited._syncRev,first._syncRev+1);
  assert.equal(edited.manualFields.credit,true);
  assert.throws(()=>writer.removeCoreActivities(()=>true),/manual/);
  const previous=db;
  db={records:previous.records.slice()};
  writer.removeCoreActivities(row=>row.id==='b',{manual:true});
  assert.equal(previous.records.length,2);
  assert.deepEqual(db.records.map(row=>row.id),['a']);
  fail=true;
  await assert.rejects(writer.replaceEntryActivitiesDurable([edited]),/flush failed/);
  assert.equal(touches,4);
});
