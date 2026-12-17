import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {
  createStatistics,
  aggregateApproaches,
  rollingFlightMins,
  equipmentSessionMins
} from '../Common/modules/statistics.mjs';

function mins(t){
  const m=String(t||'').trim().match(/^(\d+):(\d{1,2})$/);
  return m?Number(m[1])*60+Number(m[2]):Number(t)||0;
}
function dateOnly(v){return new Date(`${String(v).slice(0,10)}T00:00:00Z`)}
function startOfDays(n,now=new Date()){const d=new Date(now);d.setUTCHours(0,0,0,0);d.setUTCDate(d.getUTCDate()-n+1);return d}
function sum(rows,fn){return (rows||[]).reduce((n,f)=>n+(Number(fn(f))||0),0)}
function upper(v){return String(v||'').toUpperCase()}

const normalizedApproaches=(entry)=>{
  const rows=Array.isArray(entry?.approaches)?entry.approaches:[];
  return rows.filter(a=>a?.type&&Number.isFinite(Number(a.quantity))).map(a=>({type:upper(a.type),quantity:Number(a.quantity)}));
};

test('Approaches aggregate once by type/quantity',()=>{
  const entries=[
    {approaches:[{type:'ILS',quantity:1},{type:'ILS',quantity:1}]},
    {approaches:[{type:'RNAV',quantity:2}]},
    {approaches:[{type:'GOA',quantity:0}]}
  ];
  const once=aggregateApproaches(entries,normalizedApproaches);
  assert.equal(once.approaches.ILS,2);
  assert.equal(once.approaches.RNAV,2);
  assert.equal(once.approaches.GOA,0);
  assert.equal(once.approachCount,4);
  assert.ok(once.approachTypes.includes('ILS')&&once.approachTypes.includes('RNAV'));
});

test('Totals projection Approaches match aggregateApproaches (no second recount)',()=>{
  const stats=createStatistics({
    activityRule:()=>({totals:'flight'}),
    isA320Entry:()=>false,
    buildAircraftTypeBreakdown:()=>[],
    sum,totalFlightMins:f=>mins(f.block||0),timeGroupFinalValue:()=>0,
    picMins:()=>0,sicMins:()=>0,flightInstrMins:()=>0,simInstrMins:()=>0,
    startOfDays,dateOnly,normalizedApproaches,
    today:()=>new Date('2026-12-17T12:00:00Z'),isoDateLocal:()=>'2026-12-17',
    dutyActivityRows:()=>[],rosterGroups:()=>[],rosterGroupsByDate:()=>new Map(),rosterMonthAvailable:()=>false,
    shiftTime:()=>'',dutyEndTime:()=>'',upper,appSettings:()=>({}),isPositioning:()=>false,
    operationalEntriesForMonth:()=>[],dayEntries:()=>[],isLogbookEntry:()=>true,isFlight:()=>true,isSim:()=>false,
    entriesByDate:()=>new Map(),creditMinsForEntry:()=>0
  });
  const entries=[{date:'2026-12-01',block:60,approaches:[{type:'ILS',quantity:1},{type:'VOR',quantity:1}]}];
  const model=stats.buildTotalsProjection(entries,new Date('2026-12-17T12:00:00Z'));
  const once=stats.aggregateApproaches(entries);
  assert.deepEqual(model.approaches,once.approaches);
  assert.equal(model.approachCount,once.approachCount);
});

test('Career overview uses totals model fields (no parallel PIC/SIC sums)',()=>{
  const stats=createStatistics({
    activityRule:f=>({totals:f.sim==='yes'?'simulator':'flight'}),
    isA320Entry:()=>false,
    buildAircraftTypeBreakdown:()=>[],
    sum,
    totalFlightMins:f=>mins(f.block||0),
    timeGroupFinalValue:(f,key)=>key==='simulatorTime'?mins(f.simulatorTime||0):0,
    picMins:f=>mins(f.pic||0),sicMins:f=>mins(f.sic||0),
    flightInstrMins:f=>mins(f.dualGiven||0),simInstrMins:()=>0,
    startOfDays,dateOnly,normalizedApproaches:()=>[],
    today:()=>new Date(),isoDateLocal:()=>'2026-12-17',
    dutyActivityRows:()=>[],rosterGroups:()=>[],rosterGroupsByDate:()=>new Map(),rosterMonthAvailable:()=>false,
    shiftTime:()=>'',dutyEndTime:()=>'',upper,appSettings:()=>({}),isPositioning:()=>false,
    operationalEntriesForMonth:()=>[],dayEntries:()=>[],isLogbookEntry:()=>true,
    isFlight:f=>f.dutyType==='Flight',isSim:f=>f.sim==='yes',
    entriesByDate:()=>new Map(),creditMinsForEntry:()=>0
  });
  const overview=stats.buildCareerOverview([
    {date:'2026-01-01',dutyType:'Flight',block:120,pic:120,sic:0},
    {date:'2026-02-01',dutyType:'Flight',block:60,pic:0,sic:60},
    {date:'2026-03-01',dutyType:'Simulator',sim:'yes',simulatorTime:90}
  ],{});
  assert.equal(overview.sectors,2);
  assert.equal(overview.sessions,1);
  assert.equal(overview.totalFlight,180);
  assert.equal(overview.pic,120);
  assert.equal(overview.sic,60);
  assert.equal(overview.totalSimulator,90);
});

test('rollingFlightMins is the single Totals rolling helper',()=>{
  const now=new Date('2026-12-17T12:00:00Z');
  const flying=[
    {date:'2026-12-10',block:60},
    {date:'2026-11-01',block:600}
  ];
  const deps={sum,dateOnly,totalFlightMins:f=>mins(f.block),startOfDays};
  assert.equal(rollingFlightMins(flying,28,now,deps),60);
  assert.equal(rollingFlightMins(flying,365,now,deps),660);
});

test('equipmentSessionMins prefers resolved Simulator / Total Flight Time',()=>{
  assert.equal(equipmentSessionMins({dutyType:'Simulator',sim:'yes',simulatorTime:75},{
    timeGroupFinalValue:(row,key)=>key==='simulatorTime'?75:0
  }),75);
  assert.equal(equipmentSessionMins({dutyType:'Flight',totalFlightTime:90,block:80},{
    timeGroupFinalValue:(row,key)=>key==='totalFlightTime'?90:80
  }),90);
});

test('dead modules removed (subst 14–15)',()=>{
  assert.equal(existsSync(new URL('../Common/modules/trip-projection.mjs', import.meta.url)), false);
  assert.equal(existsSync(new URL('../Common/modules/payroll-projection.mjs', import.meta.url)), false);
});
