/**
 * Former hourly-rate trip-projection suite — Layover LEGO Payroll boundary.
 * MC-01 Fase 4: trip-projection.mjs removed (zero callers).
 */
import {createLayoverEngine} from '../Common/modules/layover-engine.mjs';

function assert(cond,msg){if(!cond)throw new Error(msg)}

try{
  await import('../Common/modules/trip-projection.mjs');
  throw new Error('trip-projection.mjs should be removed');
}catch(error){
  assert(error&&(error.code==='ERR_MODULE_NOT_FOUND'||/Cannot find module|MODULE_NOT_FOUND/i.test(String(error))),'legacy trip-projection gone');
}

function engine(rate){
  return createLayoverEngine({
    settings:()=>({enabled:true,paidBy:'hours',rate,currency:'MAD',deduct:{credit:false,flight:false,duty:false}}),
    currency:()=>'MAD',
    readTrips:()=>[],
    listIncludedActivities:()=>[]
  });
}

const start='2026-12-18T10:00',end='2026-12-19T10:00'; // 24h trip, no duty → 24h layover
const defaultMetrics=engine(25).calculateTripMetrics(start,end,{});
assert(defaultMetrics.layover===1440,'expected 24h layover');
assert(Math.abs(defaultMetrics.allowance-600)<0.01,`default allowance should be 24*25=600, got ${defaultMetrics.allowance}`);

const customMetrics=engine(40).calculateTripMetrics(start,end,{});
assert(Math.abs(customMetrics.allowance-960)<0.01,`40 /h → 960, got ${customMetrics.allowance}`);

const cashZero=engine(50).calculate(start,end,{cashAmount:100,paidInCash:true});
assert(cashZero.payrollAmount.amount===0,'paid in cash zeros payroll amount');

const notReceived=engine(50).calculate(start,end,{notReceived:true});
assert(notReceived.payrollAmount.amount===0,'not received zeros payroll amount');
assert(notReceived.quantities.totalPayableMinutes===1440,'time stays visible when not received');

console.log('trip-hourly-rate: ok');
