// Native presentation and OS scheduling only. No Core writes or duty calculations.
import {buildTodayBriefing,briefingCalendarDate} from './today-briefing.mjs';
import {uuidFromSeed} from './roster-alarm-plan.mjs';

export function systemClock(epoch){
  return epoch==null||!Number.isFinite(epoch)?'':new Intl.DateTimeFormat('en-GB',{hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(epoch);
}
function stamp(date,time){return /^\d{4}-\d{2}-\d{2}$/.test(date||'')&&/^\d{2}:\d{2}$/.test(time||'')?Date.parse(`${date}T${time}:00Z`):null}
function groupEndEpoch(group){
  const item=group?.items?.at(-1);
  let end=stamp(item?.date||group?.date,group?.end);
  const start=stamp(item?.date||group?.date,item?.std||group?.start);
  // Convert the existing UTC end clock across midnight; no duration is calculated.
  if(end!=null&&start!=null&&end<start)end+=86400000;
  return end;
}
function storedMinutes(value){
  if(typeof value==='number'&&Number.isFinite(value))return value;
  if(typeof value==='string'&&/^\d{1,3}:\d{2}$/.test(value)){const [h,m]=value.split(':').map(Number);return h*60+m}
  return null;
}
function clockDistance(start,end){
  if(!/^\d{2}:\d{2}$/.test(start||'')||!/^\d{2}:\d{2}$/.test(end||''))return null;
  const [sh,sm]=start.split(':').map(Number),[eh,em]=end.split(':').map(Number);
  return ((eh*60+em)-(sh*60+sm)+1440)%1440;
}
export function mobileGroupsOnDate(groups,day){
  const midnight=new Date(`${day}T00:00:00`).getTime();
  return groups.filter(group=>{
    const start=stamp(group.date,group.start);
    if(start==null)return group.date===day;
    return briefingCalendarDate(start)===day||(start<midnight&&groupEndEpoch(group)>midnight);
  });
}
export function mobileDutyCard(groups,options){
  const ordered=groups.slice().sort((a,b)=>`${a.date}${a.start}`.localeCompare(`${b.date}${b.start}`));
  // start is the final Roster reporting value. Never run its alternative reporting fallback.
  const input=ordered.map(g=>({...g,onDuty:g.start,items:(g.items||[]).map((x,i)=>i?x:{...x,onDuty:g.start})}));
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const card=buildTodayBriefing({...options,groups:input,lookup:()=>({tz:zone}),reportBeforeMins:()=>0,rosterValues:true});
  const first=ordered.find(g=>g.kind==='flight')?.items?.[0];
  const active=ordered.filter(g=>g.kind==='flight'||card.sectors.some(s=>s.id===(g.entryId||g.dutyId)));
  const endEpoch=groupEndEpoch(active.at(-1));
  const stations=[];
  const routeEntryIds=[];
  for(const g of active){
    if(g.kind==='flight'){
      if(!stations.length&&g.items?.[0]?.dep)stations.push(g.items[0].dep);
      for(const x of g.items||[])if(x.arr){stations.push(x.arr);routeEntryIds.push(x.id||'')}
    }else if(g.activityType==='Positioning'){
      if(!stations.length&&g.dep)stations.push(g.dep);
      if(g.arr){stations.push(g.arr);routeEntryIds.push(g.entryId||'')}
    }
  }
  const dutyId=active[0]?.items?.[0]?.id||active[0]?.entryId||active[0]?.dutyId||'';
  const companion=options?.profileRole==='Captain'?first?.sicName:options?.profileRole==='First Officer'?first?.picName:'';
  const crew=companion?`${options.profileRole==='Captain'?'FO':'CPT'}: ${companion}`:'';
  const entries=ordered.flatMap(g=>(g.kind==='flight'?g.items||[]:g.entryId?[g]:[]).filter(e=>(e.date||g.date)===options.date));
  const unique=[...new Map(entries.filter(e=>e?.id||e?.entryId).map(e=>[e.id||e.entryId,e])).values()];
  const creditMinutes=unique.reduce((sum,e)=>sum+(storedMinutes(e.credit)||0),0);
  let dutyMinutes=0,dutyForecast=false,dutyAvailable=false;
  for(const g of ordered){
    const groupEntries=(g.kind==='flight'?g.items||[]:g.entryId?[g]:[]).filter(e=>(e.date||g.date)===options.date);
    if(!groupEntries.length&&g.date!==options.date)continue;
    if(groupEntries.length&&g.status==='done'&&groupEntries.every(e=>storedMinutes(e.totalDuty)!=null)){
      dutyMinutes+=groupEntries.reduce((sum,e)=>sum+storedMinutes(e.totalDuty),0);
      dutyAvailable=true;
    }else{
      const estimate=clockDistance(g.start,g.end);
      if(estimate!=null){dutyMinutes+=estimate;dutyAvailable=true;dutyForecast=true}
    }
  }
  const end=systemClock(endEpoch),report=systemClock(card.reportEpoch);
  return {...card,endEpoch,end,report,leave:systemClock(card.leaveEpoch),wake:systemClock(card.wakeEpoch),stations,routeEntryIds,crew,creditMinutes,creditAvailable:unique.some(e=>storedMinutes(e.credit)!=null),dutyMinutes:dutyAvailable?dutyMinutes:null,firstEntryId:first?.id||'',dutyId,alarmId:dutyId?uuidFromSeed(`nexa-alarm:${dutyId}`):'',activity:active.map(g=>g.activityType||'Flight').filter((x,i,a)=>a.indexOf(x)===i).join(' · ')};
}

export function createMobileBriefing({snapshot,plugin,openEntry,formatAirport,alarmKey,formatDuration,supportsAlarms=true}){
  let sheet,offset=null,version='',cards=[],groups=[],options={},daily=new Map(),nativeAlarms=[],lastError='',queue=Promise.resolve(),notificationSignature='',busy=false;
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function stored(){try{return JSON.parse(localStorage.getItem(alarmKey)||'{}')||{}}catch{return {}}}
  function save(data){localStorage.setItem(alarmKey,JSON.stringify(data))}
  function run(fn){queue=queue.then(fn).catch(e=>{console.error('Mobile briefing',e);lastError=e.message||String(e);draw()});return queue}
  function date(){return briefingCalendarDate(Date.now(),undefined,offset||0)}
  function current(){
    const day=date();
    if(daily.has(day))return daily.get(day);
    const selected=mobileGroupsOnDate(groups,day);
    const card=mobileDutyCard(selected,{...options,date:day});daily.set(day,card);return card;
  }
  function preference(card){return stored().mobile?.[card.alarmId]||{}}
  function active(card){return nativeAlarms.some(a=>a.id.toLowerCase()===card.alarmId&&a.epochMs>Date.now())}
  function wakeEpoch(card){const p=preference(card);return p.manual?p.epochMs:card.wakeEpoch}
  function fit(){
    if(!sheet||sheet.hidden)return;
    const photo=document.querySelector('header');
    const nav=document.querySelector('.nav');
    const top=Math.max(0,photo?.getBoundingClientRect().bottom||0)+8;
    const rect=nav?.getBoundingClientRect();
    const sidebar=rect&&rect.width<rect.height&&rect.left<100;
    const bottom=sidebar?8:Math.max(0,innerHeight-(rect?.top||innerHeight))+8;
    sheet.style.left=sidebar?`${rect.right+8}px`:'2mm';
    sheet.style.top=`${top}px`;sheet.style.bottom=`${bottom}px`;
    const content=sheet.querySelector('.mobile-briefing-content');
    content.style.transform='';content.style.width='100%';
    const ratio=Math.min(1,(sheet.clientHeight-16)/Math.max(1,content.scrollHeight));
    if(ratio<1){content.style.transform=`scale(${ratio})`;content.style.width=`${100/ratio}%`}
  }
  function draw(){
    if(offset==null||!sheet)return;
    const card=current(),enabled=active(card),wake=systemClock(wakeEpoch(card));
    const dayDate=new Date(`${card.date}T12:00:00`);
    const dateTitle=new Intl.DateTimeFormat('en-GB',{weekday:'short',day:'numeric',month:'short',year:'numeric'}).format(dayDate);
    const stations=card.stations.map(formatAirport).filter(Boolean);
    const returning=stations.length===3&&stations.at(-1)===stations[0];
    if(returning)stations.pop();
    const routeArrow=id=>{
      const symbol=`<svg class="mobile-route-arrow" viewBox="0 0 56 30" aria-hidden="true"><path d="M2 8H53L46 2M53 8L46 14"/>${returning?'<path d="M54 22H3L10 16M3 22L10 28"/>':''}</svg>`;
      return id?`<button class="mobile-route-link" data-mobile-entry="${esc(id)}" aria-label="Open entry">${symbol}</button>`:symbol;
    };
    const route=stations.length?stations.map((station,index)=>`${index?routeArrow(card.routeEntryIds[index-1]||card.firstEntryId):''}<span>${esc(station)}</span>`).join(''):esc(card.activity||card.offLabel);
    let body;
    if(card.off)body=`<p>${esc(card.offLabel)}</p>`;
    else{
      const alarmBusy=card.wakeEpoch==null||busy||!supportsAlarms;
      const wakeControl=supportsAlarms
        ?`<div class="mobile-wake-heading"><span>WAKE UP</span><button class="mobile-alarm ${enabled?'is-on':''}" data-mobile-alarm aria-label="${enabled?'Disable':'Enable'} Wake Up alarm" aria-pressed="${enabled}" ${alarmBusy?'disabled':''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7.5v5l2.5 1.6M6.2 4.2 3.8 6.6M17.8 4.2l2.4 2.4"/><circle cx="12" cy="13" r="6.5"/></svg></button></div><input aria-label="Wake Up" class="mobile-clock mobile-wake ${enabled?'is-on':''}" type="time" lang="en-GB" step="60" value="${esc(wake)}" ${card.wakeEpoch==null?'disabled':''}>`
        :`<div class="mobile-wake-heading"><span>WAKE UP</span></div><div class="mobile-clock">${esc(wake||'—')}</div>`;
      body=`<div class="mobile-duty-route">${route}</div><div class="mobile-duty-times"><span>Rep: ${esc(card.report||'—')}</span><span>End: ${esc(card.end||'—')}</span></div><div class="mobile-duty-totals"><span>Credit: ${esc(card.creditAvailable?formatDuration(card.creditMinutes):'—')}</span><span>Duty: ${esc(card.dutyMinutes==null?'—':formatDuration(card.dutyMinutes))}</span></div>${card.crew?`<div class="mobile-duty-crew">${esc(card.crew)}</div>`:''}<div class="mobile-clock-label">${esc(card.label.toUpperCase())}</div><div class="mobile-clock">${esc(card.leave||'—')}</div>${wakeControl}`;
    }
    sheet.innerHTML=`<div class="mobile-briefing-content"><div class="mobile-briefing-date">${esc(dateTitle)}</div>${body}<div role="status" class="mobile-briefing-status">${esc(lastError)}</div></div>`;
    fit();
  }
  function close(){offset=null;if(sheet)sheet.hidden=true;document.querySelectorAll('[data-mobile-day]').forEach(b=>b.setAttribute('aria-expanded','false'))}
  function toggle(day,swipe=false){
    if(offset===day){close();return}
    offset=day;window.scrollTo({top:0,left:0,behavior:'instant'});sheet.hidden=false;
    document.querySelectorAll('[data-mobile-day]').forEach(b=>b.setAttribute('aria-expanded',String(Number(b.dataset.mobileDay)===day)));
    refresh();draw();
    if(swipe&&!matchMedia('(prefers-reduced-motion: reduce)').matches){const content=sheet.querySelector('.mobile-briefing-content');content?.animate([{opacity:.6,transform:`translateX(${day?'35':'-35'}%)`},{opacity:1,transform:'translateX(0)'}],{duration:420,easing:'ease-out'})}
  }
  async function status(){
    const s=await plugin().rosterAlarmStatus();nativeAlarms=s.alarms||[];
    let badge=document.querySelector('[data-mobile-alarm-status]');
    const original=document.querySelector('[data-roster-alarm]');
    if(!badge&&original){badge=document.createElement('span');badge.className='roster-alarm-btn';badge.dataset.mobileAlarmStatus='';badge.setAttribute('aria-label','Alarm status');badge.innerHTML=original.innerHTML;original.after(badge)}
    const upcoming=nativeAlarms.filter(a=>a.epochMs>Date.now()).sort((a,b)=>a.epochMs-b.epochMs);
    if(badge){badge.dataset.alarmSet=upcoming.length?'1':'0';badge.classList.toggle('has-alarms',!!upcoming.length);badge.querySelector('[data-alarm-next]').textContent=upcoming.length?systemClock(upcoming[0].epochMs):'Not Set'}
    draw();return s;
  }
  async function setAlarm(card,on,epoch=wakeEpoch(card),manual=!!preference(card).manual){
    if(on&&(!Number.isFinite(epoch)||epoch<=Date.now()))throw Error('Choose a future Wake Up time.');
    await plugin().scheduleRosterAlarms({partial:true,cancelIds:[card.alarmId],alarms:on?[{id:card.alarmId,epochMs:epoch,title:'NexA · Wake Up',symbol:'alarm',tint:'orange',dutyId:card.dutyId}]:[]});
    const data=stored();data.mobile||={};data.mobile[card.alarmId]={...preference(card),enabled:on,epochMs:epoch,manual};save(data);
    lastError='';await status();
  }
  function install(){
    document.documentElement.classList.add('mobile-briefing-enabled');
    const today=document.querySelector('.nav [data-view="todayView"]');
    today.dataset.mobileDay='0';today.removeAttribute('data-view');today.setAttribute('aria-expanded','false');
    today.querySelector('span')?.remove();
    today.setAttribute('aria-label','Open Today');
    today.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 17h20M4 14l6 1 7-8 2 1-4 9M9 17l-2 4m11-4 2 4"/></svg>';
    sheet=document.createElement('div');sheet.id='mobileBriefingSheet';sheet.hidden=true;sheet.setAttribute('role','dialog');sheet.setAttribute('aria-label','Duty briefing');document.body.append(sheet);
    document.addEventListener('click',e=>{
      const day=e.target.closest('[data-mobile-day]');if(day){toggle(Number(day.dataset.mobileDay));return}
      const entry=e.target.closest('[data-mobile-entry]');if(entry){const id=entry.dataset.mobileEntry;close();openEntry(id);return}
      if(supportsAlarms&&e.target.closest('[data-mobile-alarm]')){const card=current();busy=true;draw();run(async()=>{try{await setAlarm(card,!active(card))}finally{busy=false;draw()}});return}
      if(e.target.closest('.nav button'))close();
    });
    sheet.addEventListener('change',e=>{
      if(!supportsAlarms||!e.target.matches('.mobile-wake'))return;
      const card=current(),value=e.target.value;if(!/^\d{2}:\d{2}$/.test(value))return;
      const d=new Date(wakeEpoch(card)||card.wakeEpoch);const [h,m]=value.split(':').map(Number);d.setHours(h,m,0,0);
      if(d.getHours()!==h||d.getMinutes()!==m){draw();sheet.querySelector('[role=status]').textContent='This time does not exist on this date.';return}
      run(async()=>{if(active(card))await setAlarm(card,true,d.getTime(),true);else{const data=stored();data.mobile||={};data.mobile[card.alarmId]={...preference(card),epochMs:d.getTime(),manual:true};save(data);draw()}});
    });
    let swipeStart=null;
    const swipeContent=()=>sheet.querySelector('.mobile-briefing-content');
    sheet.addEventListener('touchstart',e=>{const touch=e.touches[0];swipeStart=touch?{x:touch.clientX,y:touch.clientY,dx:0,dy:0}:null},{passive:true});
    sheet.addEventListener('touchmove',e=>{
      if(!swipeStart)return;
      const touch=e.touches[0];if(!touch)return;
      swipeStart.dx=touch.clientX-swipeStart.x;swipeStart.dy=touch.clientY-swipeStart.y;
      if(Math.abs(swipeStart.dx)<=Math.abs(swipeStart.dy)||offset===0&&swipeStart.dx>0||offset===1&&swipeStart.dx<0)return;
      const content=swipeContent();if(content){content.style.transition='none';content.style.translate=`${swipeStart.dx}px 0`}
    },{passive:true});
    sheet.addEventListener('touchend',e=>{
      if(!swipeStart)return;
      const touch=e.changedTouches[0],dx=touch?touch.clientX-swipeStart.x:swipeStart.dx,dy=touch?touch.clientY-swipeStart.y:swipeStart.dy;
      swipeStart=null;
      const content=swipeContent();if(!content)return;
      const next=offset===0&&dx<0?1:offset===1&&dx>0?0:null;
      if(next===null||Math.abs(dx)<70||Math.abs(dx)<=Math.abs(dy)){content.style.transition='translate 240ms ease-out';content.style.translate='';return}
      content.style.transition='translate 280ms ease-out';content.style.translate=`${dx<0?'-100%':'100%'} 0`;
      setTimeout(()=>{if(offset!==1-next)return;toggle(next,true)},280);
    },{passive:true});
    window.addEventListener('resize',fit,{passive:true});
    window.addEventListener('pilotlog-native-resume',()=>{notificationSignature='';refresh();run(status)});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
    const midnight=()=>{const next=new Date();next.setHours(24,0,0,0);setTimeout(()=>{refresh();midnight()},Math.max(1000,next.getTime()-Date.now()))};midnight();
    run(status);
  }
  function refresh(){
    const next=snapshot();
    const key=[next.version,briefingCalendarDate(),Intl.DateTimeFormat().resolvedOptions().timeZone].join('/');
    if(key!==version){
      version=key;groups=next.groups();options=next.options;daily.clear();
      cards=groups.filter(g=>!g.start||stamp(g.date,g.start)>=new Date(new Date().setHours(0,0,0,0)).getTime()).map(g=>mobileDutyCard([g],{...options,date:g.date}));
    }
    if(supportsAlarms){
      const notices=cards.filter(c=>c.dutyId&&c.leaveEpoch>Date.now()).map(c=>({id:`leave:${c.dutyId}`,epochMs:c.leaveEpoch,title:'NexA',body:c.place==='hotel'?'Time to leave hotel':'Time to leave home'}));
      const signature=JSON.stringify(notices);
      if(signature!==notificationSignature)run(async()=>{if(signature===notificationSignature)return;await plugin().syncLeaveNotifications({notifications:notices});notificationSignature=signature});
      run(async()=>{
        await status();
        for(const card of cards){
          const p=preference(card);
          if(p.enabled&&!p.manual&&active(card)&&card.wakeEpoch>Date.now()&&p.epochMs!==card.wakeEpoch)await setAlarm(card,true,card.wakeEpoch,false);
        }
        const live=new Set(groups.map(g=>g.items?.[0]?.id||g.entryId||g.dutyId).filter(Boolean).map(id=>uuidFromSeed(`nexa-alarm:${id}`)));
        const data=stored(),owned=Object.keys(data.mobile||{}),removed=owned.filter(id=>!live.has(id));
        if(removed.length){await plugin().scheduleRosterAlarms({partial:true,cancelIds:removed,alarms:[]});for(const id of removed)delete data.mobile[id];save(data);await status()}
      });
    }
    draw();
  }
  return {install,refresh,close};
}
