import assert from 'node:assert/strict';
import fc from 'fast-check';
import {displayRows,editableRows} from '../Common/modules/activity-reads.mjs';
import {syncIdentityAllowed} from '../Common/modules/account-isolation.mjs';
import {acarsFlightMatches} from '../Common/modules/acars-flt-log.mjs';
import {nightFixedMinutes} from '../Common/modules/night-route.mjs';
import {createLayoverEngine} from '../Common/modules/layover-engine.mjs';
const seed=20261202;
const checks={
  'M01/M06 identity, manual zero and independent views':fc.property(fc.uuid(),fc.integer({min:0,max:1440}),(id,credit)=>{
    const row={id,recordKind:'activity',credit,manualFields:{credit:true}};
    const [view]=displayRows([row]);const [edit]=editableRows([row]);
    edit.credit=-1;edit.manualFields.credit=false;
    assert.equal(view.id,id);assert.equal(row.credit,credit);assert.equal(view.manualFields.credit,true);
  }),
  'M04 account separation':fc.property(fc.uuid(),fc.uuid(),(a,b)=>{assert.equal(syncIdentityAllowed(a,b),a===b)}),
  'M07/M08 hourly quantity with zero deductions':fc.property(fc.integer({min:1,max:10080}),fc.integer({min:0,max:150}),(minutes,rate)=>{
    const start=new Date('2026-12-30T23:00Z'),end=new Date(+start+minutes*60000);
    const engine=createLayoverEngine({
      settings:()=>({enabled:true,paidBy:'hours',rate,currency:'MAD',deduct:{credit:false,flight:false,duty:false}}),
      currency:()=>'MAD',
      listIncludedActivities:()=>[]
    });
    const result=engine.calculateTripMetrics(start.toISOString(),end.toISOString(),{});
    assert.equal(result.paidLayoverMinutes,minutes);assert.equal(result.deductedMinutes,0);
    assert.equal(result.allowance,Math.round(minutes*rate/60*100)/100);
  }),
  'M17 OCR padding preserves flight number':fc.property(fc.integer({min:101,max:9999}),n=>{assert.ok(acarsFlightMatches('MAC'+n,'3O0'+n))}),
  'M20 night duration is bounded by elapsed minutes':fc.property(fc.integer({min:0,max:720}),fc.integer({min:-85,max:85}),(duration,lat)=>{
    const start=new Date('2026-06-21T00:00Z'),end=new Date(+start+duration*60000);
    const night=nightFixedMinutes(start,end,{lat,lon:0});assert.ok(night>=0&&night<=duration);
  })
};
for(const [name,property] of Object.entries(checks)){
  console.log(name,'seed',seed,'runs',100);fc.assert(property,{seed,numRuns:100});
}
