import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {protectedFiles} from '../Common/src/protected-files.mjs';
import {createDatabaseStore} from '../Common/src/storage.mjs';
import {browserStore} from '../Common/modules/payslip-archive.mjs';
import {exportPayslips,restoreWithPayslips} from '../Common/modules/backup-documents.mjs';
import {packLogTen,unpackLogTen} from '../Common/modules/local-crypto.mjs';
const reload=label=>import('../Common/modules/local-crypto.mjs?profile='+label);
const data={records:[{id:'retained-id',credit:0,manualFields:{credit:true}}],document:'private-document'};
const req=r=>new Promise((resolve,reject)=>{r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});

test('migration, offline reopen, absent key, authentication and portable restore across independent profiles', async()=>{
  const first=new IDBFactory(),second=new IDBFactory();
  globalThis.indexedDB=first;
  const writer=await reload('A'),sealed=await writer.protect(data,'database');
  assert.ok(!JSON.stringify(sealed).includes(data.document));
  const reopened=await reload('A-reopened');
  assert.deepEqual(await reopened.reveal(sealed,'database'),data);
  await assert.rejects(reopened.reveal(sealed,'vault'));
  const tampered={...sealed,data:(sealed.data.startsWith('A')?'B':'A')+sealed.data.slice(1)};
  await assert.rejects(reopened.reveal(tampered,'database'));
  const keys=await req(first.open('nexa-device-protection'));
  const key=await req(keys.transaction('keys').objectStore('keys').get('local-v1'));
  assert.equal(key.extractable,false);keys.close();
  const backup=await writer.protectBackup(data,'synthetic passphrase');
  globalThis.indexedDB=second;
  const destination=await reload('B');
  await assert.rejects(destination.reveal(sealed,'database'),/key unavailable/);
  await assert.rejects(destination.openBackup(backup,'incorrect'),/Incorrect password/);
  assert.deepEqual(await destination.openBackup(data),data);
  const recovered=await destination.openBackup(backup,'synthetic passphrase');
  const local=await destination.protect(recovered,'database');
  assert.deepEqual(await destination.reveal(local,'database'),data);
  await assert.rejects(destination.reveal(sealed,'database'));
  globalThis.indexedDB=first;
});

test('browser payslips migrate, preserve bytes and roll back additions on failed Core restore', async()=>{
  globalThis.indexedDB=new IDBFactory();
  const store=browserStore(), id='c'.repeat(64);
  const record={id,month:'2026-12',type:'application/pdf',data:btoa('private PDF')};
  const open=indexedDB.open('pilotlog-local-payslips',1);
  open.onupgradeneeded=()=>open.result.createObjectStore('documents',{keyPath:'id'});
  const db=await req(open);await req(db.transaction('documents','readwrite').objectStore('documents').put(record));
  await store.migrate();
  const disk=await req(db.transaction('documents').objectStore('documents').get(id));
  assert.equal(disk.format,'NexA encrypted data');assert.ok(!JSON.stringify(disk).includes(record.data));
  assert.deepEqual(await store.read(id),record);
  assert.deepEqual(await exportPayslips(store,{[id]:'another'},'pilot'),[]);
  const docs=await exportPayslips(store,{[id]:'pilot'},'pilot');
  await store.remove(id);let owners={};
  const restore=operation=>restoreWithPayslips(docs,store,'pilot',()=>owners,value=>{owners=value},operation);
  await assert.rejects(restore(()=>{throw Error('disk full')}),/disk full/);
  assert.deepEqual(await store.list(),[]);assert.deepEqual(owners,{});
  await restore(()=>{});assert.deepEqual(await store.read(id),record);
  assert.deepEqual(owners,{[id]:'pilot'});db.close();
});

test('native disk migration and generation rollover keep only protected payloads', async()=>{
  const files=new Map(),directory='data',encoding='utf8';
  const fs={
    readFile:async({path})=>{if(!files.has(path))throw Error('not found');return {data:files.get(path)}},
    writeFile:async({path,data})=>{files.set(path,data)},
    deleteFile:async({path})=>{if(!files.delete(path))throw Error('not found')},
    rename:async({from,to})=>{if(!files.has(from))throw Error('not found');files.set(to,files.get(from));files.delete(from)}
  };
  const encrypted=protectedFiles(fs,encoding),store=createDatabaseStore(encrypted,directory,encoding);
  const database={schema:'PilotLog Operational Database',schemaVersion:1,records:data.records,values:{doc:data.document}};
  const path='pilotlog/database-1.json';
  files.set(path,JSON.stringify({generation:1,database}));await encrypted.migrate({path,directory,encoding});
  assert.deepEqual(await store.readDatabase(),database);await store.writeDatabase(database);
  await store.writeAccountVault({accounts:{pilot:{database}}});
  assert.ok([...files.keys()].every(name=>name.endsWith('.nexa')));
  assert.ok([...files.values()].every(value=>!value.includes(data.document)));
  assert.deepEqual(await createDatabaseStore(encrypted,directory,encoding).readDatabase(),database);
  assert.deepEqual((await store.readAccountVault()).accounts.pilot.database,database);
});

test('the archive encoding preserves LogTen SQLite and sidecar bytes',async()=>{
  const record={database:new Blob([Uint8Array.of(0,127,255)],{type:'application/x-sqlite3'}),
    originalFiles:{wal:new Blob([Uint8Array.of(255,0)])}};
  const result=unpackLogTen(await packLogTen(record));
  assert.deepEqual(new Uint8Array(await result.database.arrayBuffer()),Uint8Array.of(0,127,255));
  assert.deepEqual(new Uint8Array(await result.originalFiles.wal.arrayBuffer()),Uint8Array.of(255,0));
});

test('a damaged primary blocks startup and leaves the verified emergency copy intact',async()=>{
  const {createDatabaseAdapter,createOperationalPersist,emptyOperationalDatabase}=await import('../Common/modules/operational-persist.mjs');
  globalThis.indexedDB=new IDBFactory();
  const entries=new Map();globalThis.localStorage={setItem:(k,v)=>entries.set(k,v),getItem:k=>entries.get(k)??null};
  globalThis.window={};
  const adapter=createDatabaseAdapter({FLIGHT_DB_NAME:'protection-test',FLIGHT_DB_STORE:'records',FLIGHT_DB_RECORD:'current'});
  let current=emptyOperationalDatabase();current.records=data.records;
  const persist=createOperationalPersist({getDatabase:()=>current,setDatabase:value=>{current=value},setStoreReady(){},
    getStoreReady:()=>true,normalizeRecords:rows=>rows,readFlightStore:adapter.readFlightStore,openDatabase:adapter.openFlightStoreDb,
    storeName:'records',recordKey:'current',fallbackKey:'emergency',metaKey:'meta',migrateLegacy:()=>{throw Error('unexpected initialization')}});
  await persist.writeFlightStore(current);
  const db=await adapter.openFlightStoreDb(),original=await adapter.readLocalRecord('current');
  await req(db.transaction('records','readwrite').objectStore('records').put({...original,data:'AA=='},'current'));
  await assert.rejects(persist.initialize(),/could not be opened/);
  assert.deepEqual((await adapter.readEmergency()).records,data.records);
  await persist.recoverFromBackup(await adapter.readEmergency());
  assert.deepEqual((await adapter.readFlightStore()).records,data.records);
  db.close();delete globalThis.window;delete globalThis.localStorage;
});

test('ensureEmergency skips plaintext or missing primary without aborting open',async()=>{
  const {createDatabaseAdapter,emptyOperationalDatabase}=await import('../Common/modules/operational-persist.mjs');
  const {protect}=await import('../Common/modules/local-crypto.mjs?ensure-emergency');
  globalThis.window={};
  for(const seed of ['missing','plaintext','encrypted']){
    globalThis.indexedDB=new IDBFactory();
    const adapter=createDatabaseAdapter({FLIGHT_DB_NAME:'emergency-test',FLIGHT_DB_STORE:'records',FLIGHT_DB_RECORD:'current'});
    if(seed!=='missing'){
      const value=seed==='encrypted'?await protect(emptyOperationalDatabase(),'current'):emptyOperationalDatabase();
      const db=await adapter.openFlightStoreDb();
      await req(db.transaction('records','readwrite').objectStore('records').put(value,'current'));
      db.close();
    }
    await assert.doesNotReject(()=>adapter.ensureEmergency());
    const verified=await adapter.readLocalRecord('current.verified');
    assert.equal(!!verified,seed==='encrypted');
  }
  delete globalThis.window;
});

test('minting a replacement device key cannot open ciphertext sealed by a prior profile',async()=>{
  globalThis.indexedDB=new IDBFactory();
  const writer=await reload('poison-seed');
  const sealed=await writer.protect(data,'pilotlog-database-v1');
  globalThis.indexedDB=new IDBFactory();
  const next=await reload('poison-open');
  await assert.rejects(next.reveal(sealed,'pilotlog-database-v1'),/key unavailable/);
  // protect() mints a replacement key — sealed data from the prior profile must stay closed.
  await next.protect({ok:true},'unrelated');
  await assert.rejects(next.reveal(sealed,'pilotlog-database-v1'));
});
