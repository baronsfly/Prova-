/**
 * M03 Activity Engine — operational metrics + replaceable Credit policy facade.
 * Astronomical Night Time (nightMinsForEntry / resolvedNightMins) is NOT Morocco Night Credit.
 * Pay rules (Morocco premium, training credit, positioning cash) live in activity-credit-policy.mjs.
 */

import {createActivityCreditPolicy,CREDIT_POLICY_KINDS} from './activity-credit-policy.mjs';

export {createActivityCreditPolicy,CREDIT_POLICY_KINDS};

export function createActivityEngine({
  upper,getAirportIndex,zuluDate,tzParts,appSettings,mins,isFlight,dayEntries,scheduleBlockMins,
  timeSpanMins,isSim,isStby,isPositioning,entryTimeOverride,entryFieldIsSource,entryHasTimeValue,
  numericTime,entryBlockMins,controlledDuty,dutyLastId,controlledDutyMinutes,requiresManualDutyControl,
  nightRouteMinutes,endZuluDate,timeGroupSettings,timeGroupKeys,entryManualField,entryFieldSource,
  isManualFlight,knownMulticrewAircraft,entryRoleIsPic,userIsSimTrainer,paySettings,activityRule,
  canonicalDutyType,logtenTimeColumns,creditPolicy=null,creditPolicyOptions=null
}){
  const policy=creditPolicy||createActivityCreditPolicy({
    upper,getAirportIndex,zuluDate,tzParts,appSettings,mins,isFlight,dayEntries,scheduleBlockMins,
    isPositioning,entryTimeOverride,entryFieldIsSource,entryHasTimeValue,numericTime,
    userIsSimTrainer,paySettings,activityRule
  },creditPolicyOptions||{});

  function entryScheduleTotalMins(entry){return entry?.schedOut&&entry?.schedIn?timeSpanMins(entry.schedOut,entry.schedIn):0}
  function resolvedSimulatorTimeMins(entry){
    if(!isSim(entry))return 0;
    const preserveSaved=entryTimeOverride(entry,'simulatorTime')||entryFieldIsSource(entry,'simulatorTime')||entry?.simulatorTimeImported===true;
    if(preserveSaved&&entryHasTimeValue(entry,'simulatorTime'))return numericTime(entry.simulatorTime);
    return entryScheduleTotalMins(entry);
  }
  function entryDutyMins(entry){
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
    if(!entry?.date||!entry?.out||!entry?.in)return 0;
    const index=getAirportIndex(),dep=index[upper(entry.dep)],arr=index[upper(entry.arr)];if(!dep||!arr)return 0;
    const start=zuluDate(entry.date,entry.out),end=endZuluDate(entry.date,entry.out,entry.in);return nightRouteMinutes(start,end,dep,arr);
  }
  function resolvedNightMins(entry){
    if((entryManualField(entry,'night')||entryFieldSource(entry,'night')==='manual'||entryFieldSource(entry,'night')==='logten'||entry?.source==='logten')&&Object.prototype.hasOwnProperty.call(entry||{},'night'))return numericTime(entry.night)??0;
    if(entryFieldIsSource(entry,'night')&&entryHasTimeValue(entry,'night'))return numericTime(entry.night);
    if(timeGroupSettings().night.autoSync!==true&&entryHasTimeValue(entry,'night'))return numericTime(entry.night);
    return nightMinsForEntry(entry);
  }
  function calculatedTimeGroupValue(entry,key,allEntries=null){
    const block=entryBlockMins(entry),simulatorTime=resolvedSimulatorTimeMins(entry),night=resolvedNightMins(entry);
    switch(key){
      case'totalFlightTime':return isFlight(entry)?block:0;
      case'multiPilot':return isFlight(entry)&&knownMulticrewAircraft(entry)?block:0;
      case'pic':return isFlight(entry)&&entryRoleIsPic(entry)?block:0;
      case'picUS':return isFlight(entry)&&['PICUS','PIC U/S','PIC U/S'].includes(String(entry?.role||'').toUpperCase())?block:0;
      case'sic':return isFlight(entry)&&entry?.instruction!==true&&String(entry?.role||'').toUpperCase()==='SIC'?block:0;
      case'ifrTime':return isFlight(entry)?block:0;
      case'airTime':return isFlight(entry)&&entry?.off&&entry?.on?timeSpanMins(entry.off,entry.on):0;
      case'night':return isFlight(entry)?night:0;
      case'picNight':return isFlight(entry)&&entryRoleIsPic(entry)?night:0;
      case'simulatorTime':return simulatorTime;
      case'sfiSfe':return isSim(entry)&&userIsSimTrainer(entry)?simulatorTime:0;
      case'dualGiven':return isFlight(entry)&&entry?.instruction===true?block:0;
      case'dualReceived':return isFlight(entry)?block:0;
      case'groundInstruction':return 0;
      case'stbyTime':return isStby(entry)&&entry?.onDuty&&entry?.offDuty?timeSpanMins(entry.onDuty,entry.offDuty):0;
      case'credit':return policy.creditMinsForEntry(entry,allEntries);
      case'totalDuty':return entryDutyMins(entry);
      default:return 0;
    }
  }
  function timeGroupFinalValue(entry,key,allEntries=null){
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
    const schedBlock=entryScheduleTotalMins(f),block=entryBlockMins(f);
    const flightMins=flight&&f?.off&&f?.on?timeSpanMins(f.off,f.on):0;
    const simulatorTime=sim?resolvedSimulatorTimeMins(f):0;
    const totalDuty=entryDutyMins(f);
    const credit=policy.creditMinsForEntry({...f,dutyType,schedBlock,simulatorTime},allEntries);
    return{dutyType,schedBlock,block,airTime:flightMins,simulatorTime,totalDuty,credit};
  }

  return {
    creditPolicy:policy,
    isMoroccoCode:policy.isMoroccoCode,
    qualifiesMoroccoNightCredit:policy.qualifiesMoroccoNightCredit,
    flightCreditMins:policy.flightCreditMins,
    dutyGetsMoroccoNightPremium:policy.dutyGetsMoroccoNightPremium,
    creditMinsForEntry:policy.creditMinsForEntry,
    positioningCashEligible:policy.positioningCashEligible,
    entryScheduleTotalMins,
    resolvedSimulatorTimeMins,
    entryDutyMins,
    nightMinsForEntry,
    resolvedNightMins,
    calculatedTimeGroupValue,
    timeGroupFinalValue,
    calculateActivityMetrics
  };
}
