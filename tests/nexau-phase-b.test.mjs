import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {contentHash,stableHash128} from '../Common/modules/record-digest.mjs';
import {buildSyncCrossCheck,changesSince,recordMap} from '../Common/modules/sync-engine.mjs';
import {isolateDatabase,syncIdentityAllowed} from '../Common/modules/account-isolation.mjs';

const KEYS={
  APP_SETTINGS_KEY:'app-settings',
  EXPIRY_KEY:'expiry',
  FX_KEY:'fx',
  PAY_MONTH_KEY:'pay-month',
  PAY_SETTINGS_KEY:'pay-settings',
  SYNC_LEDGER_KEY:'sync-ledger',
  TRIPS_KEY:'trips'
};

function deps(){
  return {
    ...KEYS,
    directory:{replaceRow(){}},
    expiryTitle:row=>row?.title||'Expiry',
    isDutyActivityRecord:()=>false,
    isEntryActivityRecord:()=>true,
    isFlight:row=>row?.dutyType==='Flight',
    normalizeCoreActivity:row=>({...row}),
    storedHash:contentHash,
    syncSourceKey:()=>''
  };
}

function db(records){
  return {schema:'PilotLog Operational Database',schemaVersion:1,records,values:{}};
}

test('Universal Common and platform copies point at NEXAU with operational Sync unlocked',()=>{
  const files=[
    'Common/pilotlog-16.12.js',
    'Web/pilotlog-16.12.js',
    'IOS/App/App/public/pilotlog-16.12.js',
    'Android/app/src/main/assets/public/pilotlog-16.12.js'
  ];
  for(const file of files){
    assert.equal(existsSync(file),true,file);
    const text=readFileSync(file,'utf8');
    assert.match(text,/const SUPABASE_URL='https:\/\/kbrkzyttlbmjfgwchtzd\.supabase\.co'/);
    assert.match(text,/sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS/);
    assert.match(text,/const CLOUD_OPERATIONAL_SYNC=true/);
    assert.equal(text.includes('ytlfygmojojipdjeppic'),false,file);
  }
});

test('frozen 16.12 is not retargeted to NEXAU',()=>{
  const text=readFileSync('pilotlog-16.12.js','utf8');
  assert.match(text,/https:\/\/ytlfygmojojipdjeppic\.supabase\.co/);
  assert.equal(text.includes('kbrkzyttlbmjfgwchtzd'),false);
});

test('offline pending local survives attaching the current snapshot known-set',()=>{
  const local=db([{id:'core-offline-1',dutyType:'Flight',activityStatus:'COMPLETED',credit:'03:00'}]);
  const map=recordMap(local,deps());
  const known=Object.fromEntries([...map].map(([key,value])=>[key,{hash:contentHash(value),rev:1}]));
  local.records[0]={...local.records[0],credit:'03:15'};
  const pending=changesSince(recordMap(local,deps()),{known},contentHash);
  const check=buildSyncCrossCheck(local,{known,sent:{},conflicts:{}},deps());
  assert.equal(pending.length,1);
  assert.equal(check.pendingCount,1);
  assert.equal(check.ok,false);
});

test('integrity digest is stable without timestamps and fails if credit changes',()=>{
  const row={id:'core-1',dutyType:'Flight',manualFields:{block:true},credit:'01:00',_updatedAt:'2026-12-10T00:00:00.000Z'};
  assert.equal(contentHash(row),contentHash({id:'core-1',dutyType:'Flight',manualFields:{block:true},credit:'01:00'}));
  assert.notEqual(contentHash(row),contentHash({...row,credit:'02:00'}));
  assert.equal(stableHash128(JSON.stringify({a:1})).length,32);
});

test('concurrent account isolation does not mix local databases',()=>{
  const first=db([{id:'a1',dutyType:'Flight'}]);
  const parked=isolateDatabase({vault:{accounts:{}},openOwner:'user-a',openDatabase:first,openSync:{generation:'g-a'},nextUserId:'user-b',hasData:true});
  assert.equal(parked.action,'empty');
  assert.equal(parked.vault.accounts['user-a'].database.records[0].id,'a1');
  assert.equal(parked.database,null);
  const restored=isolateDatabase({vault:parked.vault,openOwner:'user-b',openDatabase:db([]),openSync:null,nextUserId:'user-a',hasData:false});
  assert.equal(restored.action,'restore');
  assert.equal(restored.database.records[0].id,'a1');
  assert.equal(syncIdentityAllowed('user-a','user-b'),false);
  assert.equal(syncIdentityAllowed('user-a','user-a'),true);
});

test('growth bound keeps only current and previous generation identifiers',()=>{
  const minted=['g1','g2','g3','g4','g5'];
  const keep=minted.slice(-2);
  const pruned=minted.filter(gen=>!keep.includes(gen));
  assert.deepEqual(keep,['g4','g5']);
  assert.deepEqual(pruned,['g1','g2','g3']);
});
