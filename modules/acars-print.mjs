// Printed AOC FLT LOG. The on-screen FLT LOG parser is not used here.
// This module never writes. The caller updates roster flights that already exist.

import {acarsFlightMatches,stationsMatch} from './acars-flt-log.mjs';

function linesOf(text){
  return String(text||'').replace(/\u00a0/g,' ').toUpperCase().split(/\n/).map(line=>line.trim()).filter(Boolean);
}
function afterLabel(line,label){
  const match=line.match(new RegExp('^'+label+'\\s*-\\s*(.*)$'));
  return match?match[1].trim():null;
}
function clock(value){
  const raw=String(value||'').replace(/\s/g,'');
  const match=raw.match(/^(\d{1,2}):(\d{2})$/)||raw.match(/^(\d{2})(\d{2})$/);
  if(!match)return '';
  const hour=Number(match[1]),minute=Number(match[2]);
  if(hour>23||minute>59)return '';
  return `${String(hour).padStart(2,'0')}:${String(minute).padStart(2,'0')}`;
}
function clocks(value){
  return [...String(value||'').matchAll(/\b(\d{1,2}:\d{2}|\d{4})\b/g)].map(item=>clock(item[1])).filter(Boolean);
}
function tonnes(value){
  const text=String(value).replace(',','.');
  const packed=text.match(/^(\d{3})(\d)$/);
  const n=packed?Number(packed[1]+'.'+packed[2]):Number(text);
  if(!Number.isFinite(n)||n<0||n>999)return null;
  return Math.round(n*10)/10;
}
function fuels(value){
  return [...String(value||'').matchAll(/\b(\d{1,3}[.,]\d|\d{4})\b/g)].map(item=>tonnes(item[1])).filter(item=>item!=null);
}
function spanMinutes(start,end){
  if(!start||!end)return null;
  const [sh,sm]=start.split(':').map(Number),[eh,em]=end.split(':').map(Number);
  let minutes=(eh*60+em)-(sh*60+sm);
  if(minutes<0)minutes+=1440;
  return minutes;
}
function pad(n){return String(n).padStart(2,'0')}
function shiftMonth(year,month,amount){
  const date=new Date(Date.UTC(year,month-1+amount,1));
  return {year:date.getUTCFullYear(),month:date.getUTCMonth()+1};
}
function daysInMonth(year,month){return new Date(Date.UTC(year,month,0)).getUTCDate()}
// Columns run newest to oldest. A day after the previous column belongs to the previous month.
function dateForDay(day,cursor){
  let year=cursor.year,month=cursor.month;
  if(day>cursor.day){
    const previous=shiftMonth(year,month,-1);
    year=previous.year;month=previous.month;
  }
  if(day<1||day>daysInMonth(year,month))return null;
  return {year,month,day,iso:`${year}-${pad(month)}-${pad(day)}`};
}
// A blank newest column has no clocks yet. Any other gap is not guessed.
function alignNewestBlank(count,values){
  if(values.length===count)return values;
  if(values.length===count-1&&count>1)return [null,...values];
  return null;
}

export function parseAcarsPrint(text){
  const lines=linesOf(text);
  const begin=lines.find(line=>/\bAOC\s*BEGIN\b/.test(line));
  if(!begin||!lines.some(line=>/^FLT\s*NUM\b/.test(line)))return {ok:false,reason:'not-print'};
  const stamp=begin.match(/\b(\d{2})\/(\d{2})\/(\d{2})\b/);
  if(!stamp)return {ok:false,reason:'unreadable'};
  const printed={year:2000+Number(stamp[1]),month:Number(stamp[2]),day:Number(stamp[3])};
  if(printed.month<1||printed.month>12||printed.day<1||printed.day>daysInMonth(printed.year,printed.month))return {ok:false,reason:'unreadable'};
  const registration=(begin.match(/\.\s*([A-Z]{1,2}-[A-Z0-9]{2,6})\b/)||[])[1]||'';
  const take=(label,read)=>{
    const line=lines.find(item=>afterLabel(item,label)!=null);
    return line?read(afterLabel(line,label)):null;
  };
  const flightIds=take('FLT\\s*NUM',value=>[...value.matchAll(/\b(\d{3,5})\b/g)].map(item=>item[1]));
  const days=take('SCHED\\s*DATE',value=>[...value.matchAll(/\b(\d{1,2})\b/g)].map(item=>Number(item[1])));
  const deps=take('DEPT',value=>[...value.matchAll(/\b([A-Z]{4})\b/g)].map(item=>item[1]));
  const dests=take('DEST',value=>[...value.matchAll(/\b([A-Z]{4})\b/g)].map(item=>item[1]));
  const count=flightIds?.length||0;
  if(!count||!days||!deps||!dests||days.length!==count||deps.length!==count||dests.length!==count)return {ok:false,reason:'unreadable'};
  const phaseNames=['OUT','OFF','ON','IN'];
  const phases={};
  for(let i=0;i<lines.length;i++){
    const name=phaseNames.find(item=>afterLabel(lines[i],item+'\\s*TIME')!=null);
    if(!name)continue;
    const times=alignNewestBlank(count,clocks(afterLabel(lines[i],name+'\\s*TIME')));
    const fuelLine=afterLabel(lines[i+1]||'','FOB')!=null?lines[i+1]:'';
    const fuel=alignNewestBlank(count,fuels(afterLabel(fuelLine,'FOB')||''));
    if(!times||(fuelLine&&!fuel))return {ok:false,reason:'unreadable'};
    phases[name]={times,fuel};
  }
  const flightMinutes=alignNewestBlank(count,clocks(take('FLIGHT\\s*TIME',value=>value)||''));
  const blockMinutes=alignNewestBlank(count,clocks(take('BLOCK\\s*TIME',value=>value)||''));
  if(!flightMinutes||!blockMinutes)return {ok:false,reason:'unreadable'};
  const legs=[];
  let cursor={...printed};
  for(let i=0;i<count;i++){
    const date=dateForDay(days[i],cursor);
    if(!date)return {ok:false,reason:'unreadable'};
    cursor=date;
    const out=phases.OUT?.times[i]||'';
    const off=phases.OFF?.times[i]||'';
    const on=phases.ON?.times[i]||'';
    const inn=phases.IN?.times[i]||'';
    const timed=!!(out&&off&&on&&inn);
    const airTime=spanMinutes(off,on);
    const block=spanMinutes(out,inn);
    const printedFlight=flightMinutes[i]?spanMinutes('00:00',flightMinutes[i]):null;
    const printedBlock=blockMinutes[i]?spanMinutes('00:00',blockMinutes[i]):null;
    const timesVerified=timed&&airTime===printedFlight&&block===printedBlock;
    const closed=!!(on&&inn);
    const offFuel=phases.OFF?.fuel?.[i];
    const inFuel=phases.IN?.fuel?.[i];
    let burnTonnes=null;
    if(timesVerified&&offFuel!=null&&inFuel!=null){
      const burn=Math.round((offFuel-inFuel)*10)/10;
      if(burn>=0)burnTonnes=burn;
    }
    const outFuel=phases.OUT?.fuel?.[i];
    legs.push({
      flightId:flightIds[i],date:date.iso,dep:deps[i],arr:dests[i],
      out,off,on:on,in:inn,closed,timesVerified,
      airTime:timesVerified?airTime:null,
      block:timesVerified?block:null,
      fuelAboard:timesVerified&&outFuel!=null?Math.round(outFuel*1000):null,
      fuelBurned:burnTonnes!=null?Math.round(burnTonnes*1000):null
    });
  }
  return {ok:true,registration,printedOn:`${printed.year}-${pad(printed.month)}-${pad(printed.day)}`,legs};
}

function blankNumber(value){return value==null||value===''||value===0}
function blankText(value){return value==null||value===''}

export function proposeAcarsPrint({text,roster,lookup}){
  const parsed=parseAcarsPrint(text);
  if(!parsed.ok)return parsed;
  const updates=[];
  const skipped=[];
  for(const leg of parsed.legs){
    const hits=(roster||[]).filter(row=>String(row?.dutyType||'')==='Flight'&&row.sim!=='yes'&&row.activityStatus!=='DRAFT'&&row.date===leg.date&&acarsFlightMatches(row.flightNo,leg.flightId)&&stationsMatch(row.dep,leg.dep,lookup)&&stationsMatch(row.arr,leg.arr,lookup));
    if(hits.length!==1){skipped.push({flightId:leg.flightId,date:leg.date,dep:leg.dep,arr:leg.arr,reason:hits.length?'ambiguous':'not-on-roster'});continue}
    const row=hits[0];
    if(row.locked){skipped.push({flightId:leg.flightId,date:leg.date,dep:leg.dep,arr:leg.arr,id:row.id,reason:'locked'});continue}
    const fields={};
    const previous={};
    const kept=[];
    const acarsOwned=key=>String(row.fieldSources?.[key]||'').toLowerCase()==='acars';
    const fillText=(key,value)=>{
      if(!value)return;
      if(row.manualFields?.[key]){kept.push(key);return}
      const stored=row[key];
      if(blankText(stored)){fields[key]=value;return}
      if(String(stored)===String(value))return;
      if(acarsOwned(key)){fields[key]=value;previous[key]=stored;return}
      kept.push(key);
    };
    const fillNumber=(key,value)=>{
      if(value==null)return;
      if(row.manualFields?.[key]){kept.push(key);return}
      const stored=row[key];
      if(blankNumber(stored)){fields[key]=value;return}
      if(Number(stored)===Number(value))return;
      if(acarsOwned(key)){fields[key]=value;previous[key]=stored;return}
      kept.push(key);
    };
    if(leg.timesVerified){
      fillText('out',leg.out);fillText('off',leg.off);fillText('on',leg.on);fillText('in',leg.in);
      fillNumber('fuelAboard',leg.fuelAboard);fillNumber('fuelBurned',leg.fuelBurned);
      fillNumber('block',leg.block);fillNumber('airTime',leg.airTime);
    }
    fillText('reg',parsed.registration);
    const markCompleted=leg.timesVerified&&leg.closed&&row.activityStatus!=='COMPLETED'&&(!!fields.in||!!row.in);
    updates.push({id:row.id,flightNo:row.flightNo||leg.flightId,date:leg.date,dep:leg.dep,arr:leg.arr,fields,previous,kept,markCompleted,timesVerified:leg.timesVerified});
  }
  return {ok:true,registration:parsed.registration,printedOn:parsed.printedOn,updates,skipped};
}
