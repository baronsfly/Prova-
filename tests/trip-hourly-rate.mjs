import {createTripProjection} from '../modules/trip-projection.mjs';

function assert(cond,msg){if(!cond)throw new Error(msg)}

const proj=createTripProjection({
  dayEntries:()=>[],
  activityRule:()=>({trip:'duty'}),
  tripSequenceStart:()=>null,
  entryStart:()=>null,
  zuluDate:()=>null,
  creditMinsForEntry:()=>0,
  controlledDuty:()=>null,
  requiresManualDutyControl:()=>false,
  shiftTime:()=>null,
  dutyDateEnd:()=>[new Date(0),new Date(0)],
  operationalEntriesForTrips:()=>[],
  groundTripDutyMins:0,
  layoverRate:()=>25,
  readTrips:()=>[]
});

const start='2026-12-18T10:00',end='2026-12-19T10:00'; // 24h trip, no duty → 24h layover
const defaultMetrics=proj.calculateTripMetrics(start,end,0);
assert(defaultMetrics.layover===1440,'expected 24h layover');
assert(Math.abs(defaultMetrics.allowance-600)<0.01,`default allowance should be 24*25=600, got ${defaultMetrics.allowance}`);

const customMetrics=proj.calculateTripMetrics(start,end,0,null,40);
assert(Math.abs(customMetrics.allowance-960)<0.01,`40 DHM/h → 960, got ${customMetrics.allowance}`);
assert(customMetrics.hourlyRate===40,'hourlyRate should be 40');

const saved=proj.calculateSavedTripProjection({
  id:'t1',start,end,cashAmount:0,hourlyRate:30
});
assert(saved.hourlyRate===30,'saved trip keeps hourlyRate 30');
assert(Math.abs(saved.allowance-720)<0.01,`30 DHM/h → 720, got ${saved.allowance}`);

const cashZero=proj.calculateSavedTripProjection({
  id:'t2',start,end,cashAmount:100,hourlyRate:50,allowance:0
});
assert(cashZero.allowance===0,'cash received zeros layover allowance');
const cashRecalc=proj.calculateTripMetrics(start,end,100,null,50);
assert(cashRecalc.allowance===0,'metrics with cash → allowance 0');

const override=proj.calculateSavedTripProjection({
  id:'t3',start,end,cashAmount:0,hourlyRate:50,
  tripOverrides:{layover:120,allowance:999}
});
assert(override.layover===120,'manual layover override');
assert(override.allowance===999,'manual amount override wins');

console.log('trip-hourly-rate: ok');
