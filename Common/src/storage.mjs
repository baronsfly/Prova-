// Two independent generations prevent an interrupted write from losing the prior database.
// A later entry edit is stored in the journal. The full snapshot stays in place.
import {applyDatabaseJournal,captureBase,journalMatches,planDatabaseWrite} from '../modules/database-journal.mjs';

export function createDatabaseStore(fs, directory, encoding) {
  let generation=0, base=null, openedSnapshot=null;
  const path=n=>`pilotlog/database-${n}.json`;
  const journalPath='pilotlog/journal.json';
  const valid=db=>db?.schema==='PilotLog Operational Database'&&Number(db.schemaVersion)===1&&Array.isArray(db.records)&&db.values&&typeof db.values==='object'&&!Array.isArray(db.values)&&db.records.every(row=>row&&typeof row==='object'&&!Array.isArray(row));
  async function readDatabase(){
    const candidates=[];let damaged=false;
    for(let slot=0;slot<2;slot++){
      let text;
      try{text=(await fs.readFile({path:path(slot),directory,encoding})).data}
      catch(error){
        // Check the directory rather than treating all native IO errors as "no data".
        if(error.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(error.message||''))continue;
        throw error;
      }
      try{const item=JSON.parse(text);if(!Number.isSafeInteger(item.generation)||item.generation<1||!valid(item.database))throw Error('Invalid database');candidates.push(item)}catch{damaged=true}
    }
    candidates.sort((a,b)=>b.generation-a.generation);
    if(candidates.length){
      generation=candidates[0].generation;
      const snapshot=candidates[0].database;
      openedSnapshot=snapshot;
      const journal=await readJournal();
      const matches=journalMatches(journal,generation,snapshot.updatedAt);
      const live=matches?applyDatabaseJournal(snapshot,journal):snapshot;
      base=captureBase(snapshot,generation,matches);
      return live;
    }
    if(damaged)throw Error('Archivio locale non leggibile. Ripristinare un backup prima di continuare.');
    return null;
  }
  async function readText(target){
    try{return (await fs.readFile({path:target,directory,encoding})).data}
    catch(error){if(missing(error))return null;throw error}
  }
  async function readJournal(){
    const text=await readText(journalPath);
    const source=text==null?await readText(journalPath+'.pending'):text;
    if(source==null)return null;
    try{return JSON.parse(source)}catch{
      if(text==null)return null;
      throw Error('Il giornale locale non è leggibile. Lo snapshot precedente è stato conservato.');
    }
  }
  async function deleteJournal(){
    for(const target of [journalPath,journalPath+'.pending']){
      try{await fs.deleteFile({path:target,directory})}catch(error){if(!missing(error))throw error}
    }
  }
  function remember(database,slot){base=captureBase(database,slot)}
  async function writeSnapshot(database){
    const next=generation+1;
    await writeVerified(path(next%2),JSON.stringify({generation:next,database}));
    generation=next;
    remember(database,generation);
    await deleteJournal();
  }
  async function writeDatabase(database){
    if(!valid(database))throw Error('Invalid PilotLog database');
    const plan=planDatabaseWrite(base,database);
    if(plan.kind==='skip')return;
    if(plan.kind==='journal'){
      await writeVerified(journalPath,JSON.stringify(plan.journal));
      base.hasJournal=true;
      return;
    }
    await writeSnapshot(database);
  }
  async function writeVerified(target,data){
    const pending=target+'.pending';
    await fs.writeFile({path:pending,directory,encoding,recursive:true,data});
    if((await fs.readFile({path:pending,directory,encoding})).data!==data)throw Error('Local write verification failed.');
    // The other database generation or vault copy remains readable throughout promotion.
    try{await fs.deleteFile({path:target,directory})}catch(error){if(!missing(error))throw error}
    await fs.rename({from:pending,to:target,directory,toDirectory:directory});
  }
  const vaultPath='pilotlog/account-vault.json';
  const previousVault=vaultPath+'.previous';
  function missing(error){
    return error.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(error.message||'');
  }
  async function readVaultFile(target){
    let data;
    try{data=(await fs.readFile({path:target,directory,encoding})).data}
    catch(error){if(missing(error))return null;throw error}
    const vault=JSON.parse(data);
    if(!vault?.accounts||typeof vault.accounts!=='object'||Array.isArray(vault.accounts))throw new SyntaxError('Invalid account vault');
    return vault;
  }
  async function readAccountVault(){
    try{
      const current=await readVaultFile(vaultPath);
      if(current)return current;
    }catch(error){
      if(!(error instanceof SyntaxError))throw error;
      const previous=await readVaultFile(previousVault);
      if(!previous)throw error;
      return previous;
    }
    return await readVaultFile(previousVault)||{accounts:{}};
  }
  async function writeAccountVault(vault){
    if(!vault?.accounts||typeof vault.accounts!=='object'||Array.isArray(vault.accounts))throw Error('Invalid account vault');
    let current;
    try{current=await readVaultFile(vaultPath)}
    catch(error){if(!(error instanceof SyntaxError)||!await readVaultFile(previousVault))throw error}
    if(current)await writeVerified(previousVault,JSON.stringify(current));
    await writeVerified(vaultPath,JSON.stringify(vault));
  }
  async function clearDatabase(){
    for(const target of [path(0),path(1),journalPath,vaultPath,previousVault].flatMap(name=>[name,name+'.pending'])){
      try{await fs.deleteFile({path:target,directory})}catch(error){if(!missing(error))throw error}
    }
    generation=0;base=null;openedSnapshot=null;
  }
  return {readDatabase,writeDatabase,clearDatabase,readAccountVault,writeAccountVault,snapshotDatabase:()=>openedSnapshot};
}
