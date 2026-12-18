/**
 * M03 Activity Engine — operational metrics + replaceable Credit policy facade.
 * MC-01 Fase 1: single official readers for §3 fundamentals (Scheduled/Actual Block,
 * Air Time, Ground Time, Night, Duty Duration, Simulator Time) with Locked = saved-only.
 * Astronomical Night Time (nightMinsForEntry / resolvedNightMins) is NOT Morocco Night Credit.
 * Pay rules (Morocco premium, training credit, positioning cash) live in activity-credit-policy.mjs.
 * Distance remains resolveDistance in universal-payroll.mjs (single existing source).
 */

import {createActivityCreditPolicy,CREDIT_POLICY_KINDS} from './activity-credit-policy.mjs';

export {createActivityCreditPolicy,CREDIT_POLICY_KINDS};

/** PF takeoff clock: OFF, else OUT. Landing: ON, else IN. Independent fallbacks. */
export function pfEventClock(entry,event){
  if(event==='takeoff')return String(entry?.off||entry?.out||'').trim();
  if(event==='landing')return String(entry?.on||entry?.in||'').trim();
  return'';
}

/**
 * PF counters. Missing both clocks for one event → leave that pair empty (null), never coerce to 0.
 * When PF is off, counters stay 0 (compatible with existing Entry form).
 */
export function pfCounterValues({pf=false,takeoffIsNight=false,landingIsNight=false,hasTakeoffTime=false,hasLandingTime=false}={}){
  if(!pf)return{dayTakeoffs:0,nightTakeoffs:0,dayLandings:0,nightLandings:0};
  return{
    dayTakeoffs:hasTakeoffTime?(takeoffIsNight?0:1):null,
    nightTakeoffs:hasTakeoffTime?(takeoffIsNight?1:0):null,
    dayLandings:hasLandingTime?(landingIsNight?0:1):null,
    nightLandings:hasLandingTime?(landingIsNight?1:0):null
  };
}

export function createActivityEngine({
  upper,getAirportIndex,zuluDate,tzParts,appSettings,mins,isFlight,dayEntries,scheduleBlockMins,
  timeSpanMins,isSim,isStby,isPositioning,entryTimeOverride,entryFieldIsSource,entryHasTimeValue,
  numericTime,entryBlockMins=null,controlledDuty,dutyLastId,controlledDutyMinutes,requiresManualDutyControl,
  nightRouteMinutes,endZuluDate,timeGroupSettings,timeGroupKeys,entryManualField,entryFieldSource,
  isManualFlight,knownMulticrewAircraft,entryRoleIsPic,userIsSimTrainer,paySettings,activityRule,
  canonicalDutyType,logtenTimeColumns,creditPolicy=null,creditPolicyOptions=null
}){
  const policy=creditPolicy||createActivityCreditPolicy({
    upper,getAirportIndex,zuluDate,tzParts,appSettings,mins,isFlight,dayEntries,scheduleBlockMins,
    isPositioning,entryTimeOverride,entryFieldIsSource,entryHasTimeValue,numericTime,
    userIsSimTrainer,paySettings,activityRule
  },creditPolicyOptions||{});

  function savedMinutes(entry,key){
    if(!entry||!Object.prototype.hasOwnProperty.call(entry,key))return null;
    return numericTime(entry[key]);
  }

  /** §3 Scheduled Block = Scheduled IN − Scheduled OUT */
  function entryScheduleTotalMins(entry){
    if(entry?.locked)return savedMinutes(entry,'schedBlock')??0;
    return entry?.schedOut&&entry?.schedIn?timeSpanMins(entry.schedOut,entry.schedIn):0;
  }

  /**
   * §3 Actual Block = IN − OUT, with existing priority: manual/source saved block, else OUT/IN, else saved.
   * Injected entryBlockMins (legacy host) is used only when provided and entry is unlocked — tests may stub it.
   */
  function actualBlockMins(entry){
    if(entry?.locked)return savedMinutes(entry,'block')??0;
    if(typeof entryBlockMins==='function')return entryBlockMins(entry);
    if((entryTimeOverride(entry,'block')||entryManualField(entry,'block'))&&entryHasTimeValue(entry,'block'))return numericTime(entry.block);
    if(entryFieldIsSource(entry,'block')&&entryHasTimeValue(entry,'block'))return numericTime(entry.block);
    if(entry?.out&&entry?.in)return timeSpanMins(entry.out,entry.in);
    return entryHasTimeValue(entry,'block')?numericTime(entry.block):0;
  }

  /** §3 Air Time = ON − OFF */
  function airTimeMins(entry){
    if(entry?.locked)return savedMinutes(entry,'airTime')??0;
    return isFlight(entry)&&entry?.off&&entry?.on?timeSpanMins(entry.off,entry.on):0;
  }

  /** §3 Total Flight Time = copy of Actual Block (unlocked). Locked: saved only. */
  function totalFlightTimeMins(entry){
    if(entry?.locked)return savedMinutes(entry,'totalFlightTime')??0;
    return isFlight(entry)?actualBlockMins(entry):0;
  }

  /** §3 Ground Time = Total Flight Time − Air Time. Locked: saved groundTime only (no reconstruction). */
  function groundTimeMins(entry){
    if(entry?.locked)return savedMinutes(entry,'groundTime');
    if(!isFlight(entry))return 0;
    const total=totalFlightTimeMins(entry),air=airTimeMins(entry);
    return Math.max(0,(Number(total)||0)-(Number(air)||0));
  }

  function resolvedSimulatorTimeMins(entry){
    if(entry?.locked)return savedMinutes(entry,'simulatorTime')??0;
    if(!isSim(entry))return 0;
    // DB-09: prefer fieldSources.simulatorTime provenance; keep reading legacy simulatorTimeImported.
    const preserveSaved=entryTimeOverride(entry,'simulatorTime')||entryFieldIsSource(entry,'simulatorTime')||entryFieldSource(entry,'simulatorTime')==='logten'||entryFieldSource(entry,'simulatorTime')==='imported'||entry?.simulatorTimeImported===true;
    if(preserveSaved&&Object.prototype.hasOwnProperty.call(entry||{},'simulatorTime'))return numericTime(entry.simulatorTime)??0;
    return entryScheduleTotalMins(entry);
  }

  /** §3 Duty Duration = OFF Duty − ON Duty (once per service via controlled-duty rules). */
  function entryDutyMins(entry){
    if(entry?.locked)return savedMinutes(entry,'totalDuty')??0;
    const controlled=controlledDuty(entry);
    if(controlled)return entry.id===(controlled.control.totalDutyAtLast?dutyLastId(controlled):controlled.root.id)?controlledDutyMinutes(controlled.control):0;
    if(requiresManualDutyControl(entry))return 0;
    if(entryTimeOverride(entry,'totalDuty')&&entryHasTimeValue(entry,'totalDuty'))return numericTime(entry.totalDuty);
    if(entryFieldIsSource(entry,'totalDuty')&&entryHasTimeValue(entry,'totalDuty'))return numericTime(entry.totalDuty);
    if(entry?.onDuty&&entry?.offDuty)return timeSpanMins(entry.onDuty,entry.offDuty);
    if(isPositioning(entry)&&entry?.schedOut&&entry?.schedIn)return timeSpanMins(entry.schedOut,entry.schedIn);
    return entryHasTimeValue(entry,'totalDuty')?numericTime(entry.totalDuty):0;
  }

  /** Astronomical night along the route — independent of Morocco Night Credit. */
  function nightMinsForEntry(entry){
    if(entry?.locked)return savedMinutes(entry,'night')??0;
    if(!entry?.date||!entry?.out||!entry?.in)return 0;
    const index=getAirportIndex(),dep=index[upper(entry.dep)],arr=index[upper(entry.arr)];if(!dep||!arr)return 0;
    const start=zuluDate(entry.date,entry.out),end=endZuluDate(entry.date,entry.out,entry.in);return nightRouteMinutes(start,end,dep,arr);
  }
  function resolvedNightMins(entry){
    if(entry?.locked)return savedMinutes(entry,'night')??0;
    if((entryManualField(entry,'night')||entryFieldSource(entry,'night')==='manual'||entryFieldSource(entry,'night')==='logten'||entry?.source==='logten')&&Object.prototype.hasOwnProperty.call(entry||{},'night'))return numericTime(entry.night)??0;
    if(entryFieldIsSource(entry,'night')&&entryHasTimeValue(entry,'night'))return numericTime(entry.night);
    if(timeGroupSettings().night.autoSync!==true&&entryHasTimeValue(entry,'night'))return numericTime(entry.night);
    return nightMinsForEntry(entry);
  }

  /** Locked: return saved minutes for a time-group key without recalculating. */
  function lockedTimeGroupValue(entry,key){
    if(key==='totalInstrument'){
      const value=Object.prototype.hasOwnProperty.call(entry||{},key)?entry[key]:entry?.logtenCustom?.totalInstrument;
      return numericTime(value);
    }
    return savedMinutes(entry,key);
  }

  function calculatedTimeGroupValue(entry,key,allEntries=null){
    if(entry?.locked)return lockedTimeGroupValue(entry,key)??0;
    const block=actualBlockMins(entry),simulatorTime=resolvedSimulatorTimeMins(entry),night=resolvedNightMins(entry);
    switch(key){
      case'totalFlightTime':return totalFlightTimeMins(entry);
      case'multiPilot':return isFlight(entry)&&knownMulticrewAircraft(entry)?block:0;
      case'pic':return isFlight(entry)&&entryRoleIsPic(entry)?block:0;
      case'picUS':return isFlight(entry)&&['PICUS','PIC U/S','PIC U/S'].includes(String(entry?.role||'').toUpperCase())?block:0;
      case'sic':return isFlight(entry)&&entry?.instruction!==true&&String(entry?.role||'').toUpperCase()==='SIC'?block:0;
      case'ifrTime':return isFlight(entry)?block:0;
      case'airTime':return airTimeMins(entry);
      case'night':return isFlight(entry)?night:0;
      case'picNight':return isFlight(entry)&&entryRoleIsPic(entry)?night:0;
      case'simulatorTime':return simulatorTime;
      case'sfiSfe':return isSim(entry)&&userIsSimTrainer(entry)?simulatorTime:0;
      case'dualGiven':return isFlight(entry)&&entry?.instruction===true?block:0;
      case'dualReceived':return isFlight(entry)?block:0;
      case'groundInstruction':return 0;
      case'stbyTime':return isStby(entry)&&entry?.onDuty&&entry?.offDuty?timeSpanMins(entry.onDuty,entry.offDuty):0;
      case'groundTime':return groundTimeMins(entry);
      // DB-03: crossCountry / solo / relief / sicNight — no automatic rule decided; calculated value stays absent (0 only when formula exists).
      case'crossCountry':
      case'solo':
      case'relief':
      case'sicNight':
      case'custom1':
      case'custom2':
      case'custom3':
      case'custom4':
        return entryHasTimeValue(entry,key)?numericTime(entry[key])??0:0;
      case'credit':return policy.creditMinsForEntry(entry,allEntries);
      case'totalDuty':return entryDutyMins(entry);
      default:return 0;
    }
  }
  function timeGroupFinalValue(entry,key,allEntries=null){
    if(entry?.locked)return lockedTimeGroupValue(entry,key)??0;
    if(key==='totalInstrument'){const value=Object.prototype.hasOwnProperty.call(entry||{},key)?entry[key]:entry?.logtenCustom?.totalInstrument;return numericTime(value)??0}
    if(!timeGroupKeys.has(key))return 0;
    if(key==='totalDuty'&&(controlledDuty(entry)||isManualFlight(entry)))return entryDutyMins(entry);
    if((entryManualField(entry,key)||entryFieldSource(entry,key)==='manual')&&Object.prototype.hasOwnProperty.call(entry||{},key))return numericTime(entry[key])??0;
    if((entryFieldSource(entry,key)==='logten'||entry?.source==='logten')&&Object.prototype.hasOwnProperty.call(entry||{},key)&&Object.prototype.hasOwnProperty.call(logtenTimeColumns(),key))return numericTime(entry[key])??0;
    if(entryFieldIsSource(entry,key)&&entryHasTimeValue(entry,key))return numericTime(entry[key]);
    if(key==='sfiSfe'&&entry?.source==='logten'&&entryHasTimeValue(entry,'sfiSfe'))return numericTime(entry.sfiSfe);
    if(key==='dualGiven'&&isFlight(entry)&&entry?.instruction===true)return calculatedTimeGroupValue(entry,key,allEntries);
    if(['sic','picUS'].includes(key)&&(entryFieldSource(entry,key)==='calculated'||timeGroupSettings()[key]?.autoSync===true))return calculatedTimeGroupValue(entry,key,allEntries);
    if(timeGroupSettings()[key]?.autoSync===true)return calculatedTimeGroupValue(entry,key,allEntries);
    if(entryHasTimeValue(entry,key))return numericTime(entry[key]);
    return 0;
  }
  function calculateActivityMetrics(f,allEntries=null){
    const dutyType=canonicalDutyType(f?.dutyType||'Flight'),flight=dutyType==='Flight',sim=dutyType==='Simulator';
    if(f?.locked){
      return{
        dutyType,
        schedBlock:savedMinutes(f,'schedBlock')??0,
        block:savedMinutes(f,'block')??0,
        airTime:savedMinutes(f,'airTime')??0,
        groundTime:savedMinutes(f,'groundTime'),
        simulatorTime:savedMinutes(f,'simulatorTime')??0,
        totalDuty:savedMinutes(f,'totalDuty')??0,
        credit:savedMinutes(f,'credit')
      };
    }
    const schedBlock=entryScheduleTotalMins(f),block=actualBlockMins(f);
    const flightMins=airTimeMins(f);
    const simulatorTime=sim?resolvedSimulatorTimeMins(f):0;
    const totalDuty=entryDutyMins(f);
    const groundTime=flight?groundTimeMins(f):0;
    const credit=policy.creditMinsForEntry({...f,dutyType,schedBlock,simulatorTime},allEntries);
    return{dutyType,schedBlock,block,airTime:flightMins,groundTime,simulatorTime,totalDuty,credit};
  }

  /**
   * Official §3 fundamental reader. Screens should call this instead of reconstructing.
   * Locked → saved only (null when absent). Unlocked → engine formula.
   */
  function fundamentalMins(entry,name){
    switch(name){
      case'schedBlock':
      case'scheduledBlock':return entry?.locked?savedMinutes(entry,'schedBlock'):entryScheduleTotalMins(entry);
      case'block':
      case'actualBlock':return entry?.locked?savedMinutes(entry,'block'):actualBlockMins(entry);
      case'airTime':return entry?.locked?savedMinutes(entry,'airTime'):airTimeMins(entry);
      case'groundTime':return groundTimeMins(entry);
      case'totalFlightTime':return entry?.locked?savedMinutes(entry,'totalFlightTime'):totalFlightTimeMins(entry);
      case'totalDuty':
      case'dutyDuration':return entry?.locked?savedMinutes(entry,'totalDuty'):entryDutyMins(entry);
      case'simulatorTime':return entry?.locked?savedMinutes(entry,'simulatorTime'):resolvedSimulatorTimeMins(entry);
      case'night':return entry?.locked?savedMinutes(entry,'night'):resolvedNightMins(entry);
      default:return null;
    }
  }

  return {
    creditPolicy:policy,
    isMoroccoCode:policy.isMoroccoCode,
    qualifiesMoroccoNightCredit:policy.qualifiesMoroccoNightCredit,
    flightCreditMins:policy.flightCreditMins,
    dutyGetsMoroccoNightPremium:policy.dutyGetsMoroccoNightPremium,
    creditMinsForEntry:policy.creditMinsForEntry,
    entryScheduleTotalMins,
    actualBlockMins,
    airTimeMins,
    groundTimeMins,
    totalFlightTimeMins,
    resolvedSimulatorTimeMins,
    entryDutyMins,
    nightMinsForEntry,
    resolvedNightMins,
    fundamentalMins,
    calculatedTimeGroupValue,
    timeGroupFinalValue,
    calculateActivityMetrics
  };
}
