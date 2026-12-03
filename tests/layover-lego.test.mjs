import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLayoverEngine,
  computeLayoverQuantities,
  normalizeLayoverSettings,
  layoverFormVisibility,
  isHistoricalLayover,
  stubPayrollLayoverAmount,
  toPayrollLayoverInput,
  toPersistedTripRecord,
  pdfLayoverRows,
  formatPayableText
} from '../Common/modules/layover-engine.mjs';
import {createTripProjection} from '../Common/modules/trip-projection.mjs';

test('legacy trip-projection createTripProjection is disabled',()=>{
  assert.throws(()=>createTripProjection(),/LEGACY_LAYOVER_DISABLED/);
});

test('historical layovers through 15/12/2026 are read-only',()=>{
  assert.equal(isHistoricalLayover({start:'2026-12-15T10:00'}),true);
  assert.equal(isHistoricalLayover({start:'2026-12-16T00:00'}),false);
  assert.equal(isHistoricalLayover('2026-12-14'),true);
});

test('hours mode: 24h trip with no deductions → 24:00 payable',()=>{
  const settings=normalizeLayoverSettings({
    enabled:true,paidBy:'hours',rate:25,currency:'MAD',
    deduct:{credit:false,flight:false,duty:false}
  });
  const q=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-19T10:00',settings,activities:[]
  });
  assert.equal(q.totalDurationMinutes,1440);
  assert.equal(q.totalPayableMinutes,1440);
  assert.equal(q.payableUnit,'hours');
  assert.equal(formatPayableText(q),'24:00');
  const money=stubPayrollLayoverAmount(toPayrollLayoverInput({start:q.start,end:q.end},q),settings);
  assert.equal(money.amount,600);
});

test('hours mode: custom rate via engine facade',()=>{
  const engine=createLayoverEngine({
    settings:()=>({enabled:true,paidBy:'hours',rate:40,currency:'MAD',deduct:{}}),
    currency:()=>'MAD',
    readTrips:()=>[],
    listIncludedActivities:()=>[]
  });
  const live=engine.calculate('2026-12-18T10:00','2026-12-19T10:00',{});
  assert.equal(live.quantities.totalPayableMinutes,1440);
  assert.equal(live.payrollAmount.amount,960);
});

test('not received zeros amount but keeps payable time visible',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'hours',rate:25,currency:'MAD',enableNotReceived:true});
  const q=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-19T10:00',settings,flags:{notReceived:true}
  });
  assert.equal(q.totalPayableMinutes,1440);
  assert.equal(q.sendPayableToPayroll,false);
  const money=stubPayrollLayoverAmount(toPayrollLayoverInput({},q),settings);
  assert.equal(money.amount,0);
  assert.equal(money.inPayroll,false);
});

test('paid in cash excludes calculated amount from payroll',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'hours',rate:25,currency:'MAD',enablePaidInCash:true});
  const q=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-19T10:00',settings,flags:{paidInCash:true,cashAmount:100,cashCurrency:'USD'}
  });
  const money=stubPayrollLayoverAmount(toPayrollLayoverInput({cashAmount:100,cashCurrency:'USD'},q),settings);
  assert.equal(money.amount,0);
  assert.ok(money.outOfPayrollAmount>=100);
});

test('calendar days inclusive local dates',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'days',dayBasis:'calendar',rate:100,utcOffsetHours:0});
  const q=computeLayoverQuantities({
    start:'2026-12-18T22:00',end:'2026-12-19T06:00',settings
  });
  assert.equal(q.payableUnit,'days');
  assert.equal(q.payableQuantity,2);
});

test('hours24 day basis floors full 24h blocks',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'days',dayBasis:'hours24',rate:100});
  const q=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-19T09:00',settings
  });
  assert.equal(q.payableQuantity,0);
  const full=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-19T10:00',settings
  });
  assert.equal(full.payableQuantity,1);
});

test('nights count overlaps night window',()=>{
  const settings=normalizeLayoverSettings({
    enabled:true,paidBy:'nights',rate:50,
    nightWindow:{start:'00:01',end:'05:00'},utcOffsetHours:0
  });
  const q=computeLayoverQuantities({
    start:'2026-12-18T22:00',end:'2026-12-19T06:00',settings
  });
  assert.equal(q.payableUnit,'nights');
  assert.ok(q.payableQuantity>=1);
});

test('checkbox visibility follows settings',()=>{
  const vis=layoverFormVisibility({
    enabled:true,paidBy:'hours',enableNotReceived:true,enablePaidInCash:false,
    holidayAllowance:{enabled:true},offAllowance:{enabled:false}
  });
  assert.equal(vis.showNotReceived,true);
  assert.equal(vis.showPaidInCash,false);
  assert.equal(vis.showHoliday,true);
  assert.equal(vis.showOff,false);
  assert.equal(vis.showHoursFields,true);
});

test('persisted trip keeps 16.12 field names',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'hours',rate:25,currency:'MAD'});
  const q=computeLayoverQuantities({start:'2026-12-20T08:00',end:'2026-12-20T20:00',settings});
  const money=stubPayrollLayoverAmount(toPayrollLayoverInput({},q),settings);
  const row=toPersistedTripRecord({
    id:'t1',createdDate:'2026-12-20',base:'CMN',stations:'TNG',
    start:'2026-12-20T08:00',end:'2026-12-20T20:00',
    quantities:q,payrollAmount:money
  });
  assert.equal(row.stations,'TNG');
  assert.equal(row.trip,q.totalDurationMinutes);
  assert.equal(row.layover,q.totalPayableMinutes);
  assert.equal(row.allowance,money.amount);
  assert.equal(row.universalLayover.engine,'layover-lego');
  assert.ok(row.layoverQuantities);
});

test('PDF rows expose Out of Payroll for excluded trips',()=>{
  const rows=pdfLayoverRows([{
    stations:'TNG',start:'2026-12-20T08:00',end:'2026-12-20T20:00',
    layover:720,allowance:100,allowanceCurrency:'MAD',
    notReceived:true,cashAmount:50,cashCurrency:'USD',
    layoverQuantities:{payableUnit:'hours',totalPayableMinutes:720,payableQuantity:12}
  }]);
  assert.equal(rows[0].amount,'');
  assert.ok(rows[0].outOfPayroll);
});
