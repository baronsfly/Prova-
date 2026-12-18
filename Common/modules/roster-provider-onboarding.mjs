/**
 * RA-05 — progressive provider registration scaffolding.
 *
 * Codifies the agreed procedure for adding airlines when customers arrive.
 * No admin panel (still to approve). No new formats confirmed from the
 * speculative AIMS/Jeppesen/… list. Pending ETD/UAE stay without a reader.
 */

import {listRosterReaders, getRosterReaderDescriptor} from './roster-reader-registry.mjs';
import {createBundledRosterCatalog, findPortalByHost} from './roster-provider-catalog.mjs';
import {assertDeclarativeProfile, integratedAerolineProfile} from './roster-config-cache.mjs';

/** Ordered checklist from the RA-05 card — documentation as data. */
export const ROSTER_PROVIDER_ONBOARDING_STEPS = Object.freeze([
  Object.freeze({
    id: 'authorized-sample',
    title: 'Acquire an authorized anonymized sample',
    requires: [],
    forbid: Object.freeze(['login', 'cookie', 'real names', 'personal numbers', 'session data'])
  }),
  Object.freeze({
    id: 'format-analysis',
    title: 'Identify format, coverage, timezone, stable identities, codes, absent data',
    requires: Object.freeze(['authorized-sample']),
    note: 'Do not infer the system from the airline name alone.'
  }),
  Object.freeze({
    id: 'reader-reuse-or-propose',
    title: 'Reuse a compatible reader or propose a new in-app capability',
    requires: Object.freeze(['format-analysis'])
  }),
  Object.freeze({
    id: 'draft-mapping',
    title: 'Draft mapping toward the common roster format',
    requires: Object.freeze(['reader-reuse-or-propose'])
  }),
  Object.freeze({
    id: 'separate-approval',
    title: 'After separate approval, publish a signed configuration',
    requires: Object.freeze(['draft-mapping']),
    note: 'Keep a previous version restorable (release revision → prior version).'
  })
]);

/** Speculative formats — evaluate per case; none confirmed by this card. */
export const ROSTER_PROVIDER_CANDIDATE_SYSTEMS = Object.freeze([
  'AIMS', 'Jeppesen', 'NetLine', 'CrewLink', 'XML', 'HTML', 'PDF', 'CSV', 'ICS', 'OCR'
]);

export function listOnboardingSteps() {
  return ROSTER_PROVIDER_ONBOARDING_STEPS.map(step => ({...step, requires: [...step.requires], forbid: step.forbid ? [...step.forbid] : undefined}));
}

/**
 * Decide whether an existing reader can be reused for a draft portal profile.
 * Never invents a reader for unknown adapter keys.
 */
export function assessProviderCapability({adapterKey, sampleMeta = {}, catalog = createBundledRosterCatalog()} = {}) {
  const key = String(adapterKey || '').trim();
  const readers = listRosterReaders();
  const descriptor = key ? getRosterReaderDescriptor(key) : null;
  const host = String(sampleMeta.host || '').trim();
  const existingPortal = host ? findPortalByHost(catalog, host) : null;

  if (!key) {
    return {
      ok: false,
      code: 'adapter_required',
      message: 'Identify the system/format before choosing a reader. Do not infer from the airline name alone.',
      readers,
      existingPortal,
      candidateSystems: [...ROSTER_PROVIDER_CANDIDATE_SYSTEMS]
    };
  }

  if (!descriptor) {
    return {
      ok: false,
      code: 'new_capability_required',
      message: `No in-app reader for adapter "${key}". Propose a new capability in a separate build after approval.`,
      adapterKey: key,
      readers,
      existingPortal,
      candidateSystems: [...ROSTER_PROVIDER_CANDIDATE_SYSTEMS]
    };
  }

  return {
    ok: true,
    code: 'reuse_reader',
    message: `Reuse built-in reader "${descriptor.label}" (${descriptor.adapterKey}).`,
    adapterKey: descriptor.adapterKey,
    requiresOnlineConfig: descriptor.requiresOnlineConfig === true,
    readers,
    existingPortal
  };
}

/**
 * Build a draft declarative mapping profile for a known adapter.
 * Publication / signing requires separate approval (not performed here).
 */
export function draftProviderMapping({adapterKey = 'aeroline', mapping, activityMapping} = {}) {
  const capability = assessProviderCapability({adapterKey});
  if (!capability.ok) return {ok: false, ...capability};

  const base = integratedAerolineProfile();
  const draft = {
    adapterKey: capability.adapterKey,
    schemaVersion: base.schemaVersion,
    format: base.format,
    rows: base.rows,
    mapping: {...base.mapping, ...(mapping || {})},
    activityMapping: {...base.activityMapping, ...(activityMapping || {})},
    source: 'draft',
    revision: 0,
    signature: '',
    key_id: '',
    published: false
  };
  const check = assertDeclarativeProfile(draft);
  if (!check.ok) return {ok: false, code: check.code, message: check.message, draft: null};
  return {
    ok: true,
    code: 'draft_ready',
    draft,
    next: 'separate_approval_required',
    message: 'Draft mapping ready. Do not publish without separate approval. Keep a prior version restorable.'
  };
}

/** Future admin actions — documented only; panel not built. */
export const ROSTER_ADMIN_ACTIONS_FUTURE = Object.freeze([
  'add_or_edit_airlines_and_systems',
  'configure_fields_and_activities',
  'publish_version',
  'disable_version',
  'rollback_to_previous_release'
]);

export function adminPanelStatus() {
  return {
    available: false,
    reason: 'Reserved admin panel is still to be approved in detail (RA-05).',
    futureActions: [...ROSTER_ADMIN_ACTIONS_FUTURE]
  };
}
