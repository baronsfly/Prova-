import {normalizeStoredTrip} from './universal-payroll.mjs';

export function reviewRecordConflict(kind,id,local,central,deps){
  function describe(row){
    if(!row)return 'Absent';
    if(kind==='activity')return [row.date,row.flightNo||row.dutyType,row.dep,row.arr].filter(Boolean).join(' · ');
    if(kind===deps.TRIPS_KEY){const trip=normalizeStoredTrip(row);return [trip.name||'Trip',trip.start,trip.end].filter(Boolean).join(' · ')}
    if(kind===deps.EXPIRY_KEY)return [deps.expiryTitle(row),row.expiry].filter(Boolean).join(' · ');
    if(kind===deps.APP_SETTINGS_KEY)return 'Account settings';
    if(kind===deps.PAY_SETTINGS_KEY)return 'Payroll settings';
    return [kind===deps.FX_KEY?'Exchange rate':kind===deps.PAY_MONTH_KEY?'Payroll month':'Record',id].join(' · ');
  }
  const heading=describe(local||central);
  const dialog=deps.$('tripConflictDialog');
  const warning='Using this device will overwrite the cloud version.';
  if(!dialog?.showModal){
    if(typeof document==='undefined'||typeof document.createElement!=='function'||typeof document.body?.append!=='function'){
      return Promise.resolve('later');
    }
    const fallback=document.createElement('dialog');
    fallback.setAttribute('aria-label','Review conflicting versions');
    const form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('h3');
    title.textContent='Review conflicting versions';
    const detail=document.createElement('p');
    detail.textContent=`${heading}\n${warning}`;
    detail.style.whiteSpace='pre-wrap';
    const actions=document.createElement('div');
    actions.className='actions';
    for(const [value,label] of [['later','Decide later'],['local','Use this device'],['central','Use cloud']]){
      const button=document.createElement('button');
      button.value=value;
      button.textContent=label;
      button.className=value==='central'?'primary':'secondary';
      actions.append(button);
    }
    form.append(title,detail,actions);
    fallback.append(form);
    fallback.returnValue='later';
    document.body.append(fallback);
    if(typeof fallback.showModal!=='function'){
      fallback.remove();
      return Promise.resolve('later');
    }
    return new Promise(resolve=>{
      fallback.addEventListener('close',()=>{
        const choice=fallback.returnValue||'later';
        fallback.remove();
        resolve(choice);
      },{once:true});
      fallback.showModal();
    });
  }
  deps.$('tripConflictId').textContent=heading;
  const cells=deps.$('tripConflictComparison');
  cells.replaceChildren();
  const keys=Object.keys({...central,...local}).filter(key=>!['id','_syncRev','_updatedAt'].includes(key)&&deps.contentHash(local?.[key])!==deps.contentHash(central?.[key]));
  for(const [label,row] of [['This device',local],['Cloud',central]]){
    const section=document.createElement('section');
    const title=document.createElement('b');
    title.textContent=label;
    section.append(title);
    const summary=document.createElement('p');
    summary.textContent=describe(row);
    section.append(summary);
    for(const key of keys){
      const line=document.createElement('div');
      const value=row?.[key];
      line.textContent=key+': '+(value==null?'—':/photoData/i.test(key)?'Attachment present':typeof value==='object'?JSON.stringify(value):String(value));
      section.append(line);
    }
    cells.append(section);
  }
  dialog.returnValue='later';
  return new Promise(resolve=>{
    dialog.addEventListener('close',()=>resolve(dialog.returnValue||'later'),{once:true});
    dialog.showModal();
  });
}

export function drawSyncState(deps){
  const signed=deps.cloudStoredSession();
  const last=localStorage.getItem('pilotlog7_last_cloud_sync');
  const dirty=localStorage.getItem(deps.CLOUD_DIRTY_KEY)==='1';
  const failed=localStorage.getItem('pilotlog7_sync_failure_16');
  const crossCheck=deps.getCrossCheck();
  const unverified=deps.legacyDirty()&&!deps.getDatabase()?.replica162&&deps.bootKnown()&&!deps.changesSince(deps.recordMap(deps.getDatabase()),{known:deps.bootKnown()}).length;
  const review=failed?.includes('both copies retained. Use Sync Now to review.')&&Object.keys(deps.getDatabase()?.replica162?.conflicts||{}).length;
  const needsCheck=!crossCheck.ok&&crossCheck.summary;
  const state=review?'pending':failed?'error':needsCheck||dirty&&!unverified?'pending':'ok';
  const title=review
    ?`Sync now to review ${review} unresolved record(s)`
    :failed
      ?'Sync failed — Local data protected'
      :needsCheck
        ?crossCheck.summary
        :unverified
          ?'Checking previous sync'
          :dirty
            ?'Local changes pending'
            :last
              ?'Database synchronized'
              :'Awaiting first sync';
  for(const id of ['cloudStatus','syncState']){
    const el=deps.$(id);
    if(!el)continue;
    el.dataset.state=state;
    el.textContent=[signed?'':'Not signed in',title,review?'':failed,last?'Last successful sync '+new Date(last).toLocaleString('en-GB'):''].filter(Boolean).join(' · ');
  }
  const log=deps.$('syncLog');
  if(log)log.textContent=deps.syncHistory().slice().reverse().map(entry=>new Date(entry.date).toLocaleString('en-GB')+' · '+entry.reason+' · '+(entry.ms/1000).toFixed(1)+' s · '+(entry.error||entry.result)).join('\n');
}
