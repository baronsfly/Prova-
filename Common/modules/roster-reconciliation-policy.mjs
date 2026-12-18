/**
 * RA-06 — roster reconciliation policy (analysis lock).
 *
 * This module documents open decisions and the prudential rules already
 * enforced in Common. It does NOT invent definitive deletion rules and must
 * not revive WebDev `planRosterReconciliation` auto-delete behaviour.
 *
 * Definitive rules require a separate product agreement before implementation.
 */

/** Open questions from RA-06 — unresolved. */
export const ROSTER_RECONCILE_OPEN_DECISIONS = Object.freeze([
  Object.freeze({
    id: 'completeness',
    question: 'What proves a response is complete, including day changes and paginated data?'
  }),
  Object.freeze({
    id: 'key-change',
    question: 'How to distinguish schedule change, route change, and replacement when the key changes? How to treat the same sector repeated?'
  }),
  Object.freeze({
    id: 'field-authority',
    question: 'Which fields may the company update on future, completed, manual, or locked activities? How to present changes to the pilot?'
  }),
  Object.freeze({
    id: 'absence-vs-delete',
    question: 'How to distinguish company cancellation, revoke of a cancellation, absence from a partial response, and voluntary deletion?'
  }),
  Object.freeze({
    id: 'unknown-codes',
    question: 'How to treat MED final destination, unknown events, and new Custom types?'
  })
]);

/**
 * Prudential rules already in Common tip — preserve until product decides otherwise.
 * Codes are stable identifiers for tests / docs; they are not executable policies.
 */
export const ROSTER_RECONCILE_PRUDENTIAL_RULES = Object.freeze([
  Object.freeze({
    id: 'absence_never_deletes',
    summary: 'A roster import may add/update exact source identities only. Missing rows never mean deletion.',
    evidence: 'Common/pilotlog-16.12.js applyRosterImport → staleRemoved = 0'
  }),
  Object.freeze({
    id: 'protect_past_and_in_progress',
    summary: 'Past completed / actuals and in-progress duty roots are protected from silent plan overwrite.',
    evidence: 'rosterSectorUpdate / applyChangedRosterPlan'
  }),
  Object.freeze({
    id: 'protect_sim_results',
    summary: 'Simulator rows with results or manual simulator time are not overwritten by roster plan changes.',
    evidence: 'applyRosterImport sim guard'
  }),
  Object.freeze({
    id: 'manual_overlap_confirm',
    summary: 'Inserts over personal manual windows ask before adding; manuals are kept.',
    evidence: 'allowNewRosterActivity'
  }),
  Object.freeze({
    id: 'crew_identity_confirm',
    summary: 'Confirm before write when roster crew name differs from profile.',
    evidence: 'aerolineConfirmCrewIdentity'
  }),
  Object.freeze({
    id: 'no_ambiguous_pic_sic',
    summary: 'Reader does not invent PIC/SIC when more than one other crew member is present.',
    evidence: 'aeroline-roster.mjs aerolineCrewAssignmentAmbiguous'
  }),
  Object.freeze({
    id: 'month_gate',
    summary: 'Wrong-month captures never import.',
    evidence: 'inspectRosterCapture / acceptRosterCapture'
  }),
  Object.freeze({
    id: 'expiry_lock_respect',
    summary: 'Locked expiry rows are not overwritten; mismatched expiry asks confirm.',
    evidence: 'importAerolineValidations'
  }),
  Object.freeze({
    id: 'credit_hours_preserved',
    summary: 'Recorded Credit Hours remain the source; sync/import must not recalculate away stored values.',
    evidence: 'SY-01 / apply path preserves recorded credit; groundCreditExplicit keep'
  }),
  Object.freeze({
    id: 'reader_does_not_decide_deletes',
    summary: 'A reader returns coverage / unsupported / source ids for decisions; it never authorizes deletions.',
    evidence: 'readAerolineRoster authorizeDeletes: false'
  })
]);

/** Explicit non-goals until a future decision card. */
export const ROSTER_RECONCILE_NON_GOALS = Object.freeze([
  'auto_delete_missing_rows',
  'revive_planRosterReconciliation_allowDelete',
  'clock_only_winner_for_roster_content',
  'partial_capture_as_complete_roster'
]);

export function rosterReconcilePolicyStatus() {
  return {
    definitiveRulesAgreed: false,
    analysisOnly: true,
    openDecisions: ROSTER_RECONCILE_OPEN_DECISIONS.length,
    prudentialRules: ROSTER_RECONCILE_PRUDENTIAL_RULES.length,
    absenceNeverDeletes: true,
    autoDeleteEnabled: false
  };
}

/** Guard used by tests: import layers must keep this false until product agrees otherwise. */
export function rosterImportMayDeleteByAbsence() {
  return false;
}
