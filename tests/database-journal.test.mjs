import test from 'node:test';
import assert from 'node:assert/strict';
import {IDBFactory} from 'fake-indexeddb';
import {createDatabaseStore} from '../Common/src/storage.mjs';
import {createDatabaseAdapter, createOperationalPersist, emptyOperationalDatabase} from '../Common/modules/operational-persist.mjs';

function archive(count, note){
  const database=emptyOperationalDatabase();
  database.updatedAt='2026-12-06T00:00:00.000Z';
  database.records=Array.from({length:count},(_,index)=>({id:'row-'+index, note, credit:index}));
  database.values={settings:{hours:true}};
  return database;
}

test('one changed entry is journaled and the previous snapshot stays readable', async () => {
  let corrupt='';
  const {files,open}=memoryNativeStore((path,data)=>path===corrupt?'{' : data);
  const store=open();
  const database=archive(200, 'x'.repeat(2000));
  await store.writeDatabase(database);
  const snapshotBytes=files.get('pilotlog/database-1.json').length;
  assert.equal(files.has('pilotlog/journal.json'), false);

  const first={...database, records:database.records.slice(), updatedAt:'2026-12-06T01:00:00.000Z'};
  first.records[0]={...first.records[0], note:'changed'};
  await store.writeDatabase(first);
  const journalBytes=files.get('pilotlog/journal.json').length;
  assert.equal(files.get('pilotlog/database-1.json').length, snapshotBytes);
  assert.ok(journalBytes<snapshotBytes/20, `journal ${journalBytes} snapshot ${snapshotBytes}`);
  assert.equal(JSON.parse(files.get('pilotlog/journal.json')).upserts.length, 1);
  console.log(`one-entry journal ${journalBytes} bytes, full snapshot ${snapshotBytes} bytes`);

  const second={...first, records:first.records.slice(), updatedAt:'2026-12-06T02:00:00.000Z'};
  second.records[1]={...second.records[1], note:'second'};
  second.values={...database.values, settings:{hours:false}};
  await store.writeDatabase(second);
  assert.equal(files.get('pilotlog/database-1.json').length, snapshotBytes);
  let live=await open().readDatabase();
  assert.equal(live.records[0].note, 'changed');
  assert.equal(live.records[1].note, 'second');
  assert.equal(live.records[2].note, database.records[2].note);
  assert.equal(live.values.settings.hours, false);
  assert.equal(live.updatedAt, '2026-12-06T02:00:00.000Z');

  corrupt='pilotlog/journal.json.pending';
  const blocked={...second, records:second.records.slice(), updatedAt:'2026-12-06T03:00:00.000Z'};
  blocked.records[3]={...blocked.records[3], note:'lost'};
  await assert.rejects(store.writeDatabase(blocked), /verification/);
  live=await open().readDatabase();
  assert.equal(live.records[0].note, 'changed');
  assert.equal(live.records[3].note, database.records[3].note);

  const stale=files.get('pilotlog/journal.json');
  const bulk={...live, records:live.records.map((row,index)=>index<80?{...row, note:'bulk'}:row), updatedAt:'2026-12-06T04:00:00.000Z'};
  corrupt='';
  await store.writeDatabase(bulk);
  assert.equal(files.has('pilotlog/journal.json'), false);
  files.set('pilotlog/journal.json', stale);
  const check=open();
  live=await check.readDatabase();
  assert.equal(live.records[0].note, 'bulk');
  assert.equal(live.values.settings.hours, false);
  assert.equal(check.snapshotDatabase().updatedAt, '2026-12-06T04:00:00.000Z');
});

function memoryNativeStore(writeValue=(_path,data)=>data){
  const files=new Map();
  const fs={
    async readFile({path}){if(!files.has(path))throw Error('file not found');return {data:files.get(path)}},
    async writeFile({path,data}){files.set(path,writeValue(path,data))},
    async deleteFile({path}){files.delete(path)},
    async rename({from,to}){files.set(to,files.get(from));files.delete(from)}
  };
  const open=()=>createDatabaseStore(fs,'data','utf8');
  return {files,open};
}

test('an in-place values edit is journaled without rewriting the snapshot', async () => {
  const {files,open}=memoryNativeStore();
  const store=open();
  const database=archive(8, 'plain');
  await store.writeDatabase(database);
  const snapshot=files.get('pilotlog/database-1.json');
  database.values.settings.hours=false;
  database.updatedAt='2026-12-06T05:00:00.000Z';
  await store.writeDatabase(database);
  assert.equal(files.get('pilotlog/database-1.json'), snapshot);
  assert.equal((await open().readDatabase()).values.settings.hours, false);
});

test('indexedDB keeps the encrypted archive and reloads the journaled entry', async t => {
  const mem=new Map();
  t.after(()=>{delete globalThis.window;delete globalThis.localStorage});
  globalThis.indexedDB=new IDBFactory();
  globalThis.window={};
  globalThis.localStorage={getItem:key=>mem.has(key)?mem.get(key):null,setItem:(key,value)=>mem.set(key,String(value)),removeItem:key=>mem.delete(key)};
  const adapter=createDatabaseAdapter({
    ACCOUNT_VAULT_RECORD:'vault', FLIGHT_DB_NAME:'journal-flight-db', FLIGHT_DB_STORE:'records', FLIGHT_DB_RECORD:'pilotlog-database-v1',
    LEGACY_FLIGHT_DB_NAME:'legacy', LEGACY_FLIGHT_DB_STORE:'records', LEGACY_FLIGHT_DB_RECORD:'old'
  });
  let current=emptyOperationalDatabase();
  const persist=createOperationalPersist({
    getDatabase:()=>current, setDatabase:value=>{current=value},
    getStoreReady:()=>true, setStoreReady:()=>{},
    normalizeRecords:rows=>rows, readFlightStore:adapter.readFlightStore, openDatabase:adapter.openFlightStoreDb,
    migrateLegacy:async()=>emptyOperationalDatabase(), markLocalRevision:()=>{}, reportError:()=>{},
    metaKey:'meta', fallbackKey:'fallback', storeName:'records', recordKey:'pilotlog-database-v1'
  });
  await persist.initialize();
  current=archive(40, 'y'.repeat(500));
  persist.touchOperationalDatabase();
  await persist.flushFlightStore();
  const primary=await adapter.readLocalRecord('pilotlog-database-v1');
  current.records=current.records.slice();
  current.records[4]={...current.records[4], credit:77};
  current.replica162={cursor:9,known:{settings:{rev:4,hash:'fixture'}},sent:{},conflicts:{}};
  persist.touchOperationalDatabase();
  await persist.flushFlightStore();
  assert.deepEqual(await adapter.readLocalRecord('pilotlog-database-v1'), primary);
  assert.ok(await adapter.readLocalRecord('pilotlog-database-v1.journal'));
  let reloaded=null;
  const again=createOperationalPersist({
    getDatabase:()=>reloaded, setDatabase:value=>{reloaded=value},
    getStoreReady:()=>false, setStoreReady:()=>{},
    normalizeRecords:rows=>rows, readFlightStore:adapter.readFlightStore, openDatabase:adapter.openFlightStoreDb,
    migrateLegacy:async()=>emptyOperationalDatabase(), markLocalRevision:()=>{}, reportError:()=>{},
    metaKey:'meta', fallbackKey:'fallback', storeName:'records', recordKey:'pilotlog-database-v1'
  });
  reloaded=await again.initialize();
  assert.equal(reloaded.records[4].credit, 77);
  assert.deepEqual(reloaded.replica162,current.replica162);
  assert.equal(reloaded.records[0].credit, 0);
});


test('replica-only saves and removals survive a native restart without rewriting Settings', async () => {
  const {files,open}=memoryNativeStore();
  const store=open();
  const db=archive(8,'fixture');
  db.preSync162={known:{},legacyDirty:false};
  await store.writeDatabase(db);
  const snapshot=files.get('pilotlog/database-1.json');
  db.replica162={cursor:7,known:{settings:{rev:3,hash:'example'}},sent:{},conflicts:{}};
  delete db.preSync162;
  await store.writeDatabase(db);
  assert.equal(files.get('pilotlog/database-1.json'),snapshot);
  assert.equal(JSON.parse(files.get('pilotlog/journal.json')).values,null);
  const reopened=await open().readDatabase();
  assert.deepEqual(reopened.replica162,db.replica162);
  assert.deepEqual(reopened.values,db.values);
  assert.equal(reopened.preSync162,undefined);
});
