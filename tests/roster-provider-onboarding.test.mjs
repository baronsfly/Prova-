import test from 'node:test';
import assert from 'node:assert/strict';
import {
  listOnboardingSteps,
  assessProviderCapability,
  draftProviderMapping,
  adminPanelStatus,
  ROSTER_PROVIDER_CANDIDATE_SYSTEMS
} from '../Common/modules/roster-provider-onboarding.mjs';

test('RA-05 onboarding steps match agreed procedure', () => {
  const steps = listOnboardingSteps();
  assert.deepEqual(steps.map(s => s.id), [
    'authorized-sample',
    'format-analysis',
    'reader-reuse-or-propose',
    'draft-mapping',
    'separate-approval'
  ]);
  assert.ok(steps[0].forbid.includes('cookie'));
  assert.match(steps[1].note, /airline name/);
});

test('RA-05 reuses AeroLINE reader and refuses unknown adapters', () => {
  const reuse = assessProviderCapability({adapterKey: 'aeroline', sampleMeta: {host: 'cesarmaroc.airarabia.com'}});
  assert.equal(reuse.code, 'reuse_reader');
  assert.equal(reuse.ok, true);

  const missing = assessProviderCapability({adapterKey: 'aims'});
  assert.equal(missing.code, 'new_capability_required');
  assert.equal(missing.ok, false);
  assert.ok(ROSTER_PROVIDER_CANDIDATE_SYSTEMS.includes('AIMS'));

  const draft = draftProviderMapping({adapterKey: 'aeroline'});
  assert.equal(draft.code, 'draft_ready');
  assert.equal(draft.draft.published, false);
  assert.equal(draft.next, 'separate_approval_required');

  const admin = adminPanelStatus();
  assert.equal(admin.available, false);
});
