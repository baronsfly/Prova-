import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assignActivityCredit,
  creditHoursSettingsFrom,
  creditWindowRejection,
  hasConfiguredCreditBasis,
  evaluateCreditComponents,
  companyNightWindows
} from '../Common/modules/activity-credit-assign.mjs';
import {
  normalizeLayoverSettings,
  hasExplicitDeductionBasis,
  applyLayoverSettingsToPayrollConfig
} from '../Common/modules/layover-settings.mjs';
import {guaranteedCreditMinutes} from '../Common/modules/universal-payroll.mjs';

function mins(t){
  const m=String(t||'').trim().match(/^(\d+):(\d{1,2})$/);
  return m?Number(m[1])*60+Number(m[2]):null;
}
function timeSpanMins(a,b){
  const x=mins(a),y=mins(b);if(x==null||y==null)return null;let d=y-x;if(d<0)d+=1440;return d;
}
const deps={
  timeSpanMins,
  canonicalDutyType:value=>value,
  groundSubtype:row=>row.groundDutyType||'Ground Training',
  airportCountry:code=>code==='CMN'?'MA':code==='CDG'?'FR':'',
  fundamentalMins:(entry,name)=>{
    if(name==='schedBlock')return timeSpanMins(entry.schedOut,entry.schedIn);
    if(name==='block')return timeSpanMins(entry.out,entry.in);
    if(name==='airTime')return timeSpanMins(entry.off,entry.on);
    if(name==='dutyDuration')return timeSpanMins(entry.onDuty,entry.offDuty);
    return null;
  }
};
function flight(extra={}){
  return {dutyType:'Flight',dep:'CMN',schedOut:'10:00',schedIn:'12:20',out:'10:05',in:'12:30',off:'10:10',on:'12:25',...extra};
}

test('Credit Hours Settings empty basis keeps Morocco path (no configured assign)',()=>{
  assert.equal(hasConfiguredCreditBasis(flight(),{}),false);
  assert.equal(assignActivityCredit(flight(),{},deps).action,'keep');
});

test('Credit Hours assign uses fundamentals and Company Night Highest Only',()=>{
  const cfg=creditHoursSettingsFrom({
    flight:{basis:'scheduledBlock',rounding:true,direction:'up',minutes:30},
    companyNight:{
      enabled:true,
      windows:[
        {enabled:true,from:'18:00',to:'22:00',percent:10,scope:'all',applicationRule:''},
        {enabled:true,from:'22:00',to:'02:00',percent:50,scope:'all',applicationRule:''}
      ]
    }
  });
  assert.equal(companyNightWindows(cfg).length,2);
  // No rule → both windows apply; Highest Only → 50%. Keep same-day schedule (no midnight wrap).
  assert.equal(assignActivityCredit(flight({schedOut:'10:00',schedIn:'12:20'}),cfg,deps).minutes,225);
});

test('Company Night window ≥4h; end exclusive at boundary',()=>{
  assert.equal(creditWindowRejection({companyNight:{enabled:true,from:'22:00',to:'02:00',applicationRule:'departureWithin'}}),'');
  assert.match(creditWindowRejection({companyNight:{enabled:true,from:'18:00',to:'21:00',applicationRule:'departureWithin'}}),/4 hours/);
  const cfg=creditHoursSettingsFrom({
    flight:{basis:'scheduledBlock'},
    companyNight:{enabled:true,from:'22:00',to:'02:00',percent:50,scope:'all',applicationRule:'departureWithin'}
  });
  // Same-day block length preserved; 02:00 exclusive → no premium; 22:00 inclusive → premium.
  assert.equal(assignActivityCredit(flight({schedOut:'02:00',schedIn:'04:20'}),cfg,deps).minutes,140);
  assert.equal(assignActivityCredit(flight({schedOut:'22:00',schedIn:'00:20'}),cfg,deps).minutes,210);
});

test('multi-credit components stay independent',()=>{
  const cfg=creditHoursSettingsFrom({
    flight:{basis:'scheduledBlock'},
    creditRules:[
      {id:'dist',enabled:true,unit:'distance',basis:'fixed',fixed:1500,activity:'Flight'},
      {id:'sec',enabled:true,unit:'sectors',basis:'perSector',activity:'Flight'}
    ]
  });
  const result=evaluateCreditComponents(flight(),cfg,deps);
  assert.equal(result.action,'ok');
  const hours=result.components.find(c=>c.unit==='creditHours');
  const dist=result.components.find(c=>c.unit==='distance');
  const sec=result.components.find(c=>c.unit==='sectors');
  assert.equal(hours.value,140);
  assert.equal(dist.value,1500);
  assert.equal(sec.value,1);
});

test('Layover settings never auto-migrate legacy multi-basis',()=>{
  const legacy=normalizeLayoverSettings({
    enabled:true,
    paidBy:'hours',
    deduct:{credit:true,flight:true,duty:false}
  });
  assert.equal(hasExplicitDeductionBasis(legacy),false);
  assert.equal(legacy.deductionBasis,null);
  assert.equal(legacy.deduct.credit,true);
  const payroll=applyLayoverSettingsToPayrollConfig({currency:'MAD'},legacy);
  assert.equal(payroll.layover.deductionBasis,null);
  assert.equal(payroll.layover.deductions.credit,true);
});

test('Guaranteed Credit off leaves earned unchanged',()=>{
  const off=guaranteedCreditMinutes({
    earnedMinutes:100,
    dutyMinutes:200,
    tripMinutes:400,
    days:1,
    guaranteed:{enabled:false,dutyRig:true,dutyRatio:0.5}
  });
  assert.equal(off.chosen,'earned');
  assert.equal(off.minutes,100);
});

test('empty≠zero: missing Air Time basis yields null minutes',()=>{
  const cfg=creditHoursSettingsFrom({flight:{basis:'airTime'}});
  const decision=assignActivityCredit({dutyType:'Flight',dep:'CMN',schedOut:'10:00',schedIn:'12:00'},cfg,deps);
  assert.equal(decision.action,'set');
  assert.equal(decision.minutes,null);
});
