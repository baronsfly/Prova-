// AOC FLT LOG only. The open flight is updated by the caller; this module never writes.

function flightDigits(value){
  return String(value||'').toUpperCase().replace(/[A-Z]$/,'').replace(/\D/g,'').replace(/^0+/,'');
}

function carrierDigits(value){
  const compact=String(value||'').toUpperCase().replace(/\s+/g,'');
  const prefixed=compact.match(/^(?:3O|MAC)(\d+)[A-Z]?$/);
  return flightDigits(prefixed?prefixed[1]:compact);
}
export function acarsFlightMatches(openFlightNo, acarsId){
  const open=String(openFlightNo||'').toUpperCase().replace(/\s+/g,'');
  const log=String(acarsId||'').toUpperCase().replace(/\s+/g,'');
  // 3O is the carrier code. Vision may read its letter O as a zero.
  if (/^(3O|MAC)\d+[A-Z]?$/.test(open) && /^(3O|30)\d+[A-Z]?$/.test(log)) {
    return flightDigits(open.replace(/^(3O|MAC)/,''))===flightDigits(log.slice(2));
  }
  const digits=carrierDigits(open);
  return digits.length>=3 && carrierDigits(log).endsWith(digits);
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
  const id=compact.match(/\b(3O\d{1,5}|\d{4,7})\s*[A-Z]?\s*\/\s*(\d{1,2})(?!\d)/);
  const routes=[...compact.matchAll(/\b([A-Z]{4})\s*\/\s*([A-Z]{4})\b/g)].filter(item=>!['DEPT','DEST','DATE','FROM'].includes(item[1]));
  const route=routes.at(-1);
  if(!id||!route)return {ok:false,reason:'unreadable'};
  // Ignore the totals, display clock and PRINT OFF below the phase table.
  const table=compact.slice(route.index+route[0].length).split(/\b(?:FLIGHT|BLOCK|PRINT|RETURN)\b/)[0];
  const labels=[...table.matchAll(/\b(OUT|OFF|ON|IN)\b/g)];
  if(labels.length<2||labels[0][1]!=='OUT')return {ok:false,reason:'unreadable'};
  const phases={};
  const clocks=part=>[...part.matchAll(/\b(\d{1,2}\s*[:.]\s*\d{2}|\d{4})\b/g)]
    .map(item=>clock(item[1].replace(/\s/g,''))).filter(Boolean);
  const fuels=part=>[...part.matchAll(/\b(\d{1,3}[.,]\d)\b/g)].map(item=>tonnes(item[1].replace(',','.')));
  const columnLayout=labels.slice(1).every((label,i)=>
    !table.slice(labels[i].index+labels[i][0].length,label.index).trim());
  if(columnLayout){
    const endOfLabels=labels.at(-1).index+labels.at(-1)[0].length;
    const values=table.slice(endOfLabels);
    const timeColumn=values.split(/\bFOB\b|\b\d{1,3}[.,]\d\b/)[0];
    const times=clocks(timeColumn),fuel=fuels(values);
    labels.forEach((label,i)=>{
      phases[label[1]]={time:times[i]||'',fuelTonnes:fuel[i]??null};
    });
  }else{
    for(const [i,label] of labels.entries()){
      const row=table.slice(label.index+label[0].length,labels[i+1]?.index);
      const times=clocks(row),fuel=fuels(row);
      phases[label[1]]={time:times.length===1?times[0]:'',fuelTonnes:fuel.length===1?fuel[0]:null};
    }
  }
  const closed=!!(phases.ON?.time&&phases.IN?.time);
  let burnTonnes=null;
  if(closed&&phases.OFF?.fuelTonnes!=null&&phases.IN?.fuelTonnes!=null){
    const burn=Math.round((phases.OFF.fuelTonnes-phases.IN.fuelTonnes)*10)/10;
    if(burn>=0)burnTonnes=burn;
  }
  return {ok:true,flightId:id[1],day:Number(id[2]),dep:route[1],arr:route[2],phases,closed,burnTonnes};
}

export function proposeAcarsImport({text,flight,lookup,reviewManual=false}){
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
  const readings=[];
  const consider=(key,value)=>{
    if(value==null||value==='')return;
    const previous=String(flight.fields?.[key]??'');
    readings.push({key,value,previous,manual:!!flight.manual?.[key]});
    if(flight.manual?.[key]&&!reviewManual){protectedFields.push(key);return}
    if(previous===String(value))return;
    changes.push({key,value});
  };
  consider('out',parsed.phases.OUT?.time||'');
  consider('off',parsed.phases.OFF?.time||'');
  consider('on',parsed.phases.ON?.time);
  consider('in',parsed.phases.IN?.time);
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
    readings,
    changes,
    protectedFields,
    airportWarnings,
    dayMismatch,
    flightMismatch,
    openFlightNo:flight.flightNo||''
  };
}
