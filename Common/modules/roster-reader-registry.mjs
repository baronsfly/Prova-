/**
 * RA-01 — local reader registry. Select an offline-capable roster reader by adapterKey.
 * AeroLINE is the first (and currently only) built-in reader. No online config required.
 * Readers interpret only; capture / confirm / Core write stay outside this module.
 */
import {createAerolineRoster} from './aeroline-roster.mjs';

const READERS = Object.freeze({
  aeroline: Object.freeze({
    adapterKey: 'aeroline',
    label: 'AeroLINE',
    format: 'json',
    rowsPath: 'mainCrewScheduleInfoList',
    requiresOnlineConfig: false,
    create: createAerolineRoster
  })
});

export function listRosterReaders() {
  return Object.values(READERS).map(reader => ({
    adapterKey: reader.adapterKey,
    label: reader.label,
    format: reader.format,
    rowsPath: reader.rowsPath,
    requiresOnlineConfig: reader.requiresOnlineConfig === true
  }));
}

export function getRosterReaderDescriptor(adapterKey) {
  const key = String(adapterKey || '').trim();
  return READERS[key] || null;
}

/**
 * Select a known reader factory. Throws for unknown adapterKey (do not invent).
 */
export function selectRosterReader(adapterKey) {
  const descriptor = getRosterReaderDescriptor(adapterKey);
  if (!descriptor) {
    throw new Error(`Roster reader not available: ${adapterKey || '(empty)'}`);
  }
  return descriptor;
}

/** Convenience: build the AeroLINE reader with the same factory deps as the app. */
export function createRegisteredRosterReader(adapterKey, deps) {
  const descriptor = selectRosterReader(adapterKey);
  return descriptor.create(deps);
}

export const DEFAULT_ROSTER_ADAPTER_KEY = 'aeroline';
