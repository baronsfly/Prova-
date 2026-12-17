import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivityEngine,createActivityCreditPolicy,CREDIT_POLICY_KINDS} from '../Common/modules/activity-engine.mjs';

function mins(t){
  const m=String(t||'').trim().match(/^(\d+):(\d{1,2})$/);
  return m?Number(m[1])*60+Number(m[2]):null;
}
function timeSpanMins(a,b){
  const x=mins(a),y=mins(b);if(x==null||y==null)return 0;let d=y-x;if(d<=0)d+=1440;return d;
}
function zuluDate(date,time){
  const m=mins(time);if(!date||m==null)return null;
  return new Date(`${date}T${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}:00Z`);
}
function scheduleBlockMins(f){return f?.schedOut&&f?.schedIn?timeSpanMins(f.schedOut,f.schedIn):0}
function isFlight(f){return f?.dutyType==='Flight'}
function isPositioning(f){return f?.dutyType==='Positioning'}

function baseDeps(extra={}){
  return {
    upper:v=>String(v||'').toUpperCase(),
    getAirportIndex:()=>({FEZ:{lat:34.04,lon:-4.98},BRU:{lat:50.9,lon:4.48},CMN:{lat:33.37,lon:-7.59}}),
    zuluDate,
    tzParts:(d)=>d instanceof Date&&!Number.isNaN(d.getTime())?d.getUTCHours()*60+d.getUTCMinutes():null,
    appSettings:()=>({nightStart:'18:00',nightEnd:'05:00',nightPremiumPct:50}),
    mins,
    isFlight,
    dayEntries:()=>[],
    scheduleBlockMins,
    timeSpanMins,
    isSim:f=>f?.dutyType==='Simulator',
    isStby:()=>false,
    isPositioning,
    entryTimeOverride:(e,k)=>!!e?.timeOverrides?.[k],
    entryFieldIsSource:()=>false,
    entryHasTimeValue:(e,k)=>e&&Object.prototype.hasOwnProperty.call(e,k)&&e[k]!=null&&e[k]!=='',
    numericTime:v=>typeof v==='number'?v:mins(v),
    entryBlockMins:e=>e?.block||0,
    controlledDuty:()=>null,
    dutyLastId:()=>null,
    controlledDutyMinutes:()=>0,
    requiresManualDutyControl:()=>false,
    nightRouteMinutes:()=>87,
    endZuluDate:(date,out,inn)=>zuluDate(date,inn),
    timeGroupSettings:()=>({night:{autoSync:true},credit:{autoSync:true}}),
    timeGroupKeys:new Set(['night','credit','totalDuty','airTime','pic','simulatorTime']),
    entryManualField:()=>false,
    entryFieldSource:()=>'',
    isManualFlight:()=>false,
    knownMulticrewAircraft:()=>true,
    entryRoleIsPic:()=>true,
    userIsSimTrainer:f=>!!f?.simInstructor,
    paySettings:()=>({simCredit:5,groundCredit:5}),
    activityRule:f=>{
      if(f?.dutyType==='Simulator')return{credit:'editable-sim'};
      if(f?.dutyType==='Ground Duty')return{credit:'editable-ground'};
      if(f?.dutyType==='Flight')return{credit:'flight-schedule'};
      return{credit:'zero'};
    },
    canonicalDutyType:t=>t||'Flight',
    logtenTimeColumns:()=>({}),
    ...extra
  };
}

const outbound={id:'out',dutyType:'Flight',date:'2026-11-19',dep:'FEZ',arr:'BRU',flightNo:'3O101',schedOut:'21:00',schedIn:'00:30',aerolineBlockId:'B1'};
const ret={id:'ret',dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'FEZ',flightNo:'3O102',schedOut:'01:30',schedIn:'05:00',aerolineBlockId:'B1'};

test('MAC/IBC policy keeps Morocco night premium and 30-min rounding',()=>{
  const engine=createActivityEngine(baseDeps());
  assert.equal(engine.creditPolicy.kind,CREDIT_POLICY_KINDS.MAC_IBC);
  assert.equal(engine.flightCreditMins(outbound,[outbound,ret]),315);
  assert.equal(engine.flightCreditMins(ret,[outbound,ret]),315);
  assert.equal(engine.dutyGetsMoroccoNightPremium(ret,[outbound,ret]),true);
});

test('Universal-neutral policy has no mandatory Morocco premium or 30-min ceil',()=>{
  const engine=createActivityEngine(baseDeps({
    creditPolicyOptions:{kind:CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL}
  }));
  assert.equal(engine.creditPolicy.kind,CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL);
  assert.equal(engine.creditPolicy.moroccoNightPremium,false);
  assert.equal(engine.creditPolicy.roundScheduleTo30,false);
  // 21:00–00:30 = 210 raw minutes; no ceil, no +50%
  assert.equal(engine.flightCreditMins(outbound,[outbound,ret]),210);
  assert.equal(engine.flightCreditMins(ret,[outbound,ret]),210);
  assert.equal(engine.dutyGetsMoroccoNightPremium(ret,[outbound,ret]),false);
  assert.equal(engine.qualifiesMoroccoNightCredit(outbound),false);
});

test('Night Time astronomical is independent of Morocco Night Credit',()=>{
  const engine=createActivityEngine(baseDeps());
  const flight={dutyType:'Flight',date:'2026-11-19',dep:'FEZ',arr:'BRU',out:'21:00',in:'00:30',schedOut:'21:00',schedIn:'00:30',role:'PIC'};
  assert.equal(engine.nightMinsForEntry(flight),87);
  assert.equal(engine.resolvedNightMins(flight),87);
  assert.equal(engine.calculatedTimeGroupValue(flight,'night'),87);
  // Credit uses schedule rounding / premium path — not nightRouteMinutes
  assert.equal(engine.creditMinsForEntry(flight,[flight]),315);
  assert.notEqual(engine.creditMinsForEntry(flight,[flight]),engine.resolvedNightMins(flight));
});

test('Training credit rules stay in credit policy; manuals/imported preserved',()=>{
  const engine=createActivityEngine(baseDeps());
  assert.equal(engine.creditMinsForEntry({dutyType:'Simulator',simInstructor:true}),300);
  assert.equal(engine.creditMinsForEntry({dutyType:'Simulator',simInstructor:false}),0);
  assert.equal(engine.creditMinsForEntry({dutyType:'Ground Duty',trainerType:'TNE'}),0);
  assert.equal(engine.creditMinsForEntry({dutyType:'Ground Duty',trainerType:'GI'}),300);
  assert.equal(engine.creditMinsForEntry({dutyType:'Simulator',credit:90,creditImported:true}),90);
  assert.equal(engine.creditMinsForEntry({dutyType:'Flight',credit:120,timeOverrides:{credit:true}}),120);
});

test('positioningCashEligible is pay-only Morocco→abroad',()=>{
  const policy=createActivityCreditPolicy(baseDeps());
  assert.equal(policy.positioningCashEligible([
    {dutyType:'Positioning',dep:'CMN',arr:'BRU'}
  ]),true);
  assert.equal(policy.positioningCashEligible([
    {dutyType:'Positioning',dep:'BRU',arr:'CMN'}
  ]),false);
  assert.equal(policy.positioningCashEligible([
    {dutyType:'Flight',dep:'CMN',arr:'BRU'}
  ]),false);
  // Operational positioning duration remains engine entryDutyMins, not cash eligibility
  const engine=createActivityEngine(baseDeps());
  assert.equal(engine.entryDutyMins({dutyType:'Positioning',schedOut:'10:00',schedIn:'12:30'}),150);
});

test('Activity Engine operates without Payroll modules',async()=>{
  const src=await import('../Common/modules/activity-engine.mjs');
  assert.equal(typeof src.createActivityEngine,'function');
  assert.equal(typeof src.createActivityCreditPolicy,'function');
  // Static guarantee: this test file does not import payroll/universal-payroll
  const engine=src.createActivityEngine(baseDeps());
  const metrics=engine.calculateActivityMetrics({
    dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'CMN',schedOut:'10:00',schedIn:'12:10',
    out:'10:05',off:'10:15',on:'12:00',in:'12:12',block:127
  });
  assert.equal(metrics.schedBlock,130);
  assert.equal(metrics.block,127);
  assert.equal(metrics.airTime,105);
  assert.equal(metrics.credit,150); // ceil 130→150, no Morocco premium on BRU dep
});

import {pfEventClock,pfCounterValues} from '../Common/modules/activity-engine.mjs';

test('PF event clocks use OFF/ON with independent OUT/IN fallbacks',()=>{
  assert.equal(pfEventClock({off:'10:15',out:'10:05'},'takeoff'),'10:15');
  assert.equal(pfEventClock({out:'10:05'},'takeoff'),'10:05');
  assert.equal(pfEventClock({},'takeoff'),'');
  assert.equal(pfEventClock({on:'12:00',in:'12:12'},'landing'),'12:00');
  assert.equal(pfEventClock({in:'12:12'},'landing'),'12:12');
});

test('PF counters leave empty when event clocks are missing; zero when PF off',()=>{
  assert.deepEqual(pfCounterValues({pf:false,hasTakeoffTime:false,hasLandingTime:false}),{
    dayTakeoffs:0,nightTakeoffs:0,dayLandings:0,nightLandings:0
  });
  assert.deepEqual(pfCounterValues({pf:true,takeoffIsNight:true,landingIsNight:false,hasTakeoffTime:true,hasLandingTime:true}),{
    dayTakeoffs:0,nightTakeoffs:1,dayLandings:1,nightLandings:0
  });
  assert.deepEqual(pfCounterValues({pf:true,takeoffIsNight:false,landingIsNight:true,hasTakeoffTime:false,hasLandingTime:true}),{
    dayTakeoffs:null,nightTakeoffs:null,dayLandings:0,nightLandings:1
  });
});

test('Locked entries read saved fundamentals only — no reconstruction',()=>{
  const engine=createActivityEngine(baseDeps({entryBlockMins:()=>999}));
  const locked={
    locked:true,dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'CMN',
    schedOut:'10:00',schedIn:'12:10',out:'10:05',off:'10:15',on:'12:00',in:'12:12',
    schedBlock:111,block:222,airTime:333,totalDuty:444,simulatorTime:0,night:55,groundTime:11,credit:66
  };
  const metrics=engine.calculateActivityMetrics(locked);
  assert.equal(metrics.schedBlock,111);
  assert.equal(metrics.block,222);
  assert.equal(metrics.airTime,333);
  assert.equal(metrics.totalDuty,444);
  assert.equal(metrics.groundTime,11);
  assert.equal(metrics.credit,66);
  assert.equal(engine.fundamentalMins(locked,'block'),222);
  assert.equal(engine.fundamentalMins(locked,'airTime'),333);
  assert.equal(engine.calculatedTimeGroupValue(locked,'pic'),0); // no saved pic → empty→0 for group display
  assert.equal(engine.airTimeMins({...locked,locked:true,airTime:null}),0);
});

test('Ground Time is Total Flight Time minus Air Time',()=>{
  const engine=createActivityEngine(baseDeps({entryBlockMins:()=>127}));
  const flight={
    dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'CMN',
    out:'10:05',off:'10:15',on:'12:00',in:'12:12',block:127
  };
  assert.equal(engine.airTimeMins(flight),105);
  assert.equal(engine.totalFlightTimeMins(flight),127);
  assert.equal(engine.groundTimeMins(flight),22);
  assert.equal(engine.calculateActivityMetrics(flight).groundTime,22);
});

test('Official fundamentalMins aliases match §3 names',()=>{
  const engine=createActivityEngine(baseDeps({entryBlockMins:e=>e?.block||0}));
  const flight={
    dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'CMN',role:'PIC',
    schedOut:'10:00',schedIn:'12:10',out:'10:05',off:'10:15',on:'12:00',in:'12:12',block:127,
    onDuty:'09:20',offDuty:'12:42'
  };
  assert.equal(engine.fundamentalMins(flight,'scheduledBlock'),130);
  assert.equal(engine.fundamentalMins(flight,'actualBlock'),127);
  assert.equal(engine.fundamentalMins(flight,'airTime'),105);
  assert.equal(engine.fundamentalMins(flight,'dutyDuration'),202);
});
