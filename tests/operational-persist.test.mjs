import test from 'node:test';
import assert from 'node:assert/strict';
import {createOperationalPersist, emptyOperationalDatabase} from '../Common/modules/operational-persist.mjs';
import {createDatabaseStore} from '../Common/src/storage.mjs';

test('a failed replacement retains the open database and a failed save can be retried', async t => {
  let current = emptyOperationalDatabase();
  current.records = [{id:'manual', credit:0}];
  const original = current;
  const writes = [];
  let failure = true;
  t.after(() => {delete globalThis.window});
  globalThis.window = {PilotLogNative:{isNative:true, async writeDatabase(database) {
    if (failure) throw Error('device full');
    writes.push(structuredClone(database));
  }}};
  const persist = createOperationalPersist({
    getDatabase:() => current, setDatabase:value => {current=value},
    getStoreReady:() => true, isImportStaging:() => false,
    markLocalRevision:() => {throw Error('sync unavailable')},
    reportError:() => {}
  });
  await assert.rejects(persist.install(emptyOperationalDatabase()), /device full/);
  assert.equal(current, original);
  persist.touchOperationalDatabase();
  await assert.rejects(persist.flushFlightStore(), /device full/);
  failure = false;
  await persist.flushFlightStore();
  assert.deepEqual(writes.map(db => db.records), [[{id:'manual', credit:0}]]);
});

test('the native database and account vault retain the prior readable copy on a truncated write', async () => {
  const files = new Map();
  let corrupt = '';
  const fs = {
    async readFile({path}) {
      if (!files.has(path)) throw Error('file not found');
      return {data:files.get(path)};
    },
    async writeFile({path,data}) {files.set(path, path === corrupt ? '{' : data)},
    async deleteFile({path}) {files.delete(path)},
    async rename({from,to}) {files.set(to,files.get(from));files.delete(from)}
  };
  const open = () => createDatabaseStore(fs, 'data', 'utf8');
  const store = open(), database = emptyOperationalDatabase();
  database.records = [{id:'manual',credit:0}];
  await store.writeDatabase(database);
  corrupt = 'pilotlog/database-0.json.pending';
  await assert.rejects(store.writeDatabase(emptyOperationalDatabase()), /verification/);
  assert.deepEqual(await open().readDatabase(), database);
  const vault = {accounts:{pilot:{database}}};
  await store.writeAccountVault(vault);
  corrupt = 'pilotlog/account-vault.json.pending';
  await assert.rejects(store.writeAccountVault({accounts:{}}), /verification/);
  assert.deepEqual(await open().readAccountVault(), vault);
});

test('a save during an active write drains the newer revision before flush resolves', async t => {
  const db = emptyOperationalDatabase(), writes = [];
  let release, signal;
  const started = new Promise(resolve => {signal=resolve});
  t.after(() => {delete globalThis.window});
  globalThis.window = {PilotLogNative:{isNative:true, async writeDatabase(value) {
    writes.push(structuredClone(value.records));
    if (writes.length === 1) {
      signal();
      await new Promise(resolve => {release=resolve});
    }
  }}};
  const persist = createOperationalPersist({getStoreReady:()=>true,getDatabase:()=>db});
  const first = persist.queueFlightPersist();
  await started;
  db.records = [{id:'later',credit:0}];
  const second = persist.queueFlightPersist();
  release();
  await Promise.all([first,second,persist.flushFlightStore()]);
  assert.deepEqual(writes,[[],[{id:'later',credit:0}]]);
});
