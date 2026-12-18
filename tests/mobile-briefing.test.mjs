import test from 'node:test';
import assert from 'node:assert/strict';
import {mobileDutyCard,systemClock,mobileGroupsOnDate} from '../Common/modules/mobile-briefing.mjs';
import {uuidFromSeed} from '../Common/modules/roster-alarm-plan.mjs';

const options={date:'2026-12-12',homeBase:'CMN',offsets:{home:{wake:90,leave:45},hotel:{wake:60,leave:25}}};
const flight={kind:'flight',date:'2026-12-12',start:'06:30',end:'12:45',dep:'CMN',items:[{id:'first',date:'2026-12-12',dep:'CMN',arr:'BCN',std:'07:15',sta:'09:00'},{id:'second',date:'2026-12-12',dep:'BCN',arr:'CMN',std:'10:00',sta:'12:00'}]};

test('mobile preserves Roster timestamps and first Core ID without airport-zone lookup',()=>{
  const source=structuredClone(flight),before=JSON.stringify(source);
  const card=mobileDutyCard([source],{...options,lookup:()=>{throw Error('Airport timezone must not be read')}});
  assert.equal(card.reportEpoch,Date.parse('2026-12-12T06:30:00Z'));
  assert.equal(card.endEpoch,Date.parse('2026-12-12T12:45:00Z'));
  assert.equal(card.leaveEpoch,Date.parse('2026-12-12T05:45:00Z'));
  assert.equal(card.wakeEpoch,Date.parse('2026-12-12T05:00:00Z'));
  assert.equal(card.report,systemClock(card.reportEpoch));
  assert.deepEqual(card.stations,['CMN','BCN','CMN']);
  assert.equal(card.firstEntryId,'first');assert.equal(card.alarmId,uuidFromSeed('nexa-alarm:first'));
  assert.equal(JSON.stringify(source),before);
});
test('missing final Roster report is not replaced by scheduled departure',()=>{
  const card=mobileDutyCard([{...flight,start:''}],options);
  assert.equal(card.reportEpoch,null);assert.equal(card.wakeEpoch,null);assert.equal(card.leaveEpoch,null);
});
test('native activities use Roster report, not a second reporting offset',()=>{
  for(const activityType of ['Simulator','Positioning','Ground Duty','Standby','Office Duty']){
    const card=mobileDutyCard([{kind:'activity',activityType,date:'2026-12-12',start:'08:00',end:'11:00',schedOut:'09:00',entryId:activityType,dep:'CMN',arr:'BCN'}],options);
    assert.equal(card.reportEpoch,Date.parse('2026-12-12T08:00:00Z'));assert.equal(card.dutyId,activityType);assert.equal(card.firstEntryId,'');
  }
});
test('overnight end keeps the day of the last leg and rolls only the UTC clock',()=>{
  const card=mobileDutyCard([{...flight,start:'22:00',end:'04:00',items:[{...flight.items[0],std:'23:00'}]}],options);
  assert.equal(card.endEpoch,Date.parse('2026-12-13T04:00:00Z'));
});
test('zero clock and five airport route are retained',()=>{
  const card=mobileDutyCard([{...flight,start:'00:00',items:['BCN','CMN','AGP','TNG'].map((arr,i)=>({id:String(i),date:'2026-12-12',dep:i?'BCN':'CMN',arr,std:'01:00'}))}],options);
  assert.equal(card.reportEpoch,Date.parse('2026-12-12T00:00:00Z'));assert.deepEqual(card.stations,['CMN','BCN','CMN','AGP','TNG']);
});
test('OFF and empty days do not manufacture notification or alarm IDs',()=>{
  for(const groups of [[],[{kind:'duty',activityType:'Day Off',date:'2026-12-12',dutyId:'off'}]]){
    const card=mobileDutyCard(groups,options);assert.equal(card.off,true);assert.equal(card.alarmId,'');assert.equal(card.leaveEpoch,null);
  }
});

test('changing the device timezone changes presentation only',()=>{
  const previous=process.env.TZ;
  try{
    process.env.TZ='Europe/Paris';const paris=mobileDutyCard([flight],options);
    process.env.TZ='Asia/Tokyo';const tokyo=mobileDutyCard([flight],options);
    assert.equal(paris.report,'07:30');assert.equal(tokyo.report,'15:30');
    for(const key of ['reportEpoch','endEpoch','wakeEpoch','leaveEpoch'])assert.equal(paris[key],tokyo[key]);
  }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous}
});

 test('Today retains an overnight duty when its report belongs to the preceding local date',()=>{
  const previous=process.env.TZ;process.env.TZ='UTC';
  try{
    const overnight={...flight,date:'2026-12-11',start:'22:00',end:'04:00',items:[{...flight.items[0],date:'2026-12-11',std:'23:00'}]};
    assert.deepEqual(mobileGroupsOnDate([overnight],'2026-12-12'),[overnight]);
    assert.deepEqual(mobileGroupsOnDate([overnight],'2026-12-13'),[]);
  }finally{if(previous===undefined)delete process.env.TZ;else process.env.TZ=previous}
});
