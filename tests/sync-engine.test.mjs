import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLedgerToUnifiedRecords,
  buildSyncCrossCheck,
  effectiveCloudDeletion,
  mergeSyncCollection,
  mergeSyncLedgers,
  mergeUnifiedDatabases,
  recordMap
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
