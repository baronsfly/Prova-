/**
 * RA-03 — roster configuration: declarative mapping, compatibility, cache.
 *
 * - Accept only declarative fields/transforms already supported.
 * - Never download or execute scripts.
 * - Cache per profile outside the personal operational database.
 * - Online/library miss → keep last valid cache, else bundled integrated profile.
 * - A profile must not overwrite local IDs, revisions, manualFields, credentials,
 *   locks, or deletions (config selects mapping only).
 */

import {
  createBundledRosterCatalog,
  bundledAerolineMapping,
  resolveActiveRosterConfig,
  ROSTER_CATALOG_MIN_APP_VERSION
} from './roster-provider-catalog.mjs';

export const ROSTER_CONFIG_CACHE_KEY = 'nexa_roster_config_cache_v1';

const ALLOWED_MAPPING_KEYS = new Set([
  'origin', 'destination', 'flightNo', 'fleetType',
  'flightLegId', 'crewScheduleBlockId', 'registration'
]);
const ALLOWED_ACTIVITY_CODES = new Set([
  'OFF', 'ALV', 'SLV', 'DHD', 'DHP', 'STBY', 'HSBY', 'SOD', 'MED'
]);
const FORBIDDEN_PROFILE_KEYS = new Set([
  'script', 'scripts', 'code', 'eval', 'module', 'wasm', 'executable',
  'password', 'cookie', 'token', 'credentials', 'manualFields', 'localIds',
  'revisions', 'locks', 'deletions'
]);

function storageGet(storage, key) {
  try {
    const raw = storage?.getItem?.(key);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function storageSet(storage, key, value) {
  if (!storage?.setItem) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Reject any profile that looks executable or tries to override protected local state. */
export function assertDeclarativeProfile(profile) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    return {ok: false, code: 'invalid', message: 'Profile must be a declarative object.'};
  }
  for (const key of Object.keys(profile)) {
    if (FORBIDDEN_PROFILE_KEYS.has(key)) {
      return {ok: false, code: 'forbidden', message: `Profile field not allowed: ${key}`};
    }
  }
  if (profile.adapterKey && profile.adapterKey !== 'aeroline') {
    return {ok: false, code: 'unsupported_adapter', message: `Unknown adapter: ${profile.adapterKey}`};
  }
  if (profile.format && profile.format !== 'json') {
    return {ok: false, code: 'unsupported_format', message: `Unsupported format: ${profile.format}`};
  }
  if (profile.rows && profile.rows !== 'mainCrewScheduleInfoList') {
    return {ok: false, code: 'unsupported_rows', message: `Unsupported rows path: ${profile.rows}`};
  }
  const mapping = profile.mapping || {};
  for (const [from, to] of Object.entries(mapping)) {
    if (!ALLOWED_MAPPING_KEYS.has(from) || typeof to !== 'string' || !to) {
      return {ok: false, code: 'unsupported_mapping', message: `Unsupported mapping: ${from}`};
    }
  }
  const activity = profile.activityMapping || profile.activity_mapping || {};
  for (const [code, dest] of Object.entries(activity)) {
    if (!ALLOWED_ACTIVITY_CODES.has(String(code).toUpperCase()) || typeof dest !== 'string' || !dest) {
      return {ok: false, code: 'unsupported_activity', message: `Unsupported activity mapping: ${code}`};
    }
  }
  // Signature present → structural check only (key rotation / crypto deferred).
  if (profile.signature) {
    if (typeof profile.signature !== 'string' || !profile.key_id) {
      return {ok: false, code: 'bad_signature', message: 'Signed profile requires signature string and key_id.'};
    }
  }
  return {ok: true, code: 'ok'};
}

export function integratedAerolineProfile() {
  const seed = bundledAerolineMapping();
  return {
    adapterKey: seed.adapterKey,
    schemaVersion: seed.schemaVersion,
    format: seed.format,
    rows: seed.rows,
    mapping: {...seed.mapping},
    activityMapping: {...seed.activityMapping},
    source: 'integrated',
    revision: 0,
    signature: '',
    key_id: ''
  };
}

export function profileFromCatalogVersion(version, release) {
  if (!version) return null;
  return {
    adapterKey: version.adapter_key || 'aeroline',
    schemaVersion: version.schema_version || 1,
    format: version.format || 'json',
    rows: version.rows || 'mainCrewScheduleInfoList',
    mapping: {...(version.mapping || {})},
    activityMapping: {...(version.activity_mapping || {})},
    minAppVersion: version.min_app_version || ROSTER_CATALOG_MIN_APP_VERSION,
    source: 'catalog',
    revision: release?.revision || 0,
    version: version.version,
    signature: version.signature || '',
    key_id: version.key_id || ''
  };
}

export function readRosterConfigCache(storage = globalThis.localStorage) {
  const bag = storageGet(storage, ROSTER_CONFIG_CACHE_KEY);
  if (!bag || typeof bag !== 'object' || Array.isArray(bag)) return {profiles: {}};
  const profiles = bag.profiles && typeof bag.profiles === 'object' ? bag.profiles : {};
  return {profiles: {...profiles}, updatedAt: bag.updatedAt || ''};
}

export function writeRosterConfigCache(cache, storage = globalThis.localStorage) {
  const profiles = {};
  for (const [portalKey, profile] of Object.entries(cache?.profiles || {})) {
    if (profile?.disabled) {
      // Explicit disable marker prevails over a prior valid cache (RA-03).
      profiles[portalKey] = {
        source: 'disabled',
        disabled: true,
        cachedAt: profile.cachedAt || new Date().toISOString()
      };
      continue;
    }
    const check = assertDeclarativeProfile(profile);
    if (!check.ok) continue;
    // Never persist secrets / executable payloads.
    profiles[portalKey] = {
      adapterKey: profile.adapterKey,
      schemaVersion: profile.schemaVersion,
      format: profile.format,
      rows: profile.rows,
      mapping: {...(profile.mapping || {})},
      activityMapping: {...(profile.activityMapping || {})},
      minAppVersion: profile.minAppVersion || '',
      source: profile.source || 'cache',
      revision: profile.revision || 0,
      version: profile.version || 0,
      signature: profile.signature || '',
      key_id: profile.key_id || '',
      portalHost: profile.portalHost || '',
      cachedAt: profile.cachedAt || new Date().toISOString()
    };
  }
  const payload = {profiles, updatedAt: new Date().toISOString()};
  storageSet(storage, ROSTER_CONFIG_CACHE_KEY, payload);
  return payload;
}

/**
 * Replace cache entry only after a complete accepted profile read.
 * Revocation: if knownDisabled is true, keep disable marker over stale cache.
 */
export function rememberRosterProfile(portalKey, profile, storage = globalThis.localStorage, {knownDisabled = false} = {}) {
  const key = String(portalKey || '').trim();
  if (!key) return readRosterConfigCache(storage);
  const cache = readRosterConfigCache(storage);
  if (knownDisabled) {
    cache.profiles[key] = {
      ...integratedAerolineProfile(),
      source: 'disabled',
      disabled: true,
      cachedAt: new Date().toISOString()
    };
    return writeRosterConfigCache(cache, storage);
  }
  const check = assertDeclarativeProfile(profile);
  if (!check.ok) return cache;
  cache.profiles[key] = {...profile, cachedAt: new Date().toISOString()};
  return writeRosterConfigCache(cache, storage);
}

/**
 * Choose profile for host: catalog (if available) → cache → integrated fallback.
 * Distinguishes network miss vs incompatible vs explicit disable.
 */
export function selectRosterProfile({
  host,
  portalKey,
  catalog = createBundledRosterCatalog(),
  storage = globalThis.localStorage,
  minAppVersion = ROSTER_CATALOG_MIN_APP_VERSION,
  libraryAvailable = true,
  libraryError = null
} = {}) {
  const cache = readRosterConfigCache(storage);
  const cached = (portalKey && cache.profiles[portalKey]) || null;

  if (cached?.disabled) {
    return {ok: false, code: 'disabled', profile: null, cached, message: 'Roster configuration disabled for this portal.'};
  }

  if (libraryAvailable && host) {
    const resolved = resolveActiveRosterConfig(catalog, {host, minAppVersion});
    if (resolved.code === 'disabled') {
      if (portalKey) rememberRosterProfile(portalKey, null, storage, {knownDisabled: true});
      return {ok: false, code: 'disabled', profile: null, message: 'Roster import is not configured for this airline.'};
    }
    if (resolved.code === 'incompatible') {
      return {ok: false, code: 'incompatible', profile: cached || integratedAerolineProfile(), message: 'Roster configuration requires a newer NexA build.'};
    }
    if (resolved.ok) {
      const profile = profileFromCatalogVersion(resolved.version, resolved.release);
      profile.portalHost = resolved.portal.host;
      const check = assertDeclarativeProfile(profile);
      if (!check.ok) {
        return {ok: false, code: check.code, profile: cached || integratedAerolineProfile(), message: check.message};
      }
      if (portalKey || resolved.portal.portal_key) {
        rememberRosterProfile(portalKey || resolved.portal.portal_key, profile, storage);
      }
      return {ok: true, code: 'ok', profile, source: 'catalog'};
    }
  }

  if (!libraryAvailable) {
    if (cached && assertDeclarativeProfile(cached).ok && !cached.disabled) {
      return {ok: true, code: 'ok', profile: cached, source: 'cache', libraryError};
    }
    return {
      ok: true,
      code: 'ok',
      profile: integratedAerolineProfile(),
      source: 'integrated',
      libraryError: libraryError || 'library_unavailable'
    };
  }

  if (cached && assertDeclarativeProfile(cached).ok) {
    return {ok: true, code: 'ok', profile: cached, source: 'cache'};
  }

  return {ok: true, code: 'ok', profile: integratedAerolineProfile(), source: 'integrated'};
}

/**
 * Apply declarative activity code → duty label using a validated profile.
 * Date conversion, training, and identity remain in the AeroLINE reader.
 */
export function mapActivityCode(profile, code) {
  const check = assertDeclarativeProfile(profile || integratedAerolineProfile());
  const safe = check.ok ? profile : integratedAerolineProfile();
  const map = safe.activityMapping || {};
  const key = String(code || '').toUpperCase();
  return map[key] || null;
}
