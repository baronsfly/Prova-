/**
 * Display airport codes as ICAO or IATA per Settings.
 * If the preferred code is missing, fall back to the other, then the raw value.
 */

export function normalizeAirportFormat(value){
  const u=String(value||'').trim().toUpperCase();
  return u==='ICAO'?'ICAO':'IATA';
}

export function displayAirportCode(code,format,lookup){
  const raw=String(code||'').trim().toUpperCase();
  if(!raw)return'';
  const prefer=normalizeAirportFormat(format);
  const rec=typeof lookup==='function'?lookup(raw):(lookup&&typeof lookup==='object'?lookup[raw]:null);
  if(!rec)return raw;
  const iata=String(rec.iata||'').trim().toUpperCase();
  const icao=String(rec.icao||'').trim().toUpperCase();
  if(prefer==='IATA')return iata||icao||raw;
  return icao||iata||raw;
}

/** ACARS / route pair in one coherent format: DEP/ARR */
export function formatAirportPair(dep,arr,format,lookup){
  const a=displayAirportCode(dep,format,lookup);
  const b=displayAirportCode(arr,format,lookup);
  if(a&&b)return`${a}/${b}`;
  return a||b||'';
}
