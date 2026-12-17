import test from 'node:test';
import assert from 'node:assert/strict';
import {createWriteCore} from '../Common/modules/write-core.mjs';
import {
  TRASH_RETENTION_MS,
  effectiveCloudDeletion
} from '../Common/modules/sync-engine.mjs';

function makeCore(){
  let ledger=[];
  let trips=[];
  let activities=[{id:'a1',remarks:'alive',_syncRev:1}];
  const syncSourceKey=row=>row?.sourceKey||'';
  const core=createWriteCore({
    values:{
      setLocalJson(key,value){
        if(key==='ledger')ledger=Array.isArray(value)?value:[];
        else if(key==='trips')trips=Array.isArray(value)?value:[];
        return value;
      },
      saveObject(){},
      removeBusinessValue(){}
    },
    activities:{
      commitCoreActivities:rows=>rows,
      upsertCoreActivity:row=>{
        activities=activities.filter(x=>x.id!==row.id).concat([row]);
        return row;
      },
      replaceActivitySelection:()=>{},
      removeCoreActivities:predicate=>{
        activities=activities.filter(row=>!predicate(row));
      },
      replaceEntryActivitiesDurable:()=>{},
      persistCoreActivities:()=>{}
    },
    getDatabase:()=>({localForms:{}}),
    touchDatabase:()=>{},
    schedulePersist:()=>{},
    deletion:{
      TRIPS_KEY:'trips',
      EXPIRY_KEY:'expiry',
      loadLedger:()=>ledger,
      saveLedger:rows=>{ledger=rows},
      loadCollection:key=>key==='trips'?trips:[],
      saveCollection:(key,rows)=>{if(key==='trips')trips=rows},
      ledgerTarget:(kind,item)=>({
        collection:kind,
        recordId:item&&typeof item==='object'?String(item.id||''):String(item||''),
        sourceKey:item&&typeof item==='object'?syncSourceKey(item):''
      }),
      effectiveDeletion:(kind,item)=>effectiveCloudDeletion(kind,item,ledger,{syncSourceKey}),
      syncSourceKey,
      makeId:()=>'evt-'+Math.random().toString(16).slice(2),
      deviceId:()=>'dev-test',
      recordRevision:row=>Number(row?._syncRev||0),
      contentHash:()=>'hash',
      clone:value=>value==null?value:JSON.parse(JSON.stringify(value)),
      ownerId:()=>'owner-1',
      now:()=>Date.parse('2026-06-01T00:00:00.000Z')
    }
  });
  return {
    core,
    get ledger(){return ledger},
    get activities(){return activities},
    get trips(){return trips},
    setNow(ms){core._now=ms}
  };
}

test('SY-02 writeCore delete removes active row, keeps recoverable payload, dedupes',()=>{
  const ctx=makeCore();
  const first=ctx.core.deleteRecord('activities',{id:'a1',remarks:'alive',_syncRev:1},{manual:true});
  assert.equal(first.deduped,false);
  assert.equal(ctx.activities.length,0);
  assert.equal(ctx.ledger[0].payload.remarks,'alive');
  assert.equal(ctx.ledger[0].owner,'owner-1');
  const second=ctx.core.deleteRecord('activities',{id:'a1',remarks:'alive',_syncRev:1},{manual:true});
  assert.equal(second.deduped,true);
  assert.equal(ctx.ledger.length,1);
});

test('SY-02 ordinary upsert cannot resurrect; explicit restore can',()=>{
  const ctx=makeCore();
  ctx.core.deleteRecord('activities',{id:'a1',remarks:'alive',_syncRev:1},{manual:true});
  assert.equal(ctx.core.upsertCoreActivity({id:'a1',remarks:'sneak',_syncRev:2}),null);
  assert.equal(ctx.activities.length,0);
  assert.equal(ctx.ledger[0].concurrentUpdates.length,1);
  const restored=ctx.core.restoreRecord('activities',{id:'a1'},{restoresEventId:ctx.ledger[0].eventId});
  assert.equal(restored.ok,true);
  assert.equal(ctx.activities[0].remarks,'alive');
  assert.equal(ctx.ledger.some(e=>e.action==='restore162'&&e.restoresEventId===restored.event.restoresEventId),true);
  // Compacted delete tombstone keeps identity, drops payload.
  const tomb=ctx.ledger.find(e=>e.eventId===restored.event.restoresEventId);
  assert.equal(tomb.payload,undefined);
});

test('SY-02 trash compact after 30 days leaves permanent tombstone',()=>{
  const ctx=makeCore();
  ctx.core.deleteRecord('trips',{id:'t1',stations:'CMN-RAK',_syncRev:3},{manual:true});
  assert.equal(ctx.trips.length,0);
  assert.ok(ctx.ledger[0].payload);
  // Force retention clock past 30 days via writeCore trashCompact with patched now.
  const api=ctx.core;
  const origin=Date.parse(ctx.ledger[0].deleteOriginAt);
  // Re-run retention with a custom deletion.now by compacting through apply on a late clock:
  // delete again is deduped; call trashCompact after mutating ledger origin... instead call apply via _trash.
  const late=api._trash.applyTrashRetention(ctx.ledger,origin+TRASH_RETENTION_MS+1000);
  assert.equal(late.changed,true);
  assert.equal(late.ledger[0].payload,undefined);
  assert.equal(late.ledger[0].action,'delete');
  const later=api._trash.applyTrashRetention(late.ledger,origin+TRASH_RETENTION_MS*20);
  assert.equal(later.changed,false);
});

test('SY-02 synced remote delete does not require local manual flag',()=>{
  const ctx=makeCore();
  const result=ctx.core.writeCore({
    kind:'recordDelete',
    collection:'activities',
    value:{id:'a1',remarks:'alive',_syncRev:1},
    options:{synced:true}
  });
  assert.equal(result.deduped,false);
  assert.equal(ctx.activities.length,0);
  assert.equal(ctx.ledger[0].payload.remarks,'alive');
});
