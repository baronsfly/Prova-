import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLedgerToUnifiedRecords,
  applyRejoinDeletions,
  applyTrashRetention,
  buildSyncCrossCheck,
  canExplicitRestore,
  compactTrashTombstone,
  deletionWinsOverUpdate,
  effectiveCloudDeletion,
  filterValidPendingOps,
  findEquivalentActiveDelete,
  flushPendingLocals,
  isRecoverableTrash,
  mergeActivityMetaBags,
  mergeRosterPortalSettings,
  mergeSyncCollection,
  mergeSyncLedgers,
  mergeTimeGroupSettingsBags,
  mergeUnifiedDatabases,
  reconcilePendingAfterRejoin,
  recordMap,
  rememberSyncBase,
  sanitizeSyncedAppSettings,
  seedSyncBases,
  supportsFieldLevelMerge,
  threeWayMergeRecords,
  trashExpiresAt,
  tryFieldLevelMerge,
  TRASH_RETENTION_MS,
  wouldResurrectDeletedIdentity
} from '../Common/modules/sync-engine.mjs';
import {contentHash,storedHash} from '../Common/modules/record-digest.mjs';
import {mergeActivityMeta,CUSTOM_ACTIVITY_SLOTS} from '../Common/modules/activity-menu.mjs';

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

test('SY-02 recoverable trash lasts 30 days then becomes compact tombstone',()=>{
  const origin='2026-01-01T00:00:00.000Z';
  const entry={
    eventId:'del-1',action:'delete',collection:'activities',recordId:'a1',sourceKey:'',
    at:origin,deleteOriginAt:origin,deviceId:'dev',recordRev:2,
    payload:{id:'a1',remarks:'gone',_syncRev:2}
  };
  assert.equal(isRecoverableTrash(entry,Date.parse(origin)+1000),true);
  assert.equal(trashExpiresAt(entry),new Date(Date.parse(origin)+TRASH_RETENTION_MS).toISOString());
  const after=applyTrashRetention([entry],Date.parse(origin)+TRASH_RETENTION_MS+1);
  assert.equal(after.changed,true);
  assert.equal(after.ledger[0].payload,undefined);
  assert.equal(after.ledger[0].eventId,'del-1');
  assert.equal(after.ledger[0].action,'delete');
  // Tombstone itself never auto-expires.
  const again=applyTrashRetention(after.ledger,Date.parse(origin)+TRASH_RETENTION_MS*10);
  assert.equal(again.changed,false);
  assert.equal(again.ledger[0].eventId,'del-1');
});

test('SY-02 DELETE wins over UPDATE and keeps concurrent edit recoverable',()=>{
  const deleted={
    eventId:'del-2',action:'delete',collection:'trips',recordId:'t1',sourceKey:'',
    at:'2026-02-01T10:00:00.000Z',deleteOriginAt:'2026-02-01T10:00:00.000Z',
    payload:{id:'t1',stations:'CMN-RAK'},concurrentUpdates:[]
  };
  const update={id:'t1',stations:'CMN-RAK',cash:50,_updatedAt:'2026-02-01T09:00:00.000Z'};
  const won=deletionWinsOverUpdate(deleted,update);
  assert.equal(won.blocked,true);
  assert.equal(won.value,null);
  assert.equal(won.trash.concurrentUpdates.length,1);
  assert.equal(won.trash.concurrentUpdates[0].value.cash,50);
});

test('SY-02 explicit RESTORE targets current deletion revision only',()=>{
  const deleted={
    eventId:'del-3',action:'delete',collection:'activities',recordId:'a2',sourceKey:'',
    at:'2026-03-01T00:00:00.000Z',deleteOriginAt:'2026-03-01T00:00:00.000Z',recordRev:4,
    payload:{id:'a2',remarks:'keep-me',_syncRev:4}
  };
  assert.equal(canExplicitRestore(deleted,{restoresEventId:'del-3'}).ok,true);
  assert.equal(canExplicitRestore(deleted,{restoresEventId:'old-del'}).ok,false);
  const ledger=[
    deleted,
    {eventId:'res-1',action:'restore162',collection:'activities',recordId:'a2',sourceKey:'',at:'2026-03-02T00:00:00.000Z',restoresEventId:'del-3'},
    {eventId:'del-4',action:'delete',collection:'activities',recordId:'a2',sourceKey:'',at:'2026-03-03T00:00:00.000Z',recordRev:5,payload:{id:'a2'}}
  ];
  // Stale restore for del-3 must not clear the newer del-4.
  const stale=[
    ...ledger,
    {eventId:'res-stale',action:'restore162',collection:'activities',recordId:'a2',sourceKey:'',at:'2026-03-04T00:00:00.000Z',restoresEventId:'del-3'}
  ];
  assert.equal(effectiveCloudDeletion('activities',{id:'a2'},stale,deps())?.eventId,'del-4');
  assert.equal(findEquivalentActiveDelete(ledger,{action:'delete',collection:'activities',recordId:'a2'},deps())?.eventId,'del-4');
  assert.deepEqual(compactTrashTombstone(deleted).payload,undefined);
});

test('SY-03 flush pending locals captures changes and unacked sent',()=>{
  const key=JSON.stringify(['activity','a9']);
  const row={id:'a9',remarks:'offline',_syncRev:2};
  const map=new Map([[key,row]]);
  const state={
    known:{[key]:{hash:contentHash({id:'a9',remarks:'old',_syncRev:1}),rev:1}},
    sent:{[JSON.stringify(['activity','a10'])]:{hash:contentHash({id:'a10'}),base:0}}
  };
  map.set(JSON.stringify(['activity','a10']),{id:'a10',remarks:'sent'});
  const pending=flushPendingLocals(map,state,storedHash);
  assert.equal(pending.some(op=>op.key===key),true);
  assert.equal(pending.some(op=>op.key===JSON.stringify(['activity','a10'])),true);
  assert.equal(pending.find(op=>op.key===key).base,1);
});

test('SY-03 blocks stale resurrection and keeps later inserts after delete-collection',()=>{
  const goneKey=JSON.stringify(['activity','gone']);
  const liveKey=JSON.stringify(['activity','later']);
  const ledger=[
    {eventId:'col-1',action:'delete-collection',collection:'activities',recordId:'*',sourceKey:'',at:'2026-04-01T00:00:00.000Z'},
    {eventId:'del-x',action:'delete',collection:'activities',recordId:'gone',sourceKey:'',at:'2026-04-02T00:00:00.000Z',recordRev:3}
  ];
  const resurrect={id:'gone',remarks:'stale',_syncRev:0,_updatedAt:'2026-03-01T00:00:00.000Z'};
  const later={id:'later',remarks:'new',_syncRev:1,_updatedAt:'2026-04-03T00:00:00.000Z'};
  assert.equal(wouldResurrectDeletedIdentity(goneKey,resurrect,ledger,deps()),true);
  assert.equal(wouldResurrectDeletedIdentity(liveKey,later,ledger,deps()),false);
  // Zeroed local rev does not make the deleted identity new.
  assert.equal(wouldResurrectDeletedIdentity(goneKey,{...resurrect,_syncRev:0},ledger,deps()),true);
  const {valid,blocked}=filterValidPendingOps(
    [{key:goneKey,value:resurrect,base:0},{key:liveKey,value:later,base:0}],
    new Map([[goneKey,resurrect],[liveKey,later]]),
    ledger,
    {...deps(),storedHash}
  );
  assert.equal(blocked.length,1);
  assert.equal(blocked[0].reason,'deleted-identity');
  assert.equal(valid.length,1);
  assert.equal(valid[0].key,liveKey);
});

test('SY-03 rejoin applies deletions and re-applies still-valid offline edits',()=>{
  const gone={id:'gone',remarks:'keep-offline-edit',_syncRev:2,_updatedAt:'2026-05-01T00:00:00.000Z'};
  const keep={id:'keep',remarks:'offline-remark',_syncRev:2,_updatedAt:'2026-05-01T00:00:00.000Z'};
  const database=db({
    records:[gone,{id:'keep',remarks:'from-base',_syncRev:1,_updatedAt:'2026-04-01T00:00:00.000Z'}],
    values:{
      [KEYS.SYNC_LEDGER_KEY]:[
        {eventId:'del-gone',action:'delete',collection:'activities',recordId:'gone',sourceKey:'',at:'2026-05-02T00:00:00.000Z',recordRev:2}
      ],
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const pending=[
    {key:JSON.stringify(['activity','gone']),value:gone,base:0},
    {key:JSON.stringify(['activity','keep']),value:keep,base:0}
  ];
  const result=reconcilePendingAfterRejoin(pending,database,{...deps(),storedHash});
  assert.equal(result.blocked.length,1);
  assert.equal(result.removed.some(row=>row.key===JSON.stringify(['activity','gone'])),true);
  assert.equal(database.records.some(row=>row.id==='gone'),false);
  assert.equal(database.records.find(row=>row.id==='keep')?.remarks,'offline-remark');
  assert.equal(result.valid.some(op=>op.key===JSON.stringify(['activity','keep'])),true);
  // Tombstones are not auto-collected by time (applyTrashRetention leaves identity).
  const compacted=applyTrashRetention(database.values[KEYS.SYNC_LEDGER_KEY],Date.now()+TRASH_RETENTION_MS*5);
  assert.equal(compacted.ledger.some(e=>e.eventId==='del-gone'&&e.action==='delete'),true);
});

test('SY-03 applyRejoinDeletions removes deleted identities from the live map',()=>{
  const database=db({
    records:[{id:'x1',dutyType:'Flight',_updatedAt:'2026-06-01T00:00:00.000Z'}],
    values:{
      [KEYS.SYNC_LEDGER_KEY]:[
        {eventId:'d1',action:'delete',collection:'activities',recordId:'x1',sourceKey:'',at:'2026-06-02T00:00:00.000Z'}
      ],
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const removed=applyRejoinDeletions(database,database.values[KEYS.SYNC_LEDGER_KEY],deps());
  assert.equal(removed.length,1);
  assert.equal(database.records.length,0);
});

test('SY-04 old client omit does not wipe unknown Entry fields',()=>{
  const base={
    id:'f1',remarks:'base',reliefPilot:'ALFA',custom1:30,approaches:[{type:'VIS',quantity:2}],
    night:0,source:'manual',_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'
  };
  const local={...base,pax:10,_syncRev:2,_updatedAt:'2026-12-01T11:00:00.000Z'};
  const remote={id:'f1',remarks:'base',pax:10,night:0,source:'manual',_syncRev:2,_updatedAt:'2026-12-01T11:30:00.000Z'};
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'activity'});
  assert.equal(result.ok,true);
  assert.equal(result.merged.reliefPilot,'ALFA');
  assert.equal(result.merged.custom1,30);
  assert.equal(result.merged.approaches[0].type,'VIS');
  assert.equal(result.merged.approaches[0].quantity,2);
  assert.equal(result.merged.night,0);
  assert.equal(result.merged.source,'manual');
});

test('SY-04 absent zero and manual stay distinct on merge',()=>{
  const base={id:'f1',night:null,ifrTime:0,manualFields:{ifrTime:true},_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'};
  const local={id:'f1',night:null,ifrTime:0,manualFields:{ifrTime:true},remarks:'x',_syncRev:2,_updatedAt:'2026-12-01T11:00:00.000Z'};
  const remote={id:'f1',night:15,ifrTime:0,manualFields:{ifrTime:true},_syncRev:2,_updatedAt:'2026-12-01T11:30:00.000Z'};
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'activity'});
  assert.equal(result.merged.night,15);
  assert.equal(result.merged.ifrTime,0);
  assert.equal(result.merged.manualFields.ifrTime,true);
  assert.equal(Object.prototype.hasOwnProperty.call(result.merged,'night'),true);
  assert.notEqual(result.merged.ifrTime,null);
});

test('SY-04 expiry keeps number property through field merge',()=>{
  const base={id:'e1',name:'ATPL',number:'A-1',_syncRev:1,_updatedAt:'2026-12-01T10:00:00.000Z'};
  const local={...base,remarks:'local',_syncRev:2,_updatedAt:'2026-12-01T11:00:00.000Z'};
  const remote={id:'e1',name:'ATPL',remarks:'local',_syncRev:2,_updatedAt:'2026-12-01T11:30:00.000Z'};
  const result=threeWayMergeRecords(base,local,remote,{contentHash,kind:'expiry'});
  assert.equal(result.merged.number,'A-1');
  assert.equal(contentHash({number:'A-1'}),contentHash({number:'A-1'}));
});

test('SY-04 settings sanitize strips secrets and keeps portal URL',()=>{
  const clean=sanitizeSyncedAppSettings({
    homeBase:'CMN',
    password:'secret',
    cookie:'a=b',
    token:'tok',
    providerCache:{x:1},
    rosterPortal:{portals:{ETD:{url:'https://example.com/#/login',reviewed:true,password:'nope'}}}
  });
  assert.equal(clean.password,undefined);
  assert.equal(clean.cookie,undefined);
  assert.equal(clean.token,undefined);
  assert.equal(clean.providerCache,undefined);
  assert.equal(clean.rosterPortal.portals.ETD.url,'https://example.com/#/login');
  assert.equal(clean.rosterPortal.portals.ETD.password,undefined);
  // Removable: authoring save passes the desired map only (second arg empty).
  const removed=mergeRosterPortalSettings({portals:{}},{});
  assert.equal(removed.portals.ETD,undefined);
  const kept=mergeRosterPortalSettings(
    {portals:{ETD:{url:'https://example.com/#/login'}}},
    {portals:{ETD:{url:'https://old.example/#/login'}}}
  );
  assert.equal(kept.portals.ETD.url,'https://example.com/#/login');
});

test('SY-04 Custom activity and time-group bags survive settings merge',()=>{
  const meta=mergeActivityMeta({
    Custom1:{label:'Training ferry',code:'TF',color:'#112233'},
    Custom9:{label:'Future',code:'F9',color:'#abcdef'}
  });
  assert.deepEqual(CUSTOM_ACTIVITY_SLOTS,['Custom1','Custom2','Custom3','Custom4']);
  assert.equal(meta.Custom1.label,'Training ferry');
  assert.equal(meta.Custom1.code,'TF');
  assert.equal(meta.Custom9.label,'Future');
  const bags=mergeActivityMetaBags(
    {Custom2:{label:'Remote',code:'R2',color:'#000000'}},
    {Custom1:{label:'Local',code:'L1',color:'#ffffff'}}
  );
  assert.equal(bags.Custom1.label,'Local');
  assert.equal(bags.Custom2.label,'Remote');
  const times=mergeTimeGroupSettingsBags(
    {custom1:{showTotal:true,showCard:false,autoSync:false,name:'Block copy'},mystery:{showTotal:true}},
    {custom1:{showTotal:false,showCard:true,autoSync:false},pic:{showTotal:true,showCard:false,autoSync:false}}
  );
  assert.equal(times.custom1.name,'Block copy');
  assert.equal(times.custom1.showCard,true);
  assert.equal(times.mystery.showTotal,true);
  const local=db({
    values:{
      [KEYS.APP_SETTINGS_KEY]:{
        activityMeta:{Custom3:{label:'L',code:'L',color:'#111111'}},
        timeGroups:{custom2:{showTotal:true,name:'Local TG'}},
        rosterPortal:{portals:{UAE:{url:'https://uae.example/#/login'}}},
        password:'no'
      },
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const remote=db({
    values:{
      [KEYS.APP_SETTINGS_KEY]:{
        activityMeta:{Custom4:{label:'R',code:'R',color:'#222222'}},
        timeGroups:{custom3:{showTotal:true,name:'Remote TG'}},
        rosterPortal:{portals:{ETD:{url:'https://etd.example/#/login'}}},
        token:'no'
      },
      [KEYS.TRIPS_KEY]:[],
      [KEYS.EXPIRY_KEY]:[]
    }
  });
  const merged=mergeUnifiedDatabases(local,remote,deps());
  const settings=merged.values[KEYS.APP_SETTINGS_KEY];
  assert.equal(settings.password,undefined);
  assert.equal(settings.token,undefined);
  assert.equal(settings.activityMeta.Custom3.label,'L');
  assert.equal(settings.activityMeta.Custom4.label,'R');
  assert.equal(settings.timeGroups.custom2.name,'Local TG');
  assert.equal(settings.timeGroups.custom3.name,'Remote TG');
  assert.equal(settings.rosterPortal.portals.UAE.url,'https://uae.example/#/login');
});
