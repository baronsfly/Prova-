/**
 * Stored Credit read, plus pay-only positioning cash eligibility.
 * Credit assignment is activity-credit-assign.mjs. Nothing here recalculates Credit.
 */

export const CREDIT_POLICY_KINDS=Object.freeze({
  MAC_IBC:'mac-ibc',
  UNIVERSAL_NEUTRAL:'universal-neutral'
});

const DEFAULT_MOROCCO_IATA=Object.freeze([
  'CMN','RAK','FEZ','TNG','RBA','OUD','AGA','NDR','ESU','OZZ','ERH','EUN','TTU','UAR','BEM'
]);

export function createActivityCreditPolicy({
  upper,getAirportIndex,isPositioning,numericTime
}={},options={}){
  const kind=options.kind===CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL
    ?CREDIT_POLICY_KINDS.UNIVERSAL_NEUTRAL
    :CREDIT_POLICY_KINDS.MAC_IBC;
  const MOROCCO_IATA=new Set(options.moroccoIata||DEFAULT_MOROCCO_IATA);

  function isMoroccoCode(code){
    code=upper(code);
    if(MOROCCO_IATA.has(code))return true;
    const airport=getAirportIndex()?.[code];
    return !!(airport&&(upper(airport.country)==='MA'||airport.tz==='Africa/Casablanca'||upper(airport.icao||'').startsWith('GM')));
  }

  function creditMinsForEntry(entry){
    if(!entry||!Object.prototype.hasOwnProperty.call(entry,'credit'))return null;
    return numericTime(entry.credit);
  }

  /** Pay-only: Morocco departure to a non-Morocco arrival. Operational Positioning is unchanged. */
  function positioningCashEligible(entries){
    return (entries||[]).some(entry=>isPositioning(entry)&&isMoroccoCode(entry.dep)&&entry.arr&&!isMoroccoCode(entry.arr));
  }

  return {kind,isMoroccoCode,creditMinsForEntry,positioningCashEligible};
}
