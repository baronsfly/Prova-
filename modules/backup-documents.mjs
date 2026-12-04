// The archive stores payslips separately from Core. Bind the exported bytes to their
// digest; the document ID may identify the original image before optional compression.
import {fromBase64} from './local-crypto.mjs';
async function checksum(data){
  const hash=await crypto.subtle.digest('SHA-256',fromBase64(data));
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
export async function exportPayslips(store,owners,owner){
  const result=[];
  for(const {id} of await store.list()){
    if((owners[id]||'')!==owner)continue;
    const record=await store.read(id);
    result.push({record,sha256:await checksum(record.data)});
  }
  return result;
}
export async function restoreWithPayslips(documents,store,owner,getOwners,setOwners,restore){
  if(!Array.isArray(documents))throw Error('Invalid payslip archive.');
  const originals=getOwners(),added=[], seen=new Set();
  for(const {record,sha256} of documents){
    if(!/^[a-f0-9]{64}$/.test(record?.id)||seen.has(record.id)||
       !/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month)||
       !['application/pdf','image/jpeg','image/png','image/webp'].includes(record.type)||
       !record.data||await checksum(record.data)!==sha256)throw Error('Invalid payslip in backup.');
    if(originals[record.id]&&originals[record.id]!==owner)throw Error('Payslip belongs to another local account.');
    seen.add(record.id);
  }
  let changedOwners=false;
  try{
    if(owner&&documents.length){
      setOwners({...originals,...Object.fromEntries(documents.map(({record})=>[record.id,owner]))});
      changedOwners=true;
    }
    for(const {record,sha256} of documents){
      const saved=await store.save(record);
      if(!saved.duplicate)added.push(record.id);
      if(await checksum((await store.read(record.id)).data)!==sha256)throw Error('Conflicting local payslip.');
    }
    await restore();
  }catch(error){
    for(const id of added)await store.remove(id);
    if(changedOwners)setOwners(originals);
    throw error;
  }
}
