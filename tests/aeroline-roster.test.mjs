import test from 'node:test';
import assert from 'node:assert/strict';
import {createAerolineRoster} from '../Common/modules/aeroline-roster.mjs';
import {
  DEFAULT_ROSTER_ADAPTER_KEY,
  createRegisteredRosterReader,
  listRosterReaders,
  selectRosterReader
} from '../Common/modules/roster-reader-registry.mjs';
import {inspectRosterCapture} from '../Common/modules/roster-capture-contract.mjs';

function mins(v) {
  const m = String(v || '').match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}
function timeSpanMins(a, b) {
  const x = mins(a), y = mins(b);
  if (x == null || y == null) return 0;
  return y >= x ? y - x : y + 1440 - x;
}
function shiftTime(t, delta) {
  const x = mins(t);
  if (x == null) return '';
  const n = (x + delta + 1440 * 10) % 1440;
  return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
}

const deps = {
  upper: v => String(v || '').trim().toUpperCase(),
  appSettings: () => ({profileName: 'TEST PILOT', homeBase: 'CMN'}),
  rosterFlightLabel: v => String(v || '').trim().toUpperCase(),
  rosterFlightDigits: v => String(v || '').replace(/\D+/g, ''),
  normalDate: v => String(v || '').slice(0, 10),
  timeSpanMins,
  shiftTime,
  mins,
  rosterActivitySameIdentity: () => false
};

const sample = {
  crewName: 'TEST PILOT',
  schStartDate: '2026-12-01',
  schEndDate: '2026-12-31',
  mainCrewScheduleInfoList: [{
    flightLegId: 11,
    crewScheduleBlockId: 22,
    flightNo: '3O123',
    origin: 'CMN',
    destination: 'ORY',
    flightDepTimeString: '01/12/2026 10:00',
    flightArrTimeString: '01/12/2026 14:30',
    fleetType: '320'
  }, {
    eventCode: 'OFF',
    crewScheduleBlockId: 33,
    leaveStartTimeString: '02/12/2026 00:00',
    leaveEndTimeString: '02/12/2026 23:59'
  }],
  validationsInfoDTO: []
};

test('RA-01 registry exposes offline AeroLINE reader', () => {
  const listed = listRosterReaders();
  assert.equal(listed.length, 1);
  assert.equal(listed[0].adapterKey, 'aeroline');
  assert.equal(listed[0].requiresOnlineConfig, false);
  assert.equal(selectRosterReader(DEFAULT_ROSTER_ADAPTER_KEY).adapterKey, 'aeroline');
  assert.throws(() => selectRosterReader('unknown'), /not available/);
});

test('RA-01 readAerolineRoster returns typed ok with mapping preserved', () => {
  const reader = createRegisteredRosterReader('aeroline', deps);
  const read = reader.readAerolineRoster(sample);
  assert.equal(read.ok, true);
  assert.equal(read.code, 'ok');
  assert.equal(read.authorizeDeletes, false);
  assert.equal(read.adapterKey, 'aeroline');
  assert.equal(read.flights.length, 1);
  assert.equal(read.flights[0].aerolineFlightLegId, '11');
  assert.equal(read.flights[0].aerolineBlockId, '22');
  assert.equal(read.flights[0].dep, 'CMN');
  assert.equal(read.flights[0].arr, 'ORY');
  assert.equal(read.daysOff.length, 1);
  assert.equal(read.daysOff[0].type, 'Day Off');
  assert.equal(read.coverage, true);
});

test('RA-01 distinct outcomes: empty / unknown_format / wrong_month', () => {
  const reader = createAerolineRoster(deps);
  assert.equal(reader.readAerolineRoster({foo: 1}).code, 'unknown_format');
  assert.equal(reader.readAerolineRoster({
    schStartDate: '2026-12-01',
    schEndDate: '2026-12-31',
    mainCrewScheduleInfoList: []
  }).code, 'empty');
  assert.equal(reader.readAerolineRoster(sample, {month: '2026-11'}).code, 'wrong_month');
  assert.equal(reader.readAerolineRoster(sample, {month: '2026-12'}).code, 'ok');
});

test('RA-01 inspectRosterCapture distinguishes outcomes and never authorizes deletes', () => {
  const unknown = inspectRosterCapture('{"x":1}', '2026-12');
  assert.equal(unknown.code, 'unknown_format');
  assert.equal(unknown.message, 'Roster format not supported yet');
  assert.equal(unknown.authorizeDeletes, false);

  const empty = inspectRosterCapture(JSON.stringify({
    schStartDate: '2026-12-01',
    schEndDate: '2026-12-31',
    crewName: 'CREW',
    mainCrewScheduleInfoList: []
  }), '2026-12');
  assert.equal(empty.code, 'empty');
  assert.equal(empty.authorizeDeletes, false);

  const wrong = inspectRosterCapture(JSON.stringify(sample), '2026-11');
  assert.equal(wrong.code, 'wrong_month');
  assert.equal(wrong.authorizeDeletes, false);

  const ok = inspectRosterCapture(JSON.stringify(sample), '2026-12');
  assert.equal(ok.code, 'ok');
  assert.equal(ok.summary.rows, 2);
});
