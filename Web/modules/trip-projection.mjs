/**
 * DISABLED — legacy Layover / trip-projection calc path.
 * Replaced by layover-engine.mjs (LEGO articulation 2026-12).
 * Imports should move to ./layover-engine.mjs. Calling createTripProjection throws.
 */

import {normalizeLayoverSettings, emptyLayoverSettings} from './layover-settings.mjs';

export function emptyLayoverAllowance(){
  return emptyLayoverSettings();
}

/** @deprecated Use normalizeLayoverSettings from layover-engine / layover-settings. */
export function normalizeLayoverAllowance(value){
  return normalizeLayoverSettings(value);
}

export function createTripProjection(){
  throw new Error('LEGACY_LAYOVER_DISABLED: use createLayoverEngine from ./layover-engine.mjs');
}
