import {contentHash,storedHash} from './record-digest.mjs';
import {editableRows,editableActivity,isEntryActivityRecord} from './activity-reads.mjs';
import {DUTY_TYPE_ALIASES,inferGroundDutyType,migrateActivityFields} from './activity-types.mjs';

const ACTIVITY_STATUS=Object.freeze({DRAFT:'DRAFT',PLANNED:'PLANNED',OPEN:'OPEN',COMPLETED:'COMPLETED'});
const LEGACY_ACTIVITY_FIELDS=Object.freeze({entry:['entry','Visible'].join(''),roster:['roster','Visible'].join(''),duty:['duty','Visible'].join(''),completed:['completed','EntryId'].join(''),rosterItem:['roster','ItemId'].join(''),legacyRoster:['legacy','RosterId'].join(''),rosterAeroline:['roster','AerolineKey'].join('')});
// Preserve these original fields as supplied without using them to rank records.
const PRESERVED_LEGACY_FIELDS=new Set(['flight','instructionType','trainingSector','instructorFlightTime','instructorExaminer','multiCrew']);
/**
 * makeActivityId supplies an ID only when absent. recordRevision reads a numeric
 * revision. entryManualField includes time overrides. canonicalDutyType and
 * upper normalize text; the five is* predicates classify a record, including
 * legacy positioning aliases. All readers must work without loading UI or Sync.
 */
export function createCoreRecords({makeActivityId,recordRevision,entryManualField,canonicalDutyType,upper,isFlight,isDhd,isSim,isGround,isStby}){
  function trailingFlightDigits(text){
    const match=text.match(/(\d{2,4})$/);
    return match?match[1]:'';
  }
  function rawFlightDigits(value){
    return trailingFlightDigits(String(value||'').toUpperCase());
  }
  function rawCanonicalType(value,fallback='Flight'){
    const key=String(value||'').trim().toUpperCase().replace(/\s+/g,' ');
    return DUTY_TYPE_ALIASES[key]||String(value||'').trim()||fallback;
  }
  function legacyActivityField(row,key){return row?.[LEGACY_ACTIVITY_FIELDS[key]]}
  function activityStatusRank(value){return value===ACTIVITY_STATUS.COMPLETED?3:value===ACTIVITY_STATUS.OPEN?2:1}
  function canonicalActivityStatus(source={},origin=''){
    const explicit=String(source.activityStatus||source.status||'').trim().toUpperCase();
    if(explicit==='DRAFT'&&!source.locked)return ACTIVITY_STATUS.DRAFT;
    const sourceName=String(source.source||'').toLowerCase();
    if(sourceName==='logten')return source.locked?ACTIVITY_STATUS.COMPLETED:ACTIVITY_STATUS.OPEN;
    if(source.manualOverride||source.completedAt||source.locked)return ACTIVITY_STATUS.COMPLETED;
    if(origin==='entries'&&legacyActivityField(source,'entry'))return ACTIVITY_STATUS.COMPLETED;
    if(explicit==='COMPLETED'||explicit==='DONE')return ACTIVITY_STATUS.COMPLETED;
    if(explicit==='OPEN')return ACTIVITY_STATUS.OPEN;
    if(explicit==='PLANNED'||explicit==='PLAN')return ACTIVITY_STATUS.PLANNED;
    return ACTIVITY_STATUS.PLANNED;
  }
  function stripLegacyActivityFields(row){
    const rest={...(row||{})};
    for(const key of Object.values(LEGACY_ACTIVITY_FIELDS))delete rest[key];
    for(const key of ['status','std','sta','report','end','minutes','notes','scheduleTotal'])delete rest[key];
    return rest;
  }
  function normalizeCoreActivity(source={},origin=''){
    const rawDuty=source.dutyType||(origin==='duties'?source.type:'')||'Flight';
    const migrated=migrateActivityFields({...source,dutyType:rawDuty});
    const dutyType=rawCanonicalType(migrated.dutyType,origin==='duties'?'Ground Duty':'Flight');
    const category='OPERATIONAL';
    const clean=stripLegacyActivityFields(source);
    if((clean.schedBlock===undefined||clean.schedBlock===null||clean.schedBlock==='')&&source.scheduleTotal!==undefined&&source.scheduleTotal!==null&&source.scheduleTotal!=='')clean.schedBlock=source.scheduleTotal;
    delete clean.scheduleTotal;
    const hasTotalDuty=source.totalDuty!==undefined&&source.totalDuty!==null&&source.totalDuty!=='';
    const legacyTotalDuty=source.dutyMinutes!==undefined&&source.dutyMinutes!==null?source.dutyMinutes:source.minutes;
    const totalDuty=hasTotalDuty?source.totalDuty:(legacyTotalDuty!==undefined&&legacyTotalDuty!==null?Number(legacyTotalDuty):undefined);
    delete clean.dutyMinutes;
    const groundDutyType=dutyType==='Ground Duty'?(migrated.groundDutyType||inferGroundDutyType({...source,dutyType:rawDuty})):'';
    return{
      ...clean,
      id:source.id||makeActivityId(),recordKind:'activity',activityCategory:category,dutyType,
      ...(groundDutyType?{groundDutyType}:{}),
      schedOut:source.schedOut||source.std||'',schedIn:source.schedIn||source.sta||'',
      onDuty:source.onDuty||source.report||'',offDuty:source.offDuty||source.end||'',
      remarks:source.remarks||source.notes||'',
      ...(totalDuty!==undefined?{totalDuty}:{}),
      activityStatus:canonicalActivityStatus(source,origin)
    };
  }
  function directUnifiedFlightMatch(a,b){
    if(!a||!b||rawCanonicalType(a.dutyType)!=='Flight')return false;
    if(a.id&&b.id&&a.id===b.id)return true;
    if(a.aerolineKey&&b.aerolineKey&&a.aerolineKey===b.aerolineKey)return true;
    if(a.aerolineFlightLegId&&b.aerolineFlightLegId&&String(a.aerolineFlightLegId)===String(b.aerolineFlightLegId))return true;
    const ad=rawFlightDigits(a.flightNo),bd=rawFlightDigits(b.flightNo);
    return !!(a.date&&a.date===b.date&&ad&&ad===bd&&String(a.dep||'').toUpperCase()===String(b.dep||'').toUpperCase()&&String(a.arr||'').toUpperCase()===String(b.arr||'').toUpperCase());
  }
  function scheduledFlightIdentityMatch(a,b){
    if(!a||!b||rawCanonicalType(a.dutyType)!=='Flight'||rawCanonicalType(b.dutyType)!=='Flight')return false;
    const aOut=a.schedOut||a.std||'',aIn=a.schedIn||a.sta||'',bOut=b.schedOut||b.std||'',bIn=b.schedIn||b.sta||'';
    const timeDistance=(left,right)=>{const parse=value=>{const m=String(value||'').match(/^(\d{1,2}):(\d{2})$/);return m?Number(m[1])*60+Number(m[2]):null},x=parse(left),y=parse(right);if(x==null||y==null)return 9999;const d=Math.abs(x-y);return Math.min(d,1440-d)};
    return !!(a.date&&a.date===b.date&&String(a.dep||'').toUpperCase()===String(b.dep||'').toUpperCase()&&String(a.arr||'').toUpperCase()===String(b.arr||'').toUpperCase()&&aOut&&aIn&&timeDistance(aOut,bOut)<=15&&timeDistance(aIn,bIn)<=15);
  }
  function uniqueUnifiedFlightMatch(records,row){
    const direct=(records||[]).filter(candidate=>directUnifiedFlightMatch(candidate,row));
    if(direct.length===1)return direct[0];
    if(direct.length>1)return null;
    const scheduled=(records||[]).filter(candidate=>scheduledFlightIdentityMatch(candidate,row));
    return scheduled.length===1?scheduled[0]:null;
  }
  function unifiedFlightMatch(a,b){return directUnifiedFlightMatch(a,b)||scheduledFlightIdentityMatch(a,b)}
  function blankOperationalValue(value){return value===undefined||value===null||value===''}
  function activityAuthorityScore(row){
    return (row?.locked?500:0)+activityStatusRank(row?.activityStatus)*100+Object.entries(row||{}).filter(([key,value])=>!PRESERVED_LEGACY_FIELDS.has(key)&&!blankOperationalValue(value)).length;
  }
  function mergeActivityFields(primary,secondary){
    const merged={...secondary,...primary};
    const primaryAll=!!primary?.locked,secondaryAll=!!secondary?.locked;
    const primaryLogTen=String(primary?.source||'').toLowerCase()==='logten',secondaryLogTen=String(secondary?.source||'').toLowerCase()==='logten';
    const chosenSecondary=new Set(),keys=new Set([...Object.keys(primary||{}),...Object.keys(secondary||{})]);
    for(const key of keys){
      if(['id','manualFields','timeOverrides','fieldSources','_updatedAt','_syncRev'].includes(key))continue;
      const pManual=primaryAll||entryManualField(primary,key),sManual=secondaryAll||entryManualField(secondary,key);
      if(sManual&&!pManual&&Object.prototype.hasOwnProperty.call(secondary,key)){merged[key]=secondary[key];chosenSecondary.add(key)}
      else if(pManual&&!sManual)continue;
      else if(secondaryLogTen&&!primaryLogTen&&Object.prototype.hasOwnProperty.call(secondary,key)){merged[key]=secondary[key];chosenSecondary.add(key)}
      else if(primaryLogTen&&!secondaryLogTen)continue;
      else if(blankOperationalValue(merged[key])&&!blankOperationalValue(secondary?.[key]))merged[key]=secondary[key];
    }
    merged.manualFields={...(secondary?.manualFields||{}),...(primary?.manualFields||{})};
    merged.timeOverrides={...(secondary?.timeOverrides||{}),...(primary?.timeOverrides||{})};
    merged.fieldSources={...(secondary?.fieldSources||{}),...(primary?.fieldSources||{})};
    for(const key of chosenSecondary){
      if(secondary?.fieldSources&&Object.prototype.hasOwnProperty.call(secondary.fieldSources,key))merged.fieldSources[key]=secondary.fieldSources[key];
      else if(secondaryLogTen)merged.fieldSources[key]='logten';
    }
    for(const key of Object.keys(merged.manualFields))if(merged.manualFields[key]===true)merged.fieldSources[key]='manual';
    for(const key of Object.keys(merged.timeOverrides))if(merged.timeOverrides[key]===true)merged.fieldSources[key]='manual';
    merged.id=primary.id||secondary.id||makeActivityId();
    if(primaryLogTen||secondaryLogTen)merged.source='logten';
    return merged;
  }
  function mergeCoreActivities(a,b){
    let primary;
    const ta=String(a?._updatedAt||''),tb=String(b?._updatedAt||'');
    if(ta!==tb)primary=ta>tb?a:b;
    else if(recordRevision(a)!==recordRevision(b))primary=recordRevision(a)>recordRevision(b)?a:b;
    else primary=activityAuthorityScore(a)>=activityAuthorityScore(b)?a:b;
    const merged=mergeActivityFields(primary,primary===a?b:a);
    merged.recordKind='activity';
    if(merged.source==='logten')merged.activityStatus=merged.locked?ACTIVITY_STATUS.COMPLETED:ACTIVITY_STATUS.OPEN;
    else merged.activityStatus=activityStatusRank(a.activityStatus)>=activityStatusRank(b.activityStatus)?a.activityStatus:b.activityStatus;
    return normalizeCoreActivity(merged,merged.activityCategory==='DUTY'?'duties':'entries');
  }
  function normalizeCoreActivityRecords(rows,previousById=null){
    // Only repeated representations of the exact same Core ID may be merged.
    const out=[],byId=new Map();
    for(const raw of (rows||[])){
      if(!raw)continue;
      const row=previousById?.get(raw.id)===raw?raw:normalizeCoreActivity(raw,raw.activityCategory==='DUTY'?'duties':'');
      const id=String(row.id||'');
      if(id&&byId.has(id)){
        const index=byId.get(id);
        out[index]=mergeCoreActivities(out[index],row);
      }else{
        const index=out.length;out.push(row);if(id)byId.set(id,index);
      }
    }
    return out;
  }
  function entryCompleteness(f){
    const weighted=[
      ['flightNo',5],['type',3],['reg',3],['dep',3],['arr',3],
      ['schedOut',4],['schedIn',4],['out',3],['off',3],['on',3],['in',3],
      ['onDuty',2],['offDuty',2],['block',4],['airTime',4],['credit',2],
      ['night',2],['role',1],['remarks',1],
      ['dayTakeoffs',1],['nightTakeoffs',1],['dayLandings',1],['nightLandings',1]
    ];
    return weighted.reduce((sum,[k,w])=>{
      const v=f?.[k];
      const present=v!==undefined&&v!==null&&String(v).trim()!=='';
      return sum+(present?w:0);
    },0)+(f?.locked?2:0);
  }
  function mergeDuplicateEntries(a,b){
    const ca=entryCompleteness(a),cb=entryCompleteness(b),primary=ca>=cb?a:b,secondary=primary===a?b:a;
    const merged=mergeActivityFields(primary,secondary);
    merged.locked=!!(a.locked||b.locked);
    if(merged.source==='logten')merged.activityStatus=merged.locked?ACTIVITY_STATUS.COMPLETED:ACTIVITY_STATUS.OPEN;
    merged._syncRev=Math.max(recordRevision(a),recordRevision(b));merged._updatedAt=[a._updatedAt,b._updatedAt].filter(Boolean).sort().pop()||new Date().toISOString();return merged;
  }
  function normalizedFlightDigits(v){
    return trailingFlightDigits(upper(v||'').replace(/\s+/g,''));
  }
  function exactOperationalMatch(a,b){
    if(!a||!b||a===b)return false;
    if(a.logtenUniqueId&&b.logtenUniqueId&&String(a.logtenUniqueId)!==String(b.logtenUniqueId))return false;
    if(a.date!==b.date||canonicalDutyType(a.dutyType||'Flight')!==canonicalDutyType(b.dutyType||'Flight'))return false;
    if(upper(a.dep||'')!==upper(b.dep||'')||upper(a.arr||'')!==upper(b.arr||''))return false;
    if(isFlight(a)&&isFlight(b)){
      const fa=normalizedFlightDigits(a.flightNo),fb=normalizedFlightDigits(b.flightNo);
      if(fa&&fb&&fa!==fb)return false;
      const timesA=[a.schedOut,a.schedIn,a.out,a.off,a.on,a.in].filter(Boolean);
      const timesB=[b.schedOut,b.schedIn,b.out,b.off,b.on,b.in].filter(Boolean);
      const commonTime=timesA.some(t=>timesB.includes(t));
      if(fa&&fb&&fa===fb)return true;
      if(commonTime)return true;
      const noIdentityA=!fa&&timesA.length===0,noIdentityB=!fb&&timesB.length===0;
      if(noIdentityA&&noIdentityB&&entryCompleteness(a)<=14&&entryCompleteness(b)<=14)return true;
      return false;
    }
    if((isDhd(a)||canonicalDutyType(a.dutyType||'')==='Positioning')&&(isDhd(b)||canonicalDutyType(b.dutyType||'')==='Positioning')){
      const sa=a.schedOut||a.onDuty||'',sb=b.schedOut||b.onDuty||'';
      const ea=a.schedIn||a.offDuty||'',eb=b.schedIn||b.offDuty||'';
      return (!!sa&&sa===sb)||((!sa||!sb)&&!!ea&&ea===eb);
    }
    if(isSim(a)&&isSim(b)){
      return upper(a.type||'')===upper(b.type||'')&&((a.onDuty&&a.onDuty===b.onDuty)||(a.offDuty&&a.offDuty===b.offDuty));
    }
    if(isGround(a)&&isGround(b)){
      return upper(a.dep||'')===upper(b.dep||'')&&upper(a.courseType||a.remarks||'')===upper(b.courseType||b.remarks||'')&&((a.onDuty&&a.onDuty===b.onDuty)||(!a.onDuty&&!b.onDuty));
    }
    if(isStby(a)&&isStby(b))return (a.onDuty&&a.onDuty===b.onDuty)||(a.offDuty&&a.offDuty===b.offDuty)||(!a.onDuty&&!b.onDuty&&!a.offDuty&&!b.offDuty);
    return false;
  }
  return {ACTIVITY_STATUS,LEGACY_ACTIVITY_FIELDS,rawFlightDigits,rawCanonicalType,legacyActivityField,activityStatusRank,canonicalActivityStatus,stripLegacyActivityFields,normalizeCoreActivity,directUnifiedFlightMatch,scheduledFlightIdentityMatch,uniqueUnifiedFlightMatch,unifiedFlightMatch,blankOperationalValue,activityAuthorityScore,mergeCoreActivities,normalizeCoreActivityRecords,entryCompleteness,mergeDuplicateEntries,normalizedFlightDigits,exactOperationalMatch};
}

// Activity commands. Resolve the current database on every call: import staging
// and restore can replace it while this command interface remains in use.
export function createCoreActivityWriter({
  coreRecords,recordRevision,getDatabase,ensureDatabase,recordsReplacing,
  touchDatabase,flushDatabase,refreshDuty,notifyDutyChange
}){
  const {normalizeCoreActivity,normalizeCoreActivityRecords}=coreRecords;
  function commitCoreActivities(rows){
    const db=ensureDatabase();
    const prior=new Map(db.records.map(row=>[row.id,row]));
    const next=normalizeCoreActivityRecords(Array.isArray(rows)?rows:[],prior).map(row=>{
      const old=prior.get(row.id);
      if(old){
        if(old===row)return old;
        const hash=contentHash(row);
        if(storedHash(old)===hash||contentHash(normalizeCoreActivity(old))===hash)return old;
      }
      const now=new Date().toISOString();
      const revision=old?recordRevision(old)+1:Math.max(1,recordRevision(row));
      // Create identity: createdAt only on first insert; never overwrite or backfill on edit.
      if(!old)return {...row,_syncRev:revision,_updatedAt:now,createdAt:row.createdAt||now};
      const stamped={...row,_syncRev:revision,_updatedAt:now};
      if(old.createdAt)stamped.createdAt=old.createdAt;
      else delete stamped.createdAt;
      return stamped;
    });
    if(next.length===prior.size&&next.every(row=>prior.get(row.id)===row))return false;
    recordsReplacing(db.records,next,prior);
    db.records=next;
    return touchDatabase();
  }
  function replaceActivitySelection(predicate,rows){
    const existing=editableRows(getDatabase()?.records);
    const incoming=(rows||[]).map(row=>normalizeCoreActivity(row));
    const ids=new Set(incoming.map(row=>String(row.id||'')).filter(Boolean));
    // Absence from a supplied selection never authorizes deletion.
    const kept=existing.filter(row=>!predicate(row)||!ids.has(String(row.id||'')));
    return commitCoreActivities([...kept,...incoming]);
  }
  function upsertCoreActivity(source){
    const row=normalizeCoreActivity(source);
    const records=getDatabase()?.records.slice()||[];
    const index=records.findIndex(record=>record.id===row.id);
    if(index<0)records.push(row);
    else records[index]=normalizeCoreActivity({...records[index],...row,id:records[index].id});
    const refreshed=refreshDuty(records,row.id);
    commitCoreActivities(refreshed);
    refreshed.forEach((record,i)=>{
      if(record!==records[i]&&record.id!==row.id&&recordRevision(record)>recordRevision(records[i])){
        notifyDutyChange?.(record);
      }
    });
    return editableActivity(getDatabase()?.records,row.id)||row;
  }
  function removeCoreActivities(predicate,options={}){
    if(options.manual!==true)throw new Error('PilotLog safety block: Core records can be removed only by an explicit manual user action.');
    return commitCoreActivities(editableRows(getDatabase()?.records).filter(row=>!predicate(row)));
  }
  async function persistCoreActivities(){
    await flushDatabase();
    return true;
  }
  async function replaceEntryActivitiesDurable(rows){
    replaceActivitySelection(isEntryActivityRecord,(rows||[]).map(row=>({...row,activityCategory:'OPERATIONAL'})));
    await persistCoreActivities();
    return true;
  }
  return {commitCoreActivities,replaceActivitySelection,upsertCoreActivity,removeCoreActivities,persistCoreActivities,replaceEntryActivitiesDurable};
}
