import test from 'node:test';
import assert from 'node:assert/strict';
import {parseAcarsPrint,proposeAcarsPrint} from '../Common/modules/acars-print.mjs';
import {parseAcarsFltLog} from '../Common/modules/acars-flt-log.mjs';

const lookup=code=>({
  CMN:{iata:'CMN',icao:'GMMN',tz:'Africa/Casablanca'},
  GMMN:{iata:'CMN',icao:'GMMN',tz:'Africa/Casablanca'},
  AGP:{iata:'AGP',icao:'LEMG',tz:'Europe/Madrid'},
  LEMG:{iata:'AGP',icao:'LEMG',tz:'Europe/Madrid'}
}[String(code||'').toUpperCase()]||null);

const decemberPrint=`AOC BEGIN - 26/12/01 14:43:17 .CN-NMQ
FLT LOG
FLT NUM - 0338 0337 0302 0301 0344
SCHED DATE - 01 01 01 01 30
DEPT - LFMT GMFF LFBD GMFF LFLL
DEST - GMFF LFMT GMFF LFBD GMFF
OUT TIME - 11:31 08:03 04:53 18:52
FOB - 008.5 006.6 009.0 007.6
OFF TIME - 11:46 08:17 05:05 19:04
FOB - 009.6 006.3 009.0 007.3
ON TIME - 13:47 10:02 07:07 21:04
FOB - 004.3 002.5 004.3 002.6
IN TIME - 13:50 10:06 07:14 21:09
FOB - 004.2 002.4 004.2 002.6
FLIGHT TIME - 02:01 01:45 02:02 02:00
BLOCK TIME - 02:19 02:03 02:21 02:17
AOC END`;

const sixthPrint=`AOC BEGIN - 26/12/06 15:19:43 .CN-NMS
FLT LOG
FLT NUM - 0386 0385 0336 0335 0454
SCHED DATE - 06 06 06 06 06
DEPT - LEMG GMMN LFMT GMMN LIME
DEST - GMMN LEMG GMMN LFMT GMMN
OUT TIME - 14:10 11:48 08:13 04:47 00:30
FOB - 005.2 005.8 007.9 008.6 010.0
OFF TIME - 14:20 11:59 08:24 05:00 00:51
FOB - 005.1 005.6 007.7 008.5 009.8
ON TIME - 15:07 12:49 10:31 07:16 03:23
FOB - 002.9 003.5 003.0 003.4 003.1
IN TIME - 15:12 12:58 10:35 07:20 03:32
FOB - 002.9 003.5 003.0 003.4 003.1
FLIGHT TIME - 00:47 00:50 02:07 02:16 02:32
BLOCK TIME - 01:02 01:10 02:22 02:33 03:02
AOC END`;

const screen=`AOC FLT LOG
FLT ID/DATE DEPT/DEST
300458/25 LIME/GMMN
OUT OFF ON IN
10:12 10:25 12:40 12:48
FOB(T)
010.1 009.9 003.1 002.9`;

test('the December 1 print reads the aircraft and leaves the open sector without times',()=>{
  const parsed=parseAcarsPrint(decemberPrint);
  assert.equal(parsed.ok,true);
  assert.equal(parsed.registration,'CN-NMQ');
  assert.equal(parsed.printedOn,'2026-12-01');
  assert.equal(parsed.legs.length,5);
  assert.equal(parsed.legs[0].flightId,'0338');
  assert.equal(parsed.legs[0].date,'2026-12-01');
  assert.equal(parsed.legs[0].timesVerified,false);
  assert.equal(parsed.legs[0].out,'');
  const done=parsed.legs[1];
  assert.equal(done.flightId,'0337');
  assert.equal(done.date,'2026-12-01');
  assert.equal(done.dep,'GMFF');
  assert.equal(done.arr,'LFMT');
  assert.equal(done.out,'11:31');
  assert.equal(done.in,'13:50');
  assert.equal(done.block,139);
  assert.equal(done.airTime,121);
  assert.equal(done.fuelAboard,8500);
  assert.equal(done.fuelBurned,5400);
  assert.equal(parsed.legs[4].date,'2026-11-30');
  assert.equal(parsed.legs[4].flightId,'0344');
  assert.equal(parsed.legs[4].out,'18:52');
  assert.equal(parseAcarsFltLog(decemberPrint).ok,false);
});

test('the December 6 print reads five timed sectors on CN-NMS',()=>{
  const parsed=parseAcarsPrint(sixthPrint);
  assert.equal(parsed.registration,'CN-NMS');
  assert.equal(parsed.printedOn,'2026-12-06');
  assert.equal(parsed.legs.every(leg=>leg.date==='2026-12-06'&&leg.timesVerified),true);
  assert.equal(parsed.legs[0].out,'14:10');
  assert.equal(parsed.legs[0].in,'15:12');
  assert.equal(parsed.legs[0].fuelAboard,5200);
  assert.equal(parsed.legs[0].fuelBurned,2200);
  assert.equal(parsed.legs[4].flightId,'0454');
  assert.equal(parsed.legs[4].dep,'LIME');
  assert.equal(parsed.legs[4].out,'00:30');
  assert.equal(parsed.legs[4].block,182);
});

test('a screen FLT LOG is not a print',()=>{
  assert.equal(parseAcarsPrint(screen).reason,'not-print');
  assert.equal(parseAcarsFltLog(screen).ok,true);
});

test('only the matching roster flight is filled and a stored value is kept',()=>{
  const roster=[
    {id:'open',dutyType:'Flight',activityStatus:'PLANNED',date:'2026-12-01',flightNo:'3O338',dep:'LFMT',arr:'GMFF',reg:''},
    {id:'done',dutyType:'Flight',activityStatus:'PLANNED',date:'2026-12-01',flightNo:'MAC337',dep:'GMFF',arr:'LFMT',reg:'',out:''},
    {id:'kept',dutyType:'Flight',activityStatus:'PLANNED',date:'2026-12-01',flightNo:'MAC302',dep:'LFBD',arr:'GMFF',out:'07:00',reg:'CN-NMQ'},
    {id:'locked',dutyType:'Flight',activityStatus:'COMPLETED',locked:true,date:'2026-12-01',flightNo:'MAC301',dep:'GMFF',arr:'LFBD'},
    {id:'other',dutyType:'Flight',activityStatus:'PLANNED',date:'2026-12-02',flightNo:'MAC999',dep:'GMFF',arr:'LFMT'},
    {id:'iata',dutyType:'Flight',activityStatus:'PLANNED',date:'2026-12-06',flightNo:'MAC386',dep:'AGP',arr:'CMN',reg:''}
  ];
  const proposal=proposeAcarsPrint({text:decemberPrint,roster,lookup});
  assert.equal(proposal.registration,'CN-NMQ');
  const open=proposal.updates.find(item=>item.id==='open');
  assert.deepEqual(open.fields,{reg:'CN-NMQ'});
  assert.equal(open.markCompleted,false);
  const done=proposal.updates.find(item=>item.id==='done');
  assert.equal(done.fields.out,'11:31');
  assert.equal(done.fields.in,'13:50');
  assert.equal(done.fields.reg,'CN-NMQ');
  assert.equal(done.fields.fuelAboard,8500);
  assert.equal(done.markCompleted,true);
  const kept=proposal.updates.find(item=>item.id==='kept');
  assert.equal(kept.fields.out,undefined);
  assert.equal(kept.kept.includes('out'),true);
  assert.equal(proposal.skipped.some(item=>item.reason==='locked'&&item.flightId==='0301'),true);
  assert.equal(proposal.skipped.some(item=>item.reason==='not-on-roster'&&item.flightId==='0344'),true);
  assert.equal(proposal.updates.some(item=>item.id==='other'),false);
  const sixth=proposeAcarsPrint({text:sixthPrint,roster,lookup});
  const iata=sixth.updates.find(item=>item.id==='iata');
  assert.equal(iata.fields.reg,'CN-NMS');
  assert.equal(iata.fields.out,'14:10');
  assert.equal(sixth.skipped.filter(item=>item.reason==='not-on-roster').length,4);
});

test('a later print replaces an earlier ACARS reading and reads a clock without a colon',()=>{
  const dotted=decemberPrint.replace('OUT TIME - 11:31 08:03 04:53 18:52','OUT TIME - 1131 08:03 04:53 18:52').replace('FOB - 008.5 006.6 009.0 007.6','FOB - 0085 006.6 009.0 007.6');
  const roster=[{
    id:'return',dutyType:'Flight',activityStatus:'COMPLETED',date:'2026-12-01',flightNo:'3O337',dep:'GMFF',arr:'LFMT',
    out:'11:20',in:'13:50',reg:'CN-NMQ',fuelAboard:8500,
    fieldSources:{out:'acars',in:'acars',reg:'acars',fuelAboard:'acars'},
    manualFields:{in:true}
  }];
  const proposal=proposeAcarsPrint({text:dotted,roster,lookup});
  const row=proposal.updates.find(item=>item.id==='return');
  assert.equal(row.fields.out,'11:31');
  assert.equal(row.previous.out,'11:20');
  assert.equal(row.fields.in,undefined);
  assert.equal(row.kept.includes('in'),true);
  assert.equal(row.fields.fuelAboard,undefined);
  assert.equal(parseAcarsPrint(dotted).legs[1].out,'11:31');
  assert.equal(parseAcarsPrint(dotted).legs[1].fuelAboard,8500);
});
