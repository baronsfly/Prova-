import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createLayoverEngine,
  computeLayoverQuantities,
  normalizeLayoverSettings,
  layoverFormVisibility,
  isHistoricalLayover,
  resolveLayoverDisplay,
  mainLayoverCard,
  detailsLayoverView,
  stubPayrollLayoverAmount,
  toPayrollLayoverInput,
  toPersistedTripRecord,
  pdfLayoverRows,
  formatPayableText,
  formatDurationText,
  includedEntriesView
} from '../Common/modules/layover-engine.mjs';
import {createTripProjection} from '../Common/modules/trip-projection.mjs';
import {addLayoverProjectionView} from '../Common/modules/layover-views.mjs';

test('legacy trip-projection createTripProjection is disabled',()=>{
  assert.throws(()=>createTripProjection(),/LEGACY_LAYOVER_DISABLED/);
});

test('historical freeze removed — isHistoricalLayover always false',()=>{
  assert.equal(isHistoricalLayover({start:'2026-11-30T10:00'}),false);
  assert.equal(isHistoricalLayover({start:'2026-12-01T00:00'}),false);
  assert.equal(isHistoricalLayover('2026-11-29'),false);
  assert.equal(isHistoricalLayover({start:'2026-12-15T10:00'}),false);
});

test('main card display falls back to 16.12 carriers when new fields are 0',()=>{
  const trip={
    id:'legacy1',
    start:'2026-11-10T08:00',
    end:'2026-11-11T08:00',
    stations:'TNG',
    layover:0,
    allowance:0,
    trip:1440,
    duty:120,
    tripOverrides:{layover:600},
    universalLayover:{paidLayoverMinutes:600,grossTotal:250,currency:'MAD'},
    hourlyRate:25
  };
  const display=resolveLayoverDisplay(trip,{currency:'MAD',rate:25});
  assert.equal(display.payableMins,600);
  assert.equal(display.payableText,'10:00');
  assert.equal(display.amountValue,250);
  assert.match(display.amountText,/250\.00 MAD/);
  const card=mainLayoverCard(trip,{currency:'MAD',rate:25});
  assert.equal(card.totalPayableTime,'10:00');
  assert.match(card.amount,/250\.00 MAD/);
  assert.equal(card.amountFrozen,false);
  assert.equal(card.readOnly,false);
});

test('cash XOR payslip — cash>0 hides payslip amount on card and details',()=>{
  const trip={
    id:'cash1',
    start:'2026-11-10T08:00',
    end:'2026-11-11T08:00',
    stations:'TNG',
    layover:600,
    allowance:250,
    allowanceCurrency:'MAD',
    cashAmount:80,
    cashCurrency:'EUR',
    universalLayover:{paidLayoverMinutes:600,grossTotal:250,currency:'MAD'}
  };
  const card=mainLayoverCard(trip,{currency:'MAD',rate:25});
  assert.match(card.amount,/80\.00 EUR/);
  assert.equal(card.cash,'');
  const details=detailsLayoverView(trip,{currency:'MAD',rate:25});
  assert.match(details.amount,/80\.00 EUR/);
  assert.equal(details.cashReceived,'');
  assert.equal(details.canEdit,true);
  const payslipOnly=mainLayoverCard({...trip,cashAmount:0,cashCurrency:''},{currency:'MAD',rate:25});
  assert.match(payslipOnly.amount,/250\.00 MAD/);
  assert.equal(payslipOnly.cash,'');
});

test('persisted re-save preserves existing allowance and money snap carriers',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'hours',rate:25,currency:'MAD'});
  const q=computeLayoverQuantities({start:'2026-11-10T08:00',end:'2026-11-11T08:00',settings});
  const existing={
    id:'legacy-money',
    createdDate:'2026-11-10',
    base:'CMN',
    stations:'TNG',
    start:'2026-11-10T08:00',
    end:'2026-11-11T08:00',
    trip:1440,
    duty:0,
    layover:600,
    allowance:250,
    allowanceCurrency:'MAD',
    universalLayover:{
      engine:'legacy',
      paidLayoverMinutes:600,
      grossTotal:250,
      currency:'MAD',
      components:[{gross:250}]
    }
  };
  const row=toPersistedTripRecord({
    existing,id:existing.id,createdDate:existing.createdDate,base:'CMN',name:'TNG',
    start:existing.start,end:existing.end,quantities:q
  });
  assert.equal(row.name,'TNG');
  assert.equal(row.stations,undefined);
  assert.equal(row.allowance,250);
  assert.equal(row.allowanceCurrency,'MAD');
  assert.equal(row.universalLayover,undefined);
  assert.equal(row.layoverQuantities,undefined);
});

test('empty raw fields take the stored snapshot and ignore quantities',()=>{
  const trip={
    start:'2026-12-05T08:00',
    layover:0,
    allowance:0,
    tripOverrides:{layover:100},
    universalLayover:{paidLayoverMinutes:100,grossTotal:50,currency:'MAD'},
    layoverQuantities:{payableUnit:'hours',totalPayableMinutes:720,payableQuantity:12,totalDurationMinutes:720}
  };
  const display=resolveLayoverDisplay(trip,{currency:'EUR',rate:40});
  assert.equal(display.payableMins,100);
  assert.equal(display.payableText,'1:40');
  assert.equal(display.amountValue,50);
  const rateOnly=resolveLayoverDisplay({
    start:'2026-12-05T08:00',layover:0,allowance:0,trip:720,duty:0,hourlyRate:40
  },{rate:40});
  assert.equal(rateOnly.payableMins,0);
  assert.equal(rateOnly.amountValue,0);
  const fromDates=resolveLayoverDisplay({
    name:'FES',start:'2026-08-02T08:00',end:'2026-08-04T20:00',trip:0,layover:0,allowance:0
  });
  assert.equal(fromDates.durationMins,3600);
  assert.equal(fromDates.durationText,'60:00');
  const kept=resolveLayoverDisplay({
    name:'FES',start:'2026-08-02T08:00',end:'2026-08-04T20:00',trip:100,layover:0,allowance:0
  });
  assert.equal(kept.durationMins,100);
});

test('screen cases: payable is duration minus the duty sum even if the duty box is off',()=>{
  const settings=normalizeLayoverSettings({enabled:false,paidBy:'hours',deduct:{duty:false,credit:false,flight:true}});
  const rba=computeLayoverQuantities({
    start:'2026-08-15T18:00Z',end:'2026-08-16T15:00Z',settings,
    activities:[{id:'a',totalDuty:8*60+2},{id:'b',totalDuty:60}]
  });
  assert.equal(rba.totalDurationMinutes,21*60);
  assert.equal(rba.dutySumMinutes,9*60+2);
  assert.equal(rba.totalPayableMinutes,21*60-(9*60+2));
  assert.equal(formatDurationText(rba.totalPayableMinutes),'11:58');
  const fez=computeLayoverQuantities({
    start:'2026-08-02T13:30Z',end:'2026-08-10T19:00Z',settings,
    activities:[{id:'g',totalDuty:5*60},{id:'rest',totalDuty:40*60+21-5*60}]
  });
  assert.equal(fez.totalDurationMinutes,197*60+30);
  assert.equal(fez.dutySumMinutes,40*60+21);
  assert.equal(fez.totalPayableMinutes,(197*60+30)-(40*60+21));
  assert.equal(formatDurationText(fez.totalPayableMinutes),'157:09');
});

test('payable time is total duration minus the duty sum',()=>{
  const settings=normalizeLayoverSettings({enabled:true,paidBy:'hours',rate:10,currency:'MAD',deduct:{duty:true}});
  const q=computeLayoverQuantities({
    start:'2026-08-02T08:00',end:'2026-08-04T20:00',settings,
    activities:[{id:'a',totalDuty:240},{id:'b',totalDuty:0},{id:'c',totalDuty:180}]
  });
  assert.equal(q.totalDurationMinutes,3600);
  assert.equal(q.deductedMinutes,420);
  assert.equal(q.totalPayableMinutes,3180);
  const panel=addLayoverProjectionView(q,{amount:0});
  assert.deepEqual(panel.rows.map(row=>row.label),['Total Duration','Total Duty Sum','Total Payable Time']);
  assert.equal(panel.rows[0].value,'60:00');
  assert.equal(panel.rows[1].value,'7:00');
  assert.equal(panel.rows[2].value,'53:00');
});

test('credit and flight are subtracted only when their box is on',()=>{
  const activities=[{id:'a',date:'2026-08-02',totalDuty:240,credit:100,airTime:90}];
  const window={start:'2026-08-02T08:00',end:'2026-08-03T08:00',activities};
  const credit=computeLayoverQuantities({...window,settings:normalizeLayoverSettings({enabled:true,paidBy:'hours',deduct:{credit:true,flight:false,duty:false}})});
  assert.equal(credit.totalDurationMinutes,1440);
  assert.equal(credit.dutySumMinutes,240);
  assert.equal(credit.deductedMinutes,340);
  assert.equal(credit.totalPayableMinutes,1100);
  const flight=computeLayoverQuantities({...window,settings:normalizeLayoverSettings({enabled:true,paidBy:'hours',deduct:{credit:false,flight:true,duty:false}})});
  assert.equal(flight.dutySumMinutes,240);
  assert.equal(flight.deductedMinutes,330);
  assert.equal(flight.totalPayableMinutes,1110);
  const duty=computeLayoverQuantities({...window,settings:normalizeLayoverSettings({enabled:true,paidBy:'hours',deduct:{credit:false,flight:false,duty:true}})});
  assert.equal(duty.deductedMinutes,240);
  assert.equal(duty.totalPayableMinutes,1200);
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
  const display=resolveLayoverDisplay({
    start:'2026-12-18T10:00',notReceived:true,layover:1440,allowance:0,
    universalLayover:{paidLayoverMinutes:1440,grossTotal:600,currency:'MAD'},
    hourlyRate:25,layoverQuantities:q
  },{rate:25,currency:'MAD'});
  assert.equal(display.payableMins,1440);
  assert.equal(display.amountValue,0);
  assert.equal(display.amountText,'');
  const pdf=pdfLayoverRows([{
    stations:'TNG',start:'2026-12-18T10:00',notReceived:true,layover:1440,allowance:0,
    layoverQuantities:q,universalLayover:{grossTotal:600,currency:'MAD',payslip:'excluded'}
  }],{rate:25});
  assert.equal(pdf[0].totalTime,'24:00');
  assert.equal(pdf[0].amount,'');
  assert.equal(pdf[0].outOfPayroll,'');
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

test('nights count local midnights crossed',()=>{
  const settings=normalizeLayoverSettings({
    enabled:true,paidBy:'nights',rate:50,utcOffsetHours:0
  });
  const q=computeLayoverQuantities({
    start:'2026-12-18T22:00',end:'2026-12-19T06:00',settings
  });
  assert.equal(q.payableUnit,'nights');
  assert.equal(q.payableQuantity,1);
  const sameDay=computeLayoverQuantities({
    start:'2026-12-18T10:00',end:'2026-12-18T22:00',settings
  });
  assert.equal(sameDay.payableQuantity,0);
});

test('included entries show only the deduction selected in settings',()=>{
  const entries=[{id:'a',date:'2026-08-03',dutyType:'Flight',dep:'TNG',arr:'SAW',credit:240,airTime:240,totalDuty:300}];
  const quantities={included:[{id:'a',creditMinutes:240,flightMinutes:240,dutyMinutes:300}]};
  const dutyOnly=includedEntriesView(entries,quantities,{credit:false,flight:false,duty:true});
  assert.deepEqual(dutyOnly[0].deductions.map(row=>row.label),['Duty Time']);
  const flightOnly=includedEntriesView(entries,quantities,{credit:false,flight:true,duty:false});
  assert.deepEqual(flightOnly[0].deductions.map(row=>row.label),['Flight Time','Duty Time']);
  const none=includedEntriesView(entries,null,{credit:true,flight:true,duty:true});
  assert.deepEqual(none[0].deductions,[]);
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
    id:'t1',createdDate:'2026-12-20',base:'CMN',name:'TNG',
    start:'2026-12-20T08:00',end:'2026-12-20T20:00',
    quantities:q
  });
  assert.equal(row.name,'TNG');
  assert.equal(row.stations,undefined);
  assert.equal(row.trip,q.totalDurationMinutes);
  assert.equal(row.layover,q.totalPayableMinutes);
  assert.equal(row.allowance,0);
  assert.equal(row.allowanceCurrency,'');
  assert.equal(row.universalLayover,undefined);
  assert.equal(row.layoverQuantities,undefined);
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

test('throwing Core helpers do not abort layover quantities',()=>{
  const settings=normalizeLayoverSettings({
    enabled:true,paidBy:'hours',rate:25,currency:'MAD',
    deduct:{credit:true,flight:true,duty:true}
  });
  const boom=()=>{throw new Error('HELPER_BOOM')};
  const q=computeLayoverQuantities({
    start:'2026-12-21T08:00',end:'2026-12-22T08:00',settings,
    activities:[{id:'a1',date:'2026-12-21',dutyType:'Flight',dep:'CMN',arr:'TNG',credit:60,totalDuty:90}],
    helpers:{
      entryStartMs:()=>Date.parse('2026-12-21T10:00Z'),
      entryEndMs:()=>Date.parse('2026-12-21T12:00Z'),
      isFlight:boom,
      blockStartMs:boom,
      blockEndMs:boom,
      dutyStartMs:boom,
      dutyEndMs:boom,
      creditMinutes:boom
    }
  });
  assert.ok(q);
  assert.equal(q.totalDurationMinutes,1440);
  assert.ok(q.warnings.includes('helperFailed'));
  assert.equal(q.dutySumMinutes,90);
  assert.equal(q.deductedMinutes,150);
  assert.equal(q.totalPayableMinutes,1440-150);
});

test('buildRecord survives helper boom via safe deductions',()=>{
  const engine=createLayoverEngine({
    settings:()=>({enabled:true,paidBy:'hours',rate:25,currency:'MAD',deduct:{credit:true,flight:true,duty:true}}),
    currency:()=>'MAD',
    listIncludedActivities:()=>[{id:'a1',date:'2026-12-21',dutyType:'Flight',credit:30}],
    entryStartMs:()=>{throw new Error('HELPER_BOOM')},
    entryEndMs:()=>{throw new Error('HELPER_BOOM')},
    creditMinutes:()=>{throw new Error('HELPER_BOOM')},
    isFlight:()=>{throw new Error('HELPER_BOOM')},
    stamp:row=>row
  });
  const trip=engine.buildRecord({
    id:'t-boom',createdDate:'2026-12-21',base:'CMN',name:'TNG',
    start:'2026-12-21T08:00',end:'2026-12-22T08:00'
  });
  assert.ok(trip);
  assert.equal(trip.id,'t-boom');
  assert.equal(trip.trip,1440);
});

test('buildRecord edit upsert keeps the same trip id',()=>{
  const engine=createLayoverEngine({
    settings:()=>({enabled:true,paidBy:'hours',rate:25,currency:'MAD'}),
    currency:()=>'MAD',
    listIncludedActivities:()=>[],
    stamp:row=>row
  });
  const existing={
    id:'trip-edit-1',createdDate:'2026-12-01',base:'CMN',name:'TNG',
    start:'2026-12-21T08:00',end:'2026-12-22T08:00',trip:1440,duty:0,layover:1440,remarks:'was'
  };
  const updated=engine.buildRecord({
    existing,id:existing.id,createdDate:'2026-12-99',base:'CMN',name:'BCN',
    start:'2026-12-21T09:00',end:'2026-12-22T09:00',remarks:'now',
    notReceived:true
  });
  assert.ok(updated);
  assert.equal(updated.id,'trip-edit-1');
  assert.equal(updated.name,'BCN');
  assert.equal(updated.stations,undefined);
  assert.equal(updated.remarks,'now');
  assert.equal(updated.notReceived,true);
  assert.equal(updated.createdDate,'2026-12-01');
});
