import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ENTRY_COMMON_FIELD_KEYS,
  ENTRY_COMMON_FIELDS,
  entryFieldLabel,
  entryPlaceValue
} from '../Common/modules/entry-common-fields.mjs';

test('DB-01 common keys cover the confirmed shared Entry fields', () => {
  assert.deepEqual([...ENTRY_COMMON_FIELD_KEYS].sort(), [
    'arr','credit','dep','offDuty','onDuty','reg','schedIn','schedOut','type'
  ].sort());
  assert.equal(ENTRY_COMMON_FIELDS.dep.key,'dep');
  assert.equal(ENTRY_COMMON_FIELDS.credit.key,'credit');
});

test('DB-01 labels change by activity without changing the key', () => {
  assert.equal(entryFieldLabel('dep','Flight'),'From');
  assert.equal(entryFieldLabel('dep','Simulator'),'Location');
  assert.equal(entryFieldLabel('dep','Ground Duty'),'Location');
  assert.equal(entryFieldLabel('dep','Standby'),'Location');
  assert.equal(entryFieldLabel('type','Simulator'),'SIM Type');
  assert.equal(entryFieldLabel('reg','Simulator'),'SIM Registration');
  assert.equal(entryFieldLabel('schedOut','Positioning'),'Start');
  assert.equal(entryFieldLabel('schedIn','Positioning'),'End');
  assert.equal(entryFieldLabel('onDuty','Flight'),'On Duty');
  assert.equal(entryFieldLabel('onDuty','Simulator'),'Duty On');
});

test('DB-01 place reads dep first and falls back to historical location', () => {
  assert.equal(entryPlaceValue({dep:'CMN',location:'OLD'}),'CMN');
  assert.equal(entryPlaceValue({location:'SIMBASE'}),'SIMBASE');
  assert.equal(entryPlaceValue({}),'');
});
