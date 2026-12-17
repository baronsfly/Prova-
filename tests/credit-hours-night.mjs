/**
 * Overnight Morocco night premium + Roster TOT CREDIT alignment.
 * MC-01 Fase 4: payroll-projection.mjs removed (zero app callers); tier/credit checks stay local.
 */
import {createActivityEngine} from '../Common/modules/activity-engine.mjs';
import {createRosterPlanning} from '../Common/modules/roster-planning.mjs';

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
function canonicalDutyType(t){return t||'Flight'}
function isFlight(f){return f?.dutyType==='Flight'}
function inMonth(date,month){return String(date||'').slice(0,7)===month}
function scheduleBlockMins(f){return f?.schedOut&&f?.schedIn?timeSpanMins(f.schedOut,f.schedIn):0}
function fmt(m){return `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}`}

/** Former payroll-projection.tierPay — kept inline for regression only. */
function tierPay(hours,st){
  hours=Math.max(0,Number(hours)||0);
  const a=Number(st.t1Max)||0,b=Math.max(a,Number(st.t2Max)||a),c=Math.max(b,Number(st.t3Max)||b);
  let left=hours,total=0,h=Math.min(left,a);total+=h*Number(st.t1Rate||0);left-=h;
  h=Math.min(Math.max(0,left),b-a);total+=h*Number(st.t2Rate||0);left-=h;
  h=Math.min(Math.max(0,left),c-b);total+=h*Number(st.t3Rate||0);left-=h;
  if(left>0)total+=left*Number(st.t4Rate||0);
  return total;
}

const engine=createActivityEngine({
  upper:v=>String(v||'').toUpperCase(),
  getAirportIndex:()=>({}),
  zuluDate,
  tzParts:(d)=>d instanceof Date&&!Number.isNaN(d.getTime())?d.getUTCHours()*60+d.getUTCMinutes():null,
  appSettings:()=>({nightStart:'18:00',nightEnd:'05:00',nightPremiumPct:50}),
  mins,
  isFlight,
  dayEntries:date=>[],
  scheduleBlockMins,
  timeSpanMins,
  isSim:()=>false,
  isStby:()=>false,
  isPositioning:()=>false,
  entryTimeOverride:()=>false,
  entryFieldIsSource:()=>false,
  entryHasTimeValue:(e,k)=>e&&Object.prototype.hasOwnProperty.call(e,k)&&e[k]!=null&&e[k]!=='',
  numericTime:v=>typeof v==='number'?v:mins(v),
  entryBlockMins:()=>0,
  controlledDuty:()=>null,
  dutyLastId:()=>null,
  controlledDutyMinutes:()=>0,
  requiresManualDutyControl:()=>false,
  nightRouteMinutes:()=>0,
  endZuluDate:()=>null,
  timeGroupSettings:()=>({}),
  timeGroupKeys:new Set(),
  entryManualField:()=>false,
  entryFieldSource:()=>'',
  isManualFlight:()=>false,
  knownMulticrewAircraft:()=>true,
  entryRoleIsPic:()=>true,
  userIsSimTrainer:()=>false,
  paySettings:()=>({simCredit:5,groundCredit:5}),
  activityRule:()=>({credit:'flight-schedule'}),
  canonicalDutyType,
  logtenTimeColumns:()=>({})
});

// Force Morocco dep detection via FEZ code list inside engine (built-in).
const outbound={id:'out',dutyType:'Flight',date:'2026-11-19',dep:'FEZ',arr:'BRU',flightNo:'3O101',schedOut:'21:00',schedIn:'00:30',onDuty:'20:00',aerolineBlockId:'B1'};
const ret={id:'ret',dutyType:'Flight',date:'2026-11-19',dep:'BRU',arr:'FEZ',flightNo:'3O102',schedOut:'01:30',schedIn:'05:00',onDuty:'01:00',aerolineBlockId:'B1'};
const all=[outbound,ret];

const outCredit=engine.flightCreditMins(outbound,all);
const retCredit=engine.flightCreditMins(ret,all);
const total=outCredit+retCredit;

if(outCredit!==315)throw new Error(`outbound credit expected 5:15 got ${fmt(outCredit)}`);
if(retCredit!==315)throw new Error(`return night premium missing: expected 5:15 got ${fmt(retCredit)}`);
if(total!==630)throw new Error(`pair credit expected 10:30 got ${fmt(total)}`);

// Payroll Credit H must follow Roster TOT CREDIT population (includes rosterHidden triggers).
const rows=[
  {...outbound,rosterHidden:true,schedIn:''}, // trigger only
  {...ret,rosterHidden:false},
  {id:'off',dutyType:'Day OFF',date:'2026-11-20',rosterHidden:false}
];
const planning=createRosterPlanning({
  displayActivityRows:()=>rows,
  inMonth,
  activityIncludedInResults:()=>false,
  isFlight,
  entryChrono:f=>`${f.date}${f.schedOut||''}`,
  tripSequenceStart:()=>null,
  canonicalDutyType,
  creditMinsForEntry:engine.creditMinsForEntry
});
const month='2026-11';
const rosterCredit=planning.monthCreditMins(month);
const fs=planning.operationalEntriesForMonth(month);
const stalePayroll=fs.reduce((n,f)=>n+engine.creditMinsForEntry(f,fs),0);
const st={t1Max:25,t1Rate:170,t2Max:50,t2Rate:370,t3Max:75,t3Rate:665,t4Rate:1400,base:0,allowance:0,transport:0,pos:0,telephone:0,uniform:0,meal:0,deduction:0,joinDate:'2014-04-01',trainingRate:0,layoverRate:25,simAllowance:0,dayOffRate:0};
const creditFs=planning.monthCreditEntries(month);
const alignedCreditMins=creditFs.reduce((n,f)=>n+engine.creditMinsForEntry(f,creditFs),0);

if(rosterCredit!==retCredit)throw new Error(`roster credit ${fmt(rosterCredit)} != return ${fmt(retCredit)}`);
if(stalePayroll===rosterCredit)throw new Error('expected planning subset to under-count before alignment');
if(alignedCreditMins!==rosterCredit)throw new Error(`aligned ${fmt(alignedCreditMins)} != roster ${fmt(rosterCredit)}`);
if(tierPay(89,st)!==49725)throw new Error('tier pay regression at 89:00');

await import('../Common/modules/payroll-projection.mjs').then(
  ()=>{throw new Error('payroll-projection.mjs should be removed')},
  err=>{if(!(err&&(err.code==='ERR_MODULE_NOT_FOUND'||/Cannot find module|MODULE_NOT_FOUND/i.test(String(err)))))throw err}
);

console.log(JSON.stringify({
  ok:true,
  overnightPair:fmt(total),
  rosterCredit:fmt(rosterCredit),
  stalePayroll:fmt(stalePayroll),
  alignedPayroll:fmt(alignedCreditMins),
  gapFixed:fmt(rosterCredit-stalePayroll)
},null,2));
