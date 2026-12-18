import test from 'node:test';
import assert from 'node:assert/strict';
import {
  briefingCalendarDate,
  briefingPlace,
  buildTodayBriefing,
  emptyTodayBriefingOffsets,
  groupsOnBriefingDate,
  normalizeTodayBriefingOffsets
} from '../Common/modules/today-briefing.mjs';

const lookup=code=>({
  CMN:{tz:'UTC'},
  SAW:{tz:'Europe/Istanbul'}
}[String(code||'').toUpperCase()]||null);
const offsets={home:{wake:90,leave:45},hotel:{wake:60,leave:25}};
function todayCard(over){
  return buildTodayBriefing({date:'2026-12-12',homeBase:'CMN',lookup,now:Date.UTC(2026,11,11),offsets,...over});
}

test('home and hotel keep separate wake/leave minutes',()=>{
  const n=normalizeTodayBriefingOffsets({home:{wake:80,leave:40},hotel:{wake:'50',leave:-3}});
  assert.equal(n.home.wake,80);
  assert.equal(n.home.leave,40);
  assert.equal(n.hotel.wake,50);
  assert.equal(n.hotel.leave,0);
  assert.equal(emptyTodayBriefingOffsets().home.wake,90);
});

test('hotel when the first sector is not home base',()=>{
  assert.equal(briefingPlace({date:'2026-12-12',homeBase:'CMN',firstDep:'SAW'}), 'hotel');
  assert.equal(briefingPlace({date:'2026-12-12',homeBase:'CMN',firstDep:'CMN'}), 'home');
});

test('hotel on layover mornings after the trip has started',()=>{
  const trips=[{start:'2026-12-10T18:00',end:'2026-12-12T12:00',name:'SAW'}];
  assert.equal(briefingPlace({date:'2026-12-10',homeBase:'CMN',firstDep:'CMN',trips}),'home');
  assert.equal(briefingPlace({date:'2026-12-11',homeBase:'CMN',firstDep:'CMN',trips}),'hotel');
});

test('home briefing shows local clocks from reporting time',()=>{
  const card=todayCard({
    groups:[{
      kind:'flight',date:'2026-12-12',start:'08:00',dep:'CMN',sortTime:'08:00',
      items:[{
        id:'f1',flightNo:'MAC123',dep:'CMN',arr:'SAW',std:'08:45',sta:'13:10',
        onDuty:'08:00',picName:'ROSSI',sicName:'BIANCHI',
        aerolineTrainingLabel:'LTG • LINE TRAINING'
      }]
    }]
  });
  assert.equal(card.place,'home');
  assert.equal(card.label,'Leave home');
  assert.equal(card.report,'08:00');
  assert.equal(card.leave,'07:15');
  assert.equal(card.wake,'06:30');
  assert.equal(card.sectors[0].dest,'SAW');
  assert.equal(card.sectors[0].flightNo,'MAC123');
  assert.equal(card.sectors[0].note,'LTG • LINE TRAINING');
  assert.match(card.sectors[0].crew,/ROSSI/);
  assert.equal(card.off,false);
});

test('SIM follows its own reporting stamp and keeps session times',()=>{
  const card=buildTodayBriefing({
    date:'2026-12-12',
    homeBase:'CMN',
    lookup,
    now:Date.UTC(2026,11,11),
    offsets:emptyTodayBriefingOffsets(),
    groups:[{
      kind:'activity',activityType:'Simulator',date:'2026-12-12',
      start:'07:00',end:'11:00',dep:'CMN',arr:'CMN',entryId:'s1',sortTime:'07:00'
    }]
  });
  assert.equal(card.place,'home');
  assert.equal(card.report,'07:00');
  assert.equal(card.sectors[0].kind,'simulator');
  assert.equal(card.sectors[0].flightNo,'SIM');
  assert.equal(card.sectors[0].start,'07:00');
  assert.equal(card.sectors[0].end,'11:00');
});

test('SIM reporting subtracts the Simulator setting from session start',()=>{
  const card=buildTodayBriefing({
    date:'2026-12-12',
    homeBase:'CMN',
    lookup,
    now:Date.UTC(2026,11,11),
    reportBeforeMins:type=>type==='Simulator'?60:0,
    groups:[{
      kind:'activity',activityType:'Simulator',date:'2026-12-12',
      start:'07:00',end:'11:00',schedOut:'07:00',schedIn:'11:00',dep:'CMN',arr:'CMN',entryId:'s1',sortTime:'07:00'
    }]
  });
  assert.equal(card.report,'06:00');
  assert.equal(card.sectors[0].start,'07:00');
  assert.equal(card.sectors[0].end,'11:00');
});

test('crew line drops the pilot and keeps the other names',()=>{
  const card=buildTodayBriefing({
    date:'2026-12-12',
    homeBase:'CMN',
    lookup,
    selfName:'ROSSI',
    now:Date.UTC(2026,11,11),
    groups:[{
      kind:'flight',date:'2026-12-12',start:'08:00',dep:'CMN',sortTime:'08:00',
      items:[{id:'f1',flightNo:'MAC1',dep:'CMN',arr:'SAW',std:'08:45',sta:'10:00',onDuty:'08:00',picName:'ROSSI',sicName:'BIANCHI'}]
    }]
  });
  assert.equal(card.sectors[0].crew,'BIANCHI');
});

test('overnight duty from yesterday still briefs today',()=>{
  const by=new Map([
    ['2026-12-11',[{kind:'flight',date:'2026-12-11',start:'22:00',end:'04:00',dep:'CMN'}]],
    ['2026-12-12',[{kind:'activity',activityType:'Day Off',date:'2026-12-12'}]]
  ]);
  const groups=groupsOnBriefingDate(by,'2026-12-12');
  assert.equal(groups[0].start,'22:00');
  assert.equal(groups.length,2);
});

test('calendar date follows the home-base zone',()=>{
  assert.equal(briefingCalendarDate(Date.UTC(2026,11,12,1,30),'Europe/Istanbul'),'2026-12-12');
  assert.equal(briefingCalendarDate(Date.UTC(2026,11,12,1,30),'UTC'),'2026-12-12');
});

test('hotel clocks follow the layover zone',()=>{
  const card=todayCard({
    groups:[{
      kind:'flight',date:'2026-12-12',start:'08:00',dep:'SAW',sortTime:'08:00',
      items:[{id:'f2',flightNo:'MAC9',dep:'SAW',arr:'CMN',std:'08:45',sta:'12:00',onDuty:'08:00'}]
    }]
  });
  assert.equal(card.place,'hotel');
  assert.equal(card.label,'Leave hotel');
  assert.equal(card.zone,'Europe/Istanbul');
  assert.equal(card.report,'11:00');
  assert.equal(card.leave,'10:35');
  assert.equal(card.wake,'10:00');
});

test('OFF has no clocks',()=>{
  const card=buildTodayBriefing({
    date:'2026-12-13',
    homeBase:'CMN',
    lookup,
    groups:[{kind:'activity',activityType:'Day Off',date:'2026-12-13',dep:'CMN'}]
  });
  assert.equal(card.off,true);
  assert.equal(card.empty,false);
  assert.equal(card.offLabel,'Day OFF');
  assert.equal(card.wake,'');
  assert.equal(card.leave,'');
  assert.equal(card.report,'');
  assert.equal(card.sectors.length,0);
});

test('missing roster is No duty',()=>{
  const card=buildTodayBriefing({date:'2026-12-13',homeBase:'CMN',lookup,groups:[]});
  assert.equal(card.empty,true);
  assert.equal(card.offLabel,'No duty');
});
