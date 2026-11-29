import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultUniversalConfig,guaranteedCreditMinutes,haversineNm,nexapayDocument,offsetMonth,payrollCheckPdf,projectUniversalPayroll,readNexapay,rememberRoute,resolveDistance} from './modules/universal-payroll.mjs';

test('time scales, percentage and MAX do not sum competing lines',()=>{
  const config={...defaultUniversalConfig(),sections:{...defaultUniversalConfig().sections,variable:true},
    fixedLines:[{id:'base',name:'Basic',amount:1000,taxPct:10}],
    variableLines:[
      {id:'t',name:'Credit',method:'time',quantity:'creditHours',scales:[{upTo:2,rate:10},{upTo:4,rate:20}],rate:30,group:'pay',combine:'max'},
      {id:'q',name:'Sectors',method:'quantity',quantity:'flightCount',rate:100,group:'pay',combine:'max'}
    ]};
  const result=projectUniversalPayroll({config,viewMonth:'2026-11',factsByMonth:{'2026-11':{creditHours:5,flightCount:3}}});
  const winner=result.lines.find(line=>line.combined);
  assert.equal(winner.id,'q');
  assert.equal(winner.amount,300);
  assert.equal(result.lines.some(line=>line.id==='t'),false);
  assert.equal(result.tax,100);
  assert.equal(result.net,result.gross-result.tax);
  assert.equal(result.netIsEstimate,true);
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
  assert.equal(offsetMonth('2026-03',1),'2026-02');
});

test('extra salary repeats each fixed line once in the chosen month',()=>{
  const config={...defaultUniversalConfig(),extraSalaryMonths:[11],fixedLines:[{id:'base',name:'Basic',amount:1000,taxPct:10,paymentOffset:0}]};
  const november=projectUniversalPayroll({config,viewMonth:'2026-11',factsByMonth:{}});
  assert.equal(november.lines.filter(line=>line.kind==='fixed').length,2);
  assert.equal(november.gross,2000);
  assert.equal(november.tax,200);
  assert.equal(november.net,1800);
  const october=projectUniversalPayroll({config,viewMonth:'2026-10',factsByMonth:{}});
  assert.equal(october.lines.filter(line=>line.kind==='fixed').length,1);
});

test('a nexapay file round-trips and a frozen check is a PDF',()=>{
  const doc=nexapayDocument({...defaultUniversalConfig(),fixedLines:[{id:'a',name:'Basic',amount:10}]});
  assert.equal(readNexapay(JSON.stringify(doc)).config.fixedLines[0].amount,10);
  assert.throws(()=>readNexapay('{"type":"other"}'));
  const pdf=payrollCheckPdf({viewMonth:'2026-11',currency:'MAD',gross:10,tax:1,net:9,frozen:true,lines:[{name:'Basic',amount:10}]});
  assert.match(pdf,/Payroll check 2026-11/);
  assert.match(pdf,/^%PDF-1\.4/);
});
