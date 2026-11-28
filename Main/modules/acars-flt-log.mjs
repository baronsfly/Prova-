// AOC FLT LOG only. The open flight is updated by the caller; this module never writes.

function flightDigits(value){
  return String(value||'').toUpperCase().replace(/[A-Z]$/,'').replace(/\D/g,'').replace(/^0+/,'');
}

export function acarsFlightMatches(openFlightNo, acarsId){
  const open=flightDigits(openFlightNo);
  const acars=flightDigits(acarsId);
  if(open.length<3||acars.length<open.length)return false;
  return acars.endsWith(open);
}

export function stationsMatch(left,right,lookup){
  const a=String(left||'').trim().toUpperCase();
  const b=String(right||'').trim().toUpperCase();
  if(!a||!b)return false;
  if(a===b)return true;
  const ids=code=> {
    const rec=typeof lookup==='function'?lookup(code):null;
    return new Set([code,rec?.iata,rec?.icao].filter(Boolean).map(x=>String(x).toUpperCase()));
  };
  const leftIds=ids(a);
  for(const id of ids(b))if(leftIds.has(id))return true;
  return false;
}

function clock(value){
  const raw=String(value||'');
  const m=raw.match(/^(\d{1,2})[:.](\d{2})$/)||raw.match(/^(\d{2})(\d{2})$/);
  if(!m)return '';
  const h=Number(m[1]),min=Number(m[2]);
  if(h>23||min>59)return '';
  return `${String(h).padStart(2,'0')}:${String(min).padStart(2,'0')}`;
}

function hasFltLogLayout(compact){
  return /FLT\s*LOG/.test(compact)||(/\bOUT\b/.test(compact)&&/\bOFF\b/.test(compact)&&/\bON\b/.test(compact)&&/\bIN\b/.test(compact));
}

function tonnes(value){
  const n=Number(value);
  if(!Number.isFinite(n)||n<0||n>999)return null;
  return Math.round(n*10)/10;
}

export function parseAcarsFltLog(text){
  const compact=String(text||'').replace(/\u00a0/g,' ').replace(/[|]/g,' ').toUpperCase();
  const title=compact.replace(/F?LT\s*ID\s*\/?\s*DATE/g,' ').replace(/\bID\s*\/\s*DATE\b/g,' ');
  if(/\bINIT\s*DATA\b/.test(title)&&!hasFltLogLayout(compact))return {ok:false,reason:'init-data'};
  if(!hasFltLogLayout(compact))return {ok:false,reason:'not-flt-log'};
  const id=compact.match(/(\d{4,7})\s*[A-Z]?\s*\/\s*(\d{1,2})(?!\d)/);
  const routes=[...compact.matchAll(/\b([A-Z]{4})\s*\/\s*([A-Z]{4})\b/g)].filter(item=>!['DEPT','DEST','DATE','FROM'].includes(item[1]));
  const route=routes.at(-1);
  if(!id||!route)return {ok:false,reason:'unreadable'};
  const labels=[...compact.matchAll(/\b(OUT|OFF|ON|IN)\b/g)];
  const order=['OUT','OFF','ON','IN'];
  const found=[];
  for(const name of order){
    const hit=labels.find(item=>item[1]===name&&!found.includes(item));
    if(hit)found.push(hit);
  }
  if(found.length<2||found[0][1]!=='OUT')return {ok:false,reason:'unreadable'};
  const after=compact.slice(found[0].index+found[0][0].length);
  const fuelAt=after.search(/\b\d{1,3}\.\d\b/);
  const timeRegion=fuelAt>=0?after.slice(0,fuelAt):after;
  const times=[...timeRegion.matchAll(/\b(\d{1,2}[:.]\d{2}|\d{4})\b/g)].map(item=>clock(item[1])).filter(Boolean).slice(0,4);
  const fuels=[...after.matchAll(/\b(\d{1,3}\.\d)\b/g)].map(item=>tonnes(item[1])).filter(n=>n!=null).slice(0,4);
  const phases={};
  order.forEach((name,index)=>{
    if(!found.some(item=>item[1]===name))return;
    const time=times[index]||'';
    const fuel=fuels[index];
    if(time||fuel!=null)phases[name]={time,fuelTonnes:fuel??null};
  });
  const closed=!!(phases.ON?.time&&phases.IN?.time);
  let burnTonnes=null;
  if(closed&&phases.OFF?.fuelTonnes!=null&&phases.IN?.fuelTonnes!=null){
    const burn=Math.round((phases.OFF.fuelTonnes-phases.IN.fuelTonnes)*10)/10;
    if(burn>=0)burnTonnes=burn;
  }
  return {ok:true,flightId:id[1],day:Number(id[2]),dep:route[1],arr:route[2],phases,closed,burnTonnes};
}

export function proposeAcarsImport({text,flight,lookup}){
  const parsed=parseAcarsFltLog(text);
  if(!parsed.ok)return parsed;
  if(!flight?.id)return {ok:false,reason:'no-open-flight'};
  const flightMismatch=!acarsFlightMatches(flight.flightNo,parsed.flightId);
  const airportWarnings=[];
  if(!stationsMatch(flight.dep,parsed.dep,lookup))airportWarnings.push('from');
  if(!stationsMatch(flight.arr,parsed.arr,lookup))airportWarnings.push('to');
  const openDay=Number(String(flight.date||'').slice(8,10));
  const dayMismatch=!!(parsed.day&&openDay&&parsed.day!==openDay);
  const changes=[];
  const protectedFields=[];
  const same=(key,value)=>String(flight.fields?.[key]??'')===String(value);
  const consider=(key,value)=>{
    if(value==null||value==='')return;
    if(flight.manual?.[key]){protectedFields.push(key);return}
    if(same(key,value))return;
    changes.push({key,value});
  };
  consider('out',parsed.phases.OUT?.time||'');
  consider('off',parsed.phases.OFF?.time||'');
  if(parsed.closed){
    consider('on',parsed.phases.ON?.time||'');
    consider('in',parsed.phases.IN?.time||'');
  }
  if(parsed.phases.OUT?.fuelTonnes!=null)consider('fuelAboard',Math.round(parsed.phases.OUT.fuelTonnes*1000));
  if(parsed.closed&&parsed.burnTonnes!=null)consider('fuelBurned',Math.round(parsed.burnTonnes*1000));
  return {
    ok:true,
    flightId:parsed.flightId,
    day:parsed.day,
    dep:parsed.dep,
    arr:parsed.arr,
    closed:parsed.closed,
    burnTonnes:parsed.closed?parsed.burnTonnes:null,
    changes,
    protectedFields,
    airportWarnings,
    dayMismatch,
    flightMismatch,
    openFlightNo:flight.flightNo||''
  };
}
