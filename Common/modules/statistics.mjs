/** MC-01 §8 — common aggregations (Approaches once, rolling periods, Desktop reads). */

const STANDARD_APPROACH_TYPES=Object.freeze(['CAT3','ILS','LOC','RNAV','RNAV AR','VOR','VOR/DME','NDB','CRCL','VIS','GOA']);

/**
 * Aggregate Approaches by type/quantity once for Totals, Statistics, Reports, PDF, Desktop.
 * @returns {{approaches: Record<string,number>, approachTypes: string[], approachCount: number}}
 */
export function aggregateApproaches(entries,normalizedApproaches){
  const approaches={};
  for(const f of entries||[]){
    for(const a of normalizedApproaches(f)){
      approaches[a.type]=(Number(approaches[a.type])||0)+a.quantity;
    }
  }
  const recorded=Object.keys(approaches);
  const approachTypes=[
    ...STANDARD_APPROACH_TYPES.filter(x=>recorded.includes(x)),
    ...recorded.filter(x=>!STANDARD_APPROACH_TYPES.includes(x)).sort()
  ];
  const approachCount=Object.values(approaches).reduce((n,v)=>n+(Number(v)||0),0);
  return{approaches,approachTypes,approachCount};
}

/**
 * Rolling flight minutes over the last `n` calendar days (inclusive of today).
 * Distinct from FTL rollingDuty / FDP intersection logic.
 */
export function rollingFlightMins(flying,n,now,{sum,dateOnly,totalFlightMins,startOfDays}){
  const start=startOfDays(n,now);
  return sum(flying,f=>{
    const d=dateOnly(f.date);
    return d>=start&&d<=now?totalFlightMins(f):0;
  });
}

/** Resolved minutes for equipment directory sessions (Simulator Time or Total Flight Time). */
export function equipmentSessionMins(row,{timeGroupFinalValue,numericTime,entryHasTimeValue}={}){
  const kind=String(row?.dutyType||'').toLowerCase()==='simulator'||row?.sim==='yes'?'Simulator':'Aircraft';
  if(kind==='Simulator'){
    if(typeof timeGroupFinalValue==='function')return timeGroupFinalValue(row,'simulatorTime');
    const raw=row?.simulatorTime;
    return typeof raw==='number'&&Number.isFinite(raw)?raw:null;
  }
  if(typeof timeGroupFinalValue==='function'){
    const tft=timeGroupFinalValue(row,'totalFlightTime');
    if(tft!=null&&tft!=='')return tft;
  }
  if(typeof entryHasTimeValue==='function'&&typeof numericTime==='function'){
    if(entryHasTimeValue(row,'totalFlightTime'))return numericTime(row.totalFlightTime);
    if(entryHasTimeValue(row,'block'))return numericTime(row.block);
  }
  const raw=row?.totalFlightTime??row?.block;
  return typeof raw==='number'&&Number.isFinite(raw)&&raw>=0?raw:null;
}

export function createStatistics({
  activityRule,isA320Entry,buildAircraftTypeBreakdown,sum,totalFlightMins,timeGroupFinalValue,
  picMins,sicMins,flightInstrMins,simInstrMins,startOfDays,dateOnly,normalizedApproaches,
  today,isoDateLocal,dutyActivityRows,rosterGroups,rosterGroupsByDate,rosterMonthAvailable,
  shiftTime,dutyEndTime,upper,appSettings,isPositioning,operationalEntriesForMonth,dayEntries,
  isLogbookEntry,isFlight,isSim,entriesByDate,creditMinsForEntry,
  reportBeforeMins=()=>0,checkoutAfterMins=()=>0,
  airportIataToIcao=null
}){
  function buildTotalsModel(entries,now=new Date()){
    const all=entries||[],flying=all.filter(f=>activityRule(f).totals==='flight'),simulators=all.filter(f=>activityRule(f).totals==='simulator');
    const a320Flights=flying.filter(isA320Entry),a320Sims=simulators.filter(isA320Entry);
    return{
      flying,simulators,a320Flights,a320Sims,aircraftTypes:buildAircraftTypeBreakdown(flying,simulators),
      totalFlight:sum(flying,totalFlightMins),totalSimulator:sum(simulators,f=>timeGroupFinalValue(f,'simulatorTime')),a320Flight:sum(a320Flights,totalFlightMins),a320Pic:sum(a320Flights,picMins),a320Sic:sum(a320Flights,sicMins),
      a320FlightInstruction:sum(a320Flights,flightInstrMins),a320SimInstruction:sum(a320Sims,simInstrMins),a320SimulatorTime:sum(a320Sims,f=>timeGroupFinalValue(f,'simulatorTime')),
      rightSeat:sum(flying,f=>f.rhs===true?totalFlightMins(f):0),
      pic:sum(flying,picMins),sic:sum(flying,sicMins),
      instruction:sum(flying,flightInstrMins),simulatorInstruction:sum(simulators,simInstrMins),
      sectors:flying.length,sessions:simulators.length
    };
  }
  function buildTotalsProjection(entries,now=new Date()){
    const all=entries||[],model=buildTotalsModel(all,now),flying=model.flying,y=now.getUTCFullYear(),m=now.getUTCMonth();
    const rollingDeps={sum,dateOnly,totalFlightMins,startOfDays};
    const sixMonthsAgo=new Date(now);sixMonthsAgo.setUTCMonth(sixMonthsAgo.getUTCMonth()-6);sixMonthsAgo.setUTCHours(0,0,0,0);
    const periods=[
      ['This Month — Flight',sum(flying,f=>{const d=dateOnly(f.date);return d.getUTCFullYear()===y&&d.getUTCMonth()===m?totalFlightMins(f):0})],
      ['This Year — Flight',sum(flying,f=>dateOnly(f.date).getUTCFullYear()===y?totalFlightMins(f):0)],
      ['Last 28 days — Flight',rollingFlightMins(flying,28,now,rollingDeps)],
      ['Last 90 days — Flight',rollingFlightMins(flying,90,now,rollingDeps)],
      ['Last 6 months — Flight',sum(flying,f=>dateOnly(f.date)>=sixMonthsAgo?totalFlightMins(f):0)],
      ['Last 365 days — Flight',rollingFlightMins(flying,365,now,rollingDeps)]
    ];
    const {approaches,approachTypes,approachCount}=aggregateApproaches(all,normalizedApproaches);
    const dayTakeoffs=sum(all,f=>Number(f.dayTakeoffs)||0),nightTakeoffs=sum(all,f=>Number(f.nightTakeoffs)||0),dayLandings=sum(all,f=>Number(f.dayLandings)||0),nightLandings=sum(all,f=>Number(f.nightLandings)||0);
    return{...model,periods,approachTypes,approaches,approachCount,dayTakeoffs,nightTakeoffs,dayLandings,nightLandings};
  }
  /** Desktop Career Overview — same totals model; no parallel PIC/SIC/instruction sums. */
  function buildCareerOverview(entries,range={}){
    const {from,to}=range||{};
    const rows=(entries||[]).filter(row=>(!from||row.date>=from)&&(!to||row.date<=to));
    const model=buildTotalsModel(rows);
    const dates=[...model.flying,...model.simulators].map(row=>row.date).filter(Boolean).sort();
    return{
      first:dates[0],last:dates.at(-1),
      sectors:model.sectors,sessions:model.sessions,
      totalFlight:model.totalFlight,totalSimulator:model.totalSimulator,rightSeat:model.rightSeat,
      pic:model.pic,sic:model.sic,instruction:model.instruction,simulatorInstruction:model.simulatorInstruction,
      aircraftTypes:model.aircraftTypes
    };
  }
  /** Desktop Flight Statistics — year/month/route from official totalFlightMins. */
  function buildFlightStatistics(entries,{durationFormat,codeAliases}={}){
    const aliases=codeAliases instanceof Map?codeAliases:new Map(Object.entries(codeAliases||{}));
    const resolve=typeof airportIataToIcao==='function'
      ?airportIataToIcao
      :(value)=>{const normalized=upper(value);return aliases.get(normalized)||normalized;};
    const years=new Map();
    for(const row of entries||[]){
      if(activityRule(row).totals!=='flight'||!/^[0-9]{4}-(0[1-9]|1[0-2])-[0-9]{2}$/.test(row.date||''))continue;
      const year=row.date.slice(0,4),month=Number(row.date.slice(5,7))-1;
      if(!years.has(year))years.set(year,{year,months:Array.from({length:12},()=>({minutes:0,sectors:0})),routes:new Map()});
      const data=years.get(year),bucket=data.months[month],minutes=totalFlightMins(row);
      bucket.minutes+=minutes;
      bucket.sectors++;
      const from=resolve(row.dep),to=resolve(row.arr);
      if(!from||!to)continue;
      const key=JSON.stringify([from,to]);
      if(!data.routes.has(key))data.routes.set(key,{from,to,minutes:0,sectors:0});
      const route=data.routes.get(key);
      route.minutes+=minutes;
      route.sectors++;
    }
    return{
      durationFormat,
      years:[...years.values()].sort((a,b)=>b.year.localeCompare(a.year)).map(data=>({
        ...data,
        routes:[...data.routes.values()].sort((a,b)=>b.sectors-a.sectors||b.minutes-a.minutes||a.from.localeCompare(b.from)||a.to.localeCompare(b.to))
      }))
    };
  }
  function calculateDashboardDutyRows(startOffset,count){
    const todayDate=today(),duties=dutyActivityRows(),groups=rosterGroups(),groupsByDate=rosterGroupsByDate(groups);
    const rows=[];
    for(let i=startOffset;i<startOffset+count;i++){
      const d=new Date(todayDate.getFullYear(),todayDate.getMonth(),todayDate.getDate()+i),date=isoDateLocal(d),month=date.slice(0,7);
      const dayLabel=i===0?'Today':new Intl.DateTimeFormat('en-GB',{weekday:'short'}).format(d);
      let type='OFF / No duty',report='',end='',sectors=0,route='',detail='';
      if(rosterMonthAvailable(month)){
        // If the month has a roster, the dashboard is a roster view: never infer OFF from an incomplete Logbook.
        const dayGroups=groupsByDate.get(date)||[];
        const flightGroups=dayGroups.filter(g=>g.kind==='flight');
        if(flightGroups.length){
          const firstG=flightGroups[0],lastG=flightGroups.at(-1),first=firstG.items[0]||{},home=upper(appSettings().homeBase||'CMN');
          type='Flight Duty';report=firstG.start||shiftTime(first.std,-(Number(reportBeforeMins('Flight'))||0));end=dutyEndTime(lastG.items.at(-1),lastG.end||shiftTime(lastG.items.at(-1)?.sta,Number(checkoutAfterMins('Flight'))||0));
          sectors=flightGroups.reduce((n,g)=>n+Number(g.sectors||0),0);
          const allItems=flightGroups.flatMap(g=>g.items||[]),dest=allItems.find(x=>upper(x.dep)===home&&upper(x.arr)!==home)?.arr||first.arr||'';
          route=`${first.dep||home}${dest?' → '+dest:''}`;
        }else if(dayGroups.length){
          const g=dayGroups[0],u=upper(g.activityType||'Duty');
          type=u==='OFF'||u==='DAY OFF'?'Day OFF':(g.activityType||'Duty');report=g.start||'';end=g.end||'';
          if(isPositioning({dutyType:g.activityType}))route=(g.dep||g.arr)?`${g.dep||'?'} → ${g.arr||'?'}`:'';
          else route=g.dep||'';
          detail=[g.flightNo,g.courseType,g.remarks].filter(Boolean).join(' • ');
        }
      }else{
        // Historical month without a roster: LogTen/Logbook is the fallback source.
        const source=operationalEntriesForMonth(month),actual=dayEntries(date,source).filter(isLogbookEntry),actualFlights=actual.filter(isFlight),ext=duties.find(x=>x.date===date&&!x.aerolineRosterPlanned);
        if(actual.length){
          if(actualFlights.length){
            const first=actualFlights[0],last=actualFlights.at(-1),home=upper(appSettings().homeBase||'CMN');
            type='Flight Duty';report=first.onDuty||ext?.report||shiftTime(first.schedOut||first.out,-(Number(reportBeforeMins('Flight'))||0));end=dutyEndTime(last,ext?.end||shiftTime(last.schedIn||last.in,Number(checkoutAfterMins('Flight'))||0));sectors=actualFlights.length;
            const dest=actualFlights.find(x=>upper(x.dep)===home&&upper(x.arr)!==home)?.arr||first.arr||'';route=`${first.dep||home}${dest?' → '+dest:''}`;
          }else{
            const first=actual[0],last=actual.at(-1);type='Simulator';report=first.onDuty||'';end=last.offDuty||'';route=first.dep||first.type||'';detail=first.remarks||'';
          }
        }else if(ext){type=ext.type||'Duty';report=ext.report||'';end=ext.end||'';detail=ext.notes||''}
      }
      rows.push({today:i===0,dayLabel,date,type,report,end,sectors,route,detail});
    }
    return rows;
  }
  function calculateLogbookStats(rows,total){
    const all=rows||[],flights=all.filter(isFlight),sims=all.filter(isSim),byDate=entriesByDate(all);
    return{entries:all.length,total:Number(total)||0,sectors:flights.length,block:sum(flights,totalFlightMins),credit:sum(all,f=>creditMinsForEntry(f,byDate.get(String(f.date||''))||[])),simulators:sims.length};
  }
  return {
    buildTotalsProjection,
    buildTotalsModel,
    buildCareerOverview,
    buildFlightStatistics,
    aggregateApproaches:(entries)=>aggregateApproaches(entries,normalizedApproaches),
    rollingFlightMins:(flying,n,now=new Date())=>rollingFlightMins(flying,n,now,{sum,dateOnly,totalFlightMins,startOfDays}),
    equipmentSessionMins:(row)=>equipmentSessionMins(row,{timeGroupFinalValue}),
    calculateDashboardDutyRows,
    calculateLogbookStats,
    STANDARD_APPROACH_TYPES
  };
}
