import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLedgerToUnifiedRecords,
  buildSyncCrossCheck,
  effectiveCloudDeletion,
  mergeSyncCollection,
  mergeSyncLedgers,
  mergeUnifiedDatabases,
  recordMap,
  rememberSyncBase,
  seedSyncBases,
  supportsFieldLevelMerge,
  threeWayMergeRecords,
  tryFieldLevelMerge
} from '../Common/modules/sync-engine.mjs';
import {contentHash,storedHash} from '../Common/modules/record-digest.mjs';

const KEYS={
  APP_SETTINGS_KEY:'app-settings',
  EXPIRY_KEY:'expiry',
  FX_KEY:'fx',
  PAY_MONTH_KEY:'pay-month',
  PAY_SETTINGS_KEY:'pay-settings',
  SYNC_LEDGER_KEY:'sync-ledger',
  TRIPS_KEY:'trips'
};

function deps(extra={}){
  return {
    ...KEYS,
    directory:{replaceRow(rows,previous,next){if(previous===undefined&&next==null)return;}},
    expiryTitle:row=>row?.title||'Expiry',
    isDutyActivityRecord:row=>row?.activityCategory==='DUTY',
    isEntryActivityRecord:row=>row?.activityCategory==='ENTRY',
    isFlight:row=>row?.dutyType==='Flight',
    mergeCoreActivities:(older,newer)=>({...older,...newer}),
    normalizeCoreActivity:row=>({...row}),
    normalizeOperationalDatabase:db=>({...db,records:[...(db.records||[])],values:{...(db.values||{})}}),
    recordRevision:row=>Number(row?._syncRev||0),
    storedHash,
    syncSourceKey:row=>row?.sourceKey||'',
    ...extra
  };
}

function db({records=[],values={}}={}){
  return {schema:'PilotLog Operational Database',schemaVersion:1,records,values,updatedAt:'2026-12-04T22:00:00.000Z'};
}

test('sync ledger deletes survive merges until a later record-specific restore',()=>{
  const ledger=mergeSyncLedgers(
    [{eventId:'a',action:'delete-collection',collection:'trips',recordId:'*',sourceKey:'',at:'2026-12-01T10:00:00.000Z'}],
    [{eventId:'b',action:'restore162',collection:'trips',recordId:'trip-2',sourceKey:'',at:'2026-12-01T11:00:00.000Z'}]
  );
  assert.equal(effectiveCloudDeletion('trips',{id:'trip-1',_updatedAt:'2026-12-01T09:00:00.000Z'},ledger,deps())?.eventId,'a');
  assert.equal(effectiveCloudDeletion('trips',{id:'trip-2',_updatedAt:'2026-12-01T09:00:00.000Z'},ledger,deps()),null);
});

test('mergeSyncCollection keeps newest row and respects tombstones',()=>{
  const ledger=[{eventId:'gone',action:'delete',collection:'expiry',recordId:'expired',sourceKey:'',at:'2026-12-01T10:00:00.000Z'}];
  const rows=mergeSyncCollection('expiry',
    [{id:'expired',title:'Medical',_updatedAt:'2026-12-01T09:00:00.000Z'},{id:'stay',title:'Passport',_updatedAt:'2026-12-01T12:00:00.000Z'}],
    [{id:'stay',title:'Passport',_updatedAt:'2026-12-01T08:00:00.000Z'}],
    ledger,
    deps()
  );
  assert.deepEqual(rows.map(row=>row.id),['stay']);
});

test('mergeUnifiedDatabases preserves validated payroll months and newer settings photo',()=>{
  const local=db({
    records:[{id:'f1',activityCategory:'ENTRY',dutyType:'Flight',_updatedAt:'2026-12-01T12:00:00.000Z'}],
    values:{
      [KEYS.PAY_MONTH_KEY]:{'2026-11':{validated:{net:1},validationUpdatedAt:'2026-12-02T00:00:00.000Z'}},
      [KEYS.APP_SETTINGS_KEY]:{profilePhotoData:'local',profilePhotoUpdatedAt:'2026-12-03T00:00:00.000Z'},
      [KEYS.TRIPS_KEY]:[{id:'t1',_updatedAt:'2026-12-03T00:00:00.000Z'}],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const remote=db({
    records:[{id:'f1',activityCategory:'ENTRY',dutyType:'Flight',_updatedAt:'2026-12-01T10:00:00.000Z'}],
    values:{
      [KEYS.PAY_MONTH_KEY]:{'2026-11':{validated:{net:0},validationUpdatedAt:'2026-12-01T00:00:00.000Z'}},
      [KEYS.APP_SETTINGS_KEY]:{profilePhotoData:'remote',profilePhotoUpdatedAt:'2026-12-01T00:00:00.000Z'},
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const merged=mergeUnifiedDatabases(local,remote,deps());
  assert.equal(merged.values[KEYS.APP_SETTINGS_KEY].profilePhotoData,'local');
  assert.deepEqual(merged.values[KEYS.PAY_MONTH_KEY]['2026-11'].validated,{net:1});
  assert.equal(merged.records[0]._updatedAt,'2026-12-01T12:00:00.000Z');
});

test('cross-check reports mismatched replica hashes before green state',()=>{
  const database=db({
    records:[{id:'flight-1',activityCategory:'ENTRY',dutyType:'Flight',date:'2026-12-04'}],
    values:{[KEYS.TRIPS_KEY]:[],[KEYS.EXPIRY_KEY]:[],[KEYS.SYNC_LEDGER_KEY]:[]}
  });
  const map=recordMap(database,deps());
  const state={known:{}};
  for(const [key,value] of map)state.known[key]={hash:contentHash(value),rev:1};
  state.known[JSON.stringify(['activity','flight-1'])]={hash:'wrong-hash',rev:2};
  const report=buildSyncCrossCheck(database,state,deps());
  assert.equal(report.ok,false);
  assert.equal(report.mismatchCount,1);
  assert.match(report.summaries[0],/local hash mismatch/);
});

test('applyLedgerToUnifiedRecords drops deleted operational rows only',()=>{
  const rows=applyLedgerToUnifiedRecords([
    {id:'keep',activityCategory:'ENTRY',dutyType:'Flight',_updatedAt:'2026-12-02T12:00:00.000Z'},
    {id:'gone',activityCategory:'ENTRY',dutyType:'Flight',_updatedAt:'2026-12-02T12:00:00.000Z'}
  ],[
    {eventId:'x',action:'delete',collection:'activities',recordId:'gone',sourceKey:'',at:'2026-12-03T00:00:00.000Z'}
  ],deps());
  assert.deepEqual(rows.map(row=>row.id),['keep']);
});

test('SY-01 three-way merge keeps independent PAX and Remarks edits',()=>{
  const base={id:'f1',pax:100,remarks:'base',dep:'CMN',_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'};
  const local={...base,pax:120,_syncRev:2,_updatedAt:'2026-12-01T11:00:00.000Z'};
  const remote={...base,remarks:'iphone',_syncRev:2,_updatedAt:'2026-12-01T11:30:00.000Z'};
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'activity'});
  assert.equal(result.ok,true);
  assert.equal(result.clean,true);
  assert.equal(result.merged.pax,120);
  assert.equal(result.merged.remarks,'iphone');
  assert.equal(result.merged.dep,'CMN');
  assert.equal(result.merged.syncFieldConflicts,undefined);
});

test('SY-01 same-field clash preserves both sides without full Entry replace',()=>{
  const base={id:'f1',remarks:'base',pax:10,_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'};
  const local={...base,remarks:'mac',pax:12,_syncRev:2,_updatedAt:'2026-12-01T12:00:00.000Z'};
  const remote={...base,remarks:'iphone',_syncRev:2,_updatedAt:'2026-12-01T12:30:00.000Z'};
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'activity'});
  assert.equal(result.ok,true);
  assert.equal(result.clean,false);
  assert.equal(result.merged.pax,12);
  assert.equal(result.merged.remarks,'mac');
  assert.deepEqual(result.fieldConflicts.remarks,{local:'mac',remote:'iphone',base:'base'});
  assert.equal(result.merged.syncFieldConflicts.remarks.remote,'iphone');
});

test('SY-01 linked schedule times travel together',()=>{
  const base={id:'f1',schedOut:'10:00',schedIn:'12:00',schedBlock:120,_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'};
  const local={...base,remarks:'local-only',_syncRev:2,_updatedAt:'2026-12-01T11:00:00.000Z'};
  const remote={
    ...base,
    schedOut:'10:15',
    schedIn:'12:20',
    schedBlock:125,
    fieldSources:{schedOut:'aeroline',schedIn:'aeroline',schedBlock:'calculated'},
    _syncRev:2,
    _updatedAt:'2026-12-01T11:30:00.000Z'
  };
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'activity'});
  assert.equal(result.clean,true);
  assert.equal(result.merged.schedOut,'10:15');
  assert.equal(result.merged.schedIn,'12:20');
  assert.equal(result.merged.schedBlock,125);
  assert.equal(result.merged.remarks,'local-only');
  assert.equal(result.merged.fieldSources.schedOut,'aeroline');
});

test('SY-01 settings stay outside field-level merge',()=>{
  const result=threeWayMergeRecords({a:1},{a:2},{a:3},{contentHash,kind:'settings'});
  assert.equal(result.ok,false);
  assert.equal(result.reason,'settings-lww');
  assert.equal(supportsFieldLevelMerge(KEYS.APP_SETTINGS_KEY,deps()),false);
  assert.equal(supportsFieldLevelMerge('activity',deps()),true);
});

test('SY-01 recoverable base is remembered on replica state',()=>{
  const state={known:{},bases:{}};
  const row={id:'f1',remarks:'ok',_syncRev:1};
  const key=JSON.stringify(['activity','f1']);
  rememberSyncBase(state,key,row);
  assert.equal(state.bases[key].remarks,'ok');
  state.known[key]={hash:contentHash(row),rev:3};
  const seeded=seedSyncBases({known:state.known,bases:{}},new Map([[key,row]]),contentHash);
  assert.equal(seeded.bases[key].remarks,'ok');
  const merge=tryFieldLevelMerge(row,{...row,pax:1},{...row,remarks:'cloud'},{key,value:{...row,remarks:'cloud'}},{...deps(),contentHash});
  assert.equal(merge.ok,true);
  assert.equal(merge.merged.pax,1);
  assert.equal(merge.merged.remarks,'cloud');
});
