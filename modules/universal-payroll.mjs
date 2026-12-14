// Universal payroll. One configuration, one calculation. No airline tax engine and no Core writes.
// §21 undecided contract rules are not invented: annual settlement, holiday calendars, percentage
// economic bases, night contractual eligibility beyond defined cases, and layover tax hierarchy stay open.

export const PAY_FUNCTIONS=[
  {id:'management',label:'Management'},
  {id:'training',label:'Training Duty'},
  {id:'office',label:'Office Duty'},
  {id:'custom',label:'Custom Function'}
];

const TIME_BASES=[
  {id:'airTime',label:'Air Time'},
  {id:'scheduledBlock',label:'Scheduled Block'},
  {id:'actualBlock',label:'Actual Block'},
  {id:'creditHours',label:'Credit Hours'}
];

const DISTANCE_BASES=[
  {id:'greatCircle',label:'Great Circle Distance'},
  {id:'published',label:'Company Published Distance'}
];

export const TRAINING_ACTIVITIES=[
  {id:'flightTraining',label:'Flight Training'},
  {id:'simulatorTraining',label:'Simulator Training'},
  {id:'groundCourse',label:'Ground Training'}
];

const GROUND_DUTY_PAY=[
  {id:'groundTraining',label:'Ground Training',trainingKey:'groundCourse'},
  {id:'officeDuty',label:'Office Duty',additionalKey:'office'},
  {id:'management',label:'Management',additionalKey:'management'},
  {id:'otherDuty',label:'Other Duty',additionalKey:'otherDuty'}
];

const REMUNERATION_BASES=['perHour','perSector','perSession','perDay','perDuty'];
const NIGHT_HOUR_BASES=['actualNightHours','scheduledNightHours','nightCreditHours'];
const AIRPORT_BASES=['departure','arrival','both'];
function normalizeAirportBasis(basis){
  if(basis==='takeoff'||basis==='departure')return'departure';
  if(basis==='landing'||basis==='arrival')return'arrival';
  return'both';
}
function airportCountKey(basis){
  const id=normalizeAirportBasis(basis);
  if(id==='departure')return'takeoff';
  if(id==='arrival')return'landing';
  return'sector';
}

function moneyBox(){return {enabled:false,amount:'',taxPct:''}}
function emptyTier(){return {from:0,to:'',rate:'',taxPct:'',unlimited:false}}
function tierBox(){return {enabled:false,basis:'creditHours',period:'monthly',tierCount:1,tiers:[emptyTier()],thenRate:'',taxPct:''}}
function distanceTierBox(){return {enabled:false,basis:'greatCircle',period:'monthly',tierCount:1,tiers:[emptyTier()],thenRate:'',taxPct:''}}
function sectorTierBox(){return {enabled:false,period:'monthly',tierCount:1,tiers:[emptyTier()],thenRate:'',taxPct:''}}
function variableBox(quantity){return {enabled:false,quantity,rate:'',taxPct:''}}
function modeBox(defaults={}){return {enabled:false,basis:defaults.basis||'perHour',rate:'',taxPct:'',coefficient:'',base:''}}
function multiModeBox(defaults={}){return {enabled:false,amount:modeBox(defaults),creditHours:modeBox({basis:defaults.creditBasis||'perHour'}),percentage:modeBox(defaults)}}
function layoverComponent(defaults={}){return {enabled:false,rate:'',taxPct:'',...defaults}}

export function defaultUniversalConfig(){
  return {
    version:3,
    currency:'',
    currency2:'',
    distanceUnit:'NM',
    profile:{rank:'',secondCurrency:false,customFunctionName:'',functions:{management:false,training:false,office:false,custom:false}},
    fixed:{
      basic:moneyBox(),
      additional:moneyBox(),
      functions:{management:moneyBox(),training:moneyBox(),office:moneyBox(),custom:moneyBox()},
      seniorityAmount:moneyBox(),
      seniorityPercent:{enabled:false,rate:'',taxPct:'',bases:{basic:true,additional:false,management:false,training:false,office:false,custom:false},basisMode:'selected'}
    },
    variable:{time:tierBox(),distance:distanceTierBox(),sector:sectorTierBox()},
    guaranteed:{enabled:false,dutyRig:false,dutyRatio:0.5,tripRig:false,tripRatio:0.25,dailyMinimum:false,dailyMinutes:120,mode:'minimum',perimeter:'month'},
    functionVariable:{
      management:variableBox('creditHours'),
      training:variableBox('trainingSectors'),
      office:variableBox('creditHours'),
      custom:variableBox('creditHours')
    },
    trainingVariable:{
      flightTraining:multiModeBox({basis:'perSector'}),
      simulatorTraining:multiModeBox({basis:'perSession'}),
      groundCourse:multiModeBox({basis:'perHour'})
    },
    additionalVariable:{
      management:multiModeBox({basis:'perHour'}),
      office:multiModeBox({basis:'perDay'}),
      custom:multiModeBox({basis:'perHour'}),
      otherDuty:multiModeBox({basis:'perHour'})
    },
    paymentTiers:tierBox(),
    standbyPay:multiModeBox({basis:'perHour'}),
    standbyPayHome:multiModeBox({basis:'perHour'}),
    standbyPayAirport:multiModeBox({basis:'perHour'}),
    nightPay:multiModeBox({basis:'actualNightHours',creditBasis:'actualNightHours'}),
    holidayDuty:{...multiModeBox({basis:'perDay'}),dates:[]},
    callFromDayOff:multiModeBox({basis:'perDay'}),
    airportAllowance:{enabled:false,rules:[]},
    layover:{
      enabled:false,
      rate:'',
      taxPct:'',
      utcOffsetHours:0,
      enablePaidInCash:false,
      enableNotReceived:false,
      holidayAllowance:{enabled:false,amount:''},
      deductions:{flightTime:true,dutyTime:false,positioning:false,credit:false,otherActivities:false},
      components:{
        layoverHours:layoverComponent({enabled:true}),
        offDaysAway:layoverComponent(),
        workingDaysAway:layoverComponent(),
        tripDays:layoverComponent({basis:'calendar'}),
        nights:layoverComponent(),
        perTrip:layoverComponent()
      }
    },
    routeTable:{}
  };
}

function mergeBox(base,src){return {...base,...(src&&typeof src==='object'?src:{})}}

function normalizeTier(rawTiers,tierCount,legacyThenRate){
  const source=Array.isArray(rawTiers)?rawTiers:[];
  const alreadyFromTo=source.length&&source.some(tier=>tier.from!=null&&tier.from!=='');
  const legacyUpTo=!alreadyFromTo&&source.length&&source.every(tier=>tier.upTo!=null||tier.to!=null||tier.rate!=null);
  const legacyOpen=legacyThenRate!=null&&legacyThenRate!==''&&legacyUpTo;
  let count=Math.max(1,Number(tierCount)||source.length||1,source.length||0);
  if(legacyOpen)count=Math.max(count,source.length+1);
  const tiers=[];
  for(let i=0;i<count;i++){
    const src=source[i]||{};
    const hasFrom=src.from!=null&&src.from!=='';
    const prevTo=i?tiers[i-1].to:'';
    const from=hasFrom?Number(src.from)||0:(i===0?0:(prevTo===''||prevTo==null?0:Number(prevTo)||0));
    const isLegacyThen=legacyOpen&&i===source.length;
    // Unlimited is explicit (checkbox / legacy thenRate) — never infer from empty Up to (that blocked typing).
    const unlimited=!!src.unlimited||isLegacyThen;
    let to=src.to!=null&&src.to!==''?Number(src.to):(src.upTo!=null&&src.upTo!==''?Number(src.upTo):'');
    if(unlimited)to='';
    const rate=isLegacyThen?legacyThenRate:(src.rate!=null&&src.rate!==''?src.rate:'');
    tiers.push({from,to:unlimited?'':to,rate,taxPct:src.taxPct??'',unlimited:!!unlimited});
  }
  return tiers;
}

function normalizeMode(base,src){
  return mergeBox(base,src);
}

function normalizeMultiMode(base,src){
  const out=mergeBox(base,src);
  out.amount=normalizeMode(base.amount,src?.amount);
  out.creditHours=normalizeMode(base.creditHours,src?.creditHours);
  out.percentage=normalizeMode(base.percentage,src?.percentage);
  return out;
}

function paymentTiersConfigured(raw){
  if(!raw||typeof raw!=='object')return false;
  if(raw.enabled===true)return true;
  const tiers=Array.isArray(raw.tiers)?raw.tiers:[];
  return tiers.some(tier=>tier&&((tier.rate!==''&&tier.rate!=null)||tier.unlimited||(tier.to!==''&&tier.to!=null)||(tier.upTo!==''&&tier.upTo!=null)));
}

function pickPaymentTiers(src,variable){
  const empty={enabled:false,period:'monthly',tierCount:1,tiers:[emptyTier()],taxPct:''};
  const raw=src?.paymentTiers;
  if(paymentTiersConfigured(raw)){
    const requested=Math.max(1,Number(raw.tierCount)||raw.tiers.length||1);
    return {
      enabled:raw.enabled===true||variable?.time?.enabled===true,
      period:raw.period==='annual'?'annual':'monthly',
      tiers:normalizeTier(raw.tiers,requested,raw.thenRate),
      tierCount:Math.max(requested,raw.tiers.length),
      taxPct:raw.taxPct??''
    };
  }
  const enabled=['time','distance','sector'].filter(key=>variable?.[key]?.enabled);
  if(!enabled.length)return empty;
  const first=variable[enabled[0]];
  if(enabled.length===1||enabled.every(key=>JSON.stringify(variable[key].tiers||[])===JSON.stringify(first.tiers||[]))){
    return {
      enabled:true,
      period:first.period==='annual'?'annual':'monthly',
      tiers:first.tiers||[emptyTier()],
      tierCount:first.tierCount||(first.tiers||[]).length||1,
      taxPct:first.taxPct??''
    };
  }
  return empty;
}

export function normalizeConfig(raw){
  const base=defaultUniversalConfig();
  const src=raw&&typeof raw==='object'?raw:{};
  const profile=mergeBox(base.profile,src.profile);
  profile.functions=mergeBox(base.profile.functions,src.profile?.functions);
  profile.rank=profile.rank==='FO'?'FO':profile.rank==='CPT'?'CPT':'';
  const fixed=mergeBox(base.fixed,src.fixed);
  fixed.basic=mergeBox(base.fixed.basic,src.fixed?.basic);
  fixed.additional=mergeBox(base.fixed.additional,src.fixed?.additional);
  fixed.functions={...base.fixed.functions};
  for(const item of PAY_FUNCTIONS)fixed.functions[item.id]=mergeBox(base.fixed.functions[item.id],src.fixed?.functions?.[item.id]);
  fixed.seniorityAmount=mergeBox(base.fixed.seniorityAmount,src.fixed?.seniorityAmount);
  fixed.seniorityPercent=mergeBox(base.fixed.seniorityPercent,src.fixed?.seniorityPercent);
  fixed.seniorityPercent.bases=mergeBox(base.fixed.seniorityPercent.bases,src.fixed?.seniorityPercent?.bases);

  const variable={
    time:mergeBox(base.variable.time,src.variable?.time),
    distance:mergeBox(base.variable.distance,src.variable?.distance),
    sector:mergeBox(base.variable.sector,src.variable?.sector)
  };
  for(const key of ['time','distance','sector']){
    const box=variable[key];
    const rawTiers=src.variable?.[key]?.tiers;
    box.period=box.period==='annual'?'annual':'monthly';
    const requested=Math.max(1,Number(box.tierCount)||(Array.isArray(rawTiers)?rawTiers.length:1)||1);
    box.tiers=normalizeTier(rawTiers,requested,box.thenRate);
    box.tierCount=Math.max(requested,box.tiers.length);
    if(key==='time')box.basis='creditHours';
    if(key==='distance'){
      const basis=String(box.basis||'greatCircle');
      box.basis=DISTANCE_BASES.some(item=>item.id===basis)?basis:'greatCircle';
    }
  }

  const functionVariable={};
  for(const item of PAY_FUNCTIONS)functionVariable[item.id]=mergeBox(base.functionVariable[item.id],src.functionVariable?.[item.id]);

  const trainingVariable={};
  for(const item of TRAINING_ACTIVITIES)trainingVariable[item.id]=normalizeMultiMode(base.trainingVariable[item.id],src.trainingVariable?.[item.id]);

  const additionalVariable={};
  for(const id of ['management','office','custom','otherDuty'])additionalVariable[id]=normalizeMultiMode(base.additionalVariable[id],src.additionalVariable?.[id]);

  const standbyPay=normalizeMultiMode(base.standbyPay,src.standbyPay);
  const standbyPayHome=normalizeMultiMode(base.standbyPayHome,src.standbyPayHome||(!src.standbyPayHome&&src.standbyPay?src.standbyPay:undefined));
  const standbyPayAirport=normalizeMultiMode(base.standbyPayAirport,src.standbyPayAirport||(!src.standbyPayAirport&&src.standbyPay?src.standbyPay:undefined));
  const nightPay=normalizeMultiMode(base.nightPay,src.nightPay);
  const holidayDuty=normalizeMultiMode(base.holidayDuty,src.holidayDuty);
  holidayDuty.dates=Array.isArray(src.holidayDuty?.dates)?src.holidayDuty.dates.map(String):[];
  const callFromDayOff=normalizeMultiMode(base.callFromDayOff,src.callFromDayOff);
  const airportAllowance=mergeBox(base.airportAllowance,src.airportAllowance);
  airportAllowance.rules=Array.isArray(src.airportAllowance?.rules)?src.airportAllowance.rules.map(rule=>({
    icao:String(rule?.icao||'').toUpperCase(),
    basis:normalizeAirportBasis(rule?.basis),
    amount:rule?.amount??'',
    percent:rule?.percent??'',
    taxPct:rule?.taxPct??''
  })):[];

  const layoverSrc=src.layover||{};
  const layover=mergeBox(base.layover,layoverSrc);
  layover.deductions=mergeBox(base.layover.deductions,layoverSrc.deductions);
  layover.holidayAllowance=mergeBox(base.layover.holidayAllowance,layoverSrc.holidayAllowance);
  layover.utcOffsetHours=Number.isFinite(Number(layoverSrc.utcOffsetHours))?Math.max(-12,Math.min(12,Math.trunc(Number(layoverSrc.utcOffsetHours)))):0;
  layover.enablePaidInCash=layoverSrc.enablePaidInCash===true;
  layover.enableNotReceived=layoverSrc.enableNotReceived===true;
  layover.components={};
  for(const key of Object.keys(base.layover.components)){
    layover.components[key]=mergeBox(base.layover.components[key],layoverSrc.components?.[key]);
  }
  const oldTotal=layoverSrc.components?.totalTripHours;
  const paid=layoverSrc.components?.layoverHours;
  if(oldTotal?.enabled&&!Object.hasOwn(layoverSrc.components||{},'layoverHours')){
    layover.components.layoverHours=mergeBox(base.layover.components.layoverHours,oldTotal);
    layover.deductions={...layover.deductions,flightTime:false,dutyTime:false,positioning:false,credit:false};
  }
  if(!['hours24','calendar'].includes(String(layover.components.tripDays.basis||''))){
    layover.components.tripDays.basis='calendar';
  }
  // Legacy single rate → layoverHours component when components absent.
  if((layoverSrc.rate!=null&&layoverSrc.rate!=='')&&!layoverSrc.components){
    layover.components.layoverHours={...layover.components.layoverHours,enabled:true,rate:layoverSrc.rate,taxPct:layoverSrc.taxPct??''};
  }

  return {
    ...base,
    version:Math.max(3,Number(src.version)||3),
    currency:src.currency||base.currency,
    currency2:src.currency2||'',
    distanceUnit:src.distanceUnit==='KM'?'KM':'NM',
    profile,
    fixed,
    variable,
    paymentTiers:pickPaymentTiers(src,variable),
    guaranteed:{...base.guaranteed,...(src.guaranteed||{})},
    functionVariable,
    trainingVariable,
    additionalVariable,
    standbyPay,
    standbyPayHome,
    standbyPayAirport,
    nightPay,
    holidayDuty,
    callFromDayOff,
    airportAllowance,
    layover,
    routeTable:src.routeTable&&typeof src.routeTable==='object'?src.routeTable:{}
  };
}

export function offsetMonth(month,offset){
  const [y,m]=String(month||'').split('-').map(Number);
  if(!y||!m)return month;
  const d=new Date(Date.UTC(y,m-1-Number(offset||0),1));
  return d.toISOString().slice(0,7);
}

function haversineNm(a,b){
  const R=3440.065,rad=n=>n*Math.PI/180;
  const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));
}

function routeKey(dep,arr){return `${String(dep||'').toUpperCase()}-${String(arr||'').toUpperCase()}`}

function fromNm(nm,unit){return String(unit||'NM').toUpperCase()==='KM'?nm*1.852:nm}

export function resolveDistance({dep,arr,manualNm,table,airports,unit,basis='greatCircle'}){
  if(manualNm!=null&&manualNm!==''&&Number.isFinite(Number(manualNm)))return {value:fromNm(Number(manualNm),unit),nm:Number(manualNm),source:'manual',proposedNm:null};
  const published=table?.[routeKey(dep,arr)];
  const from=airports?.(dep),to=airports?.(arr);
  const hasCoords=from?.lat!=null&&to?.lat!=null;
  const gcNm=hasCoords?haversineNm(from,to):null;
  if(basis==='published'){
    if(published!=null&&Number.isFinite(Number(published)))return {value:fromNm(Number(published),unit),nm:Number(published),source:'published',proposedNm:gcNm};
    return {value:null,nm:null,source:'missing-published',proposedNm:gcNm};
  }
  if(gcNm!=null)return {value:fromNm(gcNm,unit),nm:gcNm,source:'calculated',proposedNm:null};
  return {value:null,nm:null,source:'missing',proposedNm:null};
}

export function rememberRoute(table,dep,arr,nm,scope){
  const next={...(table||{})};
  const value=Number(nm);
  if(!Number.isFinite(value))return next;
  next[routeKey(dep,arr)]=value;
  if(scope==='both')next[routeKey(arr,dep)]=value;
  return next;
}

export function guaranteedCreditMinutes({earnedMinutes=0,dutyMinutes=0,tripMinutes=0,days=0,guaranteed,units}){
  const g={dutyRig:false,dutyRatio:0.5,tripRig:false,tripRatio:0.25,dailyMinimum:false,dailyMinutes:0,mode:'minimum',perimeter:'month',...(guaranteed||{})};
  const enabled=g.enabled!==false&&(g.dutyRig||g.tripRig||g.dailyMinimum);
  if(!enabled)return {minutes:Number(earnedMinutes)||0,chosen:'earned'};
  const list=g.perimeter==='month'||!units?.length
    ?[{label:'month',earned:Number(earnedMinutes)||0,dutyMinutes:Number(dutyMinutes)||0,tripMinutes:Number(tripMinutes)||0,days:Number(days)||0}]
    :units;
  let minutes=0;
  const detail=[];
  for(const unit of list){
    const earned=Number(unit.earned??earnedMinutes)||0;
    const scores=[];
    if(g.dutyRig)scores.push({name:'Duty Rig',minutes:Number(unit.dutyMinutes||0)*Number(g.dutyRatio||0)});
    if(g.tripRig)scores.push({name:'Trip Rig',minutes:Number(unit.tripMinutes||0)*Number(g.tripRatio||0)});
    if(g.dailyMinimum)scores.push({name:'Daily Minimum',minutes:Number(unit.days||0)*Number(g.dailyMinutes||0)});
    const best=scores.reduce((top,item)=>item.minutes>top.minutes?item:top,scores[0]||{name:'earned',minutes:0});
    const chosen=g.mode==='additional'?earned+best.minutes:Math.max(earned,best.minutes);
    minutes+=chosen;
    detail.push({label:unit.label||'',choice:best.name,minutes:chosen,mode:g.mode==='additional'?'additional':'minimum'});
  }
  return {minutes,chosen:g.mode==='additional'?'additional':'minimum',detail};
}

function roundMoney(n){return Math.round((Number(n)||0)*100)/100}
function numberOrZero(value){return value==null||value===''?0:Number(value)||0}

function functionName(cfg,id){
  if(id==='custom')return String(cfg.profile.customFunctionName||'').trim()||'Custom Function';
  return PAY_FUNCTIONS.find(item=>item.id===id)?.label||id;
}

function durationQuantity(hours){return {value:Number(hours)||0,format:'duration'}}
function countQuantity(value){return {value:Number(value)||0,format:'count'}}
function distanceQuantity(value){return {value:Number(value)||0,format:'distance'}}
function withQuantityMeta(line,quantity){
  if(quantity&&typeof quantity==='object'&&Object.prototype.hasOwnProperty.call(quantity,'value')){
    return {...line,quantity:quantity.value,quantityFormat:quantity.format||'',quantityLabel:quantity.label||''};
  }
  return {...line,quantity};
}

/**
 * Rebuild progressive from/to after Up-to UI edits (from[i] = previous up-to).
 * Preserves math equivalence with explicit From/To bands.
 */
export function syncProgressiveTiersFromUpTo(tiers){
  const list=Array.isArray(tiers)?tiers:[];
  let prevTo=0;
  return list.map((tier,index)=>{
    // Only the Unlimited checkbox (or explicit flag) locks the band — empty Up to stays editable.
    const unlimited=!!tier.unlimited;
    const from=index===0?0:prevTo;
    let to=unlimited?'':(tier.to===''||tier.to==null?'':Number(tier.to));
    if(unlimited)to='';
    else if(to!=='')prevTo=Number(to)||0;
    return {...tier,from,to,unlimited};
  });
}

/**
 * One duty's contribution to Time / Distance / Sector remunerable totals.
 * Flights always contribute operational quantities.
 * Homogeneous duties (DHD/DHP editable credit, stored credit) contribute only
 * quantities they carry — no company-hardcoded path.
 * SIM/Ground stay on trainingVariable (editable-sim / editable-ground).
 */
export function payBasisPartForDuty({
  role='other',
  creditRule='',
  creditMins=0,
  scheduleMins=0,
  blockMins=0,
  airMins=0,
  hasRoute=false
}={}){
  const empty={creditMins:0,scheduleMins:0,blockMins:0,airMins:0,sectorCount:0,includeDistance:false};
  if(role==='flight'){
    return {
      creditMins:Number(creditMins)||0,
      scheduleMins:Number(scheduleMins)||0,
      blockMins:Number(blockMins)||0,
      airMins:Number(airMins)||0,
      sectorCount:1,
      includeDistance:!!hasRoute
    };
  }
  const homogeneous=role==='positioning'||creditRule==='editable'||creditRule==='stored';
  if(!homogeneous)return empty;
  const credit=Number(creditMins)||0;
  const schedule=Number(scheduleMins)||0;
  const block=Number(blockMins)||0;
  const air=Number(airMins)||0;
  return {
    creditMins:credit>0?credit:0,
    scheduleMins:schedule>0?schedule:0,
    blockMins:block>0?block:0,
    airMins:air>0?air:0,
    sectorCount:hasRoute?1:0,
    includeDistance:!!hasRoute
  };
}

export function sumPayBasisParts(parts){
  return (parts||[]).reduce((acc,part)=>({
    creditMins:acc.creditMins+(Number(part.creditMins)||0),
    scheduleMins:acc.scheduleMins+(Number(part.scheduleMins)||0),
    blockMins:acc.blockMins+(Number(part.blockMins)||0),
    airMins:acc.airMins+(Number(part.airMins)||0),
    sectorCount:acc.sectorCount+(Number(part.sectorCount)||0)
  }),{creditMins:0,scheduleMins:0,blockMins:0,airMins:0,sectorCount:0});
}

/** Progressive bands: From/To (exclusive upper) with optional Unlimited last row. */
export function scaleAmountFromTiers(quantity,tiers){
  const bands=(tiers||[]).map((tier,index,all)=>{
    const from=Number(tier.from)||0;
    const unlimited=tier.unlimited||tier.to===''||tier.to==null||index===all.length-1&&(tier.to===''||tier.to==null);
    const to=unlimited?Infinity:Number(tier.to);
    return {from,to,rate:Number(tier.rate)||0,taxPct:numberOrZero(tier.taxPct),unlimited};
  }).filter(band=>Number.isFinite(band.from));
  if(!bands.length)return {amount:0,tax:0,detail:[]};
  let total=0,tax=0;
  const detail=[];
  const q=Math.max(0,Number(quantity)||0);
  for(const band of bands){
    const width=Math.max(0,Math.min(q,band.to)-band.from);
    if(width<=0)continue;
    const amount=width*band.rate;
    total+=amount;
    tax+=amount*band.taxPct/100;
    detail.push({from:band.from,to:band.unlimited?null:band.to,width,rate:band.rate,amount,taxPct:band.taxPct});
  }
  return {amount:total,tax,detail};
}

function tierAmount(quantity,box){
  const tiers=box.tiers||[];
  if(tiers.some(tier=>tier.from!=null||tier.to!=null||tier.unlimited)){
    return scaleAmountFromTiers(quantity,tiers).amount;
  }
  const bands=tiers.filter(tier=>tier.upTo!==''&&tier.upTo!=null&&tier.rate!==''&&tier.rate!=null).map(tier=>({upTo:Number(tier.upTo),rate:Number(tier.rate)||0}));
  let left=Math.max(0,Number(quantity)||0),prev=0,total=0;
  for(const band of bands){
    const cap=band.upTo==null||band.upTo===''?Infinity:Number(band.upTo);
    const width=Math.max(0,Math.min(left,cap-prev));
    total+=width*Number(band.rate||0);
    left-=width;
    prev=cap;
    if(left<=0||!Number.isFinite(cap))break;
  }
  if(left>0)total+=left*Number(box.thenRate!==''&&box.thenRate!=null?box.thenRate:(bands.at(-1)?.rate??0));
  return total;
}

function tierMoney(quantity,box){
  const tiers=box.tiers||[];
  if(tiers.length&&(tiers[0].from!=null||tiers[0].to!=null||tiers[0].taxPct!=null||tiers[0].unlimited)){
    const scaled=scaleAmountFromTiers(quantity,tiers);
    const boxTax=numberOrZero(box.taxPct);
    // Prefer per-tier tax when any tier sets taxPct; else box-level tax.
    const anyTierTax=tiers.some(tier=>tier.taxPct!==''&&tier.taxPct!=null);
    const tax=anyTierTax?scaled.tax:scaled.amount*boxTax/100;
    return {amount:roundMoney(scaled.amount),tax:roundMoney(tax),taxPct:scaled.amount?tax/scaled.amount*100:boxTax};
  }
  const amount=roundMoney(tierAmount(quantity,box));
  const taxPct=numberOrZero(box.taxPct);
  return {amount,tax:roundMoney(amount*taxPct/100),taxPct};
}

export function timeQuantityFromFacts(facts,basis){
  const allowed=TIME_BASES.some(item=>item.id===basis)?basis:'creditHours';
  const key={airTime:'airTimeHours',scheduledBlock:'scheduledBlockHours',actualBlock:'actualBlockHours',creditHours:'creditHours'}[allowed]||'creditHours';
  if(facts?.[key]==null&&basis!=='creditHours')return {quantity:null,missing:true,key};
  return {quantity:Number(facts?.[key]??facts?.creditHours)||0,missing:false,key};
}

export function fixedComponents(config){
  const cfg=normalizeConfig(config);
  const rows=[];
  const push=(id,name,box)=>{
    if(!box?.enabled)return;
    rows.push({id,name,amount:numberOrZero(box.amount),taxPct:numberOrZero(box.taxPct)});
  };
  push('basic','Basic',cfg.fixed.basic);
  push('additional','Additional',cfg.fixed.additional);
  for(const item of PAY_FUNCTIONS){
    if(!cfg.profile.functions[item.id])continue;
    push(`function-${item.id}`,functionName(cfg,item.id),cfg.fixed.functions[item.id]);
  }
  push('seniority-amount','Seniority amount',cfg.fixed.seniorityAmount);
  if(cfg.fixed.seniorityPercent.enabled){
    const bases=cfg.fixed.seniorityPercent.bases||{};
    const mode=cfg.fixed.seniorityPercent.basisMode||'selected';
    let base=0;
    if(mode==='basicOnly'){
      base=rows.find(row=>row.id==='basic')?.amount||0;
    }else if(mode==='fixedExcludingSeniority'){
      base=rows.filter(row=>!String(row.id).startsWith('seniority')).reduce((sum,row)=>sum+row.amount,0);
    }else{
      base=rows.reduce((sum,row)=>{
        if(row.id==='basic'&&bases.basic)return sum+row.amount;
        if(row.id==='additional'&&bases.additional)return sum+row.amount;
        if(row.id.startsWith('function-')&&bases[row.id.slice(9)])return sum+row.amount;
        return sum;
      },0);
    }
    rows.push({id:'seniority-percent',name:'Seniority percentage',amount:base*numberOrZero(cfg.fixed.seniorityPercent.rate)/100,taxPct:numberOrZero(cfg.fixed.seniorityPercent.taxPct),quantity:`${numberOrZero(cfg.fixed.seniorityPercent.rate)}%`});
  }
  return rows;
}

function quantityForBasis(facts,basis,fallbacks=null){
  // When fallbacks are supplied, use ONLY those keys — never leak SIM/flight quantities into Ground/Office.
  if(fallbacks&&typeof fallbacks==='object'){
    if(Object.prototype.hasOwnProperty.call(fallbacks,basis))return Number(fallbacks[basis]||0);
    return 0;
  }
  const map={
    perHour:facts.creditHours,
    perSector:facts.flightCount,
    perSession:facts.simCount,
    perDay:facts.dutyDays,
    perDuty:facts.dutyCount
  };
  return Number(map[basis]||0);
}

/** Per-activity quantities so Simulator / Ground / Flight Training never share each other's counts. */
function trainingQuantityFallbacks(actId,facts){
  if(actId==='simulatorTraining'){
    return {
      perHour:Number(facts.simHours||0),
      perSector:Number(facts.simCount||0),
      perSession:Number(facts.simCount||0),
      perDay:Number(facts.simDays||0),
      perDuty:Number(facts.simCount||0)
    };
  }
  if(actId==='groundCourse'){
    return {
      perHour:Number(facts.groundCourseHours||0),
      perSector:Number(facts.groundCourseCount||0),
      perSession:Number(facts.groundCourseCount||0),
      perDay:Number(facts.groundCourseDays||0),
      perDuty:Number(facts.groundCourseCount||0)
    };
  }
  // flightTraining — instruction sectors/hours only; never SIM sessions.
  return {
    perHour:Number(facts.flightTrainingHours??facts.trainingHours??0),
    perSector:Number(facts.flightTrainingSectors??facts.trainingSectors??0),
    perSession:Number(facts.flightTrainingSectors??facts.trainingSectors??0),
    perDay:Number(facts.flightTrainingDays??facts.trainingDays??0),
    perDuty:Number(facts.flightTrainingDuties??facts.trainingDuties??0)
  };
}

/** Office / Management / Custom / Other Duty — never fall back to SIM count or flight credit hours. */
function additionalQuantityFallbacks(id,facts){
  const alias=id==='office'?'office':id==='otherDuty'?'otherDuty':id;
  const hours=Number(facts[`${alias}Hours`]??(id==='office'?facts.officeHours:0)??0);
  const days=Number(facts[`${alias}Days`]??(id==='office'?facts.officeDays:0)??0);
  const duties=Number(facts[`${alias}Duties`]??(id==='office'?facts.officeDuties:0)??0);
  const sectors=Number(facts[`${alias}Sectors`]??(id==='office'?facts.officeSectors:0)??0);
  return {perHour:hours,perSector:sectors,perSession:0,perDay:days,perDuty:duties};
}

function standbyQuantityFallbacks(facts,kind=''){
  const prefix=kind==='home'?'homeStandby':kind==='airport'?'airportStandby':'standby';
  return {
    perHour:Number(facts[`${prefix}Hours`]||0),
    perSector:Number(facts[`${prefix}Count`]||0),
    perSession:Number(facts[`${prefix}Count`]||0),
    perDay:Number(facts[`${prefix}Days`]||0),
    perDuty:Number(facts[`${prefix}Count`]||0)
  };
}

function spanMinutes(start,end){
  const ms=value=>{
    const text=String(value||'').trim();
    if(!text)return NaN;
    const iso=/Z$|[+-]\d{2}:\d{2}$/.test(text)?text:`${text}Z`;
    const n=Date.parse(iso);
    return Number.isFinite(n)?n:NaN;
  };
  const a=ms(start),b=ms(end);
  if(!Number.isFinite(a)||!Number.isFinite(b)||b<=a)return 0;
  return Math.round((b-a)/60000);
}

function tripPayslipOutside(trip){
  if(trip?.paidOutsidePayslip===true)return true;
  const raw=String(trip?.payslipInclusion||trip?.payrollInclusion||'included').toLowerCase();
  return raw==='outside'||raw==='paid_outside'||raw==='paid-outside'||raw==='excluded';
}

/** Old and new layovers become the same record. A filled raw field is kept. */
export function normalizeStoredTrip(trip){
  if(!trip||typeof trip!=='object')return trip;
  const snap=trip.universalLayover&&typeof trip.universalLayover==='object'?trip.universalLayover:null;
  const num=value=>{const n=Number(value);return Number.isFinite(n)?n:0};
  const hasValue=value=>value!=null&&value!=='';
  const pick=(raw,legacy)=>hasValue(raw)?num(raw):hasValue(legacy)?num(legacy):0;
  const next={...trip};
  next.name=String(trip.name||trip.stations||'').trim();
  next.trip=pick(trip.trip,snap?.tripMinutes);
  if(!hasValue(trip.trip)&&!hasValue(snap?.tripMinutes)&&!(next.trip>0)){
    const span=spanMinutes(next.start,next.end);
    if(span>0)next.trip=span;
  }
  next.duty=pick(trip.duty,snap?.deductedMinutes);
  next.layover=pick(trip.layover,snap?.paidLayoverMinutes);
  next.allowance=pick(trip.allowance,snap?.grossTotal);
  if(!String(trip.allowanceCurrency||'').trim()&&snap?.currency)next.allowanceCurrency=String(snap.currency).toUpperCase();
  if(!trip.payslipInclusion&&!trip.paidOutsidePayslip&&snap?.payslip==='excluded'){
    next.payslipInclusion='outside';
    next.paidOutsidePayslip=true;
  }
  delete next.stations;
  delete next.universalLayover;
  delete next.layoverQuantities;
  delete next.tripOverrides;
  return next;
}

export function projectPayrollLayoverAmount({config,input}={}){
  const cfg=normalizeConfig(config);
  const lay=cfg.layover||{};
  const data=input||{};
  const payCur=String(cfg.currency||'').toUpperCase();
  const rateCurrency=payCur;
  const zero={amount:0,currency:rateCurrency,outOfPayrollAmount:0,outOfPayrollCurrency:String(data.cashCurrency||rateCurrency).toUpperCase(),cashToPayroll:false,cashAmount:Number(data.cashAmount)||0,cashCurrency:String(data.cashCurrency||'').toUpperCase(),inPayroll:false,source:'m08-layover-disabled',components:[],tax:0};
  if(lay.enabled!==true)return zero;

  const components=[];
  const push=(id,name,quantity,rate,taxPct)=>{
    const qty=Number(quantity)||0;
    const unitRate=Number(rate);
    if(!(qty>0)||!Number.isFinite(unitRate))return;
    const amount=roundMoney(qty*unitRate);
    const itemTaxPct=numberOrZero(taxPct);
    components.push({id,name,quantity:qty,rate:unitRate,amount,taxPct:itemTaxPct,tax:roundMoney(amount*itemTaxPct/100)});
  };

  if(data.notReceived){
    return {...zero,source:'m08-layover-not-received'};
  }

  if(data.sendPayableToPayroll){
    const qty=Number(data.payableQuantity)||0;
    if(data.payableUnit==='days')push('tripDays','Trip Days',qty,lay.components?.tripDays?.rate,lay.components?.tripDays?.taxPct);
    else if(data.payableUnit==='nights')push('nights','Nights',qty,lay.components?.nights?.rate,lay.components?.nights?.taxPct);
    else push('layoverHours','Layover Hours',qty,lay.components?.layoverHours?.rate,lay.components?.layoverHours?.taxPct);
    if(data.off && lay.components?.offDaysAway?.enabled)push('offDaysAway','OFF Days Away from Base',1,lay.components?.offDaysAway?.rate,lay.components?.offDaysAway?.taxPct);
    if(!data.off && lay.components?.workingDaysAway?.enabled)push('workingDaysAway','Working Days Away from Base',1,lay.components?.workingDaysAway?.rate,lay.components?.workingDaysAway?.taxPct);
    if(data.holiday && lay.holidayAllowance?.enabled)push('holidayAllowance','Holiday Allowance',1,lay.holidayAllowance?.amount,0);
    if(lay.components?.perTrip?.enabled)push('perTrip','Per Trip',1,lay.components?.perTrip?.rate,lay.components?.perTrip?.taxPct);
  }

  const amount=roundMoney(components.reduce((sum,item)=>sum+item.amount,0));
  const tax=roundMoney(components.reduce((sum,item)=>sum+item.tax,0));
  const cash=Number(data.cashAmount)||0;
  const cashCurrency=String(data.cashCurrency||'').toUpperCase();
  if(data.paidInCash){
    return {
      amount:0,
      currency:rateCurrency,
      outOfPayrollAmount:roundMoney(amount+cash),
      outOfPayrollCurrency:cash? (cashCurrency||rateCurrency) : rateCurrency,
      cashToPayroll:false,
      cashAmount:cash,
      cashCurrency,
      inPayroll:false,
      source:'m08-layover-paid-in-cash',
      components,
      tax
    };
  }
  return {
    amount,
    currency:rateCurrency,
    outOfPayrollAmount:0,
    outOfPayrollCurrency:cashCurrency||rateCurrency,
    cashToPayroll:cash>0,
    cashAmount:cash,
    cashCurrency,
    inPayroll:amount>0,
    source:'m08-layover-live',
    components,
    tax
  };
}

function quantityMetaForBasis(basis,qty,unitLabel=''){
  if(['perHour','actualNightHours','scheduledNightHours','nightCreditHours'].includes(basis))return {value:Number(qty)||0,format:'duration',label:unitLabel};
  if(['perSector','perSession','perDay','perDuty'].includes(basis))return {value:Number(qty)||0,format:'count',label:unitLabel};
  return {value:qty,format:'',label:unitLabel};
}

function pushModeLines(lines,prefix,name,modes,facts,opts={}){
  if(!modes?.enabled&&opts.requireEnabled!==false)return 0;
  let extraCredit=0;
  if(modes.amount?.enabled){
    if(modes.amount.basis&&!opts.allowPercentageOnly){
      const qty=opts.amountQuantity!=null?opts.amountQuantity:quantityForBasis(facts,modes.amount.basis,opts.fallbacks);
      const amount=roundMoney(qty*numberOrZero(modes.amount.rate));
      const taxPct=numberOrZero(modes.amount.taxPct);
      lines.push(withQuantityMeta({id:`${prefix}-amount`,name,kind:opts.kind||'variable',amount,taxPct,tax:roundMoney(amount*taxPct/100),basis:modes.amount.basis},quantityMetaForBasis(modes.amount.basis,qty)));
    }
  }
  if(modes.creditHours?.enabled){
    const qty=opts.creditQuantity!=null?opts.creditQuantity:quantityForBasis(facts,modes.creditHours.basis,opts.fallbacks);
    const coeff=numberOrZero(modes.creditHours.coefficient!==''&&modes.creditHours.coefficient!=null?modes.creditHours.coefficient:(modes.creditHours.rate!==''&&modes.creditHours.rate!=null?modes.creditHours.rate:1));
    extraCredit+=qty*coeff;
    lines.push(withQuantityMeta({id:`${prefix}-credit`,name:`${name} credit`,kind:'credit',amount:0,taxPct:0,tax:0,creditHours:qty*coeff,basis:modes.creditHours.basis},durationQuantity(qty*coeff)));
  }
  if(modes.percentage?.enabled){
    // §21: percentage economic base must be explicit and approved. Without base, skip money.
    const baseKey=String(modes.percentage.base||'');
    if(!baseKey){
      lines.push({id:`${prefix}-percentage`,name:`${name} percentage`,kind:'info',quantity:'base undecided (§21)',amount:0,taxPct:0,tax:0,disabledReason:'percentage_base_undecided'});
    }else if(opts.percentageBase!=null){
      const amount=roundMoney(Number(opts.percentageBase)*numberOrZero(modes.percentage.rate)/100);
      const taxPct=numberOrZero(modes.percentage.taxPct);
      lines.push({id:`${prefix}-percentage`,name:`${name} percentage`,kind:opts.kind||'variable',quantity:`${numberOrZero(modes.percentage.rate)}%`,amount,taxPct,tax:roundMoney(amount*taxPct/100)});
    }
  }
  return extraCredit;
}

/**
 * Payroll reads the stored layover: minutes in layover, money in allowance.
 * It does not open a second copy and it does not rate the hours again.
 */
export function projectLayovers({config,trips=[]}){
  const cfg=normalizeConfig(config);
  const payCur=String(cfg.currency||'').toUpperCase();
  const detail=[];
  let totalPaidHours=0,totalEconomic=0,totalTax=0;
  let outsidePaidHours=0,outsideEconomic=0;
  for(const source of trips||[]){
    const trip=normalizeStoredTrip(source);
    if(!trip||typeof trip!=='object')continue;
    const outside=tripPayslipOutside(trip);
    const cashAmount=roundMoney(Number(trip.cashAmount)||0);
    const paid=Number(trip.layover||0)/60;
    const totalHours=Number(trip.trip||0)/60;
    const storedAmount=roundMoney(Number(trip.allowance)||0);
    const tripCur=String(trip.allowanceCurrency||payCur).toUpperCase();
    const sameCurrency=!payCur||!trip.allowanceCurrency||tripCur===payCur||(tripCur==='DHM'&&payCur==='MAD')||(tripCur==='MAD'&&payCur==='DHM');
    const paidInCash=trip.paidInCash===true;
    const tripAmount=paidInCash?0:storedAmount;
    const outOfPayrollAmount=paidInCash?storedAmount:0;
    const outOfPayrollCurrency=String(trip.cashCurrency||tripCur||payCur).toUpperCase();
    if(sameCurrency&&outside){outsidePaidHours+=paid;outsideEconomic+=storedAmount}
    else if(sameCurrency&&!paidInCash){totalPaidHours+=paid;totalEconomic+=tripAmount}
    else if(sameCurrency&&paidInCash){totalPaidHours+=paid}
    const daily=[{date:String(trip.start||'').slice(0,10),totalTime:totalHours,deduction:Math.max(0,totalHours-paid),paidHours:paid}];
    detail.push({
      id:trip.id,start:trip.start,end:trip.end,name:trip.name||'',
      flights:trip.flights||[],duties:trip.duties||[],daily,totalHours,paidHours:paid,
      components:[],amount:outside?0:tripAmount,tax:0,
      payslipInclusion:outside?'outside':'included',cashAmount,cashCurrency:trip.cashCurrency||'',
      legacy:false,sameCurrency,outOfPayrollAmount,outOfPayrollCurrency
    });
  }
  return {
    currency:payCur,
    totalPaidHours:roundMoney(totalPaidHours),
    totalEconomicAllowance:roundMoney(totalEconomic),
    tax:roundMoney(totalTax),
    outsidePaidHours:roundMoney(outsidePaidHours),
    outsideEconomicAllowance:roundMoney(outsideEconomic),
    trips:detail,
    enabled:!!cfg.layover.enabled
  };
}

export function projectUniversalPayroll({config,factsByMonth,viewMonth}){
  const cfg=normalizeConfig(config);
  const facts=factsByMonth?.[viewMonth]||{};
  const components=fixedComponents(cfg);
  let fixedGross=roundMoney(components.reduce((sum,row)=>sum+row.amount,0));
  let fixedTax=roundMoney(components.reduce((sum,row)=>sum+row.amount*row.taxPct/100,0));
  const lines=[];
  const notes=[];
  const creditDetails=[];
  if(components.length)lines.push({id:'fixed-salary',name:'Fixed Salary',kind:'fixed',quantity:'',amount:fixedGross,taxPct:fixedGross?fixedTax/fixedGross*100:0,tax:fixedTax});

  /** Amount always follows the same cleaned quantity shown on the line (no divergent multiplier). */
  const applyTierMoney=(line,quantity,box)=>{
    const qty=Number(quantity)||0;
    const money=tierMoney(qty,box);
    line.quantity=qty;
    line.amount=money.amount;
    line.tax=money.tax;
    line.taxPct=money.taxPct;
    return line;
  };

  // Legacy single-mode function variable (kept for snapshots / migration).
  for(const item of PAY_FUNCTIONS){
    const box=cfg.functionVariable[item.id];
    if(!cfg.profile.functions[item.id]||!box?.enabled)continue;
    // Prefer multi-mode additionalVariable / trainingVariable when that path is active.
    const multi=item.id==='training'?null:cfg.additionalVariable?.[item.id];
    if(multi&&(multi.amount?.enabled||multi.creditHours?.enabled||multi.percentage?.enabled||multi.enabled))continue;
    if(item.id==='training'&&TRAINING_ACTIVITIES.some(act=>cfg.trainingVariable[act.id]?.amount?.enabled||cfg.trainingVariable[act.id]?.creditHours?.enabled||cfg.trainingVariable[act.id]?.percentage?.enabled||cfg.trainingVariable[act.id]?.enabled))continue;
    const quantity=Number(facts[box.quantity]||0);
    const amount=roundMoney(quantity*numberOrZero(box.rate));
    const taxPct=numberOrZero(box.taxPct);
      lines.push(withQuantityMeta({id:`variable-${item.id}`,name:functionName(cfg,item.id),kind:'function',amount,taxPct,tax:roundMoney(amount*taxPct/100)},countQuantity(quantity)));
  }

  let bonusCreditHours=0;
  // Flight/SIM training stay behind Training Duty profile; Ground Training remun is always available (Ground Duty menu).
  for(const act of TRAINING_ACTIVITIES){
    const modes=cfg.trainingVariable[act.id];
    if(!(modes?.enabled||modes?.amount?.enabled||modes?.creditHours?.enabled||modes?.percentage?.enabled))continue;
    if(act.id!=='groundCourse'&&!cfg.profile.functions.training)continue;
    bonusCreditHours+=pushModeLines(lines,`training-${act.id}`,act.label,{...modes,enabled:true},facts,{
      kind:'function',
      fallbacks:trainingQuantityFallbacks(act.id,facts)
    });
  }
  // Ground Duty subtype remun (Office / Management / Other Duty) when enabled; Custom Function still needs profile.functions.custom.
  for(const id of ['management','office','custom','otherDuty']){
    const modes=cfg.additionalVariable[id];
    if(!(modes?.enabled||modes?.amount?.enabled||modes?.creditHours?.enabled||modes?.percentage?.enabled))continue;
    if(id==='custom'&&!cfg.profile.functions.custom)continue;
    const label=id==='otherDuty'?'Other Duty':functionName(cfg,id);
    bonusCreditHours+=pushModeLines(lines,`additional-${id}`,label,{...modes,enabled:true},facts,{
      kind:'function',
      fallbacks:additionalQuantityFallbacks(id,facts)
    });
  }
  // Standby optional remun — independent of profile functions.
  const homeStandby=cfg.standbyPayHome||cfg.standbyPay;
  const airportStandby=cfg.standbyPayAirport||cfg.standbyPay;
  if(homeStandby?.enabled||homeStandby?.amount?.enabled||homeStandby?.creditHours?.enabled||homeStandby?.percentage?.enabled){
    bonusCreditHours+=pushModeLines(lines,'standby-home','Home Standby',{...homeStandby,enabled:true},facts,{
      kind:'function',
      fallbacks:standbyQuantityFallbacks(facts,'home')
    });
  }
  if(airportStandby?.enabled||airportStandby?.amount?.enabled||airportStandby?.creditHours?.enabled||airportStandby?.percentage?.enabled){
    bonusCreditHours+=pushModeLines(lines,'standby-airport','Airport Standby',{...airportStandby,enabled:true},facts,{
      kind:'function',
      fallbacks:standbyQuantityFallbacks(facts,'airport')
    });
  }

  // Night Flight — modes: fixed amount, % of selectable bases (basic/fixed), actual night hours (not %-only).
  if(cfg.nightPay.enabled||cfg.nightPay.amount?.enabled||cfg.nightPay.creditHours?.enabled||cfg.nightPay.percentage?.enabled){
    const nightModes={...cfg.nightPay,enabled:true};
    const nightQty=(basis)=>{
      if(basis==='actualNightHours')return facts.nightHours;
      if(basis==='scheduledNightHours')return facts.scheduledNightHours;
      if(basis==='nightCreditHours')return facts.nightCreditHours;
      return facts.nightHours;
    };
    if(nightModes.amount?.enabled){
      const basis=nightModes.amount.basis||'actualNightHours';
      const taxPct=numberOrZero(nightModes.amount.taxPct);
      if(basis==='fixedAmount'){
        // Lump-sum night compensation (independent of hours).
        const amount=roundMoney(numberOrZero(nightModes.amount.rate));
        lines.push({id:'night-amount',name:'Night Flight',kind:'variable',quantity:'fixed',amount,taxPct,tax:roundMoney(amount*taxPct/100),basis});
      }else{
        const qty=nightQty(basis);
        if(qty==null){
          lines.push({id:'night-amount',name:'Night Flight amount',kind:'variable',quantity:'missing',amount:0,taxPct:0,tax:0,disabledReason:'missing_basis_data',basis});
        }else{
          const amount=roundMoney(Number(qty)*numberOrZero(nightModes.amount.rate));
          lines.push(withQuantityMeta({id:'night-amount',name:'Night Flight',kind:'variable',amount,taxPct,tax:roundMoney(amount*taxPct/100),basis},durationQuantity(qty)));
        }
      }
    }
    if(nightModes.creditHours?.enabled){
      const basis=nightModes.creditHours.basis||'actualNightHours';
      const qty=nightQty(basis);
      if(qty==null){
        lines.push({id:'night-credit',name:'Night Flight credit',kind:'credit',quantity:'missing',amount:0,taxPct:0,tax:0,disabledReason:'missing_basis_data'});
      }else{
        const coeff=numberOrZero(nightModes.creditHours.coefficient!==''&&nightModes.creditHours.coefficient!=null?nightModes.creditHours.coefficient:(nightModes.creditHours.rate!==''&&nightModes.creditHours.rate!=null?nightModes.creditHours.rate:1));
        const hours=Number(qty)*coeff;
        bonusCreditHours+=hours;
        lines.push(withQuantityMeta({id:'night-credit',name:'Night Flight credit',kind:'credit',amount:0,taxPct:0,tax:0,creditHours:hours,basis},durationQuantity(hours)));
      }
    }
    if(nightModes.percentage?.enabled){
      const baseKey=String(nightModes.percentage.base||'');
      if(!baseKey){
        lines.push({id:'night-percentage',name:'Night Flight percentage',kind:'info',quantity:'base undecided (§21)',amount:0,taxPct:0,tax:0,disabledReason:'percentage_base_undecided'});
      }else{
        // Selectable bases already offered in UI: Basic Salary or Fixed Salary (no new §21 bases).
        const pctBase=baseKey==='basic'
          ?numberOrZero(components.find(row=>row.id==='basic')?.amount)
          :fixedGross;
        const amount=roundMoney(pctBase*numberOrZero(nightModes.percentage.rate)/100);
        const taxPct=numberOrZero(nightModes.percentage.taxPct);
        lines.push({id:'night-percentage',name:'Night Flight percentage',kind:'variable',quantity:`${numberOrZero(nightModes.percentage.rate)}%`,amount,taxPct,tax:roundMoney(amount*taxPct/100),basis:baseKey});
      }
    }
  }

  // Public Holiday Duty — requires user-entered dates (no national calendar invented).
  if(cfg.holidayDuty.enabled||cfg.holidayDuty.amount?.enabled||cfg.holidayDuty.creditHours?.enabled||cfg.holidayDuty.percentage?.enabled){
    if(!(cfg.holidayDuty.dates||[]).length){
      lines.push({id:'holiday',name:'Public Holiday Duty',kind:'info',quantity:'calendar undecided (§21)',amount:0,taxPct:0,tax:0,disabledReason:'holiday_calendar_undecided'});
      notes.push('Public Holiday Duty: enter holiday dates or await calendar decision (§21).');
    }else{
      const qtyMap={
        perDay:facts.holidayDays||0,
        perDuty:facts.holidayDuties||0,
        perSector:facts.holidaySectors||0,
        perHour:facts.holidayHours||0
      };
      bonusCreditHours+=pushModeLines(lines,'holiday','Public Holiday Duty',{...cfg.holidayDuty,enabled:true},facts,{
        kind:'variable',
        amountQuantity:qtyMap[cfg.holidayDuty.amount?.basis||'perDay']||0,
        creditQuantity:qtyMap[cfg.holidayDuty.creditHours?.basis||'perDay']||0
      });
    }
  }

  // Call from Day Off — uses existing dayOffCalls / events; no parallel PAY_DEFAULTS path.
  if(cfg.callFromDayOff.enabled||cfg.callFromDayOff.amount?.enabled||cfg.callFromDayOff.creditHours?.enabled||cfg.callFromDayOff.percentage?.enabled){
    const qtyMap={
      perDay:facts.dayOffCalls||0,
      perDuty:facts.dayOffCalls||0,
      perSector:facts.dayOffSectors||0,
      perHour:facts.dayOffHours||0
    };
    bonusCreditHours+=pushModeLines(lines,'call','Call from Day Off',{...cfg.callFromDayOff,enabled:true},facts,{
      kind:'variable',
      amountQuantity:qtyMap[cfg.callFromDayOff.amount?.basis||'perDay']||0,
      creditQuantity:qtyMap[cfg.callFromDayOff.creditHours?.basis||'perDay']||0
    });
  }

  // Special Airport Allowance
  if(cfg.airportAllowance.enabled&&cfg.airportAllowance.rules?.length){
    let amount=0,tax=0,qty=0;
    for(const rule of cfg.airportAllowance.rules){
      const icao=String(rule.icao||'').toUpperCase();
      if(!icao)continue;
      const counts=facts.airportCounts?.[icao]||{takeoff:0,landing:0,sector:0};
      const n=Number(counts[airportCountKey(rule.basis)]||0);
      const part=n*numberOrZero(rule.amount)*(1+numberOrZero(rule.percent)/100);
      amount+=part;
      tax+=part*numberOrZero(rule.taxPct)/100;
      qty+=n;
    }
    amount=roundMoney(amount);tax=roundMoney(tax);
    if(qty||amount)lines.push(withQuantityMeta({id:'airport',name:'Special Airport Allowance',kind:'variable',amount,taxPct:amount?tax/amount*100:0,tax},countQuantity(qty)));
  }

  // Time / Distance / Sector — insert after Fixed so UI order stays stable.
  // Credit Hours qty is cleaned before money: skip bonus CH already inside roster TOT CREDIT.
  const basisLines=[];
  const pushBasis=(id,name,box,quantity,meta={})=>{
    if(!box?.enabled)return;
    if(box.period==='annual'){
      basisLines.push({id,name,kind:'variable',quantity:quantity??'',amount:0,taxPct:0,tax:0,disabledReason:'annual_period_undecided',note:'Annual period settlement is open (§21).'});
      notes.push(`${name}: annual settlement undecided (§21)`);
      return;
    }
    if(meta.missing){
      basisLines.push({id,name,kind:'variable',quantity:'missing',amount:0,taxPct:0,tax:0,disabledReason:'missing_basis_data',note:meta.note||'Required time basis data missing.'});
      return;
    }
    const money=tierMoney(Number(quantity)||0,box);
    basisLines.push(withQuantityMeta({id,name,kind:'variable',amount:money.amount,taxPct:money.taxPct,tax:money.tax,basis:meta.basis||box.basis||'',...meta.extra},meta.quantityMeta||quantity));
  };

  const payTiers={...cfg.paymentTiers,enabled:true};
  if(cfg.paymentTiers?.enabled||cfg.variable.time.enabled){
    const picked=timeQuantityFromFacts(facts,'creditHours');
    const qty=picked.missing?0:Number(picked.quantity??facts.creditHours??0);
    const skipped=Number(facts.rosterEmbeddedCreditHours)||0;
    pushBasis('time','Flight Activity Pay',payTiers,qty,{
      missing:picked.missing,
      basis:'creditHours',
      note:'Missing stored Credit Hours.',
      quantityMeta:durationQuantity(qty),
      extra:{bonusCreditHours:0,bonusCreditHoursSkipped:skipped}
    });
  }
  for(const line of basisLines){
    if(line.disabledReason||line.quantity==='missing')continue;
    applyTierMoney(line,line.quantity,payTiers);
  }
  const insertAt=Math.max(0,lines.findIndex(line=>line.id==='fixed-salary')+1);
  lines.splice(insertAt,0,...basisLines);

  // Layovers: consume independent motor result — do not re-rate hours here.
  if(cfg.layover.enabled){
    const layover=facts.layoverProjection||null;
    if(layover){
      const amount=roundMoney(Number(layover.totalEconomicAllowance)||0);
      const tax=roundMoney(Number(layover.tax)||0);
      lines.push({
        id:'layover',
        name:'Layover Allowance',
        kind:'layover',
        amount,
        taxPct:amount?tax/amount*100:0,
        tax,
        layover
      ,quantity:layover.totalPaidHours,quantityFormat:'duration'});
    }else{
      // Safe fallback for fixtures without projection object: legacy hours×rate via components.
      const projected=projectLayovers({config:cfg,trips:facts.trips||[]});
      const amount=roundMoney(projected.totalEconomicAllowance);
      const tax=roundMoney(projected.tax);
      lines.push({id:'layover',name:'Layover Allowance',kind:'layover',quantity:projected.totalPaidHours,quantityFormat:'duration',amount,taxPct:amount?tax/amount*100:0,tax,layover:projected});
    }
  }

  const gross=roundMoney(lines.reduce((sum,line)=>sum+(Number(line.amount)||0),0));
  const tax=roundMoney(lines.reduce((sum,line)=>sum+(Number(line.tax)||0),0));
  const net=roundMoney(gross-tax);
  for(const line of lines){
    if(line.kind==='credit'&&line.creditHours>0)creditDetails.push({id:line.id,name:line.name.replace(/ credit$/i,''),hours:Number(line.creditHours)||0,basis:line.basis||''});
  }
  // Guaranteed object only when Guaranteed Credit is configured/on — never a passthrough of full month CH.
  const guaranteedOn=!!cfg.guaranteed?.enabled&&!!(cfg.guaranteed.dutyRig||cfg.guaranteed.tripRig||cfg.guaranteed.dailyMinimum);
  const guaranteed=guaranteedOn&&facts.guaranteed&&facts.guaranteed.chosen&&facts.guaranteed.chosen!=='earned'
    ?facts.guaranteed
    :null;
  return {
    currency:cfg.currency||'',
    viewMonth,
    lines,
    fixedComponents:components,
    fixedTotal:fixedGross,
    gross,
    tax,
    net,
    netIsEstimate:lines.some(line=>line.taxPct>0),
    config:cfg,
    notes,
    bonusCreditHours,
    flightCredits:facts.flightCredits||[],
    simCredits:facts.simCredits||[],
    positioningCredits:facts.positioningCredits||[],
    groundCredits:facts.groundCredits||[],
    officeCredits:facts.officeCredits||[],
    reportDuties:facts.reportDuties,
    reportTraining:facts.reportTraining,
    reportAllCreditActivities:facts.reportAllCreditActivities,
    dayOffRows:facts.dayOffRows||[],
    creditDetails,
    guaranteed,
    layoverProjection:facts.layoverProjection||null
  };
}

export function entryFieldsForConfig(config){
  const cfg=normalizeConfig(config);
  return cfg.variable.distance.enabled?['distance']:[];
}

export function nexapayDocument(config,options={}){
  const cfg=normalizeConfig(config);
  const includeFixedAmounts=options.includeFixedAmounts!==false;
  const includeTaxRates=options.includeTaxRates!==false;
  const clone=JSON.parse(JSON.stringify(cfg));
  const stripMoney=(box)=>{
    if(!box||typeof box!=='object')return box;
    if(!includeFixedAmounts){box.amount='';if('rate' in box&&box.quantity==null){/* keep structural rate flags */}}
    if(!includeTaxRates)box.taxPct='';
    return box;
  };
  const walk=(node,path='')=>{
    if(!node||typeof node!=='object')return;
    if(Array.isArray(node)){node.forEach((item,i)=>walk(item,`${path}.${i}`));return}
    if('taxPct' in node||'amount' in node)stripMoney(node);
    if(!includeFixedAmounts&&('rate' in node)&&path.includes('seniority'))node.rate='';
    if(!includeFixedAmounts&&path.includes('seniorityAmount'))node.amount='';
    if(!includeFixedAmounts&&(path.endsWith('.basic')||path.endsWith('.additional')||path.includes('.functions.'))){if('amount' in node)node.amount=''}
    if(!includeTaxRates){
      for(const tier of node.tiers||[]){if(tier&&typeof tier==='object')tier.taxPct=''}
      for(const key of Object.keys(node.components||{}))if(node.components[key])node.components[key].taxPct='';
    }
    for(const [key,value] of Object.entries(node)){
      if(value&&typeof value==='object')walk(value,path?`${path}.${key}`:key);
    }
  };
  walk(clone);
  // Contractual night window may be attached by caller under meta.appNight; never dump personal profile.
  const meta={};
  if(options.appNight&&typeof options.appNight==='object'){
    meta.nightWindow={
      nightStart:options.appNight.nightStart||'',
      nightEnd:options.appNight.nightEnd||'',
      nightPremiumPct:options.appNight.nightPremiumPct??''
    };
  }
  return {type:'nexapay',version:2,config:clone,privacy:{includeFixedAmounts,includeTaxRates},meta};
}

export function readNexapay(text){
  const doc=JSON.parse(String(text||''));
  if(doc?.type!=='nexapay'||!doc.config)throw new Error('This file is not a NexA payroll configuration.');
  return {
    config:normalizeConfig(doc.config),
    privacy:doc.privacy||{includeFixedAmounts:true,includeTaxRates:true},
    meta:doc.meta||{},
    version:doc.version||1
  };
}

/** Merge imported config without zeroing omitted personal amounts/tax when privacy stripped them. */
export function mergeNexapayImport(current,imported,privacy={}){
  const cur=normalizeConfig(current);
  const inc=normalizeConfig(imported);
  const includeFixedAmounts=privacy.includeFixedAmounts!==false;
  const includeTaxRates=privacy.includeTaxRates!==false;
  if(includeFixedAmounts&&includeTaxRates)return inc;
  const mergePreserve=(target,source,preserveAmount,preserveTax)=>{
    if(!source||typeof source!=='object')return target;
    const out={...target,...source};
    if(preserveAmount&&'amount' in target&&(source.amount===''||source.amount==null))out.amount=target.amount;
    if(preserveTax&&'taxPct' in target&&(source.taxPct===''||source.taxPct==null))out.taxPct=target.taxPct;
    return out;
  };
  // Keep previous personal money when export omitted them.
  if(!includeFixedAmounts||!includeTaxRates){
    inc.fixed.basic=mergePreserve(cur.fixed.basic,inc.fixed.basic,!includeFixedAmounts,!includeTaxRates);
    inc.fixed.additional=mergePreserve(cur.fixed.additional,inc.fixed.additional,!includeFixedAmounts,!includeTaxRates);
    inc.fixed.seniorityAmount=mergePreserve(cur.fixed.seniorityAmount,inc.fixed.seniorityAmount,!includeFixedAmounts,!includeTaxRates);
    for(const item of PAY_FUNCTIONS){
      inc.fixed.functions[item.id]=mergePreserve(cur.fixed.functions[item.id],inc.fixed.functions[item.id],!includeFixedAmounts,!includeTaxRates);
    }
    if(!includeFixedAmounts&&(inc.fixed.seniorityPercent.rate===''||inc.fixed.seniorityPercent.rate==null)){
      inc.fixed.seniorityPercent.rate=cur.fixed.seniorityPercent.rate;
    }
    if(!includeTaxRates)inc.fixed.seniorityPercent.taxPct=cur.fixed.seniorityPercent.taxPct;
  }
  return inc;
}

function payrollCheckLines(result){
  const lines=(result?.lines||[]).map(line=>`${line.name}: ${Number(line.amount).toFixed(2)} ${result.currency}`);
  lines.push(`Gross: ${Number(result?.gross||0).toFixed(2)} ${result?.currency||''}`);
  lines.push(`Tax: ${Number(result?.tax||0).toFixed(2)} ${result?.currency||''}`);
  lines.push(`Net: ${Number(result?.net||0).toFixed(2)} ${result?.currency||''}${result?.netIsEstimate?' (estimate)':''}`);
  return lines;
}

function pdfEscape(text){
  const normalized=String(text||'').replace(/→/g,'>').replace(/[–—]/g,'-');
  return Array.from(normalized,char=>{
    const code=char.charCodeAt(0);
    if(code>=160&&code<=255)return '\\'+code.toString(8).padStart(3,'0');
    if(code<32||code>126)return '?';
    return /[\\()]/.test(char)?'\\'+char:char;
  }).join('');
}

function fmtHours(hours){
  const mins=Math.round(Number(hours||0)*60);
  const h=Math.floor(Math.abs(mins)/60),m=Math.abs(mins)%60;
  return `${mins<0?'-':''}${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;
}
function formatPayrollLineQuantity(line){
  if(line==null||line.quantity===''||line.quantity==null)return '';
  if(line.quantityFormat==='duration')return fmtHours(line.quantity);
  if(line.quantityFormat==='distance'){
    const qty=Number(line.quantity)||0;
    return qty.toLocaleString('en-US',{minimumFractionDigits:Number.isInteger(qty)?0:1,maximumFractionDigits:1});
  }
  if(line.quantityFormat==='count')return (Number(line.quantity)||0).toLocaleString('en-US',{maximumFractionDigits:0});
  return String(line.quantity);
}

function pdfPad(text,width,align='left'){
  const s=String(text??'');
  const clipped=s.length>width?`${s.slice(0,Math.max(0,width-3))}...`:s;
  if(align==='right')return clipped.padStart(width,' ');
  if(align==='center'){
    const left=Math.floor((width-clipped.length)/2);
    return clipped.padStart(left+clipped.length,' ').padEnd(width,' ');
  }
  return clipped.padEnd(width,' ');
}

function pdfMoney(value,currency=''){
  const n=Number(value)||0;
  const body=n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  return currency?`${body} ${currency}`:body;
}

const PAYSLIP_SPLIT_PREFIX=/^(training-simulatorTraining|training-groundCourse|additional-office)-/;

/** Payslip/PDF summary: hide SIM/Ground/Office splits; one aggregate money total when needed. */
export function payrollDisplayLines(lines=[]){
  const kept=[],money=[];
  for(const line of lines||[]){
    if(line.kind==='credit'&&Number(line.amount||0)===0)continue;
    if(PAYSLIP_SPLIT_PREFIX.test(String(line.id||''))){
      if(Number(line.amount||0))money.push(line);
      continue;
    }
    kept.push(line);
  }
  if(money.length){
    const amount=roundMoney(money.reduce((sum,line)=>sum+(Number(line.amount)||0),0));
    const tax=roundMoney(money.reduce((sum,line)=>sum+(Number(line.tax)||0),0));
    kept.push({id:'activities-aggregate',name:'Configured activities',kind:'function',quantity:'',amount,taxPct:amount?tax/amount*100:0,tax});
  }
  return kept;
}

function buildPdfPages(rows,maxLines=52){
  const pages=[];
  for(let i=0;i<rows.length;i+=maxLines)pages.push(rows.slice(i,i+maxLines));
  if(!pages.length)pages.push([{text:'Payroll check',fill:null}]);
  return pages;
}

/** PDF text row. `fill` is [r,g,b] 0–1; legacy boolean shade → light grey. */
function pdfRow(text,opts=false){
  if(opts===true||opts===false)return {text:String(text??''),fill:opts?[0.90,0.93,0.96]:null,bold:false};
  const fill=Array.isArray(opts?.fill)?opts.fill:(opts?.shade?[0.90,0.93,0.96]:null);
  return {text:String(text??''),fill,bold:!!opts?.bold};
}

function pdfFillCmd(fill,left,y,width,rowH){
  if(!fill||fill.length<3)return '';
  return `${fill[0].toFixed(2)} ${fill[1].toFixed(2)} ${fill[2].toFixed(2)} rg ${left} ${y-3} ${width} ${rowH} re f`;
}

function pdfActivityRow(date,symbol,detail,qty,amount,outside=''){
  return pdfPad(date,12)+pdfPad(symbol,8,'center')+'  '+pdfPad(detail,33)+
    pdfPad(qty,9,'right')+'  '+pdfPad(amount,16,'right')+'  '+pdfPad(outside,16,'right');
}

function pdfLayoverActivityRow(day,detail,qty,amount,outOfPayroll=''){
  return pdfActivityRow(day,'',detail,qty,amount,outOfPayroll);
}

// Attribute a projected pay line only when its quantity matches the listed activities.
function assignReportAmount(line, items, weight){
  if(!Number(line?.amount)||!items.length)return 0;
  const weights=items.map(weight);
  const total=weights.reduce((sum,value)=>sum+value,0);
  if(total<=0||Math.abs(total-Number(line.quantity))>1e-6)return 0;
  let cumulative=0, assigned=0;
  items.forEach((item,index)=>{
    cumulative+=weights[index];
    const amount=roundMoney(line.amount*cumulative/total);
    item.amount=roundMoney((item.amount||0)+amount-assigned);
    assigned=amount;
  });
  return assigned;
}

function pdfCashParen(value,currency=''){
  const n=Number(value)||0;
  if(!n)return '';
  const body=n.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
  return `(${currency?`${body} ${currency}`:body})`;
}

const PDF_SECTION_FILL={
  flight:[0.82,0.90,0.98],
  sim:[0.92,0.88,0.96],
  positioning:[0.84,0.94,0.91],
  layover:[0.98,0.93,0.84],
  extra:[0.88,0.95,0.86],
  dayoff:[0.97,0.88,0.88],
  training:[0.92,0.88,0.96],
  summary:[0.93,0.93,0.93]
};

function pdfSortByDay(a,b){
  const d=String(a.day||a.date||'').localeCompare(String(b.day||b.date||''));
  if(d)return d;
  const time=String(a.out||'').localeCompare(String(b.out||''));
  if(time)return time;
  return String(a.detail||'').localeCompare(String(b.detail||''));
}

export function payrollCheckPdf(result,{formatDate=value=>value}={}){
  const dateLabel=value=>formatDate(String(value||'').slice(0,10));
  const currency=result?.currency||'';
  const cfg=result?.config?normalizeConfig(result.config):null;
  const lines=result?.lines||[];
  const rows=[];
  const pushBlank=()=>rows.push(pdfRow(''));
  const pushTitle=(text,fill=null,bold=false)=>rows.push(pdfRow(text,{fill,bold}));
  const pushData=(text,fill,bold=false)=>rows.push(pdfRow(text,{fill,bold}));

  pushTitle(`Payroll check  ${result?.viewMonth||''}`);
  pushBlank();
  const route = (row,description='') => pdfPad(description,17)+pdfPad(row.dep||'',7)+pdfPad(row.arr||'',9);
  const ordered = items => items.sort(pdfSortByDay);
  const dayOffRows=result?.dayOffRows||[];
  const flightRows=(result?.flightCredits||[]).filter(row=>!row.dutyType||row.dutyType==='Flight').map(row=>({
    ...row, symbol:row.symbol||'FLT', detail:route(row,row.flightNo||'Flight')
  }));
  const dutyRows=(result?.reportDuties??result?.officeCredits??[]).map(row=>({
    ...row, symbol:row.symbol||'OFC', detail:row.detail||[row.label||'Office',row.place].filter(Boolean).join(' ')
  }));
  const positioning=ordered((result?.positioningCredits||[]).map(row=>({...row,symbol:row.symbol||'POS',detail:route(row)})));
  const oldTraining=[
    ...(result?.simCredits||[]).map(row=>({...row,kind:'sim',role:'Instructor',eligible:true,payHours:row.sessionHours})),
    ...(result?.groundCredits||[]).map(row=>({...row,kind:'ground',eligible:true,payHours:row.hours,detail:row.courseType||row.label}))
  ];
  const training=ordered((result?.reportTraining??oldTraining).map(row=>({
    ...row,symbol:row.symbol||(row.kind==='sim'?'SIM':row.kind==='flight'?'FLT':'GRT'),
    detail:[row.kind==='sim'?'Simulator':row.kind==='flight'?'Flight Training':'Ground course',row.role].filter(Boolean).join(' / '),
    sessionDetail:row.detail||row.city||''
  })));
  const claimed=new Set();
  const distinct = items => items.filter(row=>{
    if(!row.id)return true;
    if(claimed.has(row.id))return false;
    claimed.add(row.id);
    return true;
  });
  const positioningRows=distinct(positioning);
  const trainingRows=[...distinct(training.filter(row=>row.kind!=='flight')),...training.filter(row=>row.kind==='flight')];
  const activities=ordered(distinct([...flightRows,...dutyRows.filter(row=>!['sim','positioning'].includes(row.kind)&&
    !['SIM','POS','GRT','Simulator','Positioning'].includes(row.dutyType||row.symbol))]));
  const attributed=new Map();
  const credit = row => Math.max(0,Number(row.creditHours)||0);
  const creditLine=lines.find(line=>line.id==='time');
  const activitySet=new Set(activities);
  const creditItems=ordered([...activities,...trainingRows.filter(row=>row.kind!=='flight'),...positioningRows]);
  const totalCredit=creditItems.reduce((sum,row)=>sum+credit(row),0);
  if(cfg?.variable.time?.basis==='creditHours'&&Number(creditLine?.amount)&&
     Math.abs(totalCredit-Number(creditLine.quantity))<1e-6){
    let cumulative=0, assigned=0;
    if(tierMoney(totalCredit,cfg.variable.time).amount===Number(creditLine.amount)){
      for(const row of creditItems){
        cumulative+=credit(row);
        const amount=tierMoney(cumulative,cfg.variable.time).amount;
        if(activitySet.has(row))row.amount=roundMoney(amount-assigned);
        assigned=amount;
      }
      attributed.set(creditLine,assigned);
    }
  }
  for(const [kind,prefix] of [['sim','simulatorTraining'],['ground','groundCourse'],['flight','flightTraining']]){
    const line=lines.find(item=>item.id===`training-${prefix}-amount`);
    const seen=new Set();
    const assigned=assignReportAmount(line,trainingRows.filter(row=>row.kind===kind&&row.eligible),row=>{
      if(line.basis==='perHour')return Number(row.payHours)||0;
      if(line.basis==='perDay'){
        if(!row.date||seen.has(row.date))return 0;
        seen.add(row.date);
        return 1;
      }
      return ['perSector','perSession','perDuty'].includes(line.basis)?1:0;
    });
    if(assigned)attributed.set(line,assigned);
  }
  function section(title,items,fill,{routeLayout=false,showAmount=true}={}){
    if(!items.length)return;
    const headFill=fill.map(c=>Math.max(0,c-0.06));
    pushTitle(title,headFill,true);
    const description=routeLayout?route({dep:'From',arr:'To'},title==='Activities'?'Flight / Duty':''):'Detail';
    pushTitle(pdfActivityRow('Date','Activity',description,'Qty (CH)',showAmount?'Amount':''),headFill);
    let hours=0,money=0;
    items.forEach((item,index)=>{
      const amount=showAmount?(Number(item.amount)||0):0;
      const qty=credit(item);
      hours+=qty;
      money+=amount;
      pushData(pdfActivityRow(dateLabel(item.date)+(title==='Activities'&&item.callFromDayOff?'*':''),item.symbol,item.detail,
        qty?fmtHours(qty):'',amount?pdfMoney(amount,currency):''),index%2?fill:fill.map(c=>Math.min(1,c+0.03)));
    });
    pushTitle(pdfActivityRow('','','Total '+title,hours?fmtHours(hours):'',money?pdfMoney(roundMoney(money),currency):''),headFill,true);
    pushBlank();
  }
  const trainingDays=new Map();
  for(const row of trainingRows){
    const key=JSON.stringify([row.date,row.kind,row.role]);
    if(!trainingDays.has(key))trainingDays.set(key,{date:row.date,symbol:row.symbol,description:row.detail,details:new Set(),creditHours:0,amount:0});
    const day=trainingDays.get(key);
    day.creditHours+=credit(row);
    day.amount=roundMoney(day.amount+(Number(row.amount)||0));
    if(row.sessionDetail)day.details.add(row.sessionDetail);
  }
  const trainingDaily=ordered([...trainingDays.values()].map(day=>({...day,detail:[day.description,...day.details].join(' / ')})));
  const activityRowsById=new Map([...activities,...trainingRows,...positioningRows].filter(row=>row.id).map(row=>[row.id,row]));
  const allCreditRows=(result?.reportAllCreditActivities||[]).map(row=>activityRowsById.get(row.id)||row);
  const activityRows=ordered([...new Map([...activities,...allCreditRows].map((row,index)=>[row.id||`row-${index}`,row])).values()]);
  section('Activities',activityRows,PDF_SECTION_FILL.flight,{routeLayout:true});
  section('Training',trainingDaily,PDF_SECTION_FILL.training);

  // 4) Layover — hours right | money right; cash in parentheses.
  const layover=result?.layoverProjection||result?.lines?.find(l=>l.id==='layover')?.layover;
  const layoverEnabled=cfg?!!cfg.layover?.enabled:!!(layover?.enabled||layover?.trips?.length);
  const layoverItems=[];
  if(layoverEnabled){
    for(const trip of layover?.trips||[]){
      const day=String(trip.start||'').slice(0,10);
      const place=trip.name||'Layover';
      const outside=trip.payslipInclusion==='outside';
      const parts=(trip.components||[]).filter(part=>Number(part.amount)>0);
      const cash=Number(trip.cashAmount)||0;
      const cashCur=String(trip.cashCurrency||currency||'').toUpperCase();
      if(outside){
        const outParts=[];
        if(Number(trip.amount)>0)outParts.push(`${Number(trip.amount).toFixed(2)}`);
        if(cash>0)outParts.push(pdfCashParen(cash,cashCur));
        layoverItems.push({
          day,detail:place,hours:Number(trip.paidHours)||0,
          amount:0,
          qty:Number(trip.paidHours)?fmtHours(Number(trip.paidHours)):'',
          outOfPayroll:outParts.join(' · ')
        });
        continue;
      }
      if(parts.length){
        for(const part of parts){
          const hours=/Hours|hours|days|nights/i.test(String(part.id||part.name||''))?Number(part.quantity)||0:0;
          layoverItems.push({
            day,
            detail:`${place} · ${part.name}`,
            hours,
            amount:Number(part.amount)||0,
            qty:hours?fmtHours(hours):String(part.quantity??''),
            outOfPayroll:''
          });
        }
      }else if(Number(trip.amount)>0||Number(trip.paidHours)>0){
        layoverItems.push({day,detail:place,hours:Number(trip.paidHours)||0,amount:Number(trip.amount)||0,outOfPayroll:''});
      }
      if(cash>0&&!outside){
        layoverItems.push({
          day,detail:`${place} · Cash`,hours:0,amount:0,
          qty:'',
          amountLabel:pdfCashParen(cash,cashCur),
          outOfPayroll:''
        });
      }
    }
  }
  if(layoverItems.length){
    const fill=PDF_SECTION_FILL.layover;
    const headFill=fill.map(c=>Math.max(0,c-0.06));
    pushTitle('Layover',headFill);
    pushTitle(pdfLayoverActivityRow('Start','Name','Time','Amount','Out of Payroll'),headFill);
    let subMoney=0,subHours=0,i=0;
    for(const item of layoverItems){
      const hours=Number(item.hours)||0;
      const amount=Number(item.amount)||0;
      subHours+=hours;
      subMoney+=amount;
      const qty=item.qty!=null?String(item.qty):(hours?fmtHours(hours):'');
      const money=amount?pdfMoney(amount,currency):(item.amountLabel||'');
      pushData(
        pdfLayoverActivityRow(dateLabel(item.day),item.detail||'',qty,money,item.outOfPayroll||''),
        i++%2?fill:fill.map(c=>Math.min(1,c+0.03))
      );
    }
    subMoney=roundMoney(subMoney);
    const line=lines.find(item=>item.id==='layover');
    if(line)attributed.set(line,subMoney);
    pushTitle(pdfLayoverActivityRow('','Subtotal Layover',subHours?fmtHours(subHours):'',subMoney?pdfMoney(subMoney,currency):'',''),headFill);
    pushBlank();
  }

  section('Positioning',positioningRows,PDF_SECTION_FILL.positioning,{routeLayout:true,showAmount:false});

  // Carry only the remainder of each projected line into Extra.
  const extraRows=[];
  const callLine=lines.find(line=>line.id==='call-amount');
  const calls=dayOffRows.map(row=>({...row,amount:0}));
  const callMoney=assignReportAmount(callLine,calls,row=>{
    if(callLine.basis==='perHour')return Number(row.hours)||0;
    if(callLine.basis==='perSector')return Number(row.sectors)||0;
    return ['perDay','perDuty'].includes(callLine.basis)?1:0;
  });
  if(callMoney)attributed.set(callLine,callMoney);
  const state=result?.frozen?'Frozen':'Open';
  for(const row of calls)extraRows.push({date:row.date,detail:['Day Off worked',row.label].filter(Boolean).join(' / '),state:row.amount?state:'Worked',amount:row.amount});
  for(const line of lines){
    if(line.kind==='fixed'||line.id==='fixed-salary'||line.id==='time'||line.id==='layover'||
       String(line.id||'').startsWith('training-')||line.id==='variable-training')continue;
    const amount=roundMoney((Number(line.amount)||0)-(attributed.get(line)||0));
    if(amount)extraRows.push({date:line.date||result?.viewMonth,detail:line.name||line.id,state:line.status||state,amount});
  }
  const total=roundMoney(result?.gross??lines.reduce((sum,line)=>sum+(Number(line.amount)||0),0));
  if(extraRows.length){
    const fill=PDF_SECTION_FILL.extra;
    pushTitle('Extra',fill,true);
    pushTitle(pdfActivityRow('Date','','Description','State','Amount'),fill);
    for(const row of ordered(extraRows)){
      pushData(pdfActivityRow(dateLabel(row.date),'',row.detail,row.state,row.amount?pdfMoney(row.amount,currency):''),fill);
    }
    const extra=roundMoney(extraRows.reduce((sum,row)=>sum+row.amount,0));
    pushTitle(pdfActivityRow('','','Total Extra','',pdfMoney(extra,currency)),fill,true);
    pushBlank();
  }
  pushTitle('Totals',PDF_SECTION_FILL.summary,true);
  const totalsOrder={'fixed-salary':0,time:1,layover:2};
  const totalLines=[...lines].sort((a,b)=>(totalsOrder[a.id]??3)-(totalsOrder[b.id]??3));
  for(const line of totalLines){
    if(!Number(line.amount))continue;
    pushData(pdfActivityRow('','',line.name||(line.id==='time'?'Credit Hours':line.id),'',pdfMoney(line.amount,currency)),PDF_SECTION_FILL.summary);
  }
  pushTitle(pdfActivityRow('','','Total Payroll','',pdfMoney(total,currency)),PDF_SECTION_FILL.summary,true);

  const pages=buildPdfPages(rows);
  const fontRegularId=3+pages.length*2;
  const fontBoldId=fontRegularId+1;
  const pageIds=[];
  const objects=['1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj'];
  let nextId=3;
  const pageBodies=[];
  const left=24,width=547,leading=14,top=806,rowH=13;
  for(const pageRows of pages){
    const parts=[];
    let y=top;
    for(const row of pageRows){
      const fillCmd=pdfFillCmd(row.fill,left,y,width,rowH);
      if(fillCmd)parts.push(fillCmd);
      const font=row.bold?`/F2 9 Tf`:`/F1 9 Tf`;
      parts.push('0 0 0 rg','BT',font,`${left} ${y} Td`,`(${pdfEscape(row.text)}) Tj`,'ET');
      y-=leading;
    }
    const stream=`${parts.join('\n')}\n`;
    const contentId=nextId++;
    const pageId=nextId++;
    pageIds.push(pageId);
    pageBodies.push(`${contentId} 0 obj << /Length ${stream.length} >> stream\n${stream}endstream endobj`);
    pageBodies.push(`${pageId} 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 ${fontRegularId} 0 R /F2 ${fontBoldId} 0 R >> >> >> endobj`);
  }
  objects.push(`2 0 obj << /Type /Pages /Count ${pageIds.length} /Kids [${pageIds.map(id=>`${id} 0 R`).join(' ')}] >> endobj`);
  objects.push(...pageBodies);
  objects.push(`${fontRegularId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >> endobj`);
  objects.push(`${fontBoldId} 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >> endobj`);
  let pdf='%PDF-1.4\n',offsets=[0];
  for(const object of objects){offsets.push(pdf.length);pdf+=object+'\n'}
  const xref=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('');
  pdf+=`trailer << /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

export function validateUniversalConfig(config){
  const cfg=normalizeConfig(config);
  const errors=[];
  const checkTax=(label,value)=>{if(value!==''&&value!=null&&(Number(value)<0||Number(value)>100||!Number.isFinite(Number(value))))errors.push(`${label}: tax % must be 0–100`)};
  const checkFinite=(label,value)=>{if(value!==''&&value!=null&&!Number.isFinite(Number(value)))errors.push(`${label}: not a finite number`)};
  for(const key of ['basic','additional','seniorityAmount']){
    const box=cfg.fixed[key];
    if(box.enabled){checkFinite(`Fixed ${key}`,box.amount);checkTax(`Fixed ${key}`,box.taxPct)}
  }
  for(const kind of ['time','distance','sector']){
    const box=cfg.variable[kind];
    if(!box.enabled)continue;
    if(box.period==='annual')errors.push(`${kind}: annual period enabled but settlement is undecided (§21) — save allowed, calculation disabled`);
    let prev=null;
    for(const [index,tier] of (box.tiers||[]).entries()){
      checkFinite(`${kind} tier ${index+1} from`,tier.from);
      checkFinite(`${kind} tier ${index+1} to`,tier.to);
      checkFinite(`${kind} tier ${index+1} rate`,tier.rate);
      checkTax(`${kind} tier ${index+1}`,tier.taxPct);
      if(tier.to!==''&&tier.to!=null&&Number(tier.to)<=Number(tier.from||0))errors.push(`${kind} tier ${index+1}: Up to must exceed previous band`);
      if(prev!=null&&tier.from!=null&&Number(tier.from)<Number(prev))errors.push(`${kind} tier ${index+1}: overlaps previous band`);
      prev=tier.unlimited?'':tier.to;
    }
  }
  if(cfg.nightPay.percentage?.enabled&&!cfg.nightPay.percentage.base)errors.push('Night percentage: economic base undecided (§21)');
  if((cfg.holidayDuty.enabled||cfg.holidayDuty.amount?.enabled)&&!(cfg.holidayDuty.dates||[]).length)errors.push('Public Holiday Duty: no dates configured (calendar §21 open)');
  return {ok:errors.every(e=>!/must|overlaps|finite|0–100/.test(e)),errors,cfg};
}
