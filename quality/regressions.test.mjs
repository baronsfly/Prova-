import {expect,test} from 'vitest';
import {createDutySessions} from '../Common/modules/duty-sessions.mjs';
import {parseIcs} from '../Common/modules/calendar-import.mjs';
import {planRosterAlarms} from '../Common/modules/roster-alarm-plan.mjs';
test('M14 opening duty does not add a Flight Duty activity',()=>{
  const rows=[{id:'a',date:'2026-12-31'}];
  const duty=createDutySessions({controlledDuty:()=>({control:{state:'OPEN'}})});
  expect(duty.buildDutySessions(rows)).toEqual([]);
  expect(rows).toEqual([{id:'a',date:'2026-12-31'}]);
});
test('M18 keeps the provider UID across the year boundary',()=>{
  const [row]=parseIcs('BEGIN:VEVENT\nUID:flight-1\nDTSTART:20261231T230000Z\nDTEND:20270101T013000Z\nEND:VEVENT');
  expect(row.UID).toBe('flight-1');expect(row.DTEND).toBe('20270101T013000Z');
});
test('M22 offline plan retains activity identity and alarm time',()=>{
  const row={id:'a',date:'2026-12-03',onDuty:'10:00',dutyType:'Flight'};
  const args={rows:[row],month:'2026-12',leadMinutes:60,now:Date.UTC(2026,11,1)};
  const [alarm]=planRosterAlarms(args).alarms;
  expect(alarm.dutyId).toBe('a');expect(alarm.epochMs).toBe(Date.UTC(2026,11,3,9));
  expect(planRosterAlarms(args).alarms[0].id).toBe(alarm.id);
});
