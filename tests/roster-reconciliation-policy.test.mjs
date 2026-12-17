import test from 'node:test';
import assert from 'node:assert/strict';
import {
  rosterReconcilePolicyStatus,
  rosterImportMayDeleteByAbsence,
  ROSTER_RECONCILE_OPEN_DECISIONS,
  ROSTER_RECONCILE_PRUDENTIAL_RULES,
  ROSTER_RECONCILE_NON_GOALS
} from '../Common/modules/roster-reconciliation-policy.mjs';

test('RA-06 analysis locks open decisions and forbids absence deletes', () => {
  const status = rosterReconcilePolicyStatus();
  assert.equal(status.definitiveRulesAgreed, false);
  assert.equal(status.analysisOnly, true);
  assert.equal(status.absenceNeverDeletes, true);
  assert.equal(status.autoDeleteEnabled, false);
  assert.equal(rosterImportMayDeleteByAbsence(), false);
  assert.equal(ROSTER_RECONCILE_OPEN_DECISIONS.length, 5);
  assert.ok(ROSTER_RECONCILE_PRUDENTIAL_RULES.some(r => r.id === 'absence_never_deletes'));
  assert.ok(ROSTER_RECONCILE_NON_GOALS.includes('revive_planRosterReconciliation_allowDelete'));
  assert.ok(ROSTER_RECONCILE_NON_GOALS.includes('auto_delete_missing_rows'));
});
