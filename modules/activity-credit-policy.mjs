/**
 * M03 replaceable Credit / pay-policy LEGO.
 * Morocco night premium, schedule rounding, training credit rules and
 * positioning cash eligibility live here — not in operational metrics.
 * Universal may inject a neutral policy (no Morocco premium, no 30-min ceil).
 */

export const CREDIT_POLICY_KINDS=Object.freeze({
  MAC_IBC:'mac-ibc',
  UNIVERSAL_NEUTRAL:'universal-neutral'
});

const DEFAULT_MOROCCO_IATA=Object.freeze([
  'CMN','RAK','FEZ','TNG','RBA','OUD','AGA','NDR','ESU','OZZ','ERH','EUN','TTU','UAR','BEM'
]);

/**
 * @param {object} deps shared clocks / classifiers from the app shell
 * @param {{kind?: string, moroccoNightPremium?: boolean, roundScheduleTo30?: boolean, moroccoIata?: string[]}} [options]
 */
export function createActivityCreditPolicy({
  upper,getAirportIndex,zuluDate,tzParts,appSettings,mins,isFlight,dayEntries,scheduleBlockMins,
  isPositioning,entryTimeOverride,entryFieldIsSource,entryHasTimeValue,numericTime,
  userIsSimTrainer,paySettings,activityRule
}={},options={}){
  const kind=options.kind===CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL
    ?CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL
    :CREDIT_POLICY_KINDS.MAC_IBC;
  const moroccoNightPremium=options.moroccoNightPremium??(kind===CREDIT_POLICY_KINDS.MAC_IBC);
  const roundScheduleTo30=options.roundScheduleTo30??(kind===CREDIT_POLICY_KINDS.MAC_IBC);
  const MOROCCO_IATA=new Set(options.moroccoIata||DEFAULT_MOROCCO_IATA);

  function isMoroccoCode(code){
    code=upper(code);
    if(MOROCCO_IATA.has(code))return true;
    const a=getAirportIndex()?.[code];
    return !!(a&&(upper(a.country)==='MA'||a.tz==='Africa/Casablanca'||upper(a.icao||'').startsWith('GM')));
  }

  function moroccoLocalScheduledMinute(f){
    if(!f?.date||!f?.schedOut||!isMoroccoCode(f.dep))return null;
    const d=zuluDate(f.date,f.schedOut);
    if(!d)return null;
    return tzParts(d,'Africa/Casablanca');
  }

  function qualifiesMoroccoNightCredit(f){
    if(!moroccoNightPremium)return false;
    if(!isFlight(f)||!f.schedOut||!isMoroccoCode(f.dep))return false;
    const m=moroccoLocalScheduledMinute(f);
    if(m===null)return false;
    const st=appSettings(),start=mins(st.nightStart||'18:00'),end=mins(st.nightEnd||'05:00');
    if(start===null||end===null||start===end)return false;
    return start<end?m>=start&&m<end:m>=start||m<end;
  }

  function moroccoNightTrigger(f){
    return qualifiesMoroccoNightCredit(f);
  }

  function sameFlightIdentity(a,b){
    return (a?.id&&b?.id&&a.id===b.id) ||
      (upper(a?.flightNo||'')===upper(b?.flightNo||'') &&
       upper(a?.dep||'')===upper(b?.dep||'') &&
       upper(a?.arr||'')===upper(b?.arr||'') &&
       String(a?.schedOut||'')===String(b?.schedOut||''));
  }

  function sectorClockMins(f){
    const raw=f?.schedOut||f?.out||'';
    const m=mins(raw);
    return m==null?0:m;
  }

  // Same-date overnight turns (e.g. FEZ 21:00 → BRU 01:30) must not sort the
  // return before the outbound just because 01:30 < 21:00 on the clock.
  function sortFlightsForNightPremium(flights){
    const timed=flights.map(f=>({f,t:sectorClockMins(f),day:String(f.date||'')}));
    const byDay=new Map();
    for(const row of timed){
      if(!byDay.has(row.day))byDay.set(row.day,[]);
      byDay.get(row.day).push(row);
    }
    const dutyRel=new WeakMap();
    for(const rows of byDay.values()){
      const hasLate=rows.some(r=>r.t>=18*60),hasEarly=rows.some(r=>r.t<6*60);
      const wrapped=hasLate&&hasEarly;
      for(const row of rows)dutyRel.set(row.f,wrapped&&row.t<6*60?row.t+1440:row.t);
    }
    return [...flights].sort((a,b)=>{
      const day=String(a.date||'').localeCompare(String(b.date||''));
      if(day)return day;
      const ta=dutyRel.get(a)??sectorClockMins(a),tb=dutyRel.get(b)??sectorClockMins(b);
      if(ta!==tb)return ta-tb;
      return String(a.id||'').localeCompare(String(b.id||''));
    });
  }

  function dutyGetsMoroccoNightPremium(f,allEntries=null){
    if(!moroccoNightPremium)return false;
    if(!isFlight(f)||!f.date)return false;
    if(isMoroccoCode(f.dep))return moroccoNightTrigger(f);
    const source=Array.isArray(allEntries)?allEntries:dayEntries(f.date);
    const blockId=String(f.aerolineBlockId||'');
    const flights=(source||[]).filter(isFlight).filter(x=>{
      if(x.date===f.date)return true;
      // Return sectors dated next Zulu day still inherit Morocco night from the
      // outbound in the same AeroLINE duty block.
      return !!(blockId&&String(x.aerolineBlockId||'')===blockId);
    }).map(x=>({...x}));
    if(!flights.some(x=>sameFlightIdentity(x,f)))flights.push({...f});
    const ordered=sortFlightsForNightPremium(flights);
    const idx=ordered.findIndex(x=>sameFlightIdentity(x,f));
    if(idx<=0)return false;
    const previous=ordered[idx-1];
    return isMoroccoCode(previous.dep)&&moroccoNightTrigger(previous);
  }

  function flightCreditMins(f,allEntries=null){
    const base=scheduleBlockMins(f);
    if(!(base>0))return 0;
    const rounded=roundScheduleTo30?Math.ceil(base/30)*30:base;
    if(!moroccoNightPremium)return rounded;
    const premium=Math.max(0,Number(appSettings().nightPremiumPct??50));
    return dutyGetsMoroccoNightPremium(f,allEntries)?Math.round(rounded*(1+premium/100)):rounded;
  }

  /** Training / editable credit rules — preserve manual and imported Credit. */
  function creditMinsForEntry(f,allEntries=null){
    const rule=activityRule(f);
    if(entryTimeOverride(f,'credit')&&entryHasTimeValue(f,'credit'))return numericTime(f.credit);
    if(entryFieldIsSource(f,'credit')&&entryHasTimeValue(f,'credit'))return numericTime(f.credit);
    if(rule.credit==='flight-schedule')return flightCreditMins({...f,dutyType:'Flight'},allEntries);
    if(rule.credit==='editable-sim'){
      if(f?.creditImported===true&&entryHasTimeValue(f,'credit'))return numericTime(f.credit);
      if(userIsSimTrainer(f))return 300;
      return 0;
    }
    if(rule.credit==='editable-ground'){
      if(entryHasTimeValue(f,'credit'))return numericTime(f.credit);
      const trainer=upper(f?.aerolineTrainerType||f?.trainerType||'');
      if(trainer==='TNE')return 0;
      if(trainer==='GI'||trainer==='SOD'||upper(f.courseType)==='SOD')return Math.round(paySettings().groundCredit*60);
      return 0;
    }
    if(rule.credit==='zero')return 0;
    return entryHasTimeValue(f,'credit')?numericTime(f.credit):0;
  }

  /** Pay-only: Morocco departure → non-Morocco arrival positioning cash. Operational Positioning unchanged. */
  function positioningCashEligible(entries){
    return (entries||[]).some(f=>isPositioning(f)&&isMoroccoCode(f.dep)&&f.arr&&!isMoroccoCode(f.arr));
  }

  return {
    kind,
    moroccoNightPremium,
    roundScheduleTo30,
    isMoroccoCode,
    qualifiesMoroccoNightCredit,
    moroccoNightTrigger,
    dutyGetsMoroccoNightPremium,
    flightCreditMins,
    creditMinsForEntry,
    positioningCashEligible
  };
}
