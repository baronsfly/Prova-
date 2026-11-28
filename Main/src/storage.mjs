// Two independent generations prevent an interrupted write from losing the prior database.
export function createDatabaseStore(fs, directory, encoding) {
  let generation=0;
  const path=n=>`pilotlog/database-${n}.json`;
  const valid=db=>db?.schema==='PilotLog Operational Database'&&db.schemaVersion===1&&Array.isArray(db.records)&&db.values&&typeof db.values==='object';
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
    if(candidates.length){generation=candidates[0].generation;return candidates[0].database}
    if(damaged)throw Error('Archivio locale non leggibile. Ripristinare un backup prima di continuare.');
    return null;
  }
  async function writeDatabase(database){
    if(!valid(database))throw Error('Invalid PilotLog database');
    const next=generation+1;
    await fs.writeFile({path:path(next%2),directory,encoding,recursive:true,data:JSON.stringify({generation:next,database})});
    generation=next;
  }
  const vaultPath='pilotlog/account-vault.json';
  async function readAccountVault(){
    let text;
    try{text=(await fs.readFile({path:vaultPath,directory,encoding})).data}
    catch(error){
      if(error.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(error.message||''))return {accounts:{}};
      throw error;
    }
    const item=JSON.parse(text);
    if(!item||typeof item.accounts!=='object'||Array.isArray(item.accounts))throw Error('Invalid account vault');
    return item;
  }
  async function writeAccountVault(vault){
    if(!vault||typeof vault.accounts!=='object'||Array.isArray(vault.accounts))throw Error('Invalid account vault');
    await fs.writeFile({path:vaultPath,directory,encoding,recursive:true,data:JSON.stringify(vault)});
  }
  async function clearDatabase(){
    for(let slot=0;slot<2;slot++)try{await fs.deleteFile({path:path(slot),directory})}catch(e){if(e.code!=='OS-PLUG-FILE-0008'&&!/does not exist|not found|no such file/i.test(e.message||''))throw e}
    try{await fs.deleteFile({path:vaultPath,directory})}catch(e){if(e.code!=='OS-PLUG-FILE-0008'&&!/does not exist|not found|no such file/i.test(e.message||''))throw e}
    generation=0;
  }
  return {readDatabase,writeDatabase,clearDatabase,readAccountVault,writeAccountVault};
}
