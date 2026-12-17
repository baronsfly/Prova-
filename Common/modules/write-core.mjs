/**
 * MC-01 Fase 2 — single Write Path gateway.
 * Stores prepared values only: no formulas, rounding, or substitutions.
 * Existing activity / values helpers remain the kind-specific bodies.
 * SY-02: record delete / explicit restore / trash compaction go through this gateway.
 * Sync receive / replica / schema stay outside this module (SY-03+ / Fase limits).
 */

import {
  applyTrashRetention,
  canExplicitRestore,
  compactTrashTombstone,
  deletionWinsOverUpdate,
  equivalentDeleteIdentity,
  findEquivalentActiveDelete,
  isRecoverableTrash,
  stashConcurrentUpdate,
  TRASH_REASON,
  trashRetentionOrigin
} from './sync-engine.mjs';

export function createWriteCore({
  values,
  activities,
  getDatabase,
  touchDatabase,
  schedulePersist,
  deletion
}){
  if(!values||!activities)throw new Error('writeCore requires values and activities helpers');

  function putLocalForm(id,draft){
    const db=getDatabase();
    if(!db)throw new Error('writeCore localFormsPut: database not open');
    const key=String(id||'');
    if(!key)throw new Error('writeCore localFormsPut: missing id');
    const forms=db.localForms??={};
    forms[key]=draft;
    // Match prior Entry draft path: mark dirty + schedule flush (no updatedAt bump).
    schedulePersist?.();
    return true;
  }

  function deleteLocalForm(id){
    const db=getDatabase();
    if(!db?.localForms)return false;
    const key=String(id||'');
    if(!key||!(key in db.localForms))return false;
    delete db.localForms[key];
    // No flush here: Entry upsert / Sync persist follows as before.
    return true;
  }

  function requireDeletionApi(){
    if(!deletion)throw new Error('writeCore: deletion helpers required for trash kinds');
    return deletion;
  }

  function compactLedgerRetention(){
    const api=requireDeletionApi();
    const rows=api.loadLedger();
    const {ledger,changed}=applyTrashRetention(rows,api.now?.()??Date.now());
    if(changed)api.saveLedger(ledger);
    return {changed,ledger};
  }

  function blockResurrection(kind,item){
    const api=deletion;
    if(!api?.effectiveDeletion)return null;
    return api.effectiveDeletion(kind,item)||null;
  }

  /**
   * Locked = read-only until explicit unlock (MC-01 §7).
   * Imports / ordinary commits cannot mutate a locked activity.
   * Bypass: options.unlock (locked→false) or options.allowLockedWrite (roster locked-edit).
   */
  function lockedActivityBlocked(existing,incoming,options={}){
    if(!existing?.locked)return false;
    if(options.allowLockedWrite===true)return false;
    if(options.unlock===true&&incoming&&incoming.locked===false)return false;
    return true;
  }

  function preserveLockedActivityRows(rows,options={}){
    const db=getDatabase();
    if(!db?.records?.length)return Array.isArray(rows)?rows:[];
    const prior=new Map(db.records.map(row=>[row.id,row]));
    return (Array.isArray(rows)?rows:[]).map(row=>{
      const old=row?.id!=null?prior.get(row.id):null;
      if(lockedActivityBlocked(old,row,options))return old;
      return row;
    });
  }

  /**
   * SY-02 record delete through writeCore:
   * remove from active views, keep recoverable payload 30 days, permanent compact tombstone after.
   * No independent isDeleted flag.
   */
  function recordDelete(request={}){
    const api=requireDeletionApi();
    const kind=String(request.collection||request.kind||'');
    const item=request.value??request.item??null;
    const options=request.options&&typeof request.options==='object'?request.options:{};
    if(!kind)throw new Error('writeCore recordDelete: collection required');
    // Local UI deletes need manual:true. Sync-applied remote deletes use synced:true
    // (origin device already performed the manual action).
    if(options.manual!==true&&request.manual!==true&&options.synced!==true&&request.synced!==true){
      throw new Error('PilotLog safety block: deletion requires an explicit manual user action.');
    }
    if(kind==='activities'&&item&&typeof item==='object'&&item.activityStatus==='DRAFT'){
      return {skipped:'draft'};
    }

    compactLedgerRetention();

    const target=api.ledgerTarget(kind,item,options.includeSource!==false);
    const candidate={
      action:'delete',
      collection:kind,
      recordId:target.recordId,
      sourceKey:target.sourceKey||''
    };
    const existing=findEquivalentActiveDelete(api.loadLedger(),candidate,{
      syncSourceKey:api.syncSourceKey
    });
    let event=existing;
    if(!existing){
      const at=new Date(api.now?.()??Date.now()).toISOString();
      const reason=options.reason||request.reason||TRASH_REASON.MANUAL;
      event={
        eventId:api.makeId(),
        action:'delete',
        collection:kind,
        recordId:target.recordId,
        sourceKey:target.sourceKey||'',
        at,
        deleteOriginAt:at,
        deviceId:api.deviceId(),
        recordRev:item&&typeof item==='object'?api.recordRevision(item):0,
        reason,
        payload:item&&typeof item==='object'?api.clone(item):null
      };
      if(api.ownerId){
        const owner=api.ownerId();
        if(owner)event.owner=owner;
      }
      if(options.note)event.note=String(options.note);
      if(options.count!=null)event.count=Number(options.count)||0;
      if(kind==='trips'&&item&&typeof item==='object')event.recordHash=api.contentHash(item);
      const rows=api.loadLedger();
      rows.push(event);
      api.saveLedger(rows);
    }

    // Remove from active collections (DELETE removes from Roster/Logbook/Totals/Payroll views).
    if(kind==='activities'){
      const id=String(item?.id||target.recordId||'');
      activities.removeCoreActivities(row=>String(row.id||'')===id,{manual:true});
    }else if(kind===api.TRIPS_KEY||kind==='trips'||kind===api.EXPIRY_KEY||kind==='expiry'){
      const key=kind==='trips'||kind===api.TRIPS_KEY?api.TRIPS_KEY:api.EXPIRY_KEY;
      const id=String(item?.id||target.recordId||'');
      const rows=api.loadCollection(key).filter(row=>String(row.id||'')!==id);
      api.saveCollection(key,rows);
    }else{
      throw new Error(`writeCore recordDelete: unsupported collection "${kind}"`);
    }

    return {event,deduped:!!existing};
  }

  /**
   * Explicit RESTORE referring to the current deletion revision.
   * Ordinary upserts cannot revive a deleted identity.
   */
  function recordRestore(request={}){
    const api=requireDeletionApi();
    const kind=String(request.collection||request.kind||'');
    const item=request.value??request.item??{id:request.recordId,sourceKey:request.sourceKey};
    if(!kind)throw new Error('writeCore recordRestore: collection required');
    compactLedgerRetention();
    const current=api.effectiveDeletion(kind,item);
    const gate=canExplicitRestore(current,{
      restoresEventId:request.restoresEventId||request.eventId||request.deleteEventId,
      recordRev:request.recordRev
    });
    if(!gate.ok)return {ok:false,reason:gate.reason};

    // Prefer a rich live value (conflict keep-local) over the trash snapshot.
    // Identity-only probes ({id}/{sourceKey}) must not replace recoverable payload.
    const live=item&&typeof item==='object'?item:null;
    const liveKeys=live?Object.keys(live).filter(k=>live[k]!=null&&live[k]!==''):[];
    const liveIsRich=liveKeys.some(k=>k!=='id'&&k!=='sourceKey'&&k!=='_updatedAt'&&k!=='_syncRev');
    const payload=api.clone(liveIsRich?live:gate.payload);
    if(kind==='activities'){
      // Raw activity writer (not writeCore upsert) — restore must not hit resurrection block.
      activities.upsertCoreActivity(payload);
    }else if(kind===api.TRIPS_KEY||kind==='trips'||kind===api.EXPIRY_KEY||kind==='expiry'){
      const key=kind==='trips'||kind===api.TRIPS_KEY?api.TRIPS_KEY:api.EXPIRY_KEY;
      // Bypass writeCore values filter (restore!==true would still filter); deletion API writes raw.
      const rows=api.loadCollection(key).filter(row=>String(row.id||'')!==String(payload.id||''));
      rows.push(payload);
      api.saveCollection(key,rows);
    }else{
      throw new Error(`writeCore recordRestore: unsupported collection "${kind}"`);
    }

    const at=new Date(api.now?.()??Date.now()).toISOString();
    const restoreEvent={
      eventId:api.makeId(),
      action:'restore162',
      collection:kind,
      recordId:String(payload.id||current.recordId||''),
      sourceKey:current.sourceKey||'',
      at,
      deviceId:api.deviceId(),
      recordRev:api.recordRevision(payload),
      restoresEventId:current.eventId
    };
    const rows=api.loadLedger().map(entry=>{
      if(entry?.eventId!==current.eventId)return entry;
      // Keep technical history as a compact tombstone beside the restore event.
      return compactTrashTombstone(entry);
    });
    rows.push(restoreEvent);
    api.saveLedger(rows);
    return {ok:true,event:restoreEvent,value:payload};
  }

  function recordStashConcurrentUpdate(request={}){
    const api=requireDeletionApi();
    const kind=String(request.collection||request.kind||'');
    const item=request.item??{id:request.recordId};
    const updateValue=request.value;
    const current=api.effectiveDeletion(kind,item);
    if(!current)return {blocked:false};
    const won=deletionWinsOverUpdate(current,updateValue);
    if(!won.blocked)return {blocked:false};
    const next=won.trash||stashConcurrentUpdate(current,updateValue,{
      at:new Date(api.now?.()??Date.now()).toISOString(),
      deviceId:api.deviceId()
    });
    const rows=api.loadLedger().map(entry=>entry?.eventId===current.eventId?next:entry);
    api.saveLedger(rows);
    return {blocked:true,event:next};
  }

  /**
   * @param {{kind:string,value?:*,options?:object}} request
   * kind:
   *   activityCommit | activityUpsert | activityReplaceSelection | activityRemove |
   *   activityReplaceEntriesDurable | activityPersist |
   *   values | valuesObject | valuesRemove |
   *   localFormsPut | localFormsDelete |
   *   recordDelete | recordRestore | trashCompact | trashStashUpdate
   */
  function writeCore(request){
    if(!request||typeof request!=='object')throw new Error('writeCore: request required');
    const kind=String(request.kind||'');
    const value=request.value;
    const options=request.options&&typeof request.options==='object'?request.options:{};

    switch(kind){
      case'activityCommit':
        return activities.commitCoreActivities(preserveLockedActivityRows(value,options));
      case'activityUpsert':{
        if(deletion&&value&&typeof value==='object'&&options.restore!==true){
          const blocked=blockResurrection('activities',value);
          if(blocked){
            // Ordinary write / old import cannot restore; keep concurrent edit recoverable.
            recordStashConcurrentUpdate({collection:'activities',item:value,value});
            return null;
          }
        }
        if(value&&typeof value==='object'){
          const existing=(getDatabase()?.records||[]).find(row=>row.id===value.id);
          if(lockedActivityBlocked(existing,value,options))return existing||null;
        }
        return activities.upsertCoreActivity(value);
      }
      case'activityReplaceSelection':
        return activities.replaceActivitySelection(options.predicate,preserveLockedActivityRows(value,options));
      case'activityRemove':
        return activities.removeCoreActivities(options.predicate,{manual:options.manual===true});
      case'activityReplaceEntriesDurable':
        return activities.replaceEntryActivitiesDurable(preserveLockedActivityRows(value,options));
      case'activityPersist':
        return activities.persistCoreActivities();
      case'values':{
        if(deletion&&options.key&&Array.isArray(value)&&options.restore!==true){
          const api=deletion;
          const collection=options.key===api.TRIPS_KEY?'trips':options.key===api.EXPIRY_KEY?'expiry':null;
          if(collection){
            // Saving a collection must not revive ledger-deleted identities via ordinary write/import.
            const filtered=[];
            for(const row of value){
              const blocked=blockResurrection(collection,row);
              if(blocked){
                recordStashConcurrentUpdate({collection,item:row,value:row});
                continue;
              }
              filtered.push(row);
            }
            return values.setLocalJson(options.key,filtered);
          }
        }
        return values.setLocalJson(options.key,value);
      }
      case'valuesObject':
        return values.saveObject(options.key,value);
      case'valuesRemove':
        return values.removeBusinessValue(options.key);
      case'localFormsPut':
        return putLocalForm(options.id,value);
      case'localFormsDelete':
        return deleteLocalForm(options.id);
      case'recordDelete':
        return recordDelete({
          collection:request.collection||options.collection,
          value:value??request.item,
          reason:request.reason||options.reason,
          manual:request.manual===true||options.manual===true,
          synced:request.synced===true||options.synced===true,
          options:{
            ...options,
            manual:request.manual===true||options.manual===true,
            synced:request.synced===true||options.synced===true,
            includeSource:options.includeSource,
            note:options.note??request.note,
            count:options.count??request.count,
            reason:request.reason||options.reason
          }
        });
      case'recordRestore':
        return recordRestore({
          collection:request.collection||options.collection,
          value:value??request.item,
          restoresEventId:request.restoresEventId||options.restoresEventId,
          eventId:request.eventId||options.eventId,
          deleteEventId:request.deleteEventId||options.deleteEventId,
          recordRev:request.recordRev??options.recordRev,
          recordId:request.recordId||options.recordId,
          sourceKey:request.sourceKey||options.sourceKey
        });
      case'trashCompact':
        return compactLedgerRetention();
      case'trashStashUpdate':
        return recordStashConcurrentUpdate({
          collection:request.collection||options.collection,
          item:request.item||{id:request.recordId||options.recordId},
          value
        });
      default:
        throw new Error(`writeCore: unsupported kind "${kind}"`);
    }
  }

  // Same call shapes as today's helpers — callers keep preparing values; only the store entry changes.
  function commitCoreActivities(rows){return writeCore({kind:'activityCommit',value:rows})}
  function upsertCoreActivity(source,options={}){return writeCore({kind:'activityUpsert',value:source,options})}
  function replaceActivitySelection(predicate,rows){return writeCore({kind:'activityReplaceSelection',value:rows,options:{predicate}})}
  function removeCoreActivities(predicate,options={}){return writeCore({kind:'activityRemove',options:{predicate,manual:options.manual===true}})}
  function replaceEntryActivitiesDurable(rows){return writeCore({kind:'activityReplaceEntriesDurable',value:rows})}
  function persistCoreActivities(){return writeCore({kind:'activityPersist'})}
  function setLocalJson(key,value,options={}){return writeCore({kind:'values',value,options:{key,...options}})}
  function saveObject(key,value){return writeCore({kind:'valuesObject',value,options:{key}})}
  function removeBusinessValue(key){return writeCore({kind:'valuesRemove',options:{key}})}
  function deleteRecord(collection,item,options={}){
    return writeCore({
      kind:'recordDelete',
      value:item,
      collection,
      manual:options.manual===true,
      reason:options.reason,
      options:{
        ...options,
        manual:options.manual===true,
        synced:options.synced===true
      }
    });
  }
  function restoreRecord(collection,item,options={}){
    return writeCore({kind:'recordRestore',value:item,collection,options});
  }

  return {
    writeCore,
    commitCoreActivities,
    upsertCoreActivity,
    replaceActivitySelection,
    removeCoreActivities,
    replaceEntryActivitiesDurable,
    persistCoreActivities,
    setLocalJson,
    save:setLocalJson,
    saveObject,
    removeBusinessValue,
    deleteRecord,
    restoreRecord,
    putLocalForm:(id,draft)=>writeCore({kind:'localFormsPut',value:draft,options:{id}}),
    deleteLocalForm:id=>writeCore({kind:'localFormsDelete',options:{id}}),
    // Re-export helpers tests may assert against without inventing UI labels.
    _trash:{
      applyTrashRetention,
      canExplicitRestore,
      compactTrashTombstone,
      deletionWinsOverUpdate,
      equivalentDeleteIdentity,
      findEquivalentActiveDelete,
      isRecoverableTrash,
      trashRetentionOrigin,
      TRASH_REASON
    }
  };
}
