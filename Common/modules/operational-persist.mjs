import {protect,reveal,isEncrypted,migrateStore} from './local-crypto.mjs';
import {contentHash,sectionDigest} from './record-digest.mjs';
import {copyJson} from './activity-reads.mjs';
import {applyDatabaseJournal,captureBase,journalMatches,planDatabaseWrite} from './database-journal.mjs';

export function emptyOperationalDatabase(){
  return {schema:'PilotLog Operational Database',schemaVersion:1,records:[],values:{},updatedAt:new Date().toISOString()};
}
export function isOperationalDatabase(value){
  return !!(value?.schema==='PilotLog Operational Database'&&Number(value.schemaVersion)===1&&
    Array.isArray(value.records)&&value.values&&typeof value.values==='object'&&!Array.isArray(value.values));
}
function validate(database){
  if(!isOperationalDatabase(database))throw Error('Incompatible local database. Existing data retained.');
  if(database.records.some(row=>!row||typeof row!=='object'||Array.isArray(row)))throw Error('Invalid activity record.');
  return database;
}

export function createDatabaseAdapter({ACCOUNT_VAULT_RECORD,FLIGHT_DB_NAME,FLIGHT_DB_STORE,FLIGHT_DB_RECORD,LEGACY_FLIGHT_DB_NAME,LEGACY_FLIGHT_DB_STORE,LEGACY_FLIGHT_DB_RECORD}){
  function openFlightStoreDb(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(FLIGHT_DB_NAME,1);
      req.onupgradeneeded=()=>{const db=req.result;if(!db.objectStoreNames.contains(FLIGHT_DB_STORE))db.createObjectStore(FLIGHT_DB_STORE)};
      req.onsuccess=()=>resolve(req.result);
      req.onerror=()=>reject(req.error||new Error('PilotLog data database unavailable'));
    });
  }
  async function readLocalRecord(key){
    const db=await openFlightStoreDb();
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction(FLIGHT_DB_STORE),req=tx.objectStore(FLIGHT_DB_STORE).get(key);
        req.onsuccess=()=>resolve(req.result??null);req.onerror=()=>reject(req.error);
      });
    }finally{db.close()}
  }
  async function ensureEmergency(){
    const db=await openFlightStoreDb();
    try{
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(FLIGHT_DB_STORE,'readwrite'),store=tx.objectStore(FLIGHT_DB_STORE);
        const existing=store.get(FLIGHT_DB_RECORD+'.verified');
        existing.onsuccess=()=>{
          if(existing.result!==undefined)return;
          const current=store.get(FLIGHT_DB_RECORD);
          current.onsuccess=()=>{
            if(!isEncrypted(current.result)){tx.abort();return}
            store.add(current.result,FLIGHT_DB_RECORD+'.verified');
          };
        };
        tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error||Error('Emergency copy could not be initialized.'));
      });
    }finally{db.close()}
  }
  async function readEmergency(){
    const stored=await readLocalRecord(FLIGHT_DB_RECORD+'.verified');
    if(!isEncrypted(stored))throw Error('Verified emergency copy unavailable.');
    return validate(await reveal(stored,FLIGHT_DB_RECORD));
  }
  async function readFlightStore(){
    if(window.PilotLogNative?.isNative)return window.PilotLogNative.readDatabase();
    const stored=await readLocalRecord(FLIGHT_DB_RECORD);
    try{
      if(stored===null&&await readLocalRecord(FLIGHT_DB_RECORD+'.verified'))throw Error('Recover the verified emergency copy.');
      return await reveal(stored,FLIGHT_DB_RECORD);
    }catch(error){throw Object.assign(Error('Protected database could not be opened.',{cause:error}),{protectedRead:true})}
  }
  function readLegacyFlightStore(){
    return new Promise((resolve,reject)=>{
      try{
        const req=indexedDB.open(LEGACY_FLIGHT_DB_NAME,1);
        req.onupgradeneeded=()=>{};
        req.onerror=()=>reject(req.error);
        req.onsuccess=async()=>{
          const db=req.result;
          if(!db.objectStoreNames.contains(LEGACY_FLIGHT_DB_STORE)){db.close();resolve([]);return}
          try{await migrateStore(db,LEGACY_FLIGHT_DB_STORE,()=>'legacy-flights')}catch(error){db.close();reject(error);return}
          const tx=db.transaction(LEGACY_FLIGHT_DB_STORE,'readonly'),q=tx.objectStore(LEGACY_FLIGHT_DB_STORE).get(LEGACY_FLIGHT_DB_RECORD);
          q.onsuccess=async()=>{db.close();try{const rows=await reveal(q.result,'legacy-flights');if(rows!=null&&!Array.isArray(rows))throw Error('Invalid legacy flight store');resolve(rows||[])}catch(error){reject(error)}};
          q.onerror=()=>{db.close();reject(q.error)};
        };
      }catch(error){reject(error)}
    });
  }
  async function readAccountVault(){
    if(window.PilotLogNative?.isNative&&window.PilotLogNative.readAccountVault)return await window.PilotLogNative.readAccountVault();
    const db=await openFlightStoreDb();
    try{return await reveal(await new Promise((resolve,reject)=>{const tx=db.transaction(FLIGHT_DB_STORE,'readonly'),req=tx.objectStore(FLIGHT_DB_STORE).get(ACCOUNT_VAULT_RECORD);req.onsuccess=()=>resolve(req.result==null?{accounts:{}}:req.result);req.onerror=()=>reject(req.error)}),ACCOUNT_VAULT_RECORD)}
    finally{db.close()}
  }
  async function writeAccountVault(vault){
    if(!vault?.accounts||typeof vault.accounts!=='object'||Array.isArray(vault.accounts))throw Error('Invalid account vault');
    if(window.PilotLogNative?.isNative&&window.PilotLogNative.writeAccountVault)return window.PilotLogNative.writeAccountVault(vault);
    const encrypted=await protect({schema:'PilotLog Account Vault',accounts:vault.accounts},ACCOUNT_VAULT_RECORD);
    const db=await openFlightStoreDb();
    try{await new Promise((resolve,reject)=>{const tx=db.transaction(FLIGHT_DB_STORE,'readwrite');tx.objectStore(FLIGHT_DB_STORE).put(encrypted,ACCOUNT_VAULT_RECORD);tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||new Error('Account vault write aborted'))})}
    finally{db.close()}
  }
  return {openFlightStoreDb,readLocalRecord,ensureEmergency,readEmergency,readFlightStore,readLegacyFlightStore,readAccountVault,writeAccountVault};
}

export function createDatabaseValues({getDatabase,ensureDatabase,businessKeys,arrayKeys,collectionKeys,touchOperationalDatabase}){
  function databaseValue(key,fallback){
    const value=getDatabase()?.values?.[key];
    return value===undefined?fallback:value;
  }
  function read(key,fallback){
    if(businessKeys.has(key))return copyJson(databaseValue(key,fallback));
    try{return JSON.parse(localStorage.getItem(key)??'null')??fallback}catch{return fallback}
  }
  function load(key){
    const value=read(key,[]);
    return Array.isArray(value)?value:[];
  }
  function loadObject(key,fallback={}){
    const value=read(key,fallback);
    return value&&typeof value==='object'&&!Array.isArray(value)?value:fallback;
  }
  function setLocalJson(key,value){
    if(!businessKeys.has(key)){localStorage.setItem(key,JSON.stringify(value));return true}
    const db=ensureDatabase(),old=db.values[key];
    if(collectionKeys.has(key)&&Array.isArray(old)&&Array.isArray(value)){
      const prior=new Map(old.map(row=>[row.id,row]));
      value=value.map(row=>{const previous=prior.get(row.id);return previous&&contentHash(previous)===contentHash(row)?previous:row});
    }
    if(contentHash(old)===contentHash(value)||old==null&&value&&typeof value==='object'&&!Object.keys(value).length)return false;
    db.values[key]=copyJson(value);
    return touchOperationalDatabase();
  }
  function removeBusinessValue(key){
    if(!businessKeys.has(key)){localStorage.removeItem(key);return}
    return setLocalJson(key,arrayKeys.has(key)?[]:null);
  }
  function saveObject(key,value){return setLocalJson(key,value&&typeof value==='object'?value:{})}
  return {databaseValue,load,loadObject,setLocalJson,save:setLocalJson,saveObject,removeBusinessValue};
}

export function createOperationalPersist({
  getDatabase,setDatabase,getStoreReady,setStoreReady,normalizeRecords,readFlightStore,openDatabase,
  migrateLegacy,markLocalRevision,reportError=console.error,metaKey,fallbackKey,storeName,recordKey
}){
  let dirty=false,timer=null,active=null,installing=false,diskBase=null;
  let importStaging=false;
  const journalKey=recordKey?recordKey+'.journal':null;
  async function putStore(entries,deletes=[]){
    const db=await openDatabase();
    try{
      await new Promise((resolve,reject)=>{
        const tx=db.transaction(storeName,'readwrite'),store=tx.objectStore(storeName);
        for(const [key,value] of entries)store.put(value,key);
        for(const key of deletes)store.delete(key);
        tx.oncomplete=resolve;
        tx.onerror=tx.onabort=()=>reject(tx.error||Error('Local database transaction aborted.'));
      });
    }finally{db.close()}
  }
  async function readWebJournal(){
    if(!journalKey||typeof openDatabase!=='function')return null;
    const db=await openDatabase();
    let envelope;
    try{
      envelope=await new Promise((resolve,reject)=>{
        const tx=db.transaction(storeName),req=tx.objectStore(storeName).get(journalKey);
        req.onsuccess=()=>resolve(req.result??null);req.onerror=()=>reject(req.error);
      });
    }finally{db.close()}
    return envelope==null?null:reveal(envelope,journalKey);
  }
  function noteMeta(data){
    try{localStorage.setItem(metaKey,JSON.stringify({records:data.records.length,updatedAt:data.updatedAt,schemaVersion:data.schemaVersion}))}catch(error){reportError(error)}
  }
  function commitImport(operation){
    if(importStaging)throw Error('An import is already in progress.');
    const previous=getDatabase();
    setDatabase({...previous,values:{...previous.values}});importStaging=true;
    try{
      const result=operation();
      importStaging=false;
      if(getDatabase().records!==previous.records||Object.keys(getDatabase().values).some(k=>getDatabase().values[k]!==previous.values[k]))touchOperationalDatabase();
      else setDatabase(previous);
      return result;
    }catch(error){setDatabase(previous);throw error}
    finally{importStaging=false}
  }
  function normalizeOperationalDatabase(database){
    validate(database);
    return {...database,records:normalizeRecords(database.records),updatedAt:database.updatedAt||new Date().toISOString()};
  }
  function decodeSnapshot(snapshot,migrateLegacyActivities){
    if(snapshot && Object.hasOwn(snapshot,'database'))return normalizeOperationalDatabase(snapshot.database);
    if(isOperationalDatabase(snapshot))return normalizeOperationalDatabase(snapshot);
    if(Array.isArray(snapshot?.databaseRecords)){
      if(Array.isArray(snapshot.databaseValues)&&snapshot.databaseValues.some(row=>!row||typeof row.key!=='string'||!Object.hasOwn(row,'value')))throw Error('Invalid backup database values');
      const values=Array.isArray(snapshot.databaseValues)?Object.fromEntries(snapshot.databaseValues.map(x=>[x.key,x.value])):(snapshot.databaseValues??{});
      return normalizeOperationalDatabase({schema:snapshot.databaseMeta?.schema||'PilotLog Operational Database',schemaVersion:Number(snapshot.databaseMeta?.schemaVersion??1),records:snapshot.databaseRecords,values,updatedAt:snapshot.databaseMeta?.updatedAt||new Date().toISOString()});
    }
    const sections=['flights','roster','duties','trips','expiry','syncLedger','drafts'];
    if(!snapshot||!sections.some(key=>Array.isArray(snapshot[key]))||sections.some(key=>snapshot[key]!=null&&!Array.isArray(snapshot[key])))throw Error('Missing or invalid legacy database sections');
    return migrateLegacyActivities(snapshot);
  }
  async function fallbackSave(database){
    validate(database);
    const text=JSON.stringify(await protect(database,fallbackKey));
    localStorage.setItem(fallbackKey,text);
    if(localStorage.getItem(fallbackKey)!==text)throw Error('Emergency database write could not be verified.');
  }
  async function writeFlightStore(database,{verifiedSnapshot=false}={}){
    const data=verifiedSnapshot?validate(database):normalizeOperationalDatabase(database);
    if(window.PilotLogNative?.isNative){await window.PilotLogNative.writeDatabase(data);return true}
    const plan=planDatabaseWrite(diskBase,data);
    if(plan.kind==='skip')return true;
    if(plan.kind==='journal'){
      await putStore([[journalKey,await protect(plan.journal,journalKey)]]);
      diskBase.hasJournal=true;
      noteMeta(data);
      return true;
    }
    const ciphertext=await protect(data,recordKey);
    await putStore([[recordKey,ciphertext],[recordKey+'.verified',ciphertext]],journalKey?[journalKey]:[]);
    diskBase=captureBase(data,0);
    noteMeta(data);
    return true;
  }
  async function initialize(){
    let stored;
    const fallbackText=localStorage.getItem(fallbackKey);
    const fallback=fallbackText===null?null:validate(await reveal(JSON.parse(fallbackText),fallbackKey));
    try{stored=await readFlightStore()}
    catch(error){
      if(!fallback||error.protectedRead||window.PilotLogNative?.isNative)throw error;
      if(!isEncrypted(JSON.parse(fallbackText)))await fallbackSave(fallback);
      setDatabase(fallback);setStoreReady(false);return fallback;
    }
    if(stored!=null)validate(stored);
    const comparable=window.PilotLogNative?.isNative&&typeof window.PilotLogNative.snapshotDatabase==='function'?window.PilotLogNative.snapshotDatabase()||stored:stored;
    if(comparable&&fallback&&sectionDigest(comparable)!==sectionDigest(fallback)){
      throw Error('Primary and emergency databases differ. Both copies have been retained for recovery.');
    }
    let candidate=stored||fallback||await migrateLegacy();
    if(stored&&!window.PilotLogNative?.isNative){
      const journal=await readWebJournal();
      const matches=journalMatches(journal,0,stored.updatedAt);
      if(matches)candidate=applyDatabaseJournal(stored,journal);
      diskBase=captureBase(stored,0,matches);
    }
    validate(candidate);
    if(stored==null)await writeFlightStore(candidate,{verifiedSnapshot:true});
    setDatabase(candidate);setStoreReady(true);
    if(fallback)localStorage.removeItem(fallbackKey);
    if(!stored&&globalThis.navigator?.storage?.persist)navigator.storage.persist().catch(reportError);
    return candidate;
  }
  async function recoverFromBackup(candidate){
    validate(candidate);
    const fallback=localStorage.getItem(fallbackKey);
    if(fallback!==null){const prior=validate(await reveal(JSON.parse(fallback),fallbackKey));localStorage.setItem(fallbackKey+'_before_restore',JSON.stringify(await protect(prior,fallbackKey)))}
    await writeFlightStore(candidate,{verifiedSnapshot:true});
    if(fallback!==null)localStorage.removeItem(fallbackKey);
  }
  function cancelTimer(){if(timer!==null){clearTimeout(timer);timer=null}}
  async function drain(){
    while(dirty){
      dirty=false;
      try{
        if(getStoreReady())await writeFlightStore(getDatabase(),{verifiedSnapshot:true});
        else await fallbackSave(getDatabase());
      }catch(error){dirty=true;throw error}
    }
    return true;
  }
  function queueFlightPersist(){
    dirty=true;cancelTimer();
    if(installing)return Promise.reject(Error('Database replacement in progress.'));
    if(!active)active=Promise.resolve().then(drain).finally(()=>{active=null});
    return active;
  }
  function scheduleFlightPersist(delay=0){
    dirty=true;
    if(installing)return false;

    if(timer===null)timer=setTimeout(()=>{
      timer=null;queueFlightPersist().catch(reportError);
    },delay);
    return true;
  }
  async function flushFlightStore(){
    if(installing)throw Error('Database replacement in progress.');
    if(dirty||timer!==null)return queueFlightPersist();
    if(active)return active;
    if(!getDatabase())throw Error('Local database not initialized.');
    if(!getStoreReady()&&!localStorage.getItem(fallbackKey))return queueFlightPersist();
    return true;
  }
  function touchOperationalDatabase(){
    if(importStaging)return true;
    const db=getDatabase();
    validate(db);
    db.updatedAt=new Date().toISOString();
    try{markLocalRevision?.()}catch(error){reportError(error)}
    return scheduleFlightPersist();
  }
  async function install(candidate){
    validate(candidate);
    await flushFlightStore();
    if(installing)throw Error('Database replacement in progress.');
    installing=true;
    try{
      if(getStoreReady())await writeFlightStore(candidate,{verifiedSnapshot:true});
      else await fallbackSave(candidate);
      if(dirty)throw Error('Local changes occurred during replacement. Retry.');
      setDatabase(candidate);
    }finally{
      installing=false;
      if(dirty)await queueFlightPersist();
    }
    return candidate;
  }
  return {commitImport,isImportStaging:()=>importStaging,initialize,decodeSnapshot,recoverFromBackup,normalizeOperationalDatabase,install,writeFlightStore,queueFlightPersist,scheduleFlightPersist,flushFlightStore,touchOperationalDatabase};
}
