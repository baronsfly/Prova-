import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertDeclarativeProfile,
  integratedAerolineProfile,
  rememberRosterProfile,
  readRosterConfigCache,
  selectRosterProfile,
  mapActivityCode,
  ROSTER_CONFIG_CACHE_KEY
} from '../Common/modules/roster-config-cache.mjs';

function memoryStorage(seed = {}) {
  const bag = {...seed};
  return {
    getItem(key) { return Object.hasOwn(bag, key) ? bag[key] : null; },
    setItem(key, value) { bag[key] = String(value); },
    removeItem(key) { delete bag[key]; },
    _bag: bag
  };
}

test('RA-03 rejects executable / forbidden profile fields', () => {
  assert.equal(assertDeclarativeProfile({adapterKey: 'aeroline', script: 'alert(1)'}).code, 'forbidden');
  assert.equal(assertDeclarativeProfile({adapterKey: 'aeroline', mapping: {origin: 'dep'}, password: 'x'}).code, 'forbidden');
  assert.equal(assertDeclarativeProfile(integratedAerolineProfile()).ok, true);
});

test('RA-03 cache lives outside personal DB key and falls back offline', () => {
  const storage = memoryStorage();
  const integrated = integratedAerolineProfile();
  rememberRosterProfile('aeroline-mac', {...integrated, source: 'catalog', revision: 1}, storage);
  const cache = readRosterConfigCache(storage);
  assert.ok(cache.profiles['aeroline-mac']);
  assert.ok(storage._bag[ROSTER_CONFIG_CACHE_KEY]);

  const offline = selectRosterProfile({
    host: 'cesarmaroc.airarabia.com',
    portalKey: 'aeroline-mac',
    storage,
    libraryAvailable: false,
    libraryError: 'network'
  });
  assert.equal(offline.ok, true);
  assert.equal(offline.source, 'cache');
  assert.equal(offline.profile.revision, 1);

  const empty = selectRosterProfile({
    host: 'unknown.example',
    portalKey: 'missing',
    storage: memoryStorage(),
    libraryAvailable: false
  });
  assert.equal(empty.source, 'integrated');
  assert.equal(mapActivityCode(empty.profile, 'OFF'), 'Day Off');
});

test('RA-03 catalog selection remembers declarative profile; disable wins over cache', () => {
  const storage = memoryStorage();
  const selected = selectRosterProfile({
    host: 'cesar.airarabia.com',
    portalKey: 'aeroline-aby',
    storage,
    libraryAvailable: true,
    minAppVersion: '18.44'
  });
  assert.equal(selected.ok, true);
  assert.equal(selected.source, 'catalog');
  assert.equal(selected.profile.adapterKey, 'aeroline');
  assert.equal(selected.profile.mapping.destination, 'arr');

  rememberRosterProfile('aeroline-aby', null, storage, {knownDisabled: true});
  const disabled = selectRosterProfile({
    host: 'cesar.airarabia.com',
    portalKey: 'aeroline-aby',
    storage,
    libraryAvailable: false
  });
  assert.equal(disabled.code, 'disabled');
});
