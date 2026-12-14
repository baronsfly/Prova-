import {normalizeStoredTrip} from './universal-payroll.mjs';
import {contentHash} from './record-digest.mjs';

export function settingsContentHash(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const {_settingsConfirmed,...settings}=value;
  return contentHash(settings);
}

export function settingsAreConfirmed(value){
  const hash=settingsContentHash(value);
  return hash!==null&&value._settingsConfirmed===hash;
}

export function settingsReplicaHash(value){
  return settingsContentHash(value);
}

function settingsObject(value){
  return value&&typeof value==='object'&&!Array.isArray(value)?value:null;
}

function settingsCore(value){
  const {_settingsConfirmed,profilePhotoData,profilePhotoUpdatedAt,...rest}=value;
  return rest;
}

export function newerSettings(local,remote){
  const left=settingsObject(local);
  const right=settingsObject(remote);
  if(!left)return right||{};
  if(!right)return left;
  const leftPhoto=String(left.profilePhotoUpdatedAt||'');
  const rightPhoto=String(right.profilePhotoUpdatedAt||'');
  const photoWinner=leftPhoto||rightPhoto
    ?(leftPhoto>=rightPhoto?left:right)
    :(right.profilePhotoData&&!left.profilePhotoData?right:left);
  let winner=left;
  if(settingsContentHash(settingsCore(left))!==settingsContentHash(settingsCore(right))){
    const leftTime=String(left._updatedAt||'');
    const rightTime=String(right._updatedAt||'');
    if(leftTime!==rightTime)winner=rightTime>leftTime?right:left;
    else if(settingsAreConfirmed(right)!==settingsAreConfirmed(left))winner=settingsAreConfirmed(right)?right:left;
    else winner=right;
  }
  const photo={};
  if(Object.hasOwn(photoWinner,'profilePhotoData')||photoWinner.profilePhotoUpdatedAt){
    photo.profilePhotoData=photoWinner.profilePhotoData||'';
    photo.profilePhotoUpdatedAt=photoWinner.profilePhotoUpdatedAt||'';
  }
  return {...winner,...photo};
}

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

export function effectiveCloudDeletion(kind,item,ledger=[],deps){
  const events=(ledger||[])
    .filter(entry=>ledgerMatches(entry,kind,item,deps))
    .sort((a,b)=>ledgerEventTime(a).localeCompare(ledgerEventTime(b)));
  let deleted=null;
  for(const entry of events){
    if(entry.action==='delete'||entry.action==='delete-collection')deleted=entry;
  }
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
  if(contentHash(a)===contentHash(b))return a;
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
  const today=typeof deps.today==='function'?deps.today():(deps.today||new Date().toISOString().slice(0,10));
  for(const row of [...(remote.records||[]),...(local.records||[])]){
    if(!row)continue;
    const key=syncRecordKey('activities',row,deps.syncSourceKey);
    const prior=map.get(key);
    if(!prior){
      map.set(key,deps.normalizeCoreActivity(row,row?.activityCategory==='DUTY'?'duties':''));
      continue;
    }
    const decision=resolveReplicatedActivity(prior,row,{
      today,
      companyRoster:deps.companyRoster||(()=>false),
      hash:deps.contentHash||((value)=>JSON.stringify(value))
    });
    if(decision.conflict)continue;
    if(decision.deleted||!decision.winner){map.delete(key);continue}
    const winner=decision.winner;
    map.set(key,deps.normalizeCoreActivity(winner,winner?.activityCategory==='DUTY'?'duties':''));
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
  values[deps.PAY_SETTINGS_KEY]=newerSettings(local.values[deps.PAY_SETTINGS_KEY]||{},remote.values[deps.PAY_SETTINGS_KEY]||{});
  values[deps.APP_SETTINGS_KEY]=newerSettings(local.values[deps.APP_SETTINGS_KEY]||{},remote.values[deps.APP_SETTINGS_KEY]||{});
  values[deps.TRIPS_KEY]=mergeSyncCollection('trips',local.values[deps.TRIPS_KEY]||[],remote.values[deps.TRIPS_KEY]||[],ledger,deps).map(row=>normalizeStoredTrip(row));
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
  return Object.fromEntries([...map].map(([key,value])=>[key,{hash:storedHash(value,key),rev:0}]));
}

export function changesSince(map,state,storedHash){
  const keys=new Set([...map.keys(),...Object.keys(state.known||{})]);
  return [...keys].filter(key=>storedHash(map.get(key))!==(state.known[key]?.hash??null));
}

export function setReceived(db,key,value,deps){
  const [kind,id]=JSON.parse(key);
  if(value!=null&&(kind==='activity'||kind===deps.TRIPS_KEY||kind===deps.EXPIRY_KEY)){
    const ledger=db.values?.[deps.SYNC_LEDGER_KEY]||[];
    const probe=value&&typeof value==='object'?{...value,id:value.id||id}:{id};
    const blocked=kind==='activity'
      ?activityDeletionFromLedger(probe,ledger,deps)
      :effectiveCloudDeletion(kind===deps.TRIPS_KEY?'trips':'expiry',probe,ledger,deps);
    if(blocked)value=null;
  }
  if(['activity',deps.TRIPS_KEY,deps.EXPIRY_KEY,deps.SYNC_LEDGER_KEY].includes(kind)){
    const rows=kind==='activity'?db.records:(db.values[kind]??=[]);
    const field=kind===deps.SYNC_LEDGER_KEY?'eventId':'id';
    if(value&&String(value[field])!==id)throw Error('Remote record identity mismatch: '+key);
    const index=rows.findIndex(row=>String(row[field])===id);
    if(kind===deps.EXPIRY_KEY&&value&&index>=0&&rows[index]?.photoData&&!value.photoData)value={...value,photoData:rows[index].photoData};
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
    else{
      const local=db.values[kind];
      if(kind===deps.APP_SETTINGS_KEY&&local?.profilePhotoData&&!Object.hasOwn(value,'profilePhotoData')&&
        (!value.profilePhotoUpdatedAt||value.profilePhotoUpdatedAt===local.profilePhotoUpdatedAt))
        value={...value,profilePhotoData:local.profilePhotoData};
      db.values[kind]=value;
    }
  }else{
    throw Error('Unknown remote record: '+key);
  }
}

function summarizeSyncMismatch(key,localValue,knownEntry,deps){
  const [kind,id]=JSON.parse(key);
  if(kind==='activity'&&localValue)return `${localValue.date||'?' } · ${localValue.flightNo||localValue.dutyType||id} · local hash mismatch`;
  if(kind===deps.TRIPS_KEY&&localValue)return `${normalizeStoredTrip(localValue).name||'Trip'} · ${localValue.start||''} · local hash mismatch`;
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
    const value=map.get(key);
    const actual=options.storedHash(value);
    const expected=known[key]?.hash??null;
    if(actual===expected)continue;
    const [kind,id]=JSON.parse(key);
    if(id==='settings'&&(kind===options.APP_SETTINGS_KEY||kind===options.PAY_SETTINGS_KEY)){
      const wire=settingsReplicaHash(value);
      if(wire===expected)continue;
      if(options.storedHash(value)===expected)continue;
      if(wire!==null&&options.storedHash({...value,_settingsConfirmed:wire})===expected)continue;
    }
    mismatches.push({key,summary:summarizeSyncMismatch(key,value,known[key],options)});
  }
  const sent=Object.keys(state?.sent||{});
  const conflicts=Object.keys(state?.conflicts||{});
  const ok=!sent.length&&!conflicts.length&&!mismatches.length;
  return {
    ok,
    mismatchCount:mismatches.length,
    pendingCount:mismatches.length,
    sentCount:sent.length,
    conflictCount:conflicts.length,
    summaries:[...new Set([
      ...mismatches.map(item=>item.summary),
      ...conflicts.map(key=>`Conflict retained for ${key}`),
      ...sent.map(key=>`Awaiting acknowledgement for ${key}`)
    ])].slice(0,12)
  };
}

export function activityPilotModified(row){
  if(!row||typeof row!=='object')return false;
  if(row.manualOverride===true)return true;
  const fields=row.manualFields;
  if(!fields||typeof fields!=='object')return false;
  for(const value of Object.values(fields))if(value===true)return true;
  return false;
}

function rosterPeriod(date,today){
  return String(date||'')<String(today||'')?'past':'current';
}

function rosterCodes(row){
  return (Array.isArray(row?.codes)?row.codes:[]).map(code=>String(code||'')).filter(Boolean);
}

function rosterSource(row){
  return row?.record||row;
}

export function planRosterReconciliation({existing=[],incoming=[],today,allowDelete=false,tombstoned=()=>false}={}){
  const byCode=new Map();
  for(const row of existing){
    const source=rosterSource(row);
    if(!source)continue;
    for(const code of rosterCodes(row))if(!byCode.has(code))byCode.set(code,row);
  }
  const recognized=new Set();
  const updates=[];
  const inserts=[];
  const kept=[];
  for(const item of incoming){
    const record=item?.record;
    if(!record)continue;
    if(tombstoned(record)){kept.push(record);continue}
    let match=null;
    for(const code of rosterCodes(item)){
      const found=byCode.get(code);
      if(found){match=found;break}
    }
    if(!match){inserts.push(record);continue}
    const source=rosterSource(match);
    if(source?.id)recognized.add(source.id);
    if(rosterPeriod(source?.date,today)==='past'&&activityPilotModified(source)){kept.push(source);continue}
    if(item.signature!=null&&match.signature!=null&&String(item.signature)===String(match.signature)){kept.push(source);continue}
    updates.push({existing:source,record});
  }
  const deletions=[];
  if(allowDelete){
    const seen=new Set();
    for(const row of existing){
      const source=rosterSource(row);
      if(!source?.id||recognized.has(source.id)||seen.has(source.id))continue;
      seen.add(source.id);
      if(tombstoned(source))continue;
      if(rosterPeriod(source.date,today)==='past'&&activityPilotModified(source)){kept.push(source);continue}
      deletions.push(source);
    }
  }
  return {updates,inserts,deletions,kept};
}

export function rosterOperationalSignature(row,hash=contentHash){
  return hash({
    date:row?.date||'',
    dutyType:row?.dutyType||'',
    flightNo:row?.flightNo||'',
    dep:row?.dep||'',
    arr:row?.arr||'',
    schedOut:row?.schedOut||row?.std||'',
    schedIn:row?.schedIn||row?.sta||'',
    onDuty:row?.onDuty||'',
    offDuty:row?.offDuty||'',
    aerolineKey:row?.aerolineKey||'',
    aerolineFlightLegId:row?.aerolineFlightLegId||''
  });
}

export function resolveReplicatedActivity(left,right,{today,tombstoned=false,companyRoster=()=>false,hash}={}){
  if(tombstoned)return {winner:null,conflict:false,deleted:true};
  if(!left)return {winner:right||null,conflict:false,deleted:false};
  if(!right)return {winner:left,conflict:false,deleted:false};
  const digest=hash||contentHash;
  if(digest(left)===digest(right))return {winner:left,conflict:false,deleted:false};
  const pastManual=row=>rosterPeriod(row?.date,today)==='past'&&activityPilotModified(row);
  const leftPast=pastManual(left),rightPast=pastManual(right);
  if(leftPast!==rightPast)return {winner:leftPast?left:right,conflict:false,deleted:false};
  if(!leftPast){
    const leftRoster=!!companyRoster(left)&&!activityPilotModified(left);
    const rightRoster=!!companyRoster(right)&&!activityPilotModified(right);
    if(leftRoster!==rightRoster)return {winner:leftRoster?left:right,conflict:false,deleted:false};
  }
  const leftTime=String(left._updatedAt||''),rightTime=String(right._updatedAt||'');
  if(leftTime!==rightTime)return {winner:leftTime>rightTime?left:right,conflict:false,deleted:false};
  const leftRev=Number(left._syncRev||0),rightRev=Number(right._syncRev||0);
  if(leftRev!==rightRev)return {winner:leftRev>rightRev?left:right,conflict:false,deleted:false};
  return {winner:null,conflict:true,deleted:false};
}
