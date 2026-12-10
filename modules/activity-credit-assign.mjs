/**
 * One Credit assignment. Called only when an entry is written.
 * Readers use the stored entry.credit and do not call this.
 */

const ABSENCE=new Set(['Day Off','Sick Leave','Annual Leave','Other Leave']);
const GROUND=['Ground Training','Office Duty','Management','Other Duty'];

function roleBox(){return {basis:'',fixed:''}}
function dutyBox(){return {basis:'',percent:'',fixed:''}}

export function emptyCreditHoursSettings(){
  return {
    flight:{basis:'',rounding:false,direction:'',minutes:''},
    additional:{enabled:false,percent:'',scope:'',countries:'',airports:'',timeRestriction:false,from:'',until:''},
    simulator:{pilot:roleBox(),instructor:roleBox(),examiner:roleBox()},
    positioning:{basis:'',rounding:false,direction:'',minutes:'',fixed:''},
    standby:dutyBox(),
    ground:Object.fromEntries(GROUND.map(name=>[name,dutyBox()]))
  };
}

function mergeBox(base,raw){
  const out={...base};
  if(!raw||typeof raw!=='object')return out;
  for(const key of Object.keys(base))if(Object.prototype.hasOwnProperty.call(raw,key))out[key]=raw[key];
  return out;
}

export function creditHoursSettingsFrom(raw){
  const base=emptyCreditHoursSettings();
  if(!raw||typeof raw!=='object')return base;
  const ground={};
  for(const name of GROUND)ground[name]=mergeBox(base.ground[name],raw.ground?.[name]);
  return {
    flight:mergeBox(base.flight,raw.flight),
    additional:mergeBox(base.additional,raw.additional),
    simulator:{
      pilot:mergeBox(base.simulator.pilot,raw.simulator?.pilot),
      instructor:mergeBox(base.simulator.instructor,raw.simulator?.instructor),
      examiner:mergeBox(base.simulator.examiner,raw.simulator?.examiner)
    },
    positioning:mergeBox(base.positioning,raw.positioning),
    standby:mergeBox(base.standby,raw.standby),
    ground
  };
}

function clockMinute(value){
  const match=String(value??'').trim().match(/^(\d{1,2}):(\d{2})$/);
  if(!match)return null;
  const hour=Number(match[1]),minute=Number(match[2]);
  if(!Number.isInteger(hour)||!Number.isInteger(minute)||hour>23||minute>59)return null;
  return hour*60+minute;
}

export function departureWindowMinutes(from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(start==null||end==null)return null;
  if(start===end)return 0;
  if(end>start)return end-start;
  return (1440-start)+end;
}

function inDepartureWindow(minute,from,until){
  const start=clockMinute(from),end=clockMinute(until);
  if(minute==null||start==null||end==null)return false;
  if(start===end)return minute===start;
  if(start<end)return minute>=start&&minute<=end;
  return minute>=start||minute<=end;
}

export function creditWindowRejection(settings){
  const extra=creditHoursSettingsFrom(settings).additional;
  if(!extra.enabled||!extra.timeRestriction)return '';
  const span=departureWindowMinutes(extra.from,extra.until);
  if(span==null||span<240)return 'Departure time window must be at least 4 hours.';
  return '';
}

function wholeMinutes(value){
  if(!Number.isFinite(value))return null;
  return Math.round(value);
}

function fixedMinutes(value){
  if(value==null||String(value).trim()==='')return null;
  if(typeof value==='number'&&Number.isFinite(value)&&value>=0)return Math.round(value);
  return clockMinute(value);
}

function clockSpan(start,end,timeSpanMins){
  if(!start||!end)return null;
  const span=timeSpanMins(start,end);
  return Number.isFinite(span)?span:null;
}

function applyRounding(base,box){
  if(!box?.rounding)return base;
  const step=Number(box.minutes);
  if(!Number.isInteger(step)||step<=0)return null;
  if(box.direction!=='up'&&box.direction!=='down')return null;
  if(base%step===0)return base;
  return box.direction==='up'?Math.ceil(base/step)*step:Math.floor(base/step)*step;
}

function listCodes(value){
  return String(value||'').split(/[,;\s]+/).map(item=>item.trim().toUpperCase()).filter(Boolean);
}

function additionalApplies(entry,extra,deps){
  if(!extra.enabled)return false;
  const percent=Number(extra.percent);
  if(!Number.isFinite(percent))return false;
  const scope=String(extra.scope||'');
  const dep=String(entry?.dep||'').toUpperCase();
  if(scope==='countries'){
    const country=String(deps.airportCountry?.(dep)||'').toUpperCase();
    if(!country||!listCodes(extra.countries).includes(country))return false;
  }else if(scope==='airports'){
    if(!dep||!listCodes(extra.airports).includes(dep))return false;
  }else if(scope!=='all')return false;
  if(extra.timeRestriction){
    const out=clockMinute(entry?.schedOut);
    if(!inDepartureWindow(out,extra.from,extra.until))return false;
  }
  return true;
}

function timeBasis(entry,basis,timeSpanMins){
  if(basis==='scheduledBlock')return clockSpan(entry?.schedOut,entry?.schedIn,timeSpanMins);
  if(basis==='actualBlock'){
    const flown=clockSpan(entry?.out,entry?.in,timeSpanMins);
    if(flown!=null)return flown;
    if(entry&&Object.prototype.hasOwnProperty.call(entry,'block')&&entry.block!=null&&entry.block!==''){
      const stored=Number(entry.block);
      return Number.isFinite(stored)&&stored>=0?stored:null;
    }
    return null;
  }
  if(basis==='airTime')return clockSpan(entry?.off,entry?.on,timeSpanMins);
  return null;
}

function dutyBasis(entry,box,timeSpanMins){
  const basis=String(box?.basis||'');
  if(!basis)return {action:'keep'};
  if(basis==='fixed'){
    const fixed=fixedMinutes(box.fixed);
    return fixed==null?{action:'set',minutes:null}:{action:'set',minutes:fixed};
  }
  const duration=clockSpan(entry?.onDuty,entry?.offDuty,timeSpanMins);
  if(duration==null)return {action:'set',minutes:null};
  if(basis==='duration')return {action:'set',minutes:wholeMinutes(duration)};
  if(basis==='percentage'){
    const percent=Number(box.percent);
    if(!Number.isFinite(percent))return {action:'set',minutes:null};
    return {action:'set',minutes:wholeMinutes(duration*percent/100)};
  }
  return {action:'keep'};
}

function simulatorRole(entry,box,timeSpanMins){
  const basis=String(box?.basis||'');
  if(!basis)return null;
  if(basis==='fixed')return fixedMinutes(box.fixed);
  if(basis==='scheduled')return clockSpan(entry?.schedOut,entry?.schedIn,timeSpanMins);
  if(basis==='actual'){
    if(!entry||!Object.prototype.hasOwnProperty.call(entry,'simulatorTime')||entry.simulatorTime==null||entry.simulatorTime==='')return null;
    const stored=typeof entry.simulatorTime==='number'?entry.simulatorTime:clockMinute(entry.simulatorTime);
    return stored==null?null:stored;
  }
  return null;
}

function setMinutes(minutes){
  return {action:'set',minutes:minutes==null?null:wholeMinutes(minutes)};
}

export function assignActivityCredit(entry,settings,deps={}){
  const cfg=creditHoursSettingsFrom(settings);
  const type=deps.canonicalDutyType?.(entry?.dutyType||'')||entry?.dutyType||'';
  const timeSpanMins=deps.timeSpanMins||(()=>null);
  if(ABSENCE.has(type))return {action:'keep'};
  if(type==='Flight'){
    const rejection=creditWindowRejection(cfg);
    if(rejection)return {action:'reject',message:rejection};
    const basis=String(cfg.flight.basis||'');
    if(!basis)return {action:'keep'};
    const base=timeBasis(entry,basis,timeSpanMins);
    if(base==null)return setMinutes(null);
    const rounded=applyRounding(base,cfg.flight);
    if(rounded==null)return setMinutes(null);
    const extra=cfg.additional;
    const finalValue=additionalApplies(entry,extra,deps)?rounded*(1+Number(extra.percent)/100):rounded;
    return setMinutes(finalValue);
  }
  if(type==='Positioning'){
    const basis=String(cfg.positioning.basis||'');
    if(!basis)return {action:'keep'};
    if(basis==='fixed')return setMinutes(fixedMinutes(cfg.positioning.fixed));
    const base=timeBasis(entry,basis,timeSpanMins);
    if(base==null)return setMinutes(null);
    return setMinutes(applyRounding(base,cfg.positioning));
  }
  if(type==='Simulator'){
    const roles=cfg.simulator;
    if(entry?.simInstructor===true&&entry?.simExaminer===true){
      const instructor=String(roles.instructor.basis)==='fixed'?fixedMinutes(roles.instructor.fixed):null;
      const examiner=String(roles.examiner.basis)==='fixed'?fixedMinutes(roles.examiner.fixed):null;
      if(instructor==null||examiner==null)return setMinutes(null);
      return setMinutes(instructor+examiner);
    }
    const box=entry?.simExaminer===true?roles.examiner:entry?.simInstructor===true?roles.instructor:roles.pilot;
    if(!String(box.basis||''))return {action:'keep'};
    return setMinutes(simulatorRole(entry,box,timeSpanMins));
  }
  if(type==='Standby')return dutyBasis(entry,cfg.standby,timeSpanMins);
  if(type==='Ground Duty'){
    const subtype=deps.groundSubtype?.(entry)||'Ground Training';
    return dutyBasis(entry,cfg.ground[subtype]||dutyBox(),timeSpanMins);
  }
  return {action:'keep'};
}
