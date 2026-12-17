import test from 'node:test';
import assert from 'node:assert/strict';
import {assignActivityCredit,creditWindowRejection} from '../Common/modules/activity-credit-assign.mjs';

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
  airportCountry:code=>code==='CMN'?'MA':code==='CDG'?'FR':''
};
function flight(extra={}){
  return {dutyType:'Flight',dep:'CMN',schedOut:'10:00',schedIn:'12:20',out:'10:05',in:'12:30',off:'10:10',on:'12:25',...extra};
}
function settings(extra={}){
  return {flight:{basis:'scheduledBlock',rounding:false,direction:'',minutes:''},additional:{enabled:false},...extra};
}
function assign(entry,cfg){return assignActivityCredit(entry,cfg,deps)}

test('rounding and additional credit follow the accepted table',()=>{
  assert.equal(assign(flight(),settings()).minutes,140);
  assert.equal(assign(flight(),settings({flight:{basis:'scheduledBlock',rounding:true,direction:'up',minutes:30}})).minutes,150);
  assert.equal(assign(flight(),settings({flight:{basis:'scheduledBlock',rounding:true,direction:'down',minutes:30}})).minutes,120);
  assert.equal(assign(flight(),settings({flight:{basis:'scheduledBlock',rounding:true,direction:'up',minutes:60}})).minutes,180);
  assert.equal(assign(flight(),settings({flight:{basis:'scheduledBlock',rounding:true,direction:'down',minutes:15}})).minutes,135);
  const exact=flight({schedOut:'10:00',schedIn:'12:30'});
  assert.equal(assign(exact,settings({flight:{basis:'scheduledBlock',rounding:true,direction:'up',minutes:30}})).minutes,150);
  assert.equal(assign(exact,settings({flight:{basis:'scheduledBlock',rounding:true,direction:'down',minutes:30}})).minutes,150);
  const bonus=settings({
    flight:{basis:'scheduledBlock',rounding:true,direction:'up',minutes:30},
    additional:{enabled:true,percent:50,scope:'all'}
  });
  assert.equal(assign(flight(),bonus).minutes,225);
  assert.equal(assign(flight({dep:'BRU'}),bonus).minutes,225);
  const limited={...bonus,additional:{...bonus.additional,scope:'airports',airports:'CDG'}};
  assert.equal(assign(flight(),limited).minutes,150);
});

test('a half minute is stored as the next whole minute',()=>{
  const row=flight({schedOut:'10:00',schedIn:'12:21'});
  const cfg=settings({flight:{basis:'scheduledBlock',rounding:false},additional:{enabled:true,percent:50,scope:'all'}});
  assert.equal(assign(row,cfg).minutes,212);
});

test('the departure window must last at least 4 hours',()=>{
  assert.equal(creditWindowRejection({additional:{enabled:true,timeRestriction:true,from:'18:00',until:'22:00'}}),'');
  assert.equal(creditWindowRejection({additional:{enabled:true,timeRestriction:true,from:'22:00',until:'02:00'}}),'');
  assert.match(creditWindowRejection({additional:{enabled:true,timeRestriction:true,from:'18:00',until:'21:00'}}),/4 hours/);
  assert.match(creditWindowRejection({additional:{enabled:true,timeRestriction:true,from:'18:00',until:'18:00'}}),/4 hours/);
  const row=flight({schedOut:'18:00'});
  const cfg=settings({additional:{enabled:true,percent:10,scope:'all',timeRestriction:true,from:'18:00',until:'20:00'}});
  assert.equal(assign(row,cfg).action,'reject');
});

test('standby, ground, simulator and a missing basis',()=>{
  const standby={dutyType:'Standby',onDuty:'08:00',offDuty:'16:00'};
  assert.equal(assign(standby,{standby:{basis:'percentage',percent:50}}).action,'keep');
  assert.equal(assign({...standby,remarks:'AeroLINE • STBY'},{standby:{airport:{basis:'percentage',percent:50}}}).minutes,240);
  assert.equal(assign({...standby,remarks:'AeroLINE • HSBY'},{standby:{home:{basis:'duration'}}}).minutes,480);
  assert.equal(assign({dutyType:'Ground Duty',groundDutyType:'Office Duty',onDuty:'09:00',offDuty:'13:00'},{ground:{'Office Duty':{basis:'duration'}}}).minutes,240);
  const both={dutyType:'Simulator',simInstructor:true,simExaminer:true};
  const sim={simulator:{instructor:{basis:'fixed',fixed:'1:00'},examiner:{basis:'fixed',fixed:'2:00'},pilot:{basis:'scheduled'}}};
  assert.equal(assign(both,sim).minutes,180);
  assert.equal(assign({dutyType:'Simulator',schedOut:'08:00',schedIn:'12:00'},sim).minutes,240);
  assert.equal(assign({dutyType:'Simulator',simInstructor:true,simulatorTime:90},{simulator:{instructor:{basis:'actual'},examiner:{basis:''},pilot:{basis:''}}}).minutes,90);
  assert.equal(assign({dutyType:'Simulator',simInstructor:true},{simulator:{instructor:{basis:'actual'}}}).minutes,null);
  assert.equal(assign(flight(),{flight:{basis:'airTime'}}).minutes,135);
  assert.equal(assign({dutyType:'Flight',schedOut:'10:00'},{flight:{basis:'scheduledBlock'}}).minutes,null);
  assert.equal(assign({dutyType:'Day Off',credit:60},{}).action,'keep');
});
