/**
 * MC-01 Fase 2 — single Write Path gateway.
 * Stores prepared values only: no formulas, rounding, or substitutions.
 * Existing activity / values helpers remain the kind-specific bodies.
 * Sync receive / replica / schema stay outside this module (SY / Fase limits).
 */

export function createWriteCore({
  values,
  activities,
  getDatabase,
  touchDatabase,
  schedulePersist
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

  /**
   * @param {{kind:string,value?:*,options?:object}} request
   * kind:
   *   activityCommit | activityUpsert | activityReplaceSelection | activityRemove |
   *   activityReplaceEntriesDurable | activityPersist |
   *   values | valuesObject | valuesRemove |
   *   localFormsPut | localFormsDelete
   */
  function writeCore(request){
    if(!request||typeof request!=='object')throw new Error('writeCore: request required');
    const kind=String(request.kind||'');
    const value=request.value;
    const options=request.options&&typeof request.options==='object'?request.options:{};

    switch(kind){
      case'activityCommit':
        return activities.commitCoreActivities(value);
      case'activityUpsert':
        return activities.upsertCoreActivity(value);
      case'activityReplaceSelection':
        return activities.replaceActivitySelection(options.predicate,value);
      case'activityRemove':
        return activities.removeCoreActivities(options.predicate,{manual:options.manual===true});
      case'activityReplaceEntriesDurable':
        return activities.replaceEntryActivitiesDurable(value);
      case'activityPersist':
        return activities.persistCoreActivities();
      case'values':
        return values.setLocalJson(options.key,value);
      case'valuesObject':
        return values.saveObject(options.key,value);
      case'valuesRemove':
        return values.removeBusinessValue(options.key);
      case'localFormsPut':
        return putLocalForm(options.id,value);
      case'localFormsDelete':
        return deleteLocalForm(options.id);
      default:
        throw new Error(`writeCore: unsupported kind "${kind}"`);
    }
  }

  // Same call shapes as today's helpers — callers keep preparing values; only the store entry changes.
  function commitCoreActivities(rows){return writeCore({kind:'activityCommit',value:rows})}
  function upsertCoreActivity(source){return writeCore({kind:'activityUpsert',value:source})}
  function replaceActivitySelection(predicate,rows){return writeCore({kind:'activityReplaceSelection',value:rows,options:{predicate}})}
  function removeCoreActivities(predicate,options={}){return writeCore({kind:'activityRemove',options:{predicate,manual:options.manual===true}})}
  function replaceEntryActivitiesDurable(rows){return writeCore({kind:'activityReplaceEntriesDurable',value:rows})}
  function persistCoreActivities(){return writeCore({kind:'activityPersist'})}
  function setLocalJson(key,value){return writeCore({kind:'values',value,options:{key}})}
  function saveObject(key,value){return writeCore({kind:'valuesObject',value,options:{key}})}
  function removeBusinessValue(key){return writeCore({kind:'valuesRemove',options:{key}})}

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
    putLocalForm:(id,draft)=>writeCore({kind:'localFormsPut',value:draft,options:{id}}),
    deleteLocalForm:id=>writeCore({kind:'localFormsDelete',options:{id}})
  };
}
