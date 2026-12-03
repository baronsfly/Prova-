// Roster alarm plan. Stored and scheduled outside Core. No business records are written here.

const ICONS={
  Flight:'airplane',
  Simulator:'display',
  'Ground Duty':'book.closed',
  'Ground Course':'book.closed',
  Standby:'clock',
  STBY:'clock',
  Positioning:'figure.walk',
  DHD:'airplane.departure',
  DHP:'figure.walk',
  'Day Off':'moon.zzz',
  'Other Leave':'calendar',
  'Sick Leave':'cross.case',
  'Annual Leave':'calendar'
};
const SKIP=new Set(['Day Off','Day OFF','Sick Leave','Annual Leave','Other Leave']);

export function dutyAlarmIcon(dutyType){return ICONS[dutyType]||'bell'}

export function rosterAlarmSignature(rows,month){
  return (rows||[])
    .filter(row=>String(row?.date||'').slice(0,7)===month)
    .map(row=>[row.id,row.date,row.dutyType||'',row.onDuty||'',row.dep||'',row.flightNo||''].join('|'))
    .sort()
    .join('\n');
}

function zonedToUtc(date,hhmm,timeZone){
  const parts=String(date||'').split('-').map(Number);
  const clock=String(hhmm||'').match(/^(\d{2}):(\d{2})$/);
  if(parts.length!==3||parts.some(n=>!Number.isFinite(n))||!clock)return null;
  const zone=timeZone||'UTC';
  let utc=Date.UTC(parts[0],parts[1]-1,parts[2],Number(clock[1]),Number(clock[2]));
  const fmt=new Intl.DateTimeFormat('en-US',{timeZone:zone,hourCycle:'h23',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
  for(let i=0;i<4;i++){
    const shown=Object.fromEntries(fmt.formatToParts(new Date(utc)).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
    const asUtc=Date.UTC(Number(shown.year),Number(shown.month)-1,Number(shown.day),Number(shown.hour),Number(shown.minute));
    const wanted=Date.UTC(parts[0],parts[1]-1,parts[2],Number(clock[1]),Number(clock[2]));
    const delta=wanted-asUtc;
    if(!delta)break;
    utc+=delta;
  }
  return utc;
}

function zuluToUtc(date,hhmm){
  const clock=String(hhmm||'').match(/^(\d{2}):(\d{2})$/);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!clock)return null;
  return Date.UTC(Number(date.slice(0,4)),Number(date.slice(5,7))-1,Number(date.slice(8,10)),Number(clock[1]),Number(clock[2]));
}

function uuidFromSeed(seed){
  let h1=0x811c9dc5,h2=0x811c9dc5,h3=0x01000193,h4=0x811c9dc5;
  const s=String(seed);
  for(let i=0;i<s.length;i++){
    const c=s.charCodeAt(i);
    h1=Math.imul(h1^c,0x01000193);
    h2=Math.imul(h2^s.charCodeAt(s.length-1-i),0x01000193);
    h3=Math.imul(h3^(c*31+i),0x01000193);
    h4=Math.imul(h4^(c+17),0x01000193);
  }
  const hex=[h1,h2,h3,h4].map(n=>(n>>>0).toString(16).padStart(8,'0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-4${hex.slice(13,16)}-a${hex.slice(17,20)}-${hex.slice(20,32)}`;
}

function samePlace(left,right,lookup){
  const a=String(left||'').trim().toUpperCase();
  const b=String(right||'').trim().toUpperCase();
  if(!a||!b)return false;
  if(a===b)return true;
  const ids=code=>{
    const rec=lookup?.(code);
    return new Set([code,rec?.iata,rec?.icao].filter(Boolean).map(x=>String(x).toUpperCase()));
  };
  const leftIds=ids(a);
  for(const id of ids(b))if(leftIds.has(id))return true;
  return false;
}

function localLabel(epoch,timeZone){
  try{
    return new Intl.DateTimeFormat('en-GB',{timeZone:timeZone||'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(epoch));
  }catch{return ''}
}

export function planRosterAlarms({rows,month,homeBase,leadMinutes,secondLeadMinutes,mode,manualTime,lookup,now}){
  const lead=Math.max(0,Math.min(24*60,Math.trunc(Number(leadMinutes)||0)));
  const second=Math.max(0,Math.min(24*60,Math.trunc(Number(secondLeadMinutes)||0)));
  const useSecond=second>lead;
  const manual=mode==='manual';
  const home=String(homeBase||'').toUpperCase();
  const homeZone=lookup?.(home)?.tz||'UTC';
  const alarms=[];
  for(const row of rows||[]){
    if(String(row?.date||'').slice(0,7)!==month)continue;
    const duty=row.dutyType||'Duty';
    if(SKIP.has(duty))continue;
    const zone=row.dep&&!samePlace(row.dep,home,lookup)?(lookup?.(String(row.dep).toUpperCase())?.tz||homeZone):homeZone;
    const report=zuluToUtc(row.date,row.onDuty||'');
    let fire=null;
    if(manual){
      if(!/^\d{2}:\d{2}$/.test(manualTime||''))continue;
      fire=zonedToUtc(row.date,manualTime,zone);
    }else if(report!=null){
      fire=report-lead*60000;
    }
    if(fire==null||fire<=Number(now||0))continue;
    const label=`${duty}${row.flightNo?` ${row.flightNo}`:''} · ${localLabel(fire,zone)} ${zone}`;
    const symbol=dutyAlarmIcon(duty);
    const tint=duty==='Flight'?'blue':(duty==='Standby'||duty==='STBY')?'orange':duty==='Simulator'?'purple':'slate';
    alarms.push({id:uuidFromSeed(`nexa-alarm:${row.id}`),epochMs:fire,title:label,symbol,tint,zone,dutyId:row.id,kind:'primary'});
    if(useSecond&&report!=null){
      const earlier=report-second*60000;
      if(earlier>Number(now||0))alarms.push({id:uuidFromSeed(`nexa-alarm:${row.id}:2`),epochMs:earlier,title:`Second · ${label}`,symbol,tint,zone,dutyId:row.id,kind:'second'});
    }
  }
  return {alarms,signature:rosterAlarmSignature(rows,month),month,lead,second:useSecond?second:0,mode:manual?'manual':'reporting'};
}
