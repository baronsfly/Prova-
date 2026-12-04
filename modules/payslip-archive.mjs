import {protect,reveal,migrateStore} from './local-crypto.mjs';
// Browser fallback has its own archive, outside the operational database and its backups.
export function browserStore(){
  async function open(){return new Promise((resolve,reject)=>{
    const q=indexedDB.open('pilotlog-local-payslips',1);
    q.onupgradeneeded=()=>q.result.createObjectStore('documents',{keyPath:'id'});
    q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
  })}
  async function action(mode,fn){const db=await open();try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('documents',mode);let result;fn(tx.objectStore('documents'),x=>{result=x});
    tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Save interrupted'));
  })}finally{db.close()}}
  const purpose=id=>'payslip/'+id;
  const read=async id=>reveal(await action('readonly',(s,done)=>{s.get(id).onsuccess=e=>done(e.target.result)}),purpose(id));
  return {read,
    migrate:async()=>{const db=await open();try{await migrateStore(db,'documents',purpose)}finally{db.close()}},
    list:async()=>{
      const ids=await action('readonly',(s,done)=>{s.getAllKeys().onsuccess=e=>done(e.target.result)});
      const result=[];
      for(const id of ids){const record=await read(id);if(record){const {data,...meta}=record;result.push(meta)}}
      return result;
    },
    save:async r=>{
      const encrypted={...await protect(r,purpose(r.id)),id:r.id};
      const previous=await action('readwrite',(s,done)=>{s.get(r.id).onsuccess=e=>{const old=e.target.result;if(!old)s.add(encrypted);done(old)}});
      return {duplicate:!!previous,record:previous?await reveal(previous,purpose(r.id)):r};
    },
    remove:id=>action('readwrite',s=>s.delete(id))};
}
