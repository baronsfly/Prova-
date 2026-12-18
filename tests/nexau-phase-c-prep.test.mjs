import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {
  NEXAU_FIRST_LOAD_PENDING_KEY,
  NEXAU_FIRST_PUBLISHER_KEY,
  NEXAU_LEGACY_SYNC_CLEARED_KEY,
  PRESERVED_FIRST_LOAD_STORAGE_KEYS,
  canPublishFirstCentralCopy,
  commitLegacyCloudReset,
  firstLoadIsolation,
  prepareLegacyCloudReset,
  rebindPayslipOwners,
  stripLegacyCloudSyncMetadata,
  stripLegacyCloudSyncStorage
} from '../Common/modules/nexau-first-load.mjs';

function memoryStorage(initial={}){
  const data={...initial};
  return {
    getItem:key=>Object.hasOwn(data,key)?data[key]:null,
    setItem:(key,value)=>{data[key]=String(value)},
    removeItem:key=>{delete data[key]},
    snapshot:()=>({...data})
  };
}

function db(records,extra={}){
  return {
    schema:'PilotLog Operational Database',
    schemaVersion:1,
    records,
    values:{
      'pilotlog8_sync_ledger_v1':[{id:'core-1',action:'delete'},{id:'core-2',action:'edit'}],
      'pilotlog7_trips_v1':[{id:'trip-1'}],
      'pilotlog7_expiry_v1':[{id:'exp-1'}]
    },
    ...extra
  };
}

const row={id:'core-1',dutyType:'Flight',manualFields:{credit:true},credit:'01:00'};

test('legacy sync strip keeps Core IDs, manual overrides and tombstones',()=>{
  const source=db([row],{replica162:{user:'old-cloud',generation:'g-old'},preSync162:{known:{a:1}}});
  const stripped=stripLegacyCloudSyncMetadata(source);
  assert.equal(stripped.records[0].id,'core-1');
  assert.equal(stripped.records[0].manualFields.credit,true);
  assert.equal(stripped.values['pilotlog8_sync_ledger_v1'][0].action,'delete');
  assert.equal(stripped.values['pilotlog7_trips_v1'].length,1);
  assert.equal(stripped.replica162,undefined);
  assert.equal(stripped.preSync162,undefined);
  assert.equal(source.replica162.generation,'g-old');
});

test('legacy storage strip removes previous Supabase session and keeps local identity keys',()=>{
  const storage=memoryStorage({
    'pilotlog7_cloud_session_v1':'{"access_token":"old"}',
    'pilotlog7_sync_owner_16':'old-user',
    'pilotlog7_sync_activation_16':'{"generation":"g-old"}',
    'pilotlog7_cloud_base_revision_v1':'62',
    'pilotlog7_last_cloud_sync':'2026-12-01T00:00:00.000Z',
    'pilotlog7_auto_sync_v1':'yes',
    'pilotlog7_db_owner_v1':'old-user',
    'pilotlog7_device_v1':'device-1',
    'pilotlog7_last_email_v1':'pilot@example.test',
    'pilotlog_payslip_owners_v1':'{"abc":"old-user"}'
  });
  stripLegacyCloudSyncStorage(storage);
  assert.equal(storage.getItem('pilotlog7_cloud_session_v1'),null);
  assert.equal(storage.getItem('pilotlog7_sync_owner_16'),null);
  assert.equal(storage.getItem('pilotlog7_sync_activation_16'),null);
  assert.equal(storage.getItem('pilotlog7_cloud_base_revision_v1'),'0');
  assert.equal(storage.getItem('pilotlog7_auto_sync_v1'),'no');
  for(const key of PRESERVED_FIRST_LOAD_STORAGE_KEYS)assert.ok(storage.getItem(key));
});

test('legacy reset does not designate a publisher device',()=>{
  const electron=memoryStorage({'pilotlog7_device_v1':'desktop-a'});
  const phone=memoryStorage();
  const source=db([row],{replica162:{user:'old'}});
  const prepared=prepareLegacyCloudReset({database:source,storage:electron,runtime:'electron'});
  assert.equal(prepared.changed,true);
  assert.equal(prepared.persist,true);
  commitLegacyCloudReset(electron);
  commitLegacyCloudReset(phone);
  assert.equal(electron.getItem(NEXAU_FIRST_PUBLISHER_KEY),null);
  assert.equal(electron.getItem(NEXAU_FIRST_LOAD_PENDING_KEY),'yes');
  assert.equal(phone.getItem(NEXAU_FIRST_PUBLISHER_KEY),null);
  assert.equal(phone.getItem(NEXAU_FIRST_LOAD_PENDING_KEY),'yes');
  assert.equal(phone.getItem(NEXAU_LEGACY_SYNC_CLEARED_KEY),'1');
  const again=prepareLegacyCloudReset({database:source,storage:electron,runtime:'electron'});
  assert.equal(again.changed,false);
});

test('first central copy is allowed from any device when the cloud is empty',()=>{
  assert.equal(canPublishFirstCentralCopy({
    hasActiveCloud:false,hasMeaningfulData:true,operationalSync:false
  }).reason,'locked');
  assert.equal(canPublishFirstCentralCopy({
    hasActiveCloud:false,hasMeaningfulData:true,operationalSync:true
  }).ok,true);
  assert.equal(canPublishFirstCentralCopy({
    hasActiveCloud:true,hasMeaningfulData:true,operationalSync:true
  }).reason,'exists');
  assert.equal(canPublishFirstCentralCopy({
    hasActiveCloud:false,hasMeaningfulData:false,operationalSync:true
  }).reason,'empty');
});

test('designated first load rebinds the open archive instead of parking a second copy',()=>{
  const open=db([row],{replica162:{user:'old-cloud'}});
  const rebound=firstLoadIsolation({
    vault:{accounts:{}},
    openOwner:'old-cloud',
    openDatabase:open,
    openSync:{owner:'old-cloud',baseRev:'62'},
    nextUserId:'nexau-user',
    hasData:true,
    designated:true,
    firstLoadPending:true
  });
  assert.equal(rebound.action,'rebind');
  assert.equal(rebound.owner,'nexau-user');
  assert.equal(rebound.database.records[0].id,'core-1');
  assert.equal(rebound.database.replica162,undefined);
  assert.equal(rebound.sync.baseRev,'0');
  assert.equal(rebound.vault.accounts['old-cloud'],undefined);
});

test('iPad and phone rebind the open archive for the first NEXAU account',()=>{
  const open=db([row]);
  const rebound=firstLoadIsolation({
    vault:{accounts:{}},
    openOwner:'old-cloud',
    openDatabase:open,
    openSync:{owner:'old-cloud'},
    nextUserId:'nexau-user',
    hasData:true
  });
  assert.equal(rebound.action,'rebind');
  assert.equal(rebound.owner,'nexau-user');
  assert.equal(rebound.database.records[0].id,'core-1');
});

test('payslip owners follow the rebound NEXAU account without touching another local owner',()=>{
  const rebound=rebindPayslipOwners({a:'old-cloud',b:'__disconnected__',c:'someone-else'},'old-cloud','nexau-user');
  assert.deepEqual(rebound,{a:'nexau-user',b:'nexau-user',c:'someone-else'});
});

test('Universal points at NEXAU with operational Sync unlocked and frozen 16.12 is untouched',()=>{
  const common=readFileSync('Common/pilotlog-16.12.js','utf8');
  assert.match(common,/const CLOUD_OPERATIONAL_SYNC=true/);
  assert.match(common,/nexau-first-load\.mjs/);
  assert.match(common,/keepReplica:false/);
  assert.equal(common.includes('ytlfygmojojipdjeppic'),false);
  assert.equal(common.includes('Wait for the designated Desktop'),false);
  const frozen=readFileSync('pilotlog-16.12.js','utf8');
  assert.match(frozen,/https:\/\/ytlfygmojojipdjeppic\.supabase\.co/);
  assert.equal(frozen.includes('nexau-first-load'),false);
  assert.equal(frozen.includes('kbrkzyttlbmjfgwchtzd'),false);
});

test('reset does not keep a publisher device flag',()=>{
  for(const deviceId of ['desktop-a','desktop-b']){
    const storage=memoryStorage({
      'pilotlog7_device_v1':deviceId,
      [NEXAU_FIRST_PUBLISHER_KEY]:'yes'
    });
    commitLegacyCloudReset(storage);
    assert.equal(storage.getItem(NEXAU_FIRST_PUBLISHER_KEY),null);
    assert.equal(storage.getItem(NEXAU_FIRST_LOAD_PENDING_KEY),'yes');
  }
});
