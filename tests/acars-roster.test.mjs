import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAcarsFltLog,proposeAcarsImport,acarsFlightMatches,stationsMatch} from '../Common/modules/acars-flt-log.mjs';
import {planRosterAlarms,rosterAlarmSignature} from '../Common/modules/roster-alarm-plan.mjs';

const lookup=code=>({
  BGY:{iata:'BGY',icao:'LIME',tz:'Europe/Rome'},
  LIME:{iata:'BGY',icao:'LIME',tz:'Europe/Rome'},
  CMN:{iata:'CMN',icao:'GMMN',tz:'Africa/Casablanca'},
  GMMN:{iata:'CMN',icao:'GMMN',tz:'Africa/Casablanca'}
}[String(code||'').toUpperCase()]||null);

const log=`AOC FLT LOG
FLT ID/DATE DEPT/DEST
300458/25 LIME/GMMN
OUT OFF ON IN
10:12 10:25 12:40 12:48
FOB(T)
010.1 009.9 003.1 002.9
09:12`;

test('FLT LOG matches the open MAC number by its trailing digits',()=>{
  assert.equal(acarsFlightMatches('MAC458','300458'),true);
  assert.equal(acarsFlightMatches('458','300458'),true);
  assert.equal(acarsFlightMatches('0458','300458'),true);
  assert.equal(acarsFlightMatches('457','300458'),false);
  assert.equal(acarsFlightMatches('MAC458A','300458'),true);
  assert.equal(acarsFlightMatches('MAC458','300458A'),true);
  assert.equal(acarsFlightMatches('3O386','0386'),true);
  assert.equal(acarsFlightMatches('3O0338','0338'),true);
  assert.equal(acarsFlightMatches('3O386','0387'),false);
  assert.equal(parseAcarsFltLog(log.replace('300458/25','300458A/25')).flightId,'300458');
  assert.equal(stationsMatch('BGY','LIME',lookup),true);
  assert.equal(stationsMatch('CMN','GMMN',lookup),true);
});

test('closed FLT LOG copies times and OFF minus IN burn, ignoring the MCDU clock',()=>{
  const parsed=parseAcarsFltLog(log);
  assert.equal(parsed.ok,true);
  assert.equal(parsed.flightId,'300458');
  assert.equal(parsed.phases.OUT.time,'10:12');
  assert.equal(parsed.phases.IN.time,'12:48');
  assert.equal(parsed.burnTonnes,7);
  const proposal=proposeAcarsImport({text:log,lookup,flight:{id:'core-1',flightNo:'MAC458',date:'2026-11-25',dep:'BGY',arr:'CMN',fields:{},manual:{}}});
  assert.equal(proposal.ok,true);
  assert.deepEqual(proposal.airportWarnings,[]);
  assert.equal(proposal.dayMismatch,false);
  assert.equal(proposal.changes.find(item=>item.key==='fuelBurned').value,7000);
  assert.equal(proposal.changes.find(item=>item.key==='fuelAboard').value,10100);
  assert.equal(proposal.changes.find(item=>item.key==='on').value,'12:40');
  assert.equal(proposal.changes.some(item=>item.value==='09:12'),false);
});

test('the FLT LOG page is accepted when the camera reads FLT ID/DATE as INIT DATA',()=>{
  const screen=`INIT DATA
300458/25 LIME/GMMN
OUT OFF ON IN
1012 1025 1240 1248
FOB(T)
010.1 009.9 003.1 002.9
09:12`;
  const parsed=parseAcarsFltLog(screen);
  assert.equal(parsed.ok,true);
  assert.equal(parsed.flightId,'300458');
  assert.equal(parsed.phases.OUT.time,'10:12');
  assert.equal(parsed.phases.IN.time,'12:48');
  assert.equal(parsed.burnTonnes,7);
  assert.equal(parsed.phases.OUT.time==='09:12',false);
});

test('INIT DATA is rejected and a different flight number can still be imported',()=>{
  assert.equal(parseAcarsFltLog('INIT DATA\nFLT ID 300458').reason,'init-data');
  assert.equal(parseAcarsFltLog('WEATHER').reason,'not-flt-log');
  const mismatch=proposeAcarsImport({text:log,lookup,flight:{id:'core-1',flightNo:'MAC457',date:'2026-11-25',dep:'BGY',arr:'CMN',fields:{},manual:{}}});
  assert.equal(mismatch.ok,true);
  assert.equal(mismatch.flightMismatch,true);
  assert.equal(mismatch.flightId,'300458');
  assert.equal(mismatch.changes.find(item=>item.key==='out').value,'10:12');
});

test('a different station asks for confirmation and an open log does not invent burn',()=>{
  const open=`AOC FLT LOG
300458/25 LIME/GMMN
OUT OFF ON IN
10:12 10:25
FOB(T)
010.1 009.9
09:12`;
  const proposal=proposeAcarsImport({text:open,lookup,flight:{id:'core-1',flightNo:'MAC458',date:'2026-11-26',dep:'FCO',arr:'CMN',fields:{out:'10:12'},manual:{off:true}}});
  assert.equal(proposal.closed,false);
  assert.equal(proposal.burnTonnes,null);
  assert.equal(proposal.changes.some(item=>item.key==='fuelBurned'),false);
  assert.equal(proposal.changes.some(item=>item.key==='on'||item.key==='in'),false);
  assert.equal(proposal.protectedFields.includes('off'),true);
  assert.equal(proposal.changes.some(item=>item.key==='out'),false);
  assert.deepEqual(proposal.airportWarnings,['from']);
  assert.equal(proposal.dayMismatch,true);
});

test('month plan uses reporting time, layover zone, and an optional earlier alarm',()=>{
  const rows=[
    {id:'a',date:'2026-12-02',dutyType:'Flight',flightNo:'MAC458',dep:'BGY',arr:'CMN',onDuty:'06:00'},
    {id:'b',date:'2026-12-03',dutyType:'Day OFF'},
    {id:'c',date:'2026-11-30',dutyType:'STBY',dep:'CMN',onDuty:'08:00'}
  ];
  const plan=planRosterAlarms({rows,month:'2026-12',homeBase:'CMN',leadMinutes:60,secondLeadMinutes:120,mode:'reporting',lookup,now:Date.parse('2026-12-01T00:00:00Z')});
  assert.equal(plan.alarms.length,2);
  assert.equal(plan.alarms[0].zone,'Europe/Rome');
  assert.equal(plan.alarms[0].symbol,'airplane');
  assert.equal(plan.alarms[1].kind,'second');
  assert.equal(plan.alarms[0].epochMs-plan.alarms[1].epochMs,60*60000);
  const changed=rosterAlarmSignature([{...rows[0],onDuty:'06:30'}],'2026-12');
  assert.notEqual(changed,plan.signature);
});
