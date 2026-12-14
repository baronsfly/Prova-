// One changed entry is stored beside the last full snapshot. The snapshot is not rewritten.
import {stableHash128} from './record-digest.mjs';

function valuesStamp(values){return stableHash128(JSON.stringify(values??null))}

const replicaMetadata = database => ({replica162:database.replica162??null,preSync162:database.preSync162??null});

export function captureBase(database, generation, hasJournal=false){
  const records=new Map();
  for(const row of database?.records||[]){
    if(!row?.id)return null;
    records.set(row.id, row);
  }
  return {records, valuesStamp:valuesStamp(database.values), updatedAt:database.updatedAt, generation, hasJournal, replicaStamp:valuesStamp(replicaMetadata(database))};
}

export function planDatabaseWrite(base, database){
  if(!base)return {kind:'snapshot'};
  const upserts=[], deletedIds=[], live=new Set();
  for(const row of database.records){
    if(!row?.id)return {kind:'snapshot'};
    live.add(row.id);
    if(base.records.get(row.id)!==row)upserts.push(row);
  }
  for(const id of base.records.keys())if(!live.has(id))deletedIds.push(id);
  const values=valuesStamp(database.values)!==base.valuesStamp?database.values:null;
  const recordChanges=upserts.length+deletedIds.length;
  const replica=replicaMetadata(database);
  const replicaChanged=valuesStamp(replica)!==base.replicaStamp;
  if(recordChanges===0&&values==null&&!replicaChanged&&database.updatedAt===base.updatedAt&&!base.hasJournal)return {kind:'skip'};
  if(base.records.size===0||recordChanges/Math.max(base.records.size,1)>0.25)return {kind:'snapshot'};
  return {kind:'journal', journal:{
    schema:'PilotLog Operational Journal', schemaVersion:1,
    baseGeneration:base.generation, baseUpdatedAt:base.updatedAt,
    upserts, deletedIds, values, updatedAt:database.updatedAt, ...(replicaChanged?{replica}:{})
  }};
}

export function journalMatches(journal, generation, updatedAt){
  return !!journal&&journal.schema==='PilotLog Operational Journal'&&journal.schemaVersion===1
    &&journal.baseGeneration===generation&&journal.baseUpdatedAt===updatedAt
    &&Array.isArray(journal.upserts)&&Array.isArray(journal.deletedIds);
}

export function applyDatabaseJournal(database, journal){
  const deleted=new Set(journal.deletedIds);
  const upserts=new Map();
  for(const row of journal.upserts){
    if(!row||typeof row!=='object'||Array.isArray(row)||!row.id||deleted.has(row.id))throw Error('Invalid journal record');
    upserts.set(row.id, row);
  }
  const records=[], seen=new Set();
  for(const row of database.records){
    if(deleted.has(row.id))continue;
    records.push(upserts.get(row.id)||row);
    if(row.id)seen.add(row.id);
  }
  for(const [id, row] of upserts)if(!seen.has(id))records.push(row);
  const restored={...database, records, values:journal.values==null?database.values:journal.values, updatedAt:journal.updatedAt||database.updatedAt};
  if(journal.replica){
    for(const key of ['replica162','preSync162']){
      if(journal.replica[key]==null)delete restored[key];
      else restored[key]=journal.replica[key];
    }
  }
  return restored;
}
