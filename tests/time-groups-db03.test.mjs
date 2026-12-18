import test from 'node:test';
import assert from 'node:assert/strict';
import {createActivityEngine} from '../Common/modules/activity-engine.mjs';
import {SYNC_CUSTOM_TIME_KEYS,SYNC_DB03_TIME_KEYS,SYNC_ENTRY_COVERAGE_FIELDS} from '../Common/modules/sync-engine.mjs';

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

function baseDeps(extra={}){
  return {
    upper:v=>String(v||'').toUpperCase(),
    getAirportIndex:()=>({}),
    zuluDate,
    tzParts:()=>null,
    appSettings:()=>({}),
    mins,
    isFlight:f=>f?.dutyType==='Flight',
    dayEntries:()=>[],
    scheduleBlockMins:f=>f?.schedOut&&f?.schedIn?timeSpanMins(f.schedOut,f.schedIn):0,
    timeSpanMins,
    isSim:()=>false,
    isStby:()=>false,
    isPositioning:()=>false,
    entryTimeOverride:()=>false,
    entryFieldIsSource:()=>false,
    entryHasTimeValue:(e,k)=>e&&Object.prototype.hasOwnProperty.call(e,k)&&e[k]!=null&&e[k]!=='',
    numericTime:v=>typeof v==='number'?v:mins(v),
    entryBlockMins:e=>typeof e?.block==='number'?e.block:0,
    controlledDuty:()=>null,
    dutyLastId:()=>null,
    controlledDutyMinutes:()=>0,
    requiresManualDutyControl:()=>false,
    nightRouteMinutes:()=>0,
    endZuluDate:(date,out,inn)=>zuluDate(date,inn),
    timeGroupSettings:()=>({night:{autoSync:false},credit:{autoSync:false}}),
    timeGroupKeys:new Set(['groundTime','crossCountry','solo','relief','sicNight','custom1','airTime','totalFlightTime']),
    entryManualField:()=>false,
    entryFieldSource:()=>'',
    isManualFlight:()=>false,
    knownMulticrewAircraft:()=>false,
    entryRoleIsPic:()=>false,
    userIsSimTrainer:()=>false,
    paySettings:()=>({}),
    activityRule:()=>({credit:'stored'}),
    canonicalDutyType:t=>t||'Flight',
    logtenTimeColumns:()=>({}),
    ...extra
  };
}

test('DB-03 Ground = Total Flight Time − Air Time (clamped at 0)', () => {
  const engine=createActivityEngine(baseDeps({
    entryBlockMins:e=>typeof e?.block==='number'?e.block:0
  }));
  const flight={dutyType:'Flight',block:150,off:'10:05',on:'12:10'}; // air 125 → ground 25
  assert.equal(engine.airTimeMins(flight),125);
  assert.equal(engine.totalFlightTimeMins(flight),150);
  assert.equal(engine.groundTimeMins(flight),25);
  assert.equal(engine.calculatedTimeGroupValue(flight,'groundTime'),25);
  // TFT 100 − air 120 → clamp 0
  assert.equal(engine.groundTimeMins({dutyType:'Flight',block:100,off:'10:00',on:'12:00'}),0);
});

test('DB-03 new groups have no invented auto rule (stored/manual only)', () => {
  const engine=createActivityEngine(baseDeps());
  const empty={dutyType:'Flight',block:120};
  for(const key of ['crossCountry','solo','relief','sicNight','custom1']){
    assert.equal(engine.calculatedTimeGroupValue(empty,key),0);
  }
  assert.equal(engine.calculatedTimeGroupValue({...empty,crossCountry:40},'crossCountry'),40);
});

test('DB-03 sync coverage includes new time keys; Custom stay custom1–4', () => {
  assert.deepEqual([...SYNC_CUSTOM_TIME_KEYS],['custom1','custom2','custom3','custom4']);
  assert.deepEqual([...SYNC_DB03_TIME_KEYS],['crossCountry','solo','groundTime','relief','sicNight']);
  for(const key of [...SYNC_DB03_TIME_KEYS,...SYNC_CUSTOM_TIME_KEYS]){
    assert.ok(SYNC_ENTRY_COVERAGE_FIELDS.includes(key),key);
  }
});
