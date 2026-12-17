/**
 * RA-02 — client-side roster provider catalog (bundled / in-memory).
 *
 * Mirrors the proposed nexa_dev_roster_* shapes for local use only.
 * Does NOT apply SQL, touch Sync personal tables, or store personal roster /
 * credentials / cookies / tokens. Pilots read published configs; admins are
 * out of band (RA-05). Production project undecided — no remote writes here.
 *
 * Proposed server tables (documentation only — not applied):
 *   nexa_dev_roster_providers | portals | versions | releases
 */

import {ROSTER_PORTAL_HUBS, ROSTER_PORTAL_PENDING, portalUrl} from './roster-capture-contract.mjs';

const SCHEMA_VERSION = 1;
const MIN_APP_VERSION = '18.43';

function uuidFromKey(key) {
  // Deterministic local id — not a server UUID. Stable across builds for seeds.
  const raw = String(key || '');
  let h1 = 0x811c9dc5, h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (c + i), 0x01000193) >>> 0;
  }
  const hex = (n, w) => n.toString(16).padStart(w, '0');
  return `${hex(h1, 8)}-${hex(h2 & 0xffff, 4)}-4${hex((h2 >>> 16) & 0x0fff, 3)}-a${hex((h1 >>> 16) & 0x0fff, 3)}-${hex(h1, 8)}${hex(h2 & 0xffff, 4)}`;
}

function parseHub(url) {
  const u = portalUrl(url);
  return {
    host: u.host,
    loginPath: u.hash || '/#/login'
  };
}

/** Built-in AeroLINE provider (first model). */
export function bundledAerolineProvider() {
  return {
    id: uuidFromKey('provider:aeroline'),
    provider_key: 'aeroline',
    name: 'AeroLINE',
    adapter_key: 'aeroline',
    active: true
  };
}

/**
 * First catalog: MAC / ABY / RBG from local hub URLs (card table).
 * ETD / UAE remain pending — no unpublished profiles.
 */
export function bundledAerolinePortals(provider = bundledAerolineProvider()) {
  return ROSTER_PORTAL_HUBS.map(hub => {
    const {host, loginPath} = parseHub(hub.url);
    const icao = hub.id.replace(/^aeroline-/i, '').toUpperCase();
    return {
      id: uuidFromKey(`portal:${hub.id}`),
      provider_id: provider.id,
      portal_key: hub.id,
      airline_name: hub.label,
      icao_code: icao,
      host,
      login_path: loginPath,
      start_url: hub.url,
      active: true
    };
  });
}

export function bundledPendingPortals(provider = bundledAerolineProvider()) {
  // Pending airlines: catalog stubs without a confirmed reader / published version.
  return ROSTER_PORTAL_PENDING.map(item => ({
    id: uuidFromKey(`portal-pending:${item.id}`),
    provider_id: provider.id,
    portal_key: item.id,
    airline_name: item.label,
    icao_code: item.id,
    host: '',
    login_path: '',
    start_url: '',
    active: false,
    pending: true
  }));
}

/** Default declarative mapping seed (AeroLINE). Date/training/identity stay in reader. */
export function bundledAerolineMapping() {
  return {
    adapterKey: 'aeroline',
    schemaVersion: SCHEMA_VERSION,
    format: 'json',
    rows: 'mainCrewScheduleInfoList',
    mapping: {
      origin: 'dep',
      destination: 'arr',
      flightNo: 'flightNo',
      fleetType: 'type',
      flightLegId: 'aerolineFlightLegId',
      crewScheduleBlockId: 'aerolineBlockId'
    },
    activityMapping: {
      OFF: 'Day Off',
      ALV: 'Annual Leave',
      SLV: 'Sick Leave',
      DHD: 'Positioning',
      DHP: 'Positioning',
      STBY: 'Standby',
      HSBY: 'Standby',
      SOD: 'Ground Duty / Office Duty',
      MED: 'Duty'
    }
  };
}

export function bundledAerolineVersions(portals = bundledAerolinePortals()) {
  const mapping = bundledAerolineMapping();
  return portals.filter(p => p.active).map((portal, index) => ({
    id: uuidFromKey(`version:${portal.portal_key}:1`),
    portal_id: portal.id,
    version: 1,
    schema_version: SCHEMA_VERSION,
    min_app_version: MIN_APP_VERSION,
    format: 'json',
    mapping: mapping.mapping,
    activity_mapping: mapping.activityMapping,
    adapter_key: mapping.adapterKey,
    rows: mapping.rows,
    // Signature / key_id reserved for RA-03 — empty until signing is decided.
    signature: '',
    key_id: '',
    created_at: '2026-12-16T00:00:00.000Z',
    published_at: '2026-12-16T00:00:00.000Z',
    immutable: true,
    ordinal: index + 1
  }));
}

export function bundledAerolineReleases(portals = bundledAerolinePortals(), versions = bundledAerolineVersions(portals)) {
  const byPortal = new Map(versions.map(v => [v.portal_id, v]));
  return portals.filter(p => p.active).map(portal => {
    const version = byPortal.get(portal.id);
    return {
      portal_id: portal.id,
      version_id: version.id,
      revision: 1,
      enabled: true,
      updated_at: version.published_at
    };
  });
}

/** Full local catalog snapshot (no personal data). */
export function createBundledRosterCatalog() {
  const provider = bundledAerolineProvider();
  const portals = bundledAerolinePortals(provider);
  const pending = bundledPendingPortals(provider);
  const versions = bundledAerolineVersions(portals);
  const releases = bundledAerolineReleases(portals, versions);
  return {
    schema: 'nexa_dev_roster_catalog_local',
    schemaVersion: SCHEMA_VERSION,
    // Proposed remote object prefix — documentation only.
    proposedTables: [
      'nexa_dev_roster_providers',
      'nexa_dev_roster_portals',
      'nexa_dev_roster_versions',
      'nexa_dev_roster_releases'
    ],
    providers: [provider],
    portals: [...portals, ...pending],
    versions,
    releases,
    // No personal roster / credential / cookie / token fields ever.
    personalData: false
  };
}

export function findPortalByHost(catalog, host) {
  const h = String(host || '').toLowerCase();
  return (catalog?.portals || []).find(p => p.active && String(p.host || '').toLowerCase() === h) || null;
}

export function findPortalByStartUrl(catalog, url) {
  try {
    const u = portalUrl(url);
    return (catalog?.portals || []).find(p => p.active && p.start_url === u.href)
      || findPortalByHost(catalog, u.host);
  } catch {
    return null;
  }
}

export function activeReleaseForPortal(catalog, portalId) {
  const release = (catalog?.releases || []).find(r => r.portal_id === portalId && r.enabled);
  if (!release) return null;
  const version = (catalog?.versions || []).find(v => v.id === release.version_id && v.portal_id === portalId);
  if (!version) return null;
  return {release, version};
}

/**
 * Read-compatible active config for host + client capability.
 * Does not send full URLs with query/fragments reserved for the pilot session.
 */
function appVersionParts(v) {
  return String(v || '0').split('.').map(part => Number(part) || 0);
}
function appVersionLess(a, b) {
  const x = appVersionParts(a), y = appVersionParts(b);
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d < 0) return true;
    if (d > 0) return false;
  }
  return false;
}

export function resolveActiveRosterConfig(catalog, {host, minAppVersion = MIN_APP_VERSION} = {}) {
  const portal = findPortalByHost(catalog, host);
  if (!portal) return {ok: false, code: 'not_found'};
  if (!portal.active) return {ok: false, code: 'disabled', portal};
  const pair = activeReleaseForPortal(catalog, portal.id);
  if (!pair) return {ok: false, code: 'disabled', portal};
  if (appVersionLess(minAppVersion, pair.version.min_app_version)) {
    return {ok: false, code: 'incompatible', portal, version: pair.version, release: pair.release};
  }
  return {
    ok: true,
    code: 'ok',
    portal: {
      id: portal.id,
      portal_key: portal.portal_key,
      airline_name: portal.airline_name,
      icao_code: portal.icao_code,
      host: portal.host,
      login_path: portal.login_path,
      adapter_key: catalog.providers.find(p => p.id === portal.provider_id)?.adapter_key || 'aeroline'
    },
    version: {
      id: pair.version.id,
      version: pair.version.version,
      schema_version: pair.version.schema_version,
      format: pair.version.format,
      mapping: pair.version.mapping,
      activity_mapping: pair.version.activity_mapping,
      adapter_key: pair.version.adapter_key,
      rows: pair.version.rows,
      min_app_version: pair.version.min_app_version
    },
    release: {
      revision: pair.release.revision,
      enabled: pair.release.enabled
    }
  };
}

export const ROSTER_CATALOG_MIN_APP_VERSION = MIN_APP_VERSION;
export const ROSTER_CATALOG_SCHEMA_VERSION = SCHEMA_VERSION;
