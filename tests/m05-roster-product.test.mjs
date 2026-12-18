import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDutyTiming,reportBeforeMins,checkoutAfterMins,dutyTimingKey} from '../Common/modules/duty-timing.mjs';
import {displayAirportCode,formatAirportPair,normalizeAirportFormat} from '../Common/modules/airport-display.mjs';
import {planRosterAlarms} from '../Common/modules/roster-alarm-plan.mjs';
import {createDutySessions} from '../Common/modules/duty-sessions.mjs';

test('duty timing keys map Positioning, Ground course and Simulator',()=>{
  assert.equal(dutyTimingKey('Positioning'),'Positioning');
  assert.equal(dutyTimingKey('Ground Course'),'GroundCourse');
  assert.equal(dutyTimingKey('Simulator'),'Simulator');
});

test('duty timing defaults are zero — no company hardcode',()=>{
  const timing=normalizeDutyTiming({});
  assert.deepEqual(timing.Flight,{before:0,checkout:0});
  assert.deepEqual(timing.Positioning,{before:0,checkout:0});
  assert.equal(reportBeforeMins('Flight',{dutyTiming:timing}),0);
  assert.equal(reportBeforeMins('Positioning',{dutyTiming:{Positioning:{before:45,checkout:10}}}),45);
  assert.equal(checkoutAfterMins('Simulator',{dutyTiming:{Simulator:{before:90,checkout:15}}}),15);
});

test('airport display prefers IATA then falls back to ICAO',()=>{
  const lookup=code=>({
    CMN:{iata:'CMN',icao:'GMMN'},
    GMMN:{iata:'CMN',icao:'GMMN'},
    ZULS:{iata:'',icao:'ZULS'}
  }[String(code||'').toUpperCase()]||null);
  assert.equal(normalizeAirportFormat('icao'),'ICAO');
  assert.equal(displayAirportCode('GMMN','IATA',lookup),'CMN');
  assert.equal(displayAirportCode('ZULS','IATA',lookup),'ZULS');
  assert.equal(displayAirportCode('CMN','ICAO',lookup),'GMMN');
  assert.equal(formatAirportPair('BGY','CMN','ICAO',code=>({BGY:{iata:'BGY',icao:'LIME'},CMN:{iata:'CMN',icao:'GMMN'}}[code])),'LIME/GMMN');
});

test('alarm plan can scope to one duty id',()=>{
  const rows=[
    {id:'a',date:'2026-12-10',dutyType:'Flight',onDuty:'08:00',dep:'CMN',flightNo:'MAC1'},
    {id:'b',date:'2026-12-11',dutyType:'Flight',onDuty:'09:00',dep:'CMN',flightNo:'MAC2'}
  ];
  const plan=planRosterAlarms({
    rows,month:'2026-12',homeBase:'CMN',leadMinutes:90,secondLeadMinutes:0,
    mode:'reporting',manualTime:'05:30',lookup:()=>({tz:'UTC'}),now:Date.UTC(2026,11,1),
    dutyIds:['a']
  });
  assert.equal(plan.alarms.length,1);
  assert.equal(plan.alarms[0].dutyId,'a');
});

test('duty sessions use injected report/checkout offsets',()=>{
  const sessions=createDutySessions({
    controlledDuty:()=>null,
    isPositioning:()=>false,
    requiresManualDutyControl:()=>false,
    isFlight:()=>true,
    isSim:()=>false,
    shiftTime:(t,delta)=>{
      const [h,m]=String(t).split(':').map(Number);
      let x=h*60+m+delta;if(x<0)x+=1440;x%=1440;
      return `${String(Math.floor(x/60)).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;
    },
    zuluDate:(date,time)=>new Date(`${date}T${time}:00Z`),
    dateAtOrAfter:(date,time,ref)=>{
      const d=new Date(`${date}T${time}:00Z`);
      if(ref&&d<ref)d.setUTCDate(d.getUTCDate()+1);
      return d;
    },
    hhmm:d=>`${String(d.getUTCHours()).padStart(2,'0')}:${String(d.getUTCMinutes()).padStart(2,'0')}`,
    reportBeforeMins:()=>45,
    checkoutAfterMins:()=>20
  });
  const window=sessions.flightDutyWindow({
    id:'1',date:'2026-12-10',dutyType:'Flight',schedOut:'10:00',schedIn:'12:00',out:'10:10',in:'11:50'
  });
  assert.equal(window.report.toISOString(),'2026-12-10T09:15:00.000Z');
  assert.equal(window.release.toISOString(),'2026-12-10T12:20:00.000Z');
});
