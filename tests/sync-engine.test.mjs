import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLedgerToUnifiedRecords,
  buildSyncCrossCheck,
  effectiveCloudDeletion,
  mergeSyncCollection,
  mergeSyncLedgers,
  mergeUnifiedDatabases,
  newerSettings,
  recordMap,
  setReceived,
  settingsContentHash,
  settingsReplicaHash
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

test('a tombstone survives a later restore and a newer timestamp',()=>{
  const ledger=mergeSyncLedgers(
    [{eventId:'a',action:'delete-collection',collection:'trips',recordId:'*',sourceKey:'',at:'2026-12-01T10:00:00.000Z'}],
    [{eventId:'b',action:'restore162',collection:'trips',recordId:'trip-2',sourceKey:'',at:'2026-12-01T11:00:00.000Z'}]
  );
  assert.equal(effectiveCloudDeletion('trips',{id:'trip-1',_updatedAt:'2026-12-06T09:00:00.000Z'},ledger,deps())?.eventId,'a');
  assert.equal(effectiveCloudDeletion('trips',{id:'trip-2',_updatedAt:'2026-12-06T09:00:00.000Z'},ledger,deps())?.eventId,'a');
  const specific=[{eventId:'gone',action:'delete',collection:'activities',recordId:'core-1',sourceKey:'',at:'2026-12-01T10:00:00.000Z'},{eventId:'back',action:'restore162',collection:'activities',recordId:'core-1',sourceKey:'',at:'2026-12-02T10:00:00.000Z'}];
  assert.equal(effectiveCloudDeletion('activities',{id:'core-1',_updatedAt:'2026-12-06T00:00:00.000Z'},specific,deps())?.eventId,'gone');
});

test('setReceived does not revive a tombstoned Core ID',()=>{
  const ledger=[{eventId:'gone',action:'delete',collection:'activities',recordId:'core-1',sourceKey:'',at:'2026-12-01T10:00:00.000Z'}];
  const database=db({records:[{id:'core-1',dutyType:'Flight',_updatedAt:'2026-12-06T00:00:00.000Z'}],values:{[KEYS.SYNC_LEDGER_KEY]:ledger}});
  setReceived(database,JSON.stringify(['activity','core-1']),{id:'core-1',dutyType:'Flight',remarks:'offline copy',_updatedAt:'2026-12-06T00:00:00.000Z'},deps());
  assert.deepEqual(database.records,[]);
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
  assert.equal(contentHash(merged.records[0]),contentHash({id:'f1',activityCategory:'ENTRY',dutyType:'Flight'}));
});

test('newer confirmed Settings replace a stale local copy',()=>{
  const local=db({
    values:{
      [KEYS.APP_SETTINGS_KEY]:{dateFormat:'short',_updatedAt:'2026-12-01T00:00:00.000Z',_settingsConfirmed:settingsContentHash({dateFormat:'short',_updatedAt:'2026-12-01T00:00:00.000Z'})},
      [KEYS.PAY_SETTINGS_KEY]:{currency:'EUR',_updatedAt:'2026-12-01T00:00:00.000Z'},
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const remote=db({
    values:{
      [KEYS.APP_SETTINGS_KEY]:{dateFormat:'iso',_updatedAt:'2026-12-12T00:00:00.000Z',_settingsConfirmed:settingsContentHash({dateFormat:'iso',_updatedAt:'2026-12-12T00:00:00.000Z'})},
      [KEYS.PAY_SETTINGS_KEY]:{currency:'USD',_updatedAt:'2026-12-12T00:00:00.000Z'},
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const merged=mergeUnifiedDatabases(local,remote,deps());
  assert.equal(merged.values[KEYS.APP_SETTINGS_KEY].dateFormat,'iso');
  assert.equal(merged.values[KEYS.PAY_SETTINGS_KEY].currency,'USD');
  assert.equal(newerSettings(local.values[KEYS.APP_SETTINGS_KEY],remote.values[KEYS.APP_SETTINGS_KEY]).dateFormat,'iso');
  assert.equal(settingsReplicaHash(remote.values[KEYS.APP_SETTINGS_KEY]),settingsContentHash(remote.values[KEYS.APP_SETTINGS_KEY]));
});

test('content hash ignores attachments and metadata so they do not dirty sync',()=>{
  const row={id:'e1',name:'Medical',photoData:'data:image/jpeg;base64,AAA',_updatedAt:'2026-12-10T00:00:00.000Z'};
  const stripped={id:'e1',name:'Medical'};
  assert.equal(contentHash(row),contentHash(stripped));
  assert.equal(storedHash(row),contentHash(stripped));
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

test('incremental Settings sync separates a no-op, metadata, and confirmed changes', async () => {
  const {readFile}=await import('node:fs/promises');
  const {runInNewContext}=await import('node:vm');
  const {settingsAreConfirmed,settingsContentHash,settingsReplicaHash,newerSettings}=await import('../Common/modules/sync-engine.mjs');
  const source=await readFile(new URL('../Common/pilotlog-16.12.js',import.meta.url),'utf8');
  const guard=source.slice(source.indexOf('const settingsWireKeys='),source.indexOf('let bootKnown='));
  const sync=source.slice(source.indexOf('async function syncRecordChanges('),source.indexOf('function drawSyncState('));
  const key=JSON.stringify([KEYS.APP_SETTINGS_KEY,'settings']);
  const confirm=value=>({...value,_settingsConfirmed:settingsContentHash(value)});
  const original=confirm({airportFormat:'ICAO'});
  const remote=confirm({airportFormat:'IATA'});
  assert.equal(settingsAreConfirmed({...remote,airportFormat:'ICAO'}),false);
  const settingsKey=key;
  function replicaKnown(value){
    return {[settingsKey]:{hash:settingsReplicaHash(value),rev:0}};
  }
  function testChangesSince(map,state){
    const keys=new Set([...map.keys(),...Object.keys(state.known||{})]);
    return [...keys].filter(item=>{
      const actual=item===settingsKey?settingsReplicaHash(map.get(item)):storedHash(map.get(item));
      const expected=state.known[item]?.hash??null;
      if(actual===expected)return false;
      if(item===settingsKey&&storedHash(map.get(item))===expected)return false;
      return true;
    });
  }

  async function run(delta, saved=original, knownValue=original) {
    const db={records:[],values:{[KEYS.APP_SETTINGS_KEY]:saved}};
    const state={known:replicaKnown(knownValue),cursor:0,sent:{},conflicts:{}};
    db.replica162=state;
    let calls=0,uploads=0,writes=0,journals=0;
    const fn=runInNewContext(guard+sync+'\nsyncRecordChanges',{
      ...KEYS,operationalDatabase:db,contentHash,storedHash,settingsAreConfirmed,settingsContentHash,
      settingsReplicaHash,newerSettings,
      attachReplica:async()=>state,recordMap:database=>recordMap(database,KEYS),
      changesSince:testChangesSince,
      syncSetReceived:(db,key,value)=>{writes++;setReceived(db,key,value,KEYS)},syncEngineDeps:()=>KEYS,directory:{},
      checkAccount(){},flushCrewTyping(){},syncDirty(){},copyJson:structuredClone,
      ensureWeeklyBackupBeforeSync:async()=>{},requireProtectedDownloadConfirmation:async()=>{},
      persistReplica:async()=>journals++,
      sendReplicaDelta:async(_session,_generation,_cursor,changes)=>{
        uploads+=changes.length;
        return {acks:changes.map(sent=>({key:sent.key,hash:sent.hash,rev:sent.base+1})),page:calls++===0&&delta?[delta]:[]};
      }
    });
    const {received}=await fn({}, {}, false);
    return {writes,uploads,journals,received,cursor:state.cursor,rev:state.known[key]?.rev,saved:db.values[KEYS.APP_SETTINGS_KEY]};
  }
  const page=value=>({key,value,seq:1,rev:1,hash:contentHash(value)});
  assert.deepEqual(await run(null),{writes:0,uploads:0,journals:0,received:false,cursor:0,rev:0,saved:original});
  const metadata=await run(page({...original,_updatedAt:'later'}));
  assert.equal(metadata.writes,0);
  assert.equal(metadata.uploads,0);
  assert.equal(metadata.received,false);
  const unconfirmed=await run(page({airportFormat:'IATA'}));
  assert.equal(unconfirmed.writes,0);
  assert.equal(unconfirmed.received,false);
  const applied=await run(page(remote));
  assert.equal(applied.writes,1);
  assert.equal(applied.received,true);
  assert.equal(applied.saved.airportFormat,'IATA');
  const staleUpload=await run(null,{airportFormat:'IATA',_updatedAt:'2026-12-12T00:00:00.000Z'});
  assert.equal(staleUpload.uploads,1);
  assert.equal((await run(null,remote)).uploads,1);
});


test('saving Settings still requests an early Auto Sync', async () => {
  const {readFile}=await import('node:fs/promises');
  const source=await readFile(new URL('../Common/pilotlog-16.12.js',import.meta.url),'utf8');
  const arm=source.slice(source.indexOf('function scheduleAutoSync('),source.indexOf('function autoSyncEnabled('));
  assert.match(source,/scheduleAutoSync\('settings'\)/);
  assert.doesNotMatch(arm,/\['startup','sign-in'\]/);
});

test('Settings cross-check ignores a confirmation marker only when the underlying settings match', () => {
  const key=JSON.stringify([KEYS.APP_SETTINGS_KEY,'settings']);
  const local={dateFormat:'iso'};
  const confirmed=value=>({...value,_settingsConfirmed:settingsContentHash(value)});
  const db={records:[],values:{[KEYS.APP_SETTINGS_KEY]:local}};
  const inspect=value=>buildSyncCrossCheck(db,{known:{[key]:{hash:storedHash(value),rev:1}}},{...KEYS,storedHash});
  assert.equal(inspect(confirmed(local)).ok,true);
  assert.equal(inspect(confirmed(local)).pendingCount,0);
  assert.deepEqual(inspect(confirmed({dateFormat:'short'})).summaries,['Account settings hash mismatch']);
  assert.equal(Object.hasOwn(local,'_settingsConfirmed'),false);
});
