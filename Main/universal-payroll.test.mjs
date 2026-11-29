import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultUniversalConfig,fixedComponents,guaranteedCreditMinutes,nexapayDocument,payrollCheckPdf,projectUniversalPayroll,readNexapay,rememberRoute,resolveDistance} from './modules/universal-payroll.mjs';

function config(patch){
  const base=defaultUniversalConfig();
  return {...base,...patch,profile:{...base.profile,...(patch.profile||{}),functions:{...base.profile.functions,...(patch.profile?.functions||{})}},fixed:{...base.fixed,...(patch.fixed||{})},variable:{...base.variable,...(patch.variable||{})},functionVariable:{...base.functionVariable,...(patch.functionVariable||{})},layover:{...base.layover,...(patch.layover||{})},guaranteed:{...base.guaranteed,...(patch.guaranteed||{})}};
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

test('time tiers, sectors and layover use activity facts',()=>{
  const cfg=config({
    variable:{
      time:{enabled:true,tiers:[{upTo:2,rate:10}],thenRate:30,taxPct:0},
      sector:{enabled:true,tiers:[],thenRate:100,taxPct:0}
    },
    layover:{enabled:true,rate:50,taxPct:0}
  });
  const result=projectUniversalPayroll({config:cfg,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:5,flightCount:3,layoverHours:2}}});
  assert.equal(result.lines.find(line=>line.id==='time').amount,110);
  assert.equal(result.lines.find(line=>line.id==='sector').amount,300);
  assert.equal(result.lines.find(line=>line.id==='layover').amount,100);
});

test('additional variable pay appears only for a selected function',()=>{
  const hidden=projectUniversalPayroll({config:config({functionVariable:{training:{enabled:true,quantity:'trainingSectors',rate:50,taxPct:0}}}),viewMonth:'2026-11',factsByMonth:{'2026-11':{trainingSectors:2}}});
  assert.equal(hidden.lines.some(line=>line.id==='variable-training'),false);
  const shown=projectUniversalPayroll({config:config({profile:{functions:{training:true}},functionVariable:{training:{enabled:true,quantity:'trainingSectors',rate:50,taxPct:0}}}),viewMonth:'2026-11',factsByMonth:{'2026-11':{trainingSectors:2}}});
  assert.equal(shown.lines.find(line=>line.id==='variable-training').amount,100);
});

test('guaranteed credit keeps the most favourable option inside the perimeter',()=>{
  const minimum=guaranteedCreditMinutes({earnedMinutes:60,dutyMinutes:180,tripMinutes:400,days:1,guaranteed:{dutyRig:true,dutyRatio:0.5,tripRig:true,tripRatio:0.25,dailyMinimum:true,dailyMinutes:50,mode:'minimum',perimeter:'month'}});
  assert.equal(minimum.minutes,100);
  const additional=guaranteedCreditMinutes({earnedMinutes:60,dutyMinutes:180,tripMinutes:40,days:1,guaranteed:{dutyRig:true,dutyRatio:0.5,tripRig:true,tripRatio:0.25,dailyMinimum:false,mode:'additional',perimeter:'month'}});
  assert.equal(additional.minutes,150);
  const perDuty=guaranteedCreditMinutes({guaranteed:{dutyRig:true,dutyRatio:1,dailyMinimum:true,dailyMinutes:30,mode:'minimum',perimeter:'duty'},units:[
    {earned:10,dutyMinutes:20,days:1},{earned:40,dutyMinutes:10,days:1}
  ]});
  assert.equal(perDuty.minutes,30+40);
});

test('published distance beats the great circle, and a manual value beats both',()=>{
  const airports=code=>({BGY:{lat:45.67,lon:9.70},CMN:{lat:33.37,lon:-7.59}}[code]);
  const calculated=resolveDistance({dep:'BGY',arr:'CMN',table:{},airports,unit:'NM'});
  assert.ok(calculated.nm>800);
  const table=rememberRoute({},'BGY','CMN',900,'both');
  assert.equal(resolveDistance({dep:'CMN',arr:'BGY',table,airports,unit:'KM'}).source,'published');
  assert.equal(resolveDistance({dep:'BGY',arr:'CMN',manualNm:10,table,airports}).source,'manual');
});

test('a nexapay file round-trips and a frozen check is a PDF',()=>{
  const doc=nexapayDocument(config({profile:{rank:'CPT'},fixed:{basic:{enabled:true,amount:10,taxPct:0}}}));
  assert.equal(readNexapay(JSON.stringify(doc)).config.profile.rank,'CPT');
  assert.equal(readNexapay(JSON.stringify(doc)).config.fixed.basic.amount,10);
  assert.throws(()=>readNexapay('{"type":"other"}'));
  const pdf=payrollCheckPdf({viewMonth:'2026-11',currency:'MAD',gross:10,tax:0,net:10,frozen:true,lines:[{name:'Fixed Salary',amount:10}]});
  assert.match(pdf,/Payroll check 2026-11/);
  assert.match(pdf,/^%PDF-1\.4/);
});
