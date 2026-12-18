import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activityPilotModified,
  buildSyncCrossCheck,
  planRosterReconciliation,
  recordMap,
  resolveReplicatedActivity,
  rosterOperationalSignature
} from '../Common/modules/sync-engine.mjs';
import {contentHash,storedHash} from '../Common/modules/record-digest.mjs';

const TODAY='2026-12-06';
const company=row=>row?.companyRoster===true;

function row(fields){
  return {id:'core-1',date:TODAY,companyRoster:true,dutyType:'Flight',_updatedAt:'2026-12-06T00:00:00.000Z',_syncRev:1,...fields};
}

test('standby replaced by a flight deletes the old code and inserts the new one',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'standby',codes:['key:STBY-1'],signature:'old',record:row({id:'standby',dutyType:'Standby',date:'2026-12-20'})}],
    incoming:[{codes:['key:FLT-9'],signature:'new',record:row({id:'flight',dutyType:'Flight',date:'2026-12-20'})}]
  });
  assert.deepEqual(plan.deletions.map(item=>item.id),['standby']);
  assert.deepEqual(plan.inserts.map(item=>item.id),['flight']);
  assert.equal(plan.updates.length,0);
});

test('a flight replaced by standby follows the same code rules',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'flight',codes:['key:FLT-9'],signature:'old',record:row({id:'flight',date:'2026-12-20'})}],
    incoming:[{codes:['key:STBY-1'],signature:'new',record:row({id:'standby',dutyType:'Standby',date:'2026-12-20'})}]
  });
  assert.deepEqual(plan.deletions.map(item=>item.id),['flight']);
  assert.deepEqual(plan.inserts.map(item=>item.id),['standby']);
});

test('an unchanged company code is not written again',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['leg:55','key:old'],signature:'same',record:row({date:'2026-12-20'})}],
    incoming:[{codes:['leg:55','key:old'],signature:'same',record:row({date:'2026-12-20',remarks:'same'})}]
  });
  assert.equal(plan.updates.length,0);
  assert.equal(plan.inserts.length,0);
  assert.equal(plan.deletions.length,0);
});

test('a changed code updates the same row and a repeated import does not insert another',()=>{
  const first=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['leg:55','key:old'],signature:'old',record:row({date:'2026-12-20'})}],
    incoming:[{codes:['leg:55','key:new'],signature:'new',record:row({date:'2026-12-20',schedOut:'10:00'})}]
  });
  assert.equal(first.updates.length,1);
  assert.equal(first.updates[0].existing.id,'core-1');
  assert.equal(first.inserts.length,0);
  assert.equal(first.deletions.length,0);
  const second=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['leg:55','key:new'],signature:'new',record:row({date:'2026-12-20',schedOut:'10:00'})}],
    incoming:[{codes:['leg:55','key:new'],signature:'new',record:row({date:'2026-12-20',schedOut:'10:00'})}]
  });
  assert.equal(second.inserts.length,0);
  assert.equal(second.updates.length,0);
  assert.equal(second.deletions.length,0);
});

test('a changed departure time keeps the Core ID when the leg code is tried first',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-kept',codes:['leg:55','key:10:00'],signature:'old',record:row({id:'core-kept',date:'2026-12-20',schedOut:'10:00'})}],
    incoming:[{codes:['leg:55','key:12:30'],signature:'new',record:row({id:'would-be-new',date:'2026-12-20',schedOut:'12:30'})}]
  });
  assert.equal(plan.updates[0].existing.id,'core-kept');
  assert.equal(plan.inserts.length,0);
  assert.equal(plan.deletions.length,0);
});

test('a past company row that the pilot never edited takes the new roster',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['key:day'],signature:'old',record:row({date:'2026-12-01',out:'08:00',off:'09:00',locked:true,activityStatus:'COMPLETED',timeOverrides:{credit:true}})}],
    incoming:[{codes:['key:day'],signature:'new',record:row({date:'2026-12-01',schedOut:'07:00'})}]
  });
  assert.equal(plan.updates.length,1);
  assert.equal(plan.deletions.length,0);
  assert.equal(activityPilotModified(plan.updates[0].existing),false);
});

test('a past pilot modification is kept whole and is not deleted when its code disappears',()=>{
  const edited=row({date:'2026-12-01',manualOverride:true,manualFields:{out:true},remarks:'pilot'});
  const replaced=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['key:same'],signature:'old',record:edited}],
    incoming:[{codes:['key:same'],signature:'new',record:row({date:'2026-12-01',remarks:'company'})}]
  });
  assert.equal(replaced.updates.length,0);
  assert.equal(replaced.deletions.length,0);
  assert.equal(replaced.kept[0].remarks,'pilot');
  const removed=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'core-1',codes:['key:gone'],signature:'old',record:edited}],
    incoming:[{codes:['key:other'],signature:'new',record:row({id:'other',date:'2026-12-01'})}]
  });
  assert.equal(removed.updates.length,0);
  assert.equal(removed.deletions.length,0);
  assert.equal(removed.kept.some(item=>item.remarks==='pilot'),true);
});

test('one manual field protects the past entry without treating locked or time overrides as edits',()=>{
  assert.equal(activityPilotModified({manualFields:{remarks:true}}),true);
  assert.equal(activityPilotModified({locked:true,activityStatus:'COMPLETED',out:'08:00',off:'09:00',timeOverrides:{credit:true}}),false);
});

test('today and future company rows replace a pilot edit',()=>{
  for(const date of [TODAY,'2026-12-20']){
    const plan=planRosterReconciliation({
      today:TODAY,
      allowDelete:true,
      existing:[{id:'core-1',codes:['key:day'],signature:'pilot',record:row({date,manualOverride:true,remarks:'pilot'})}],
      incoming:[{codes:['key:day'],signature:'company',record:row({date,remarks:'company'})}]
    });
    assert.equal(plan.updates.length,1,date);
    assert.equal(plan.deletions.length,0);
  }
});

test('an incomplete import does not delete rows outside the supplied set',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:false,
    existing:[
      {id:'inside',codes:['key:keep'],signature:'old',record:row({id:'inside',date:TODAY})},
      {id:'other',codes:['key:other'],signature:'old',record:row({id:'other',date:TODAY})}
    ],
    incoming:[{codes:['key:keep'],signature:'new',record:row({id:'inside',date:TODAY,schedOut:'11:00'})}]
  });
  assert.equal(plan.deletions.length,0);
  assert.equal(plan.updates.length,1);
  assert.equal(plan.updates[0].existing.id,'inside');
});

test('the same plan works for a provider that is not AeroLINE',()=>{
  const plan=planRosterReconciliation({
    today:TODAY,
    allowDelete:true,
    existing:[{id:'vendor-old',codes:['vendor:old'],signature:'a',record:{id:'vendor-old',date:'2026-12-20',source:'fictional'}}],
    incoming:[{codes:['vendor:new'],signature:'b',record:{id:'vendor-new',date:'2026-12-20',source:'fictional'}}]
  });
  assert.deepEqual(plan.deletions.map(item=>item.id),['vendor-old']);
  assert.deepEqual(plan.inserts.map(item=>item.id),['vendor-new']);
});

test('conflict priority is the same when the copies swap sides',()=>{
  const pastManual=row({date:'2026-12-01',manualOverride:true,companyRoster:true,remarks:'pilot',_updatedAt:'2026-12-01T00:00:00.000Z',_syncRev:1});
  const pastRoster=row({date:'2026-12-01',companyRoster:true,remarks:'company',_updatedAt:'2026-12-06T00:00:00.000Z',_syncRev:9});
  const left=resolveReplicatedActivity(pastManual,pastRoster,{today:TODAY,companyRoster:company,hash:contentHash});
  const right=resolveReplicatedActivity(pastRoster,pastManual,{today:TODAY,companyRoster:company,hash:contentHash});
  assert.equal(left.winner.remarks,'pilot');
  assert.equal(right.winner.remarks,'pilot');
  const futureManual=row({date:'2026-12-20',manualOverride:true,companyRoster:true,remarks:'pilot',_updatedAt:'2026-12-06T08:00:00.000Z',_syncRev:3});
  const futureRoster=row({date:'2026-12-20',companyRoster:true,remarks:'company',_updatedAt:'2026-12-06T07:00:00.000Z',_syncRev:2});
  assert.equal(resolveReplicatedActivity(futureManual,futureRoster,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'company');
  assert.equal(resolveReplicatedActivity(futureRoster,futureManual,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'company');
});

test('a tombstone beats both copies from either side',()=>{
  const local=row({remarks:'local',_updatedAt:'2026-12-06T09:00:00.000Z'});
  const remote=row({remarks:'remote',_updatedAt:'2026-12-06T10:00:00.000Z'});
  for(const [left,right] of [[local,remote],[remote,local]]){
    const decision=resolveReplicatedActivity(left,right,{today:TODAY,tombstoned:true,companyRoster:company,hash:contentHash});
    assert.equal(decision.deleted,true);
    assert.equal(decision.winner,null);
    assert.equal(decision.conflict,false);
  }
});

test('equal priority uses the later timestamp and then the revision',()=>{
  const older=row({companyRoster:true,remarks:'older',_updatedAt:'2026-12-06T01:00:00.000Z',_syncRev:4});
  const newer=row({companyRoster:true,remarks:'newer',_updatedAt:'2026-12-06T02:00:00.000Z',_syncRev:1});
  assert.equal(resolveReplicatedActivity(older,newer,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'newer');
  assert.equal(resolveReplicatedActivity(newer,older,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'newer');
  const low=row({companyRoster:true,remarks:'low',_updatedAt:'2026-12-06T02:00:00.000Z',_syncRev:1});
  const high=row({companyRoster:true,remarks:'high',_updatedAt:'2026-12-06T02:00:00.000Z',_syncRev:2});
  assert.equal(resolveReplicatedActivity(low,high,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'high');
  assert.equal(resolveReplicatedActivity(high,low,{today:TODAY,companyRoster:company,hash:contentHash}).winner.remarks,'high');
});

test('a total tie with different hashes is a conflict from either side',()=>{
  const one=row({companyRoster:true,remarks:'one',_updatedAt:'2026-12-06T02:00:00.000Z',_syncRev:2});
  const two=row({companyRoster:true,remarks:'two',_updatedAt:'2026-12-06T02:00:00.000Z',_syncRev:2});
  const forward=resolveReplicatedActivity(one,two,{today:TODAY,companyRoster:company,hash:contentHash});
  const backward=resolveReplicatedActivity(two,one,{today:TODAY,companyRoster:company,hash:contentHash});
  assert.equal(forward.conflict,true);
  assert.equal(forward.winner,null);
  assert.equal(backward.conflict,true);
  assert.equal(backward.winner,null);
  const same=resolveReplicatedActivity(one,one,{today:TODAY,companyRoster:company,hash:contentHash});
  assert.equal(same.conflict,false);
  assert.equal(contentHash(same.winner),contentHash(one));
});

test('identical content with different metadata is not a conflict and does not rewrite',()=>{
  const left=row({remarks:'same',_updatedAt:'2026-12-06T01:00:00.000Z',_syncRev:1});
  const right=row({remarks:'same',_updatedAt:'2026-12-06T09:00:00.000Z',_syncRev:9});
  const decision=resolveReplicatedActivity(left,right,{today:TODAY,companyRoster:company,hash:contentHash});
  assert.equal(decision.conflict,false);
  assert.equal(decision.winner,left);
  assert.equal(decision.winner._updatedAt,'2026-12-06T01:00:00.000Z');
});

test('roster signature ignores volatile remarks so a mid-month reimport does not duplicate',()=>{
  const a={date:'2026-12-15',dutyType:'Flight',flightNo:'AZ1234',dep:'FCO',arr:'LIN',schedOut:'08:00',schedIn:'09:10',aerolineKey:'FLIGHT|1',aerolineFlightLegId:'1',remarks:'crew noise'};
  const b={...a,remarks:'other noise',_updatedAt:'2026-12-16T00:00:00.000Z'};
  assert.equal(rosterOperationalSignature(a,contentHash),rosterOperationalSignature(b,contentHash));
});

test('agreed copies produce the existing cross-check identity',()=>{
  const agreed=row({id:'flight-1',activityCategory:'ENTRY'});
  const database={schema:'PilotLog Operational Database',schemaVersion:1,records:[agreed],values:{},updatedAt:TODAY};
  const deps={
    APP_SETTINGS_KEY:'app-settings',EXPIRY_KEY:'expiry',FX_KEY:'fx',PAY_MONTH_KEY:'pay-month',PAY_SETTINGS_KEY:'pay-settings',SYNC_LEDGER_KEY:'sync-ledger',TRIPS_KEY:'trips',
    isDutyActivityRecord:()=>false,isEntryActivityRecord:item=>item?.activityCategory==='ENTRY',isFlight:item=>item?.dutyType==='Flight',
    storedHash,syncSourceKey:()=> ''
  };
  const map=recordMap(database,deps);
  const known={};
  for(const [key,value] of map)known[key]={hash:contentHash(value),rev:1};
  const report=buildSyncCrossCheck(database,{known,sent:{},conflicts:{}},deps);
  assert.equal(report.ok,true);
  assert.equal(report.mismatchCount,0);
});
