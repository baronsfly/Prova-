/** Meta keys never merged as operational content (SY-01). */
export const SYNC_META_KEYS=new Set([
  'id','_updatedAt','_syncRev','syncFieldConflicts','recordKind','activityCategory','activityStatus',
  'coreInput','dutyControl','localForms'
]);

/** Linked timing groups travel together with their provenance (SY-01). */
export const SYNC_FIELD_GROUPS=[
  ['schedOut','schedIn','schedBlock'],
  ['out','off','on','in','block','airTime','totalFlightTime'],
  ['onDuty','offDuty','totalDuty']
];

/** Provenance bags stay separate from each other and from manualOverride/creditImported. */
export const SYNC_PROVENANCE_BAGS=['manualFields','timeOverrides','fieldSources'];

/** SY-04: four Custom Activity Type slots (identity / label / code / color). Distinct from Custom time groups. */
export const SYNC_CUSTOM_ACTIVITY_IDS=Object.freeze(['Custom1','Custom2','Custom3','Custom4']);

/** SY-04: four Custom Time Group keys on entries + Settings.timeGroups (minutes / provenance / names). */
export const SYNC_CUSTOM_TIME_KEYS=Object.freeze(['custom1','custom2','custom3','custom4']);

/** DB-03: additional time-group keys that older clients must not wipe. */
export const SYNC_DB03_TIME_KEYS=Object.freeze(['crossCountry','solo','groundTime','relief','sicNight']);

/** SY-04: Entry fields that must survive sync / hash / backup even when older clients omit them. */
export const SYNC_ENTRY_COVERAGE_FIELDS=Object.freeze([
  'reliefPilot','approaches','approachType','approachCategory',
  'simInstructor','simExaminer','simulatorTime','simulatorTimeImported','sfiSfe',
  'remarks','source',...SYNC_CUSTOM_TIME_KEYS,...SYNC_DB03_TIME_KEYS
]);

/** SY-04: never sync credentials or provider session material with Settings. */
export const SYNC_SETTINGS_SECRET_KEYS=Object.freeze([
  'password','passwords','cookie','cookies','token','tokens',
  'accessToken','refreshToken','idToken','providerCache','providerCaches',
  'session','sessions','sessionCache','authCache','credential','credentials'
]);

export function cloneSyncValue(value){
  if(value==null||typeof value!=='object')return value;
  return JSON.parse(JSON.stringify(value));
}

export function syncOwns(obj,field){
  return obj!=null&&Object.prototype.hasOwnProperty.call(obj,field);
}

/**
 * SY-04: absent / zero / manual stay distinct.
 * Missing key on a side is not a write — old clients must not clear unknown fields.
 * Explicit null, '', and 0 are real values.
 */
export function syncSideTouched(side,base,field,contentHash){
  if(!syncOwns(side,field)&&syncOwns(base,field))return false;
  if(!syncOwns(side,field)&&!syncOwns(base,field))return false;
  return !syncValuesEqual(side?.[field],base?.[field],contentHash);
}

/** Strip secrets from a Settings blob; keep portal URL maps (URL only). */
export function sanitizeSyncedAppSettings(settings){
  if(settings==null||typeof settings!=='object'||Array.isArray(settings))return settings;
  return stripSettingsSecrets(cloneSyncValue(settings));
}

function stripSettingsSecrets(value,depth=0){
  if(value==null||typeof value!=='object'||depth>8)return value;
  if(Array.isArray(value))return value.map(item=>stripSettingsSecrets(item,depth+1));
  const out={};
  for(const [key,raw] of Object.entries(value)){
    if(SYNC_SETTINGS_SECRET_KEYS.includes(key))continue;
    out[key]=stripSettingsSecrets(raw,depth+1);
  }
  return out;
}

/**
 * SY-04: portal URLs are editable / removable; empty string removes an entry.
 * Never accept password / cookie / token material into the synced map.
 */
export function mergeRosterPortalSettings(localPortal={},remotePortal={}){
  const local=sanitizePortalMap(localPortal);
  const remote=sanitizePortalMap(remotePortal);
  const companies=new Set([...Object.keys(local.portals),...Object.keys(remote.portals)]);
  const portals={};
  for(const company of companies){
    const left=local.portals[company];
    const right=remote.portals[company];
    const winner=pickPortalEntry(left,right);
    if(winner&&winner.url)portals[company]=winner;
  }
  const url=String(local.url||remote.url||'').trim();
  const out={portals};
  if(url)out.url=url;
  return out;
}

function sanitizePortalMap(portal){
  const src=portal&&typeof portal==='object'?portal:{};
  const portals={};
  const bag=src.portals&&typeof src.portals==='object'?src.portals:{};
  for(const [company,entry] of Object.entries(bag)){
    const clean=sanitizePortalEntry(entry);
    if(clean)portals[company]=clean;
  }
  return {url:typeof src.url==='string'?src.url.trim():'',portals};
}

function sanitizePortalEntry(entry){
  if(entry==null)return null;
  if(typeof entry==='string'){
    const url=entry.trim();
    return url?{url,reviewed:false}:null;
  }
  if(typeof entry!=='object')return null;
  const url=String(entry.url||'').trim();
  if(!url)return null;
  return {url,reviewed:entry.reviewed===true};
}

function pickPortalEntry(local,remote){
  if(!local)return remote||null;
  if(!remote)return local;
  return local;
}

/** SY-04: keep Custom Activity Type slots + unknown type meta from either side. */
export function mergeActivityMetaBags(remoteMeta={},localMeta={}){
  const remote=remoteMeta&&typeof remoteMeta==='object'?remoteMeta:{};
  const local=localMeta&&typeof localMeta==='object'?localMeta:{};
  const out={...remote,...local};
  for(const id of SYNC_CUSTOM_ACTIVITY_IDS){
    const left=remote[id],right=local[id];
    if((left&&typeof left==='object')||(right&&typeof right==='object')){
      out[id]={
        id,
        label:String(right?.label??left?.label??id).trim()||id,
        code:String(right?.code??left?.code??'').trim(),
        color:String(right?.color??left?.color??'').trim()
      };
    }
  }
  const groundRemote=remote.groundSubtypes&&typeof remote.groundSubtypes==='object'?remote.groundSubtypes:{};
  const groundLocal=local.groundSubtypes&&typeof local.groundSubtypes==='object'?local.groundSubtypes:{};
  out.groundSubtypes={...groundRemote,...groundLocal};
  return out;
}

/** Preserve Custom time-group names/settings that an older form did not render. */
export function mergeTimeGroupSettingsBags(prior={},next={}){
  const base=prior&&typeof prior==='object'?{...prior}:{};
  const patch=next&&typeof next==='object'?next:{};
  const out={...base};
  for(const [key,right] of Object.entries(patch)){
    if(!right||typeof right!=='object'){out[key]=right;continue}
    const left=base[key]&&typeof base[key]==='object'?base[key]:{};
    out[key]={
      showTotal:right.showTotal===true,
      showCard:right.showCard===true,
      autoSync:right.autoSync===true,
      ...(syncOwns(right,'name')?{name:String(right.name)}
        :syncOwns(left,'name')?{name:String(left.name)}:{})
    };
  }
  return out;
}

export function rememberSyncBase(state,key,value){
  if(!state||!key)return;
  state.bases??={};
  if(value==null)delete state.bases[key];
  else state.bases[key]=cloneSyncValue(value);
}

export function syncBaseFor(state,key){
  return state?.bases?.[key]??null;
}

export function seedSyncBases(state,map,contentHash){
  if(!state||!map)return state;
  state.bases??={};
  for(const [key,entry] of Object.entries(state.known||{})){
    const value=map.get(key);
    if(value!=null&&contentHash(value)===(entry?.hash??null))rememberSyncBase(state,key,value);
  }
  return state;
}

export function supportsFieldLevelMerge(kind,deps={}){
  return kind==='activity'||kind===deps.TRIPS_KEY||kind===deps.EXPIRY_KEY;
}

function syncFieldGroup(field){
  for(const group of SYNC_FIELD_GROUPS)if(group.includes(field))return group;
  return [field];
}

function syncValuesEqual(a,b,contentHash){
  return contentHash(a)===contentHash(b);
}

function assignProvenanceField(merged,source,field){
  for(const bag of SYNC_PROVENANCE_BAGS){
    const next={...(merged[bag]||{})};
    if(source?.[bag]&&syncOwns(source[bag],field))next[field]=source[bag][field];
    else delete next[field];
    if(Object.keys(next).length)merged[bag]=next;
    else delete merged[bag];
  }
}

function restoreOmittedBaseFields(merged,base,group){
  for(const field of group){
    if(syncOwns(base,field)&&!syncOwns(merged,field)){
      merged[field]=cloneSyncValue(base[field]);
      assignProvenanceField(merged,base,field);
    }
  }
}

/**
 * Three-way field merge (common base, local, cloud).
 * Independent edits merge; same-field clash preserves both sides in syncFieldConflicts.
 * Settings must not use this path (last-save rule unchanged).
 * SY-04: omitting an unknown field is not a deletion; absent / zero / manual stay distinct.
 */
export function threeWayMergeRecords(base,local,remote,{contentHash,kind,settingsKinds=new Set()}={}){
  if(settingsKinds.has(kind)||kind==='settings')return {ok:false,reason:'settings-lww'};
  if(local==null||remote==null)return {ok:false,reason:'null-side'};
  if(base==null||typeof base!=='object')return {ok:false,reason:'missing-base'};
  if(typeof contentHash!=='function')throw Error('threeWayMergeRecords requires contentHash');

  const merged=cloneSyncValue(local);
  const conflicts=Object.create(null);
  const seen=new Set();
  const keys=new Set([
    ...Object.keys(base||{}),
    ...Object.keys(local||{}),
    ...Object.keys(remote||{})
  ]);

  for(const key of keys){
    if(SYNC_META_KEYS.has(key)||SYNC_PROVENANCE_BAGS.includes(key))continue;
    const group=syncFieldGroup(key);
    const groupId=group.join('\0');
    if(seen.has(groupId))continue;
    seen.add(groupId);

    const localChanged=group.some(field=>syncSideTouched(local,base,field,contentHash));
    const remoteChanged=group.some(field=>syncSideTouched(remote,base,field,contentHash));

    if(localChanged&&!remoteChanged){
      restoreOmittedBaseFields(merged,base,group);
      continue;
    }
    if(!localChanged&&!remoteChanged){
      restoreOmittedBaseFields(merged,base,group);
      continue;
    }

    if(!localChanged&&remoteChanged){
      for(const field of group){
        if(syncOwns(remote,field)){
          merged[field]=cloneSyncValue(remote[field]);
          assignProvenanceField(merged,remote,field);
        }else{
          restoreOmittedBaseFields(merged,base,[field]);
        }
      }
      continue;
    }

    const identical=group.every(field=>{
      const localOwns=syncOwns(local,field),remoteOwns=syncOwns(remote,field);
      if(!localOwns&&!remoteOwns)return true;
      if(!localOwns||!remoteOwns)return false;
      return syncValuesEqual(local[field],remote[field],contentHash);
    });
    if(identical){
      restoreOmittedBaseFields(merged,base,group);
      continue;
    }

    for(const field of group){
      const localOwns=syncOwns(local,field),remoteOwns=syncOwns(remote,field);
      if(!localOwns&&remoteOwns){
        merged[field]=cloneSyncValue(remote[field]);
        assignProvenanceField(merged,remote,field);
        continue;
      }
      if(localOwns&&!remoteOwns){
        restoreOmittedBaseFields(merged,base,[field]);
        continue;
      }
      if(!localOwns&&!remoteOwns){
        restoreOmittedBaseFields(merged,base,[field]);
        continue;
      }
      if(syncValuesEqual(local[field],remote[field],contentHash))continue;
      conflicts[field]={
        local:cloneSyncValue(local[field]),
        remote:cloneSyncValue(remote[field]),
        base:syncOwns(base,field)?cloneSyncValue(base[field]):undefined
      };
    }
  }

  for(const bag of SYNC_PROVENANCE_BAGS){
    const baseBag=base?.[bag]||{};
    const localBag=local?.[bag]||{};
    const remoteBag=remote?.[bag]||{};
    const out={...(merged[bag]||{})};
    for(const field of new Set([...Object.keys(baseBag),...Object.keys(localBag),...Object.keys(remoteBag)])){
      if(conflicts[field])continue;
      const localChanged=syncSideTouched(localBag,baseBag,field,contentHash);
      const remoteChanged=syncSideTouched(remoteBag,baseBag,field,contentHash);
      if(remoteChanged&&!localChanged){
        if(syncOwns(remoteBag,field))out[field]=remoteBag[field];
        else if(syncOwns(baseBag,field)&&!syncOwns(out,field))out[field]=baseBag[field];
      }else if(localChanged){
        if(syncOwns(localBag,field))out[field]=localBag[field];
        else if(syncOwns(baseBag,field)&&!syncOwns(out,field))out[field]=baseBag[field];
      }else if(syncOwns(baseBag,field)&&!syncOwns(out,field)){
        out[field]=baseBag[field];
      }
    }
    if(Object.keys(out).length)merged[bag]=out;
    else delete merged[bag];
  }

  merged.id=local.id||remote.id;
  merged._syncRev=Math.max(Number(local._syncRev)||0,Number(remote._syncRev)||0);
  const localAt=String(local._updatedAt||'');
  const remoteAt=String(remote._updatedAt||'');
  merged._updatedAt=localAt&&remoteAt?(localAt>=remoteAt?local._updatedAt:remote._updatedAt):(local._updatedAt||remote._updatedAt);

  if(Object.keys(conflicts).length)merged.syncFieldConflicts=conflicts;
  else delete merged.syncFieldConflicts;

  return {
    ok:true,
    merged,
    fieldConflicts:conflicts,
    clean:!Object.keys(conflicts).length
  };
}

export function tryFieldLevelMerge(base,local,remote,item,deps){
  const [kind]=JSON.parse(item.key);
  if(!supportsFieldLevelMerge(kind,deps))return {ok:false,reason:'unsupported-kind'};
  const settingsKinds=new Set([deps.APP_SETTINGS_KEY,deps.PAY_SETTINGS_KEY]);
  return threeWayMergeRecords(base,local,remote,{
    contentHash:deps.contentHash,
    kind,
    settingsKinds
  });
}

/** SY-02: recoverable trash window. Tombstones themselves never auto-expire. */
export const TRASH_RETENTION_MS=30*24*60*60*1000;

/** Internal delete reasons — not UI labels. */
export const TRASH_REASON={
  MANUAL:'manual',
  ROSTER_RECONCILE:'roster-reconcile',
  RESET:'reset',
  COMPANY_ROSTER:'company-roster'
};

export function ledgerTarget(kind,item,includeSource=true,syncSourceKey=()=> ''){
  const obj=item&&typeof item==='object'?item:null;
  const recordId=obj?.id||String(item||'');
  const sourceKey=includeSource&&obj?syncSourceKey(obj):'';
  return {collection:String(kind||''),recordId,sourceKey};
}

export function ledgerEventTime(entry){
  return String(entry?.at||'');
}

function ledgerMatches(entry,kind,item,{syncSourceKey}){
  if(!entry||entry.collection!==String(kind||''))return false;
  if(entry.recordId==='*')return true;
  const target=ledgerTarget(kind,item,true,syncSourceKey);
  return (!!target.recordId&&entry.recordId===target.recordId)||!!(target.sourceKey&&entry.sourceKey&&target.sourceKey===entry.sourceKey);
}

/**
 * SY-02: 30-day clock origin.
 * Offline local deletes use deleteOriginAt/at until a future serverAckAt exists.
 * No invented server schema in this intervention.
 */
export function trashRetentionOrigin(entry){
  return String(entry?.serverAckAt||entry?.deleteOriginAt||entry?.at||'');
}

export function trashExpiresAt(entry){
  const origin=Date.parse(trashRetentionOrigin(entry));
  if(!Number.isFinite(origin))return null;
  return new Date(origin+TRASH_RETENTION_MS).toISOString();
}

export function isRecoverableTrash(entry,now=Date.now()){
  if(!entry||entry.action!=='delete'||entry.payload==null)return false;
  const origin=Date.parse(trashRetentionOrigin(entry));
  if(!Number.isFinite(origin))return false;
  return now<origin+TRASH_RETENTION_MS;
}

/** Permanent compact tombstone: identity only — no recoverable payload. */
export function compactTrashTombstone(entry){
  if(!entry||typeof entry!=='object')return entry;
  const out={
    eventId:entry.eventId,
    action:entry.action||'delete',
    collection:entry.collection||'',
    recordId:entry.recordId||'',
    sourceKey:entry.sourceKey||'',
    at:entry.at||'',
    deviceId:entry.deviceId||'',
    recordRev:Number(entry.recordRev)||0
  };
  if(entry.owner)out.owner=entry.owner;
  if(entry.deleteOriginAt)out.deleteOriginAt=entry.deleteOriginAt;
  if(entry.serverAckAt)out.serverAckAt=entry.serverAckAt;
  if(entry.reason)out.reason=entry.reason;
  if(entry.note)out.note=entry.note;
  if(entry.recordHash)out.recordHash=entry.recordHash;
  if(entry.count!=null)out.count=Number(entry.count)||0;
  return out;
}

/** Compact expired recoverable payloads; keep tombstones forever (no auto tombstone expiry). */
export function applyTrashRetention(ledger=[],now=Date.now()){
  let changed=false;
  const out=(ledger||[]).map(entry=>{
    if(!entry||entry.action!=='delete')return entry;
    if(entry.payload==null&&(!entry.concurrentUpdates||!entry.concurrentUpdates.length))return entry;
    if(isRecoverableTrash(entry,now))return entry;
    changed=true;
    return compactTrashTombstone(entry);
  });
  return {ledger:out,changed};
}

export function equivalentDeleteIdentity(a,b){
  if(!a||!b)return false;
  if(String(a.collection||'')!==String(b.collection||''))return false;
  if(a.recordId==='*'||b.recordId==='*')return a.recordId==='*'&&b.recordId==='*';
  if(a.recordId&&b.recordId&&String(a.recordId)===String(b.recordId))return true;
  return !!(a.sourceKey&&b.sourceKey&&a.sourceKey===b.sourceKey);
}

/** Second equivalent delete does not duplicate while the first remains effective. */
export function findEquivalentActiveDelete(ledger,candidate,deps){
  if(!candidate)return null;
  const kind=candidate.collection;
  const item=candidate.recordId==='*'
    ?'*'
    :{id:candidate.recordId,sourceKey:candidate.sourceKey||undefined,_updatedAt:candidate.at};
  const active=effectiveCloudDeletion(kind,item,ledger,deps);
  if(!active||active.action!=='delete')return null;
  return equivalentDeleteIdentity(active,candidate)?active:null;
}

export function stashConcurrentUpdate(deleteEntry,updateValue,{at,deviceId}={}){
  if(!deleteEntry||updateValue==null)return deleteEntry;
  const stamp=String(at||new Date().toISOString());
  const concurrentUpdates=[...(deleteEntry.concurrentUpdates||[])];
  concurrentUpdates.push({
    at:stamp,
    deviceId:deviceId||'',
    value:cloneSyncValue(updateValue)
  });
  return {...deleteEntry,concurrentUpdates};
}

/**
 * DELETE wins over concurrent UPDATE even if the update arrived earlier.
 * Ordinary writes must not resurrect; concurrent edits stay recoverable separately.
 */
export function deletionWinsOverUpdate(deleteEntry,updateValue){
  if(!deleteEntry)return {blocked:false,value:updateValue};
  return {
    blocked:true,
    value:null,
    trash:deleteEntry.payload!=null||deleteEntry.action==='delete'
      ?stashConcurrentUpdate(deleteEntry,updateValue)
      :deleteEntry
  };
}

/**
 * Explicit RESTORE must target the current deletion revision.
 * A stale restore of an older delete cannot re-delete a restored record.
 */
export function canExplicitRestore(currentDeletion,request={}){
  if(!currentDeletion||currentDeletion.action!=='delete')return {ok:false,reason:'not-deleted'};
  const wanted=request.restoresEventId||request.eventId||request.deleteEventId||'';
  if(wanted&&wanted!==currentDeletion.eventId)return {ok:false,reason:'stale-deletion-revision'};
  if(request.recordRev!=null&&Number(request.recordRev)!==Number(currentDeletion.recordRev||0)){
    return {ok:false,reason:'stale-deletion-revision'};
  }
  if(!isRecoverableTrash(currentDeletion)&&currentDeletion.payload==null){
    return {ok:false,reason:'not-recoverable'};
  }
  return {ok:true,deletion:currentDeletion,payload:cloneSyncValue(currentDeletion.payload)};
}

export function effectiveCloudDeletion(kind,item,ledger=[],deps){
  const events=(ledger||[])
    .filter(entry=>ledgerMatches(entry,kind,item,deps))
    .sort((a,b)=>ledgerEventTime(a).localeCompare(ledgerEventTime(b)));
  if(!events.length)return null;
  let deleted=null;
  let specific=false;
  for(const entry of events){
    if(entry.action==='delete'){
      deleted=entry;
      specific=true;
      continue;
    }
    if(entry.action==='delete-collection'){
      deleted=entry;
      specific=false;
      continue;
    }
    if(entry.action==='restore162'){
      if(!deleted||entry.recordId==='*')continue;
      if(ledgerEventTime(entry)<=ledgerEventTime(deleted))continue;
      // Explicit restore must name the current deletion when restoresEventId is present.
      if(entry.restoresEventId&&entry.restoresEventId!==deleted.eventId)continue;
      deleted=null;
      specific=false;
      continue;
    }
    // Non-restore ledger noise must not clear an active deletion (DELETE wins).
  }
  if(deleted&&!specific&&item&&typeof item==='object'&&String(item._updatedAt||'')>ledgerEventTime(deleted))return null;
  return deleted;
}

export function activityDeletionFromLedger(item,ledger,deps){
  return effectiveCloudDeletion('activities',item,ledger,deps)||
    (deps.isEntryActivityRecord(item)&&effectiveCloudDeletion('flights',item,ledger,deps))||
    (deps.isFlight(item)&&effectiveCloudDeletion('roster',item,ledger,deps))||
    (deps.isDutyActivityRecord(item)&&effectiveCloudDeletion('duties',item,ledger,deps));
}

export function mergeSyncLedgers(a,b){
  const out=[],seen=new Set();
  for(const entry of [...(a||[]),...(b||[])]){
    if(!entry||!entry.eventId||seen.has(entry.eventId))continue;
    seen.add(entry.eventId);
    out.push(entry);
  }
  return out.sort((x,y)=>ledgerEventTime(x).localeCompare(ledgerEventTime(y)));
}

export function syncRecordKey(kind,row,syncSourceKey){
  const sourceKey=syncSourceKey(row);
  return sourceKey?`${kind}|source|${sourceKey}`:`${kind}|id|${row?.id||''}`;
}

export function newerSyncRecord(a,b,recordRevision){
  if(!a)return b;
  if(!b)return a;
  const ta=String(a._updatedAt||'');
  const tb=String(b._updatedAt||'');
  if(ta!==tb)return ta>tb?a:b;
  const ra=recordRevision(a),rb=recordRevision(b);
  return ra>=rb?a:b;
}

export function mergeSyncCollection(kind,localRows,remoteRows,ledger,deps){
  const map=new Map();
  for(const row of [...(remoteRows||[]),...(localRows||[])]){
    if(!row)continue;
    const key=syncRecordKey(kind,row,deps.syncSourceKey);
    map.set(key,newerSyncRecord(map.get(key),row,deps.recordRevision));
  }
  return [...map.values()].filter(row=>!effectiveCloudDeletion(kind,row,ledger,deps));
}

export function applyLedgerToUnifiedRecords(records,ledger,deps){
  const out=[];
  for(const source of (records||[])){
    const row=deps.normalizeCoreActivity(source,source?.activityCategory==='DUTY'?'duties':'');
    const deleted=effectiveCloudDeletion('activities',row,ledger,deps)||
      (deps.isEntryActivityRecord(row)&&effectiveCloudDeletion('flights',row,ledger,deps))||
      (deps.isFlight(row)&&effectiveCloudDeletion('roster',row,ledger,deps))||
      (deps.isDutyActivityRecord(row)&&effectiveCloudDeletion('duties',row,ledger,deps));
    if(!deleted)out.push(row);
  }
  return out;
}

export function mergeUnifiedDatabases(localDatabase,remoteDatabase,deps){
  const local=deps.normalizeOperationalDatabase(localDatabase);
  const remote=deps.normalizeOperationalDatabase(remoteDatabase);
  const ledger=mergeSyncLedgers(local.values[deps.SYNC_LEDGER_KEY]||[],remote.values[deps.SYNC_LEDGER_KEY]||[]);
  const map=new Map();
  for(const row of [...(remote.records||[]),...(local.records||[])]){
    if(!row)continue;
    const key=syncRecordKey('activities',row,deps.syncSourceKey);
    const prior=map.get(key);
    const newer=newerSyncRecord(prior,row,deps.recordRevision);
    const older=newer===row?prior:row;
    map.set(key,older?deps.mergeCoreActivities(older,newer):deps.normalizeCoreActivity(newer,newer?.activityCategory==='DUTY'?'duties':''));
  }
  const values={...remote.values,...local.values,[deps.SYNC_LEDGER_KEY]:ledger};
  const localMonths=local.values[deps.PAY_MONTH_KEY]||{};
  const remoteMonths=remote.values[deps.PAY_MONTH_KEY]||{};
  const months={...remoteMonths,...localMonths};
  for(const month of new Set([...Object.keys(localMonths),...Object.keys(remoteMonths)])){
    if(!/^\d{4}-\d{2}$/.test(month))continue;
    const localMonth=localMonths[month]||{};
    const remoteMonth=remoteMonths[month]||{};
    const winner=String(localMonth.validationUpdatedAt||'')>=String(remoteMonth.validationUpdatedAt||'')?localMonth:remoteMonth;
    months[month]={
      ...remoteMonth,
      ...localMonth,
      ...(winner.validationUpdatedAt
        ?{validated:winner.validated??null,validationUpdatedAt:winner.validationUpdatedAt}
        :remoteMonth.validated
          ?{validated:remoteMonth.validated,validationUpdatedAt:remoteMonth.validationUpdatedAt||remoteMonth.validated.validatedAt}
          :{})
    };
  }
  values[deps.PAY_MONTH_KEY]=months;
  const localSettings=local.values[deps.APP_SETTINGS_KEY]||{};
  const remoteSettings=remote.values[deps.APP_SETTINGS_KEY]||{};
  const localPhotoRevision=String(localSettings.profilePhotoUpdatedAt||'');
  const remotePhotoRevision=String(remoteSettings.profilePhotoUpdatedAt||'');
  const photoWinner=localPhotoRevision||remotePhotoRevision
    ?(localPhotoRevision>=remotePhotoRevision?localSettings:remoteSettings)
    :(remoteSettings.profilePhotoData&&!localSettings.profilePhotoData?remoteSettings:localSettings);
  const mergedSettings=sanitizeSyncedAppSettings({
    ...remoteSettings,
    ...localSettings,
    profilePhotoData:photoWinner.profilePhotoData||'',
    profilePhotoUpdatedAt:photoWinner.profilePhotoUpdatedAt||'',
    activityMeta:mergeActivityMetaBags(remoteSettings.activityMeta,localSettings.activityMeta),
    timeGroups:mergeTimeGroupSettingsBags(remoteSettings.timeGroups,localSettings.timeGroups),
    rosterPortal:mergeRosterPortalSettings(localSettings.rosterPortal,remoteSettings.rosterPortal)
  });
  values[deps.APP_SETTINGS_KEY]=mergedSettings;
  values[deps.TRIPS_KEY]=mergeSyncCollection('trips',local.values[deps.TRIPS_KEY]||[],remote.values[deps.TRIPS_KEY]||[],ledger,deps);
  values[deps.EXPIRY_KEY]=mergeSyncCollection('expiry',local.values[deps.EXPIRY_KEY]||[],remote.values[deps.EXPIRY_KEY]||[],ledger,deps);
  return deps.normalizeOperationalDatabase({
    ...local,
    records:applyLedgerToUnifiedRecords([...map.values()],ledger,deps),
    values,
    updatedAt:new Date().toISOString()
  });
}

export function recordMap(db,deps){
  const map=new Map();
  const put=(kind,id,value)=>{
    if(!id)throw Error('Missing record identity: '+kind);
    const key=JSON.stringify([kind,String(id)]);
    if(map.has(key))throw Error('Duplicate record identity: '+key);
    map.set(key,value);
  };
  for(const row of db.records)if(row.activityStatus!=='DRAFT')put('activity',row.id,row);
  for(const kind of [deps.TRIPS_KEY,deps.EXPIRY_KEY])for(const row of db.values[kind]||[])put(kind,row.id,row);
  for(const row of db.values[deps.SYNC_LEDGER_KEY]||[])if(row.eventId&&['delete','delete-collection','restore162'].includes(row.action))put(deps.SYNC_LEDGER_KEY,row.eventId,row);
  for(const kind of [deps.FX_KEY,deps.PAY_MONTH_KEY])for(const [id,value] of Object.entries(db.values[kind]||{}))if(id!=='_updatedAt')put(kind,id,value);
  for(const kind of [deps.APP_SETTINGS_KEY,deps.PAY_SETTINGS_KEY])if(db.values[kind])put(kind,'settings',db.values[kind]);
  return map;
}

export function baseline(map,storedHash){
  return Object.fromEntries([...map].map(([key,value])=>[key,{hash:storedHash(value),rev:0}]));
}

export function changesSince(map,state,storedHash){
  const keys=new Set([...map.keys(),...Object.keys(state.known||{})]);
  return [...keys].filter(key=>storedHash(map.get(key))!==(state.known[key]?.hash??null));
}

export function setReceived(db,key,value,deps){
  const [kind,id]=JSON.parse(key);
  if(['activity',deps.TRIPS_KEY,deps.EXPIRY_KEY,deps.SYNC_LEDGER_KEY].includes(kind)){
    const rows=kind==='activity'?db.records:(db.values[kind]??=[]);
    const field=kind===deps.SYNC_LEDGER_KEY?'eventId':'id';
    if(value&&String(value[field])!==id)throw Error('Remote record identity mismatch: '+key);
    const index=rows.findIndex(row=>String(row[field])===id);
    if(kind==='activity')deps.directory.replaceRow(rows,rows[index],value);
    if(index>=0){
      if(value==null)rows.splice(index,1);
      else rows[index]=value;
    }else if(value!=null){
      rows.push(value);
    }
  }else if([deps.FX_KEY,deps.PAY_MONTH_KEY].includes(kind)){
    const obj=db.values[kind]??={};
    if(value==null)delete obj[id];
    else obj[id]=value;
  }else if([deps.APP_SETTINGS_KEY,deps.PAY_SETTINGS_KEY].includes(kind)&&id==='settings'){
    if(value==null)delete db.values[kind];
    else db.values[kind]=kind===deps.APP_SETTINGS_KEY?sanitizeSyncedAppSettings(value):value;
  }else{
    throw Error('Unknown remote record: '+key);
  }
}

function summarizeSyncMismatch(key,localValue,knownEntry,deps){
  const [kind,id]=JSON.parse(key);
  if(kind==='activity'&&localValue)return `${localValue.date||'?' } · ${localValue.flightNo||localValue.dutyType||id} · local hash mismatch`;
  if(kind===deps.TRIPS_KEY&&localValue)return `${localValue.stations||'Trip'} · ${localValue.start||''} · local hash mismatch`;
  if(kind===deps.EXPIRY_KEY&&localValue)return `${deps.expiryTitle(localValue)||'Expiry'} · ${localValue.expiry||''} · local hash mismatch`;
  if(kind===deps.PAY_SETTINGS_KEY)return 'Payroll settings hash mismatch';
  if(kind===deps.APP_SETTINGS_KEY)return 'Account settings hash mismatch';
  if(kind===deps.SYNC_LEDGER_KEY)return `Sync ledger ${id} mismatch`;
  return `${kind} ${id} mismatch${knownEntry?.rev?` @ rev ${knownEntry.rev}`:''}`;
}

export function buildSyncCrossCheck(db,state,options){
  const map=recordMap(db,options);
  const known=state?.known||{};
  const mismatches=[];
  for(const key of new Set([...map.keys(),...Object.keys(known)])){
    const actual=options.storedHash(map.get(key));
    const expected=known[key]?.hash??null;
    if(actual!==expected)mismatches.push({key,summary:summarizeSyncMismatch(key,map.get(key),known[key],options)});
  }
  const pendingLocal=changesSince(map,state||{known},options.storedHash);
  const sent=Object.keys(state?.sent||{});
  const conflicts=Object.keys(state?.conflicts||{});
  const ok=!pendingLocal.length&&!sent.length&&!conflicts.length&&!mismatches.length;
  return {
    ok,
    mismatchCount:mismatches.length,
    pendingCount:pendingLocal.length,
    sentCount:sent.length,
    conflictCount:conflicts.length,
    summaries:[...new Set([
      ...mismatches.map(item=>item.summary),
      ...conflicts.map(key=>`Conflict retained for ${key}`),
      ...sent.map(key=>`Awaiting acknowledgement for ${key}`)
    ])].slice(0,12)
  };
}

/** Map a record-map kind onto the ledger collection name (SY-03). */
export function ledgerCollectionForKind(kind,deps={}){
  if(kind==='activity')return 'activities';
  if(kind===deps.TRIPS_KEY||kind==='trips')return 'trips';
  if(kind===deps.EXPIRY_KEY||kind==='expiry')return 'expiry';
  return null;
}

/**
 * SY-03: capture pending local ops before generation realignment.
 * Includes changesSince + unacked sent. Does not mutate state.
 */
export function flushPendingLocals(map,state,storedHash){
  const pending=[];
  const seen=new Set();
  const push=(key,value,base,hash)=>{
    if(seen.has(key))return;
    seen.add(key);
    pending.push({
      key,
      value:value===undefined?null:cloneSyncValue(value),
      base:Number(base)||0,
      hash:hash??(typeof storedHash==='function'?storedHash(value):null)
    });
  };
  for(const key of changesSince(map,state||{known:{}},storedHash)){
    push(key,map.get(key)??null,state?.known?.[key]?.rev||0);
  }
  for(const [key,sent] of Object.entries(state?.sent||{})){
    push(key,map.has(key)?map.get(key):null,sent?.base||0,sent?.hash);
  }
  return pending;
}

/**
 * SY-03: a non-null write resurrects if the ledger still holds an effective delete
 * for that identity. A zeroed local revision after compaction does not make it new.
 * Explicit restore162 ledger rows are not treated as resurrection payloads here.
 */
export function wouldResurrectDeletedIdentity(key,value,ledger,deps){
  if(value==null)return false;
  let kind,id;
  try{
    [kind,id]=JSON.parse(key);
  }catch{
    return false;
  }
  if(!kind||!id)return false;
  if(kind===deps.SYNC_LEDGER_KEY)return false;
  const collection=ledgerCollectionForKind(kind,deps);
  if(!collection)return false;
  const probe=value&&typeof value==='object'?value:{id};
  if(kind==='activity')return !!activityDeletionFromLedger(probe,ledger,deps);
  return !!effectiveCloudDeletion(collection,probe,ledger,deps);
}

/**
 * SY-03: drop pending ops that would reintroduce deleted identities.
 * Keeps deletes (null) and independent edits of live identities.
 * Old delete-collection events still spare later inserts via effectiveCloudDeletion.
 */
export function filterValidPendingOps(pending,map,ledger,deps){
  const valid=[];
  const blocked=[];
  for(const op of pending||[]){
    const value=Object.prototype.hasOwnProperty.call(op,'value')
      ?(op.value??null)
      :(map?.get?.(op.key)??null);
    if(wouldResurrectDeletedIdentity(op.key,value,ledger,deps)){
      blocked.push({...op,value,reason:'deleted-identity'});
      continue;
    }
    valid.push({
      ...op,
      value,
      base:Number(op.base)||0,
      hash:op.hash??(typeof deps.storedHash==='function'?deps.storedHash(value):null)
    });
  }
  return {valid,blocked};
}

/**
 * SY-03: remove ledger-deleted identities from the live database after rejoin.
 * Same rules for snapshot attach and delta receive. Does not invent tombstone GC.
 * Returns removed live rows (for optional concurrent-update stash).
 */
export function applyRejoinDeletions(db,ledger,deps){
  const removed=[];
  if(!db)return removed;
  const map=recordMap(db,deps);
  for(const [key,value] of map){
    if(value==null)continue;
    if(!wouldResurrectDeletedIdentity(key,value,ledger,deps))continue;
    setReceived(db,key,null,deps);
    removed.push({key,value:cloneSyncValue(value)});
  }
  return removed;
}

/**
 * SY-03: after a new base is acquired, re-apply still-valid offline edits and
 * return the outbound queue (blocked resurrecting ops excluded).
 */
export function reconcilePendingAfterRejoin(pending,db,deps){
  const ledger=db?.values?.[deps.SYNC_LEDGER_KEY]||[];
  const removed=applyRejoinDeletions(db,ledger,deps);
  const map=recordMap(db,deps);
  const {valid,blocked}=filterValidPendingOps(pending,map,ledger,{...deps,storedHash:deps.storedHash});
  for(const op of valid){
    if(op.value==null)continue;
    const current=map.get(op.key);
    if(typeof deps.storedHash==='function'&&deps.storedHash(current)===deps.storedHash(op.value))continue;
    setReceived(db,op.key,op.value,deps);
  }
  return {valid,blocked,removed};
}
