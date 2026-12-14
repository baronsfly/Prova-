/**
 * Phone Today briefing. Read-only projection from roster + settings.
 * Does not write Core.
 */

const OFF=new Set(['DAY OFF','DAYOFF','OFF','SICK LEAVE','ANNUAL LEAVE','OTHER LEAVE']);

export function emptyTodayBriefingOffsets(){
  return {home:{wake:90,leave:45},hotel:{wake:60,leave:25}};
}

function clampMins(value,fallback){
  const n=Math.trunc(Number(value));
  if(!Number.isFinite(n))return fallback;
  return Math.max(0,Math.min(24*60,n));
}

function pair(raw,fallback){
  const src=raw&&typeof raw==='object'?raw:{};
  return {wake:clampMins(src.wake,fallback.wake),leave:clampMins(src.leave,fallback.leave)};
}

export function normalizeTodayBriefingOffsets(raw){
  const empty=emptyTodayBriefingOffsets();
  const src=raw&&typeof raw==='object'?raw:{};
  return {home:pair(src.home,empty.home),hotel:pair(src.hotel,empty.hotel)};
}

function upper(value){return String(value||'').trim().toUpperCase()}

function shiftIsoDate(iso,days){
  const [y,m,d]=String(iso||'').split('-').map(Number);
  if(!y||!m||!d)return '';
  const dt=new Date(Date.UTC(y,m-1,d+Number(days||0)));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth()+1).padStart(2,'0')}-${String(dt.getUTCDate()).padStart(2,'0')}`;
}

export function briefingCalendarDate(now=Date.now(),timeZone,offset=0){
  let iso='';
  try{
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:timeZone||undefined,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now));
    const g=Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
    iso=`${g.year}-${g.month}-${g.day}`;
  }catch{
    iso=new Date(now).toISOString().slice(0,10);
  }
  return shiftIsoDate(iso,offset);
}

function zuluEpoch(date,hhmm){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date||'')||!/^\d{2}:\d{2}$/.test(hhmm||''))return null;
  const t=Date.parse(`${date}T${hhmm}:00Z`);
  return Number.isFinite(t)?t:null;
}

function clockInZone(epoch,timeZone){
  if(epoch==null)return '';
  try{
    return new Intl.DateTimeFormat('en-GB',{timeZone:timeZone||'UTC',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(epoch));
  }catch{return ''}
}

function shiftClock(hhmm,delta){
  const p=String(hhmm||'').split(':').map(Number);
  if(!Number.isFinite(p[0])||!Number.isFinite(p[1]))return '';
  let x=p[0]*60+p[1]+Number(delta||0);
  x=((x%1440)+1440)%1440;
  return `${String(Math.floor(x/60)).padStart(2,'0')}:${String(x%60).padStart(2,'0')}`;
}

function blockMins(a,b){
  const parse=v=>{
    const p=String(v||'').split(':').map(Number);
    return Number.isFinite(p[0])&&Number.isFinite(p[1])?p[0]*60+p[1]:null;
  };
  const x=parse(a),y=parse(b);if(x==null||y==null)return null;
  let d=y-x;if(d<=0)d+=1440;return d;
}

function crewLine(item,selfName=''){
  const self=upper(selfName);
  const names=[item?.picName,item?.sicName,item?.instructorName]
    .concat(Array.isArray(item?.aerolineCrew)?item.aerolineCrew:[])
    .map(v=>upper(v)).filter(Boolean)
    .filter(name=>!self||name!==self);
  return [...new Set(names)].join(' · ');
}

function trainingNote(item){
  const label=String(item?.aerolineTrainingLabel||'').trim();
  if(label)return label;
  if(item?.aerolineAlc)return 'ALC • ANNUAL LINE CHECK';
  if(item?.aerolineLineTraining)return 'LTG • LINE TRAINING';
  const remarks=String(item?.remarks||'').trim();
  if(/\bALC\b|ANNUAL LINE CHECK|LINE TRAINING|\bLTG\b/i.test(remarks))return remarks;
  return '';
}

function activityKind(type){
  const u=upper(type);
  if(OFF.has(u)||u==='DAY OFF')return 'off';
  if(u==='SIMULATOR'||u==='SIM')return 'simulator';
  if(u==='STANDBY'||u==='STBY')return 'standby';
  if(u==='POSITIONING'||u==='DHD'||u==='DHP')return 'positioning';
  if(u==='GROUND DUTY'||u==='GROUND COURSE')return 'ground';
  return 'duty';
}

function isOffGroup(group){
  if(group?.kind==='flight')return false;
  return activityKind(group?.activityType)==='off';
}

export function briefingPlace({date,homeBase,firstDep,trips=[]}={}){
  const home=upper(homeBase),dep=upper(firstDep);
  if(dep&&home&&dep!==home)return 'hotel';
  const onTrip=(trips||[]).some(trip=>{
    const start=String(trip?.start||'').slice(0,10);
    const end=String(trip?.end||'').slice(0,10);
    return start&&end&&date>start&&date<=end;
  });
  return onTrip?'hotel':'home';
}

export function groupsOnBriefingDate(byDate,date){
  const map=byDate instanceof Map?byDate:new Map(Object.entries(byDate||{}));
  const day=map.get(date)||[];
  const overnight=(map.get(shiftIsoDate(date,-1))||[]).filter(group=>{
    if(isOffGroup(group)||!group?.start||!group?.end)return false;
    return String(group.end)<String(group.start);
  });
  return overnight.concat(day);
}

function firstStation(groups){
  for(const group of groups||[]){
    if(isOffGroup(group))continue;
    if(group.kind==='flight'){
      const item=group.items?.[0];
      return item?.dep||group.dep||'';
    }
    return group.dep||'';
  }
  return '';
}

function reportFromGroup(group,reportBeforeMins){
  const item=group?.kind==='flight'?group.items?.[0]:null;
  const dutyType=group?.kind==='flight'?'Flight':(group?.activityType||'Duty');
  const before=Number(typeof reportBeforeMins==='function'?reportBeforeMins(dutyType):0)||0;
  if(item?.onDuty)return {date:item.date||group.date,time:item.onDuty,dutyType,station:item.dep||group.dep||''};
  if(group?.onDuty)return {date:group.date,time:group.onDuty,dutyType,station:group.dep||''};
  if(group?.kind==='flight'&&group.start)return {date:group.date,time:group.start,dutyType,station:item?.dep||group.dep||''};
  const sched=item?.std||item?.schedOut||group.schedOut||group.start||'';
  const time=before&&sched?shiftClock(sched,-before):(group.start||sched);
  if(!time)return null;
  return {date:group.date||item?.date||'',time,dutyType,station:item?.dep||group.dep||''};
}

function sectorsFromGroups(groups,selfName){
  const out=[];
  for(const group of groups||[]){
    if(isOffGroup(group))continue;
    if(group.kind==='flight'){
      for(const item of group.items||[]){
        const start=item.std||item.schedOut||item.out||'';
        const end=item.sta||item.schedIn||item.in||'';
        out.push({
          kind:'flight',
          id:item.id||'',
          flightNo:item.flightNo||'',
          dest:item.arr||'',
          start,end,
          schedBlockMins:Number(item.schedBlock)||blockMins(start,end),
          note:trainingNote(item),
          crew:crewLine(item,selfName)
        });
      }
      continue;
    }
    const kind=activityKind(group.activityType);
    const start=group.schedOut||group.start||'';
    const end=group.schedIn||group.end||'';
    out.push({
      kind,
      id:group.entryId||group.dutyId||'',
      flightNo:group.flightNo||(kind==='simulator'?'SIM':(kind==='standby'?'STBY':(group.activityType||''))),
      dest:group.arr||group.dep||'',
      start,end,
      schedBlockMins:kind==='simulator'||kind==='positioning'?blockMins(start,end):null,
      note:trainingNote(group)||group.courseType||'',
      crew:crewLine(group,selfName)
    });
  }
  return out;
}

export function buildTodayBriefing({
  date,
  groups=[],
  trips=[],
  homeBase='',
  selfName='',
  offsets,
  lookup=()=>null,
  reportBeforeMins=()=>0,
  rosterValues=false,
  now=Date.now()
}={}){
  const day=String(date||'').slice(0,10);
  const list=(groups||[]).slice().sort((a,b)=>String(a.sortTime||a.start||'99:99').localeCompare(String(b.sortTime||b.start||'99:99')));
  const sectors=sectorsFromGroups(list,selfName);
  const empty=!list.length;
  const off=!sectors.length;
  const station=firstStation(list);
  const place=off?'home':briefingPlace({date:day,homeBase,firstDep:station,trips});
  const profile=normalizeTodayBriefingOffsets(offsets)[place];
  let report=null;
  if(!off){
    for(const group of list){
      if(isOffGroup(group))continue;
      report=rosterValues?(group.start?{date:group.date,time:group.start,station:group.dep}:null):reportFromGroup(group,reportBeforeMins);
      if(rosterValues||report?.time)break;
    }
  }
  const zone=lookup(report?.station||station||homeBase)?.tz||lookup(homeBase)?.tz||'UTC';
  const reportEpoch=report?zuluEpoch(report.date||day,report.time):null;
  const wakeEpoch=reportEpoch==null?null:reportEpoch-profile.wake*60000;
  const leaveEpoch=reportEpoch==null?null:reportEpoch-profile.leave*60000;
  return {
    date:day,
    tomorrow:shiftIsoDate(day,1),
    place,
    zone,
    empty,
    off,
    offLabel:empty?'No duty':'Day OFF',
    label:place==='hotel'?'Leave hotel':'Leave home',
    wake:clockInZone(wakeEpoch,zone),
    leave:clockInZone(leaveEpoch,zone),
    report:clockInZone(reportEpoch,zone),
    wakeEpoch,
    leaveEpoch,
    reportEpoch,
    offsets:profile,
    sectors,
    past:reportEpoch!=null&&reportEpoch<Number(now||0)&&!off
  };
}
