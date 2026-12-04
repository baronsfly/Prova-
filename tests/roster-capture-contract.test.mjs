import test from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptRosterCapture,
  captureConfirmMessage,
  portalUrl,
  rosterSummary,
  rosterSummaryMatchesMonth,
  startAddress,
  ROSTER_PORTAL_HUBS
} from '../Common/modules/roster-capture-contract.mjs';

test('rosterSummary finds AeroLINE mainCrewScheduleInfoList', () => {
  const summary = rosterSummary({
    schStartDate: '2026-12-01',
    schEndDate: '2026-12-31',
    crewName: 'TEST CREW',
    mainCrewScheduleInfoList: [{id: 1}, {id: 2}]
  });
  assert.deepEqual(summary, {start: '2026-12-01', end: '2026-12-31', crew: 'TEST CREW', rows: 2});
});

test('rosterSummaryMatchesMonth requires YYYY-MM of schStartDate', () => {
  assert.equal(rosterSummaryMatchesMonth({start: '2026-12-01'}, '2026-12'), true);
  assert.equal(rosterSummaryMatchesMonth({start: '2026-11-30'}, '2026-12'), false);
});

test('acceptRosterCapture returns json+summary for matching month', () => {
  const payload = {
    schStartDate: '2026-12-01T00:00:00',
    schEndDate: '2026-12-31',
    crewName: 'CREW',
    mainCrewScheduleInfoList: [{x: 1}]
  };
  const accepted = acceptRosterCapture(JSON.stringify(payload), '2026-12');
  assert.equal(accepted.summary.rows, 1);
  assert.equal(accepted.summary.start, '2026-12-01');
  assert.equal(rosterSummary(JSON.parse(accepted.json)).crew, 'CREW');
});

test('portalUrl rejects non-HTTPS and embedded credentials', () => {
  assert.throws(() => portalUrl('http://example.com'), /HTTPS/);
  assert.throws(() => portalUrl('https://user:pass@example.com'), /credentials/);
  assert.equal(startAddress('https://cesar.airarabia.com/#/login'), 'https://cesar.airarabia.com/#/login');
});

test('hubs are HTTPS AeroLINE presets', () => {
  assert.equal(ROSTER_PORTAL_HUBS.length, 3);
  for (const hub of ROSTER_PORTAL_HUBS) {
    assert.match(hub.url, /^https:\/\//);
    assert.ok(hub.label.startsWith('AeroLINE'));
  }
});

test('captureConfirmMessage reuses Desktop preview lines', () => {
  const text = captureConfirmMessage({crew: 'CREW', start: '2026-12-01', end: '2026-12-31', rows: 4});
  assert.match(text, /CREW/);
  assert.match(text, /2026-12-01 – 2026-12-31/);
  assert.match(text, /4 source rows/);
});
