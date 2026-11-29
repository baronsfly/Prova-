// Universal payroll. Five formulas, rules as data. No airline tax engine and no Core writes.

export function defaultUniversalConfig(){
  return {
    version:1,
    currency:'MAD',
    paymentOffset:0,
    extraSalaryMonths:[],
    distanceUnit:'NM',
    sections:{fixed:true,variable:false,distance:false,layovers:false,training:false,guaranteed:false,tax:false},
    fixedLines:[],
    variableLines:[],
    deductions:[],
    guaranteed:{dutyRig:false,dutyRatio:0.5,tripRig:false,tripRatio:0.25,dailyMinimum:false,dailyMinutes:120,mode:'minimum',perimeter:'month'},
    routeTable:{}
  };
}

export function normalizeConfig(raw){
  const base=defaultUniversalConfig();
  const src=raw&&typeof raw==='object'?raw:{};
  return {
    ...base,
    ...src,
    sections:{...base.sections,...(src.sections||{})},
    guaranteed:{...base.guaranteed,...(src.guaranteed||{})},
    fixedLines:Array.isArray(src.fixedLines)?src.fixedLines:[],
    variableLines:Array.isArray(src.variableLines)?src.variableLines:[],
    deductions:Array.isArray(src.deductions)?src.deductions:[],
    extraSalaryMonths:Array.isArray(src.extraSalaryMonths)?src.extraSalaryMonths.map(n=>Number(n)).filter(n=>n>=1&&n<=12):[],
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
  const enabled=g.dutyRig||g.tripRig||g.dailyMinimum;
  if(!enabled)return {minutes:Number(earnedMinutes)||0,chosen:'earned'};
  const list=g.perimeter==='month'||!units?.length
    ?[{label:'month',earned:Number(earnedMinutes)||0,dutyMinutes:Number(dutyMinutes)||0,tripMinutes:Number(tripMinutes)||0,days:Number(days)||0}]
    :units;
  let minutes=0;
  const detail=[];
  for(const unit of list){
    const scores=[];
    if(g.dutyRig)scores.push({name:'Duty Rig',minutes:Number(unit.dutyMinutes||0)*Number(g.dutyRatio||0)});
    if(g.tripRig)scores.push({name:'Trip Rig',minutes:Number(unit.tripMinutes||0)*Number(g.tripRatio||0)});
    if(g.dailyMinimum)scores.push({name:'Daily Minimum',minutes:Number(unit.days||0)*Number(g.dailyMinutes||0)});
    const best=scores.reduce((top,item)=>item.minutes>top.minutes?item:top,scores[0]||{name:'earned',minutes:0});
    const earned=Number(unit.earned||0);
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

function lineActive(line,facts){
  const when=line.when||'any';
  if(when==='flight')return facts.flightCount>0;
  if(when==='simulator')return facts.simCount>0;
  if(when==='training')return facts.trainingSectors>0;
  if(when==='layover')return facts.layoverHours>0;
  return true;
}

function quantityOf(line,facts){
  if(line.method==='distance')return Number(facts.distance??facts.distanceNm??0);
  if(line.quantity)return Number(facts[line.quantity]||0);
  if(line.method==='quantity')return Number(facts.flightCount||0);
  return Number(facts.creditHours||0);
}

function variableAmount(line,facts,fixedSum){
  if(!lineActive(line,facts))return 0;
  const qty=quantityOf(line,facts);
  if(line.threshold!=null&&line.threshold!==''&&qty<Number(line.threshold))return 0;
  let amount=0;
  if(line.method==='percentage'){
    const base=line.percentOf==='gross'?fixedSum:fixedSum;
    amount=base*Number(line.rate||0)/100;
  }else amount=scaleAmount(qty,line.scales,line.openRate??line.rate);
  amount*=line.multiplier==null||line.multiplier===''?1:Number(line.multiplier);
  if(line.min!=null&&line.min!=='')amount=Math.max(amount,Number(line.min));
  if(line.max!=null&&line.max!=='')amount=Math.min(amount,Number(line.max));
  return amount;
}

function combineLines(items){
  const groups=new Map();
  const out=[];
  for(const item of items){
    if(!item.group||item.combine==='sum'||!item.combine){out.push(item);continue}
    const key=`${item.group}:${item.combine}`;
    if(!groups.has(key)){groups.set(key,[]);out.push({groupKey:key,combine:item.combine})}
    groups.get(key).push(item);
  }
  return out.flatMap(item=>{
    if(!item.groupKey)return [item];
    const members=groups.get(item.groupKey);
    const winner=members.reduce((best,row)=>item.combine==='min'
      ?(row.amount<best.amount?row:best)
      :(row.amount>best.amount?row:best),members[0]);
    return [{...winner,name:`${winner.name} (${item.combine})`,combined:members.map(row=>row.name)}];
  });
}

export function projectUniversalPayroll({config,factsByMonth,viewMonth,overrides}){
  const cfg=normalizeConfig(config);
  const currency=cfg.currency||'MAD';
  const fixed=[];
  for(const line of cfg.fixedLines){
    if(!cfg.sections.fixed)continue;
    const amount=line.mode==='percent'?0:Number(line.amount||0);
    fixed.push({id:line.id,name:line.name||'Fixed',kind:'fixed',quantity:'',amount,taxPct:Number(line.taxPct||0),paymentOffset:Number(line.paymentOffset||0)});
  }
  const fixedBase=fixed.reduce((n,line)=>n+line.amount,0);
  for(const line of cfg.fixedLines){
    if(!cfg.sections.fixed||line.mode!=='percent')continue;
    fixed.push({id:line.id,name:line.name||'Fixed percent',kind:'fixed',quantity:`${line.amount}%`,amount:fixedBase*Number(line.amount||0)/100,taxPct:Number(line.taxPct||0),paymentOffset:Number(line.paymentOffset||0)});
  }
  const monthNumber=Number(String(viewMonth||'').slice(5,7));
  if(cfg.extraSalaryMonths.includes(monthNumber)){
    for(const line of [...fixed])fixed.push({...line,id:`${line.id}:extra`,name:`${line.name} · extra salary`,kind:'fixed'});
  }
  const variable=[];
  for(const line of cfg.variableLines){
    const section=line.method==='distance'||line.quantity==='distance'?'distance':String(line.quantity||'').startsWith('layover')?'layovers':line.quantity==='trainingSectors'||line.quantity==='simCount'?'training':'variable';
    if(cfg.sections[section]===false)continue;
    const workMonth=offsetMonth(viewMonth,line.paymentOffset||0);
    const facts=factsByMonth?.[workMonth]||factsByMonth?.[viewMonth]||{};
    const amount=variableAmount(line,facts,fixed.reduce((n,row)=>n+row.amount,0));
    variable.push({id:line.id,name:line.name||line.method,kind:line.method,quantity:quantityOf(line,facts),amount,taxPct:Number(line.taxPct||0),group:line.group||'',combine:line.combine||'sum',workMonth});
  }
  let lines=[...fixed,...combineLines(variable)];
  const manual=overrides||{};
  lines=lines.map(line=>{
    if(manual[line.id]==null||manual[line.id]==='')return line;
    return {...line,amount:Number(manual[line.id]),override:true};
  });
  const deductions=(cfg.sections.tax?cfg.deductions:[]).map(line=>({id:line.id,name:line.name||'Deduction',kind:'deduction',quantity:'',amount:-Math.abs(Number(line.amount||0)),taxPct:0}));
  lines=[...lines,...deductions].map(line=>({...line,amount:roundMoney(line.amount),tax:roundMoney(line.amount*Number(line.taxPct||0)/100)}));
  const gross=roundMoney(lines.reduce((n,line)=>n+line.amount,0));
  const tax=roundMoney(lines.reduce((n,line)=>n+line.tax,0));
  const net=roundMoney(gross-tax);
  return {currency,viewMonth,lines,gross,tax,net,netIsEstimate:lines.some(line=>line.taxPct>0),config:cfg};
}

export function entryFieldsForConfig(config){
  const cfg=normalizeConfig(config);
  const fields=new Set();
  if(cfg.sections.distance||cfg.variableLines.some(line=>line.method==='distance'||String(line.quantity||'').startsWith('distance')))fields.add('distance');
  for(const line of cfg.variableLines){
    if(line.quantity==='pax')fields.add('pax');
    if(line.quantity==='fuelBurnedKg')fields.add('fuelBurned');
  }
  return [...fields];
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
  const lines=(result?.lines||[]).map(line=>`${line.name}: ${line.amount.toFixed(2)} ${result.currency}`);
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
