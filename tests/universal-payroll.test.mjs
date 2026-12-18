import test from 'node:test';
import assert from 'node:assert/strict';
import {
  defaultUniversalConfig,fixedComponents,guaranteedCreditMinutes,nexapayDocument,payrollCheckPdf,payrollDisplayLines,
  projectUniversalPayroll,projectLayovers,projectPayrollLayoverAmount,readNexapay,mergeNexapayImport,rememberRoute,resolveDistance,
  scaleAmountFromTiers,timeQuantityFromFacts,normalizeConfig,syncProgressiveTiersFromUpTo,payBasisPartForDuty,sumPayBasisParts
} from '../Common/modules/universal-payroll.mjs';

function motorLayover({paidHours,parts}){
  const components=parts.map(([key,label,quantity,rate])=>({key,label,quantity,gross:quantity*rate,taxPct:0}));
  const gross=components.reduce((sum,item)=>sum+item.gross,0);
  return {payslip:'included',paidLayoverMinutes:paidHours*60,tripMinutes:paidHours*60,currency:'MAD',components,grossTotal:gross,allowance:gross};
}

function config(patch){
  const base=defaultUniversalConfig();
  return normalizeConfig({...base,...patch,profile:{...base.profile,...(patch.profile||{}),functions:{...base.profile.functions,...(patch.profile?.functions||{})}},fixed:{...base.fixed,...(patch.fixed||{})},variable:{...base.variable,...(patch.variable||{})},functionVariable:{...base.functionVariable,...(patch.functionVariable||{})},layover:{...base.layover,...(patch.layover||{})},guaranteed:{...base.guaranteed,...(patch.guaranteed||{})},nightPay:{...base.nightPay,...(patch.nightPay||{})},trainingVariable:{...base.trainingVariable,...(patch.trainingVariable||{})},callFromDayOff:{...base.callFromDayOff,...(patch.callFromDayOff||{})},holidayDuty:{...base.holidayDuty,...(patch.holidayDuty||{})},airportAllowance:{...base.airportAllowance,...(patch.airportAllowance||{})}});
}

test('fixed part sums basic, additional, selected functions and both seniority forms',()=>{
  const cfg=config({
    profile:{functions:{management:true,training:false}},
    fixed:{
      basic:{enabled:true,amount:10000,taxPct:10},
      additional:{enabled:true,amount:2000,taxPct:0},
      functions:{management:{enabled:true,amount:1500,taxPct:0},training:{enabled:true,amount:999,taxPct:0}},
      seniorityAmount:{enabled:true,amount:500,taxPct:0},
      seniorityPercent:{enabled:true,rate:5,taxPct:0,bases:{basic:true,additional:true,management:false}}
    }
  });
  const rows=fixedComponents(cfg);
  assert.equal(rows.find(row=>row.id==='function-training'),undefined);
  assert.equal(rows.find(row=>row.id==='seniority-percent').amount,600);
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{}});
  assert.deepEqual(result.lines.map(line=>line.name),['Fixed Salary']);
  assert.equal(result.fixedTotal,14600);
  assert.equal(result.tax,1000);
  assert.equal(result.net,13600);
  assert.equal(result.netIsEstimate,true);
});

test('rank does not change the fixed total',()=>{
  const fixed={basic:{enabled:true,amount:1000,taxPct:0}};
  const captain=projectUniversalPayroll({config:config({profile:{rank:'CPT'},fixed}),viewMonth:'2026-11',factsByMonth:{}});
  const officer=projectUniversalPayroll({config:config({profile:{rank:'FO'},fixed}),viewMonth:'2026-11',factsByMonth:{}});
  assert.equal(captain.fixedTotal,officer.fixedTotal);
});

test('T01 payroll Time Based Pay uses stored Credit Hours',()=>{
  const facts={'2026-11':{airTimeHours:2,scheduledBlockHours:2.5,actualBlockHours:2+1/3,creditHours:3}};
  for(const basis of ['airTime','scheduledBlock','actualBlock','creditHours']){
    const cfg=config({variable:{time:{enabled:true,basis,period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:60,taxPct:0,unlimited:true}]}}});
    const line=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:facts}).lines.find(l=>l.id==='time');
    assert.equal(Math.round(line.amount),180,basis);
  }
  assert.equal(timeQuantityFromFacts({airTimeHours:null},'airTime').missing,true);
});

test('time line uses Flight Activity Pay and duration formatting',()=>{
  const cfg=config({variable:{time:{enabled:true,basis:'scheduledBlock',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:60,taxPct:0,unlimited:true}]}}});
  const line=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:2.5}}}).lines.find(l=>l.id==='time');
  assert.equal(line.name,'Flight Activity Pay');
  assert.equal(line.quantityFormat,'duration');
});

test('T02 progressive tiers with per-tier tax',()=>{
  const cfg=config({variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:3,tiers:[
    {from:0,to:50,rate:0,taxPct:0},
    {from:50,to:75,rate:300,taxPct:20},
    {from:75,to:'',rate:500,taxPct:25,unlimited:true}
  ]}}});
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:85}}});
  const time=result.lines.find(l=>l.id==='time');
  assert.equal(time.amount,12500);
  assert.equal(time.tax,2750);
  assert.equal(result.net,9750);
});

test('T03 fixed plus zero band then open rate',()=>{
  const cfg=config({
    fixed:{basic:{enabled:true,amount:5000,taxPct:0}},
    variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:2,tiers:[{from:0,to:60,rate:0,taxPct:0},{from:60,to:'',rate:100,taxPct:0,unlimited:true}]}}
  });
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:75}}});
  assert.equal(result.gross,6500);
});

test('annual period does not invent settlement',()=>{
  const cfg=config({variable:{time:{enabled:true,basis:'creditHours',period:'annual',tierCount:1,tiers:[{from:0,to:'',rate:300,unlimited:true}]}}});
  const line=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:980}}}).lines.find(l=>l.id==='time');
  assert.equal(line.amount,0);
  assert.equal(line.disabledReason,'annual_period_undecided');
});

test('legacy thenRate tiers still compute after normalize',()=>{
  const cfg=config({variable:{time:{enabled:true,tiers:[{upTo:2,rate:10}],thenRate:30,taxPct:0}}});
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:5,flightCount:3}}});
  assert.equal(result.lines.find(line=>line.id==='time').amount,110);
});

test('unique payment tiers apply to stored Credit Hours and layover is not re-rated',()=>{
  const cfg=config({
    variable:{time:{enabled:true,tierCount:1,tiers:[{from:0,to:'',rate:50,unlimited:true}]}},
    layover:{enabled:true,components:{layoverHours:{enabled:true,rate:30,taxPct:0},offDaysAway:{enabled:true,rate:500,taxPct:0}}}
  });
  const layover=projectLayovers({config:cfg,trips:[{id:'t1',start:'2026-11-01T08:00',end:'2026-11-03T18:00',universalLayover:motorLayover({paidHours:50,parts:[['paidLayoverHours','Layover Hours',50,30],['offDays','OFF Days Away from Base',1,500]]})}]});
  assert.equal(layover.totalPaidHours,50);
  assert.equal(layover.totalEconomicAllowance,2000);
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:40,flightCount:40,layoverProjection:layover}}});
  assert.equal(result.lines.find(l=>l.id==='time').amount,2000);
  assert.equal(result.lines.find(l=>l.id==='layover').amount,2000);
  assert.equal(result.lines.find(l=>l.id==='layover').quantity,50);
});

test('additional variable pay appears only for a selected function',()=>{
  const hidden=projectUniversalPayroll({config:config({functionVariable:{training:{enabled:true,quantity:'trainingSectors',rate:50,taxPct:0}}}),viewMonth:'2026-11',factsByMonth:{'2026-11':{trainingSectors:2}}});
  assert.equal(hidden.lines.some(line=>line.id==='variable-training'),false);
  const shown=projectUniversalPayroll({config:config({profile:{functions:{training:true}},functionVariable:{training:{enabled:true,quantity:'trainingSectors',rate:50,taxPct:0}}}),viewMonth:'2026-11',factsByMonth:{'2026-11':{trainingSectors:2}}});
  assert.equal(shown.lines.find(line=>line.id==='variable-training').amount,100);
});

test('training multi-mode amount and credit; percentage without base stays disabled',()=>{
  const cfg=config({
    profile:{functions:{training:true}},
    trainingVariable:{
      flightTraining:{enabled:true,amount:{enabled:true,basis:'perSector',rate:500,taxPct:0},creditHours:{enabled:false},percentage:{enabled:true,rate:10,base:''}},
      simulatorTraining:{enabled:true,amount:{enabled:true,basis:'perSession',rate:1000,taxPct:0},creditHours:{enabled:true,basis:'perSession',coefficient:5,rate:5},percentage:{enabled:false}},
      groundCourse:{enabled:true,amount:{enabled:true,basis:'perHour',rate:250,taxPct:0},creditHours:{enabled:false},percentage:{enabled:false}}
    },
    variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:10,unlimited:true}]}}
  });
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:0,trainingSectors:10,simCount:2,groundCourseHours:8}}});
  assert.equal(result.lines.find(l=>l.id==='training-flightTraining-amount').amount,5000);
  assert.equal(result.lines.find(l=>l.id==='training-simulatorTraining-amount').amount,2000);
  assert.equal(result.lines.find(l=>l.id==='training-groundCourse-amount').amount,2000);
  assert.equal(result.lines.find(l=>l.id==='training-flightTraining-percentage').disabledReason,'percentage_base_undecided');
  assert.equal(result.lines.find(l=>l.id==='time').quantity,0);
});

test('SIM quantities never leak into Ground Training or Office Duty',()=>{
  const cfg=config({
    profile:{functions:{training:true,office:true}},
    trainingVariable:{
      groundCourse:{enabled:true,amount:{enabled:true,basis:'perSession',rate:100,taxPct:0},creditHours:{enabled:false},percentage:{enabled:false}},
      simulatorTraining:{enabled:true,amount:{enabled:true,basis:'perHour',rate:50,taxPct:0},creditHours:{enabled:false},percentage:{enabled:false}}
    },
    additionalVariable:{office:{enabled:true,amount:{enabled:true,basis:'perSession',rate:999,taxPct:0},creditHours:{enabled:false},percentage:{enabled:false}}}
  });
  const facts={'2026-11':{
    creditHours:40,simCount:3,simHours:12,groundCourseHours:8,groundCourseCount:2,officeHours:5,officeDays:2,officeDuties:2
  }};
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:facts});
  // Ground perSession uses groundCourseCount (2), not simCount (3)
  assert.equal(result.lines.find(l=>l.id==='training-groundCourse-amount').amount,200);
  // SIM perHour uses simHours (12), not training/flight hours
  assert.equal(result.lines.find(l=>l.id==='training-simulatorTraining-amount').amount,600);
  // Office perSession must be 0 — never simCount
  assert.equal(result.lines.find(l=>l.id==='additional-office-amount').amount,0);
});

test('projectLayovers reads stored layover minutes and allowance',()=>{
  const cfg=config({
    layover:{
      enabled:true,
      holidayAllowance:{enabled:true,amount:150},
      components:{
        layoverHours:{enabled:true,rate:30,taxPct:10},
        offDaysAway:{enabled:true,rate:500,taxPct:0},
        perTrip:{enabled:true,rate:200,taxPct:0}
      }
    }
  });
  const trip={
    id:'live',start:'2026-12-01T08:00',end:'2026-12-02T08:00',
    name:'TNG',trip:1440,duty:0,layover:1440,allowance:1570,allowanceCurrency:'MAD',
    holiday:true,off:true
  };
  const projected=projectLayovers({config:cfg,trips:[trip]});
  assert.equal(projected.totalPaidHours,24);
  assert.equal(projected.totalEconomicAllowance,1570);
  assert.equal(projected.tax,0);
  assert.equal(projected.trips[0].name,'TNG');
  assert.deepEqual(projected.trips[0].components,[]);
  const direct=projectPayrollLayoverAmount({config:cfg,input:{payableUnit:'hours',payableQuantity:24,totalPayableMinutes:1440,sendPayableToPayroll:true,holiday:true,off:true}});
  assert.equal(direct.amount,1570);
  assert.equal(direct.tax,72);
  const bare=projectLayovers({config:cfg,trips:[{id:'bare',layoverQuantities:{totalPayableMinutes:1440}}]});
  assert.equal(bare.totalPaidHours,0);
  assert.equal(bare.totalEconomicAllowance,0);
});

test('layover outside payslip is excluded from payroll monthly sum',()=>{
  const cfg=config({
    layover:{enabled:true,components:{layoverHours:{enabled:true,rate:30,taxPct:0}}}
  });
  const layover=projectLayovers({config:cfg,trips:[
    {id:'in',start:'2026-10-01T08:00',end:'2026-10-02T08:00',payslipInclusion:'included',universalLayover:motorLayover({paidHours:20,parts:[['paidLayoverHours','Layover Hours',20,30]]})},
    {id:'out',start:'2026-10-05T08:00',end:'2026-10-06T08:00',payslipInclusion:'outside',cashAmount:100,cashCurrency:'EUR',universalLayover:motorLayover({paidHours:10,parts:[['paidLayoverHours','Layover Hours',10,30]]})}
  ]});
  assert.equal(layover.totalPaidHours,20);
  assert.equal(layover.totalEconomicAllowance,600);
  assert.equal(layover.outsidePaidHours,10);
  assert.equal(layover.outsideEconomicAllowance,300);
  assert.equal(layover.trips.find(t=>t.id==='out').cashAmount,100);
  const nov=projectLayovers({config:cfg,trips:[
    {id:'nov',start:'2026-11-01T08:00',end:'2026-11-02T08:00',universalLayover:motorLayover({paidHours:20,parts:[['paidLayoverHours','Layover Hours',20,30]]})}
  ]});
  assert.equal(nov.totalPaidHours,20);
  assert.equal(nov.totalEconomicAllowance,600);
  const payroll=projectUniversalPayroll({config:cfg,viewMonth:'2026-10',factsByMonth:{'2026-10':{layoverProjection:layover}}});
  assert.equal(payroll.lines.find(l=>l.id==='layover').amount,600);
  assert.equal(payroll.lines.find(l=>l.id==='layover').quantity,20);
});

test('night flight universal amount + credit; scheduled night missing is explicit',()=>{
  const cfg=config({nightPay:{enabled:true,amount:{enabled:true,basis:'actualNightHours',rate:100,taxPct:0},creditHours:{enabled:true,basis:'actualNightHours',coefficient:0.5},percentage:{enabled:false}}});
  const ok=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{nightHours:10,creditHours:0}}});
  assert.equal(ok.lines.find(l=>l.id==='night-amount').amount,1000);
  assert.equal(ok.lines.find(l=>l.id==='night-credit').creditHours,5);
  assert.deepEqual(ok.creditDetails,[{id:'night-credit',name:'Night Flight',hours:5,basis:'actualNightHours'}]);
  const missing=projectUniversalPayroll({config:config({nightPay:{enabled:true,amount:{enabled:true,basis:'scheduledNightHours',rate:100,taxPct:0}}}),viewMonth:'2026-11',factsByMonth:{'2026-11':{scheduledNightHours:null}}});
  assert.equal(missing.lines.find(l=>l.id==='night-amount').disabledReason,'missing_basis_data');
});

test('night pay modes: fixed amount, percentage of base, actual night hours',()=>{
  const fixed=config({
    fixed:{basic:{enabled:true,amount:10000,taxPct:0},additional:{enabled:true,amount:2000,taxPct:0}},
    nightPay:{enabled:true,amount:{enabled:true,basis:'fixedAmount',rate:750,taxPct:0},percentage:{enabled:false},creditHours:{enabled:false}}
  });
  const fixedPay=projectUniversalPayroll({config:fixed,viewMonth:'2026-11',factsByMonth:{'2026-11':{nightHours:10}}});
  assert.equal(fixedPay.lines.find(l=>l.id==='night-amount').amount,750);
  assert.equal(fixedPay.lines.find(l=>l.id==='night-amount').basis,'fixedAmount');

  const hours=config({nightPay:{enabled:true,amount:{enabled:true,basis:'actualNightHours',rate:80,taxPct:0},percentage:{enabled:false}}});
  const hoursPay=projectUniversalPayroll({config:hours,viewMonth:'2026-11',factsByMonth:{'2026-11':{nightHours:12.5}}});
  assert.equal(hoursPay.lines.find(l=>l.id==='night-amount').amount,1000);

  const pct=config({
    fixed:{basic:{enabled:true,amount:10000,taxPct:0}},
    nightPay:{enabled:true,amount:{enabled:false},percentage:{enabled:true,rate:5,base:'basic',taxPct:0},creditHours:{enabled:false}}
  });
  const pctPay=projectUniversalPayroll({config:pct,viewMonth:'2026-11',factsByMonth:{'2026-11':{nightHours:8}}});
  assert.equal(pctPay.lines.find(l=>l.id==='night-percentage').amount,500);
  assert.equal(pctPay.lines.find(l=>l.id==='night-percentage').basis,'basic');

  const pctFixed=config({
    fixed:{basic:{enabled:true,amount:10000,taxPct:0},additional:{enabled:true,amount:2000,taxPct:0}},
    nightPay:{enabled:true,percentage:{enabled:true,rate:10,base:'fixed',taxPct:0}}
  });
  const pctFixedPay=projectUniversalPayroll({config:pctFixed,viewMonth:'2026-11',factsByMonth:{'2026-11':{}}});
  assert.equal(pctFixedPay.lines.find(l=>l.id==='night-percentage').amount,1200);
});

test('call from day off and airport allowance',()=>{
  const cfg=config({
    callFromDayOff:{enabled:true,amount:{enabled:true,basis:'perDay',rate:500,taxPct:0},creditHours:{enabled:true,basis:'perDay',coefficient:3}},
    airportAllowance:{enabled:true,rules:[{icao:'ZULS',basis:'landing',amount:120,taxPct:0},{icao:'ZULS',basis:'takeoff',amount:100,taxPct:0}]}
  });
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{dayOffCalls:1,airportCounts:{ZULS:{takeoff:1,landing:1,sector:1}},creditHours:0}}});
  assert.equal(result.lines.find(l=>l.id==='call-amount').amount,500);
  assert.equal(result.lines.find(l=>l.id==='call-credit').creditHours,3);
  assert.equal(result.lines.find(l=>l.id==='airport').amount,220);
});

test('holiday without dates stays open (§21)',()=>{
  const cfg=config({holidayDuty:{enabled:true,amount:{enabled:true,basis:'perDay',rate:150,taxPct:0},dates:[]}});
  const line=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{}}).lines.find(l=>l.id==='holiday');
  assert.equal(line.disabledReason,'holiday_calendar_undecided');
});

test('guaranteed credit keeps the most favourable option inside the perimeter',()=>{
  const minimum=guaranteedCreditMinutes({earnedMinutes:60,dutyMinutes:180,tripMinutes:400,days:1,guaranteed:{dutyRig:true,dutyRatio:0.5,tripRig:true,tripRatio:0.25,dailyMinimum:true,dailyMinutes:50,mode:'minimum',perimeter:'month'}});
  assert.equal(minimum.minutes,100);
  const additional=guaranteedCreditMinutes({earnedMinutes:60,dutyMinutes:180,tripMinutes:40,days:1,guaranteed:{dutyRig:true,dutyRatio:0.5,tripRig:true,tripRatio:0.25,dailyMinimum:false,mode:'additional',perimeter:'month'}});
  assert.equal(additional.minutes,150);
  const perDuty=guaranteedCreditMinutes({guaranteed:{dutyRig:true,dutyRatio:0.5,mode:'minimum',perimeter:'duty'},units:[
    {earned:8*60,dutyMinutes:8*60,days:1},{earned:2*60,dutyMinutes:10*60,days:1}
  ]});
  assert.equal(perDuty.minutes,13*60);
  const planExample=guaranteedCreditMinutes({earnedMinutes:16*60,dutyMinutes:24*60,tripMinutes:70*60,guaranteed:{dutyRig:true,dutyRatio:1/2,tripRig:true,tripRatio:1/3.5,mode:'minimum',perimeter:'month'}});
  assert.equal(planExample.minutes,20*60);
});

test('distance basis published vs great circle; manual wins',()=>{
  const airports=code=>({BGY:{lat:45.67,lon:9.70},CMN:{lat:33.37,lon:-7.59}}[code]);
  const calculated=resolveDistance({dep:'BGY',arr:'CMN',table:{},airports,unit:'NM',basis:'greatCircle'});
  assert.ok(calculated.nm>800);
  const table=rememberRoute({},'BGY','CMN',900,'both');
  assert.equal(resolveDistance({dep:'CMN',arr:'BGY',table,airports,unit:'KM',basis:'published'}).source,'published');
  assert.equal(resolveDistance({dep:'BGY',arr:'CMN',table:{},airports,basis:'published'}).source,'missing-published');
  assert.ok(resolveDistance({dep:'BGY',arr:'CMN',table:{},airports,basis:'published'}).proposedNm>800);
  assert.equal(resolveDistance({dep:'BGY',arr:'CMN',manualNm:10,table,airports,basis:'published'}).source,'manual');
  const AtoB=resolveDistance({dep:'AAA',arr:'BBB',manualNm:650,table:{},airports:()=>null,unit:'NM',basis:'greatCircle'});
  const published=resolveDistance({dep:'AAA',arr:'BBB',table:{'AAA-BBB':680},airports:()=>null,unit:'NM',basis:'published'});
  assert.equal(AtoB.nm*2,1300);
  assert.equal(published.nm*2,1360);
});

test('nexapay privacy strips amounts/tax and merge preserves omitted personal values',()=>{
  const full=config({profile:{rank:'CPT'},fixed:{basic:{enabled:true,amount:10,taxPct:12}}});
  const doc=nexapayDocument(full,{includeFixedAmounts:false,includeTaxRates:false,appNight:{nightStart:'18:00',nightEnd:'05:00',nightPremiumPct:50}});
  assert.equal(doc.version,2);
  assert.equal(doc.config.fixed.basic.amount,'');
  assert.equal(doc.config.fixed.basic.taxPct,'');
  assert.equal(doc.meta.nightWindow.nightStart,'18:00');
  const imported=readNexapay(JSON.stringify(doc));
  const merged=mergeNexapayImport(full,imported.config,{includeFixedAmounts:false,includeTaxRates:false});
  assert.equal(merged.fixed.basic.amount,10);
  assert.equal(merged.fixed.basic.taxPct,12);
  assert.throws(()=>readNexapay('{"type":"other"}'));
});

test('payslip display aggregates SIM/Ground/Office instead of splitting',()=>{
  const lines=payrollDisplayLines([
    {id:'fixed-salary',name:'Fixed Salary',amount:1000,tax:0},
    {id:'time',name:'Credit Hours',quantity:10,quantityFormat:'duration',amount:100,tax:0},
    {id:'training-simulatorTraining-amount',name:'Simulator Training',amount:500,tax:0},
    {id:'training-groundCourse-amount',name:'Ground Training',amount:250,tax:0},
    {id:'additional-office-amount',name:'Office Duty',amount:100,tax:0},
    {id:'training-simulatorTraining-credit',name:'Simulator Training credit',kind:'credit',amount:0,creditHours:5}
  ]);
  assert.deepEqual(lines.map(l=>l.id),['fixed-salary','time','activities-aggregate']);
  assert.equal(lines.find(l=>l.id==='activities-aggregate').amount,850);
});

test('Credit H Time skips bonus CH already inside roster monthCreditMins',()=>{
  const cfg=config({
    profile:{functions:{training:true}},
    trainingVariable:{
      simulatorTraining:{enabled:true,creditHours:{enabled:true,basis:'perSession',coefficient:5,rate:5},amount:{enabled:false},percentage:{enabled:false}}
    },
    variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:10,unlimited:true}]}}
  });
  // Roster TOT already includes 10h SIM operational credit; bonus would also be 2×5=10 — fold must skip overlap.
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{
    '2026-11':{creditHours:90.75,rosterEmbeddedCreditHours:10,simCount:2,simHours:8}
  }});
  const time=result.lines.find(l=>l.id==='time');
  assert.equal(time.quantity,90.75);
  assert.equal(time.amount,907.5); // money uses cleaned qty, not qty+bonus
  assert.equal(time.bonusCreditHours,0);
  assert.equal(time.bonusCreditHoursSkipped,10);
  assert.equal(result.guaranteed,null);
});

test('basis pay amounts retie to cleaned stored Credit Hours',()=>{
  const cfg=config({
    profile:{functions:{training:true}},
    trainingVariable:{
      simulatorTraining:{enabled:true,creditHours:{enabled:true,basis:'perSession',coefficient:5,rate:5},amount:{enabled:false},percentage:{enabled:false}}
    },
    variable:{
      time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:10,unlimited:true}]}
    }
  });
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{
    '2026-11':{creditHours:90.75,rosterEmbeddedCreditHours:10,simCount:2,distance:1000,flightCount:40}
  }});
  const time=result.lines.find(l=>l.id==='time');
  assert.equal(time.quantity,90.75);
  assert.equal(time.amount,907.5);
  assert.equal(result.lines.find(l=>l.id==='distance'),undefined);
  assert.equal(result.lines.find(l=>l.id==='sector'),undefined);
});

test('PDF omits Guaranteed earned when Guaranteed Credit is off',()=>{
  const cfg=config({
    guaranteed:{enabled:false},
    variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:10,unlimited:true}]}}
  });
  const projected=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{
    '2026-11':{creditHours:90.75,guaranteed:{minutes:90.75*60,chosen:'earned'},flightCredits:[{date:'2026-11-01',flightNo:'MAC1',dep:'CMN',arr:'BCN',creditHours:2}]}
  }});
  assert.equal(projected.guaranteed,null);
  const pdf=payrollCheckPdf({...projected,config:cfg,frozen:true});
  assert.doesNotMatch(pdf,/Guaranteed \(earned\)/);
  assert.doesNotMatch(pdf,/Guaranteed/);
});

test('payroll PDF aligns activities, training and positioning, and reconciles Extra',()=>{
  const cfg=config({
    profile:{functions:{training:true}},
    variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:1,tiers:[{from:0,to:'',rate:10,unlimited:true}]}},
    layover:{enabled:true,components:{layoverHours:{enabled:true,rate:40}}}
  });
  const pdf=payrollCheckPdf({
    viewMonth:'2026-12',currency:'MAD',gross:1580,config:cfg,
    lines:[
      {id:'time',basis:'creditHours',quantity:14,amount:140},
      {id:'training-simulatorTraining-amount',name:'Simulator Training',basis:'perSession',quantity:1,amount:1000},
      {id:'training-flightTraining-amount',name:'Flight Training',basis:'perSector',quantity:1,amount:30},
      {id:'training-groundCourse-amount',name:'Ground Course',basis:'perHour',quantity:2,amount:100},
      {id:'layover',name:'Layover',amount:100},{id:'fixed-salary',name:'Fixed Salary',amount:150},
      {id:'call-amount',name:'Call from Day Off',basis:'perDay',quantity:1,amount:60}
    ],
    flightCredits:[{date:'2026-12-03',flightNo:'NX224',callFromDayOff:true,dep:'CMN',arr:'ORY',creditHours:4.5},{date:'2026-12-04',flightNo:'LONG1234',dep:'CMN',arr:'ORY',creditHours:0}],
    reportDuties:[{date:'2026-12-06',symbol:'STBY',detail:'Standby',creditHours:1},
      {id:'sim-1',date:'2026-12-08',detail:'Duplicate sim',creditHours:5},
      {id:'pos-1',date:'2026-12-16',detail:'Duplicate positioning',creditHours:1.5}],
    reportTraining:[
      {date:'2026-12-07',kind:'flight',role:'Instructor',eligible:true,payHours:2},
      {id:'sim-1',date:'2026-12-08',kind:'sim',role:'Instructor',eligible:true,payHours:4,creditHours:5},
      {date:'2026-12-09',kind:'sim',role:'Trainee',eligible:false,payHours:4,creditHours:0},
      {date:'2026-12-11',kind:'ground',role:'Instructor',eligible:true,payHours:2,creditHours:2},
      {date:'2026-12-12',kind:'ground',role:'Trainee',eligible:true,payHours:0,creditHours:0}
    ],
    positioningCredits:[
      {id:'pos-1',date:'2026-12-16',dep:'CMN',arr:'ORY',creditHours:1.5,hours:3},
      {date:'2026-12-18',dep:'ORY',arr:'CMN',creditHours:0}
    ],
    dayOffRows:[{date:'2026-12-03',label:'NX224',hours:5,sectors:1}],
    layoverProjection:{enabled:true,trips:[{start:'2026-12-14',name:'Paris',amount:100,paySlipInclusion:'included',cashAmount:123,cashCurrency:'USD'}]}
  },{formatDate:value=>value.length===10?value.slice(8)+'/'+value.slice(5,7)+'/'+value.slice(0,4):value});
  const row=date=>pdf.split('\n').find(line=>line.startsWith('('+date))?.slice(1,-5);
  const cells=date=>[row(date).slice(55,64).trim(),row(date).slice(66,82).trim()];
  assert.match(row('03/12/2026'),/^03\/12\/2026\* +FLT +NX224 +CMN +ORY/);
  assert.match(row('06/12/2026'),/STBY +Standby/);
  assert.deepEqual(cells('03/12/2026'),['04:30','45.00 MAD']);
  assert.deepEqual(cells('08/12/2026'),['05:00','1,000.00 MAD']);
  assert.match(row('09/12/2026'),/Simulator \/ Trainee/);
  assert.deepEqual(cells('09/12/2026'),['','']);
  assert.deepEqual(cells('11/12/2026'),['02:00','100.00 MAD']);
  assert.match(row('12/12/2026'),/Ground course \/ Trainee/);
  assert.deepEqual(cells('16/12/2026'),['01:30','']);
  assert.deepEqual(cells('18/12/2026'),['','']);
  assert.doesNotMatch(pdf,/Duplicate sim|Duplicate positioning/);
  assert.equal(row('03/12/2026').indexOf('CMN'),row('04/12/2026').indexOf('CMN'));
  assert.equal(row('03/12/2026').indexOf('ORY'),row('04/12/2026').indexOf('ORY'));
  assert.match(row('07/12/2026'),/Flight Training \/ Instructor/);
  assert.deepEqual(cells('07/12/2026'),['','30.00 MAD']);
  assert.match(pdf,/03\/12\/2026 +Day Off worked \/ NX224 +Open +60\.00 MAD/);
  const cash=pdf.split('\n').find(line=>line.includes('Paris')&&line.includes('Cash')).slice(1);
  assert.equal(cash.replaceAll(/\\[0-7]{3}/g,'·').replaceAll('\\(', '(').replaceAll('\\)', ')').slice(66,82).trim(),'(123.00 USD)');
  const [detail,totals]=pdf.split('(Totals)');
  assert.doesNotMatch(detail,/Fixed Salary/);
  assert.match(totals,/Fixed Salary +150\.00 MAD/);
  assert.match(totals,/Credit Hours +140\.00 MAD/);
  assert.match(totals,/Flight Training +30\.00 MAD/);
  assert.match(totals,/Layover +100\.00 MAD/);
  assert.match(totals,/Fixed Salary[^\n]*[\s\S]*Credit Hours[^\n]*[\s\S]*Layover[^\n]*[\s\S]*Simulator Training/);
  assert.match(totals,/Total Payroll +1,580\.00 MAD/);
  assert.doesNotMatch(pdf,/Off \/ Dirty extras|Estimated Net|Currency:|Status:/);
  assert.match(pdf,/Courier-Bold/);
});

test('scaleAmountFromTiers progressive bands',()=>{
  const scaled=scaleAmountFromTiers(5,[{from:0,to:2,rate:10},{from:2,to:'',rate:30,unlimited:true}]);
  assert.equal(scaled.amount,110);
});

test('Up to tiers sync preserves progressive From/To math',()=>{
  const synced=syncProgressiveTiersFromUpTo([
    {to:50,rate:0,taxPct:0},
    {to:75,rate:300,taxPct:20},
    {to:'',rate:500,taxPct:25,unlimited:true}
  ]);
  assert.deepEqual(synced.map(t=>({from:t.from,to:t.to,unlimited:!!t.unlimited})),[
    {from:0,to:50,unlimited:false},
    {from:50,to:75,unlimited:false},
    {from:75,to:'',unlimited:true}
  ]);
  const cfg=config({variable:{time:{enabled:true,basis:'creditHours',period:'monthly',tierCount:3,tiers:synced}}});
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:85}}});
  assert.equal(result.lines.find(l=>l.id==='time').amount,12500);
  assert.equal(result.lines.find(l=>l.id==='time').tax,2750);
});

test('Up to sync keeps empty last band editable unless Unlimited is checked',()=>{
  const typed=syncProgressiveTiersFromUpTo([
    {to:60,rate:0},
    {to:90,rate:10,unlimited:false}
  ]);
  assert.equal(typed[1].unlimited,false);
  assert.equal(typed[1].to,90);
  assert.equal(typed[1].from,60);
  const open=syncProgressiveTiersFromUpTo([{to:'',rate:10,unlimited:false}]);
  assert.equal(open[0].unlimited,false);
  assert.equal(open[0].to,'');
});

test('homogeneous DHD pay quantities join Time/Distance/Sector sums',()=>{
  const flight=payBasisPartForDuty({role:'flight',creditMins:120,scheduleMins:150,blockMins:140,airMins:130,hasRoute:true});
  const dhd=payBasisPartForDuty({role:'positioning',creditRule:'editable',creditMins:60,scheduleMins:90,blockMins:0,airMins:0,hasRoute:true});
  const simExcluded=payBasisPartForDuty({role:'other',creditRule:'editable-sim',creditMins:300,scheduleMins:300,hasRoute:false});
  const totals=sumPayBasisParts([flight,dhd,simExcluded]);
  assert.equal(totals.creditMins,180);
  assert.equal(totals.scheduleMins,240);
  assert.equal(totals.blockMins,140);
  assert.equal(totals.airMins,130);
  assert.equal(totals.sectorCount,2);
  assert.equal(dhd.includeDistance,true);
  assert.equal(simExcluded.creditMins,0);
});

test('legacy total-trip hourly pay migrates once and keeps historical snapshots',()=>{
  const totalTripHours={enabled:true,rate:10,taxPct:15};
  const legacy={layover:{enabled:true,components:{totalTripHours},deductions:{flightTime:true,dutyTime:true,positioning:true}}};
  const cfg=normalizeConfig(legacy);
  assert.deepEqual(cfg.layover.components.layoverHours,totalTripHours);
  assert.equal(Object.hasOwn(cfg.layover.components,'totalTripHours'),false);
  for(const key of ['flightTime','dutyTime','positioning'])assert.equal(cfg.layover.deductions[key],false);
  assert.deepEqual(normalizeConfig(cfg).layover,cfg.layover);
  legacy.layover.components.layoverHours={enabled:true,rate:25,taxPct:8};
  const both=normalizeConfig(legacy);
  assert.equal(both.layover.components.layoverHours.rate,25);
  assert.equal(both.layover.deductions.flightTime,true);
  const snapshot=motorLayover({paidHours:48,parts:[['paidLayoverHours','Paid Layover Hours',48,10],['totalTripHours','Total Trip Hours',48,10]]});
  assert.equal(projectLayovers({config:cfg,trips:[{universalLayover:snapshot}]}).totalEconomicAllowance,960);
});
