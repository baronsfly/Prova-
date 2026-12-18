import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createBundledRosterCatalog,
  findPortalByHost,
  resolveActiveRosterConfig,
  bundledAerolineMapping
} from '../Common/modules/roster-provider-catalog.mjs';
import {ROSTER_PORTAL_HUBS} from '../Common/modules/roster-capture-contract.mjs';

test('RA-02 bundled catalog seeds MAC/ABY/RBG without personal data', () => {
  const catalog = createBundledRosterCatalog();
  assert.equal(catalog.personalData, false);
  assert.equal(catalog.providers.length, 1);
  assert.equal(catalog.providers[0].adapter_key, 'aeroline');
  assert.equal(catalog.providers[0].provider_key, 'aeroline');
  const active = catalog.portals.filter(p => p.active);
  assert.equal(active.length, ROSTER_PORTAL_HUBS.length);
  assert.deepEqual(active.map(p => p.host).sort(), [
    'cesar.airarabia.com',
    'cesaregypt.airarabia.com',
    'cesarmaroc.airarabia.com'
  ].sort());
  assert.ok(catalog.portals.some(p => p.pending && p.portal_key === 'ETD'));
  assert.ok(catalog.proposedTables.includes('nexa_dev_roster_providers'));
  assert.equal(catalog.releases.length, active.length);
  assert.equal(catalog.versions.length, active.length);
});

test('RA-02 resolve by host returns declarative mapping and no session URL junk', () => {
  const catalog = createBundledRosterCatalog();
  const mac = findPortalByHost(catalog, 'cesarmaroc.airarabia.com');
  assert.ok(mac);
  const resolved = resolveActiveRosterConfig(catalog, {host: 'cesarmaroc.airarabia.com', minAppVersion: '18.43'});
  assert.equal(resolved.ok, true);
  assert.equal(resolved.portal.host, 'cesarmaroc.airarabia.com');
  assert.equal(resolved.version.adapter_key, 'aeroline');
  assert.equal(resolved.version.mapping.origin, 'dep');
  assert.equal(resolved.version.activity_mapping.OFF, 'Day Off');
  assert.equal(resolved.release.enabled, true);
  // Pilot start URL stays in portal.start_url locally — resolve payload exposes host+login_path only.
  assert.equal(resolved.portal.login_path, '#/login');
  assert.equal(resolved.portal.start_url, undefined);
});

test('RA-02 distinguishes missing / disabled / incompatible', () => {
  const catalog = createBundledRosterCatalog();
  assert.equal(resolveActiveRosterConfig(catalog, {host: 'unknown.example'}).code, 'not_found');
  assert.equal(resolveActiveRosterConfig(catalog, {host: 'cesarmaroc.airarabia.com', minAppVersion: '18.0'}).code, 'incompatible');
  const mapping = bundledAerolineMapping();
  assert.equal(mapping.rows, 'mainCrewScheduleInfoList');
  assert.equal(mapping.activityMapping.DHD, 'Positioning');
});
