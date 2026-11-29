// Universal payroll. One configuration, one calculation. No airline tax engine and no Core writes.

export const PAY_FUNCTIONS=[
  {id:'management',label:'Management'},
  {id:'training',label:'Training Duty'},
  {id:'office',label:'Office Duty'},
  {id:'custom',label:'Custom Function'}
];

function moneyBox(){return {enabled:false,amount:'',taxPct:''}}
function tierBox(){return {enabled:false,tiers:[],thenRate:'',taxPct:''}}
function variableBox(quantity){return {enabled:false,quantity,rate:'',taxPct:''}}

export function defaultUniversalConfig(){
  return {
    version:2,
    currency:'MAD',
    currency2:'',
    distanceUnit:'NM',
    profile:{rank:'',secondCurrency:false,customFunctionName:'',functions:{management:false,training:false,office:false,custom:false}},
    fixed:{
      basic:moneyBox(),
      additional:moneyBox(),
      functions:{management:moneyBox(),training:moneyBox(),office:moneyBox(),custom:moneyBox()},
      seniorityAmount:moneyBox(),
      seniorityPercent:{enabled:false,rate:'',taxPct:'',bases:{basic:true,additional:false,management:false,training:false,office:false,custom:false}}
    },
    variable:{time:tierBox(),distance:tierBox(),sector:tierBox()},
    guaranteed:{enabled:false,dutyRig:false,dutyRatio:0.5,tripRig:false,tripRatio:0.25,dailyMinimum:false,dailyMinutes:120,mode:'minimum',perimeter:'month'},
    functionVariable:{
      management:variableBox('creditHours'),
      training:variableBox('trainingSectors'),
      office:variableBox('creditHours'),
      custom:variableBox('creditHours')
    },
    layover:{enabled:false,rate:'',taxPct:''},
    routeTable:{}
  };
}

function mergeBox(base,src){return {...base,...(src&&typeof src==='object'?src:{})}}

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
  const variable={time:mergeBox(base.variable.time,src.variable?.time),distance:mergeBox(base.variable.distance,src.variable?.distance),sector:mergeBox(base.variable.sector,src.variable?.sector)};
  for(const key of ['time','distance','sector'])variable[key].tiers=Array.isArray(src.variable?.[key]?.tiers)?src.variable[key].tiers:[];
  const functionVariable={};
  for(const item of PAY_FUNCTIONS)functionVariable[item.id]=mergeBox(base.functionVariable[item.id],src.functionVariable?.[item.id]);
  return {
    ...base,
    currency:src.currency||base.currency,
    currency2:src.currency2||'',
    distanceUnit:src.distanceUnit==='KM'?'KM':'NM',
    profile,
    fixed,
    variable,
    guaranteed:{...base.guaranteed,...(src.guaranteed||{})},
    functionVariable,
    layover:mergeBox(base.layover,src.layover),
    routeTable:src.routeTable&&typeof src.routeTable==='object'?src.routeTable:{}
  };
}

export function offsetMonth(month,offset){
  const [y,m]=String(month||'').split('-').map(Number);
  if(!y||!m)return month;
  const d=new Date(Date.UTC(y,m-1-Number(offset||0),1));
  return d.toISOString().slice(0,7);
}

export function haversineNm(a,b){
  const R=3440.065,rad=n=>n*Math.PI/180;
  const dLat=rad(b.lat-a.lat),dLon=rad(b.lon-a.lon);
  const h=Math.sin(dLat/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(dLon/2)**2;
  return 2*R*Math.asin(Math.min(1,Math.sqrt(h)));
}

export function routeKey(dep,arr){return `${String(dep||'').toUpperCase()}-${String(arr||'').toUpperCase()}`}

export function resolveDistance({dep,arr,manualNm,table,airports,unit}){
  if(manualNm!=null&&manualNm!==''&&Number.isFinite(Number(manualNm)))return {value:fromNm(Number(manualNm),unit),nm:Number(manualNm),source:'manual'};
  const published=table?.[routeKey(dep,arr)];
  if(published!=null&&Number.isFinite(Number(published)))return {value:fromNm(Number(published),unit),nm:Number(published),source:'published'};
  const from=airports?.(dep),to=airports?.(arr);
  if(from?.lat==null||to?.lat==null)return {value:null,nm:null,source:'missing'};
  const nm=haversineNm(from,to);
  return {value:fromNm(nm,unit),nm,source:'calculated'};
}

function fromNm(nm,unit){return String(unit||'NM').toUpperCase()==='KM'?nm*1.852:nm}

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

function scaleAmount(quantity,scales,openRate){
  if(!scales?.length)return quantity*Number(openRate||0);
  let left=Math.max(0,quantity),prev=0,total=0;
  for(const band of scales){
    const cap=band.upTo==null||band.upTo===''?Infinity:Number(band.upTo);
    const width=Math.max(0,Math.min(left,cap-prev));
    total+=width*Number(band.rate||0);
    left-=width;
    prev=cap;
    if(left<=0||!Number.isFinite(cap))break;
  }
  if(left>0)total+=left*Number(openRate||scales.at(-1)?.rate||0);
  return total;
}

function numberOrZero(value){return value==null||value===''?0:Number(value)||0}

function functionName(cfg,id){
  if(id==='custom')return String(cfg.profile.customFunctionName||'').trim()||'Custom Function';
  return PAY_FUNCTIONS.find(item=>item.id===id)?.label||id;
}

function tierAmount(quantity,box){
  const bands=(box.tiers||[]).filter(tier=>tier.upTo!==''&&tier.upTo!=null&&tier.rate!==''&&tier.rate!=null).map(tier=>({upTo:Number(tier.upTo),rate:Number(tier.rate)||0}));
  return scaleAmount(Number(quantity)||0,bands,box.thenRate);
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
    const base=rows.reduce((sum,row)=>{
      if(row.id==='basic'&&bases.basic)return sum+row.amount;
      if(row.id==='additional'&&bases.additional)return sum+row.amount;
      if(row.id.startsWith('function-')&&bases[row.id.slice(9)])return sum+row.amount;
      return sum;
    },0);
    rows.push({id:'seniority-percent',name:'Seniority percentage',amount:base*numberOrZero(cfg.fixed.seniorityPercent.rate)/100,taxPct:numberOrZero(cfg.fixed.seniorityPercent.taxPct),quantity:`${numberOrZero(cfg.fixed.seniorityPercent.rate)}%`});
  }
  return rows;
}

export function projectUniversalPayroll({config,factsByMonth,viewMonth,overrides}){
  const cfg=normalizeConfig(config);
  const facts=factsByMonth?.[viewMonth]||{};
  const components=fixedComponents(cfg);
  let fixedGross=roundMoney(components.reduce((sum,row)=>sum+row.amount,0));
  let fixedTax=roundMoney(components.reduce((sum,row)=>sum+row.amount*row.taxPct/100,0));
  const manual=overrides||{};
  if(manual['fixed-salary']!=null&&manual['fixed-salary']!==''){
    const next=Number(manual['fixed-salary'])||0;
    fixedTax=roundMoney(fixedGross?fixedTax*next/fixedGross:0);
    fixedGross=roundMoney(next);
  }
  const lines=[];
  if(components.length)lines.push({id:'fixed-salary',name:'Fixed Salary',kind:'fixed',quantity:'',amount:fixedGross,taxPct:fixedGross?fixedTax/fixedGross*100:0,tax:fixedTax});
  const addTier=(id,name,box,quantity)=>{
    if(!box.enabled)return;
    const amount=roundMoney(tierAmount(quantity,box));
    const taxPct=numberOrZero(box.taxPct);
    lines.push({id,name,kind:'variable',quantity,amount,taxPct,tax:roundMoney(amount*taxPct/100)});
  };
  addTier('time','Time',cfg.variable.time,Number(facts.creditHours)||0);
  addTier('distance','Distance',cfg.variable.distance,Number(facts.distance??facts.distanceNm)||0);
  addTier('sector','Sectors',cfg.variable.sector,Number(facts.flightCount)||0);
  for(const item of PAY_FUNCTIONS){
    const box=cfg.functionVariable[item.id];
    if(!cfg.profile.functions[item.id]||!box?.enabled)continue;
    const quantity=Number(facts[box.quantity]||0);
    const amount=roundMoney(quantity*numberOrZero(box.rate));
    const taxPct=numberOrZero(box.taxPct);
    lines.push({id:`variable-${item.id}`,name:functionName(cfg,item.id),kind:'function',quantity,amount,taxPct,tax:roundMoney(amount*taxPct/100)});
  }
  if(cfg.layover.enabled){
    const quantity=Number(facts.layoverHours)||0;
    const amount=roundMoney(quantity*numberOrZero(cfg.layover.rate));
    const taxPct=numberOrZero(cfg.layover.taxPct);
    lines.push({id:'layover',name:'Layover allowance',kind:'layover',quantity,amount,taxPct,tax:roundMoney(amount*taxPct/100)});
  }
  const priced=lines.map(line=>{
    if(line.id==='fixed-salary'||manual[line.id]==null||manual[line.id]==='')return line;
    const amount=roundMoney(Number(manual[line.id])||0);
    return {...line,amount,tax:roundMoney(amount*numberOrZero(line.taxPct)/100),override:true};
  });
  const gross=roundMoney(priced.reduce((sum,line)=>sum+line.amount,0));
  const tax=roundMoney(priced.reduce((sum,line)=>sum+line.tax,0));
  const net=roundMoney(gross-tax);
  return {currency:cfg.currency||'MAD',viewMonth,lines:priced,fixedComponents:components,fixedTotal:fixedGross,gross,tax,net,netIsEstimate:priced.some(line=>line.taxPct>0),config:cfg};
}

export function entryFieldsForConfig(config){
  const cfg=normalizeConfig(config);
  return cfg.variable.distance.enabled?['distance']:[];
}

export function nexapayDocument(config){
  return {type:'nexapay',version:1,config:normalizeConfig(config)};
}

export function readNexapay(text){
  const doc=JSON.parse(String(text||''));
  if(doc?.type!=='nexapay'||!doc.config)throw new Error('This file is not a NexA payroll configuration.');
  return {config:normalizeConfig(doc.config)};
}

export function payrollCheckLines(result){
  const lines=(result?.lines||[]).map(line=>`${line.name}: ${Number(line.amount).toFixed(2)} ${result.currency}`);
  lines.push(`Gross: ${Number(result?.gross||0).toFixed(2)} ${result?.currency||''}`);
  lines.push(`Tax: ${Number(result?.tax||0).toFixed(2)} ${result?.currency||''}`);
  lines.push(`Net: ${Number(result?.net||0).toFixed(2)} ${result?.currency||''}${result?.netIsEstimate?' (estimate)':''}`);
  return lines;
}

function pdfEscape(text){return String(text||'').replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)')}

export function payrollCheckPdf(result){
  const rows=[`Payroll check ${result?.viewMonth||''}`,...(result?.frozen?'Frozen month.':'Open month.'),...payrollCheckLines(result)];
  const commands=['BT','/F1 11 Tf','14 TL','48 800 Td',...rows.flatMap((row,i)=>[i?`T* (${pdfEscape(row)}) Tj`:`(${pdfEscape(row)}) Tj`]),'ET'].join('\n');
  const stream=`${commands}\n`;
  const objects=[
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${stream.length} >> stream\n${stream}endstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj'
  ];
  let pdf='%PDF-1.4\n',offsets=[0];
  for(const object of objects){offsets.push(pdf.length);pdf+=object+'\n'}
  const xref=pdf.length;
  pdf+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(n=>`${String(n).padStart(10,'0')} 00000 n \n`).join('');
  pdf+=`trailer << /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}
