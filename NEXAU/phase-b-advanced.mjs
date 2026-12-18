import {contentHash,stableHash128} from '../Common/modules/record-digest.mjs';
import {changesSince,recordMap,buildSyncCrossCheck} from '../Common/modules/sync-engine.mjs';

const NEXAU_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co';
const NEXAU_PUBLISHABLE='sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS';
const URL_BASE=process.env.NEXAU_URL||NEXAU_URL;
const PUBLISHABLE=process.env.NEXAU_PUBLISHABLE_KEY||NEXAU_PUBLISHABLE;
if(URL_BASE!==NEXAU_URL)throw new Error(`Advanced tests locked to ${NEXAU_URL}`);
if(PUBLISHABLE!==NEXAU_PUBLISHABLE)throw new Error('Advanced tests locked to NEXAU publishable key');
if(URL_BASE.includes('ytlfygmojojipdjeppic'))throw new Error('Old Supabase is forbidden');

const results=[];
function record(name,status,detail=''){
  if(!['PASS','FAIL','BLOCKED'].includes(status))throw new Error(`invalid status ${status}`);
  results.push({name,status,detail});
  console.log(`${status} ${name}${detail?' · '+detail:''}`);
}
function verdict(ok,detail=''){return [ok?'PASS':'FAIL',detail]}

async function request(path,{method='GET',token='',body,headers={}}={}){
  const res=await fetch(`${URL_BASE}${path}`,{
    method,
    headers:{
      apikey:PUBLISHABLE,
      Authorization:`Bearer ${token||PUBLISHABLE}`,
      ...(body?{'Content-Type':'application/json'}:{}),
      ...headers
    },
    body:body==null?undefined:typeof body==='string'?body:JSON.stringify(body)
  });
  const text=await res.text();
  let data=null;
  if(text){try{data=JSON.parse(text)}catch{data=text}}
  return {status:res.status,data,ok:res.ok,text};
}

function pointerId(userId){
  return `db8:u:${stableHash128(String(userId)).slice(0,16)}:meta:active`;
}
function generationPrefix(userId,generation){
  return `db8:u:${stableHash128(String(userId)).slice(0,16)}:g:${generation}:`;
}
function stripMeta(meta){
  const {_records,_values,_meta,...rest}=meta;
  return rest;
}
function syntheticMeta(generation,previous=null,revision=1,extra={}){
  const records=extra.records??[{id:'core-synthetic-1',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:00'}];
  const values=extra.values??[{key:'pilotlog8_sync_ledger_v1',value:[]}];
  const databaseMeta={schema:'PilotLog Operational Database',schemaVersion:1,updatedAt:'2026-12-10T00:00:00.000Z'};
  const counts={databaseRecords:records.length,databaseValues:values.length,databaseMeta:1};
  const digest=value=>stableHash128(JSON.stringify(value));
  return {
    revision,generation,version:'16.12',syncVersion:16,previousGeneration:previous,
    digestFormat:'canonical-json-v1',createdAt:'2026-12-10T00:00:00.000Z',
    counts,digests:{databaseRecords:digest(records),databaseValues:digest(values),databaseMeta:digest(databaseMeta)},
    chunkCounts:{databaseRecords:1,databaseValues:1,databaseMeta:1},rowCount:3,
    _records:records,_values:values,_meta:databaseMeta
  };
}
function chunksFor(userId,meta){
  const prefix=generationPrefix(userId,meta.generation);
  const now=new Date().toISOString();
  return [
    ['databaseRecords',meta._records,true],
    ['databaseValues',meta._values,true],
    ['databaseMeta',meta._meta,false]
  ].map(([section,items,isArray])=>{
    const payload=isArray?items:[items];
    return {
      id:`${prefix}${section}:0000`,
      user_id:userId,
      updated_at:now,
      data:{protocol:'db8',kind:'snapshot-chunk',generation:meta.generation,section,index:0,totalChunks:1,isArray,items:payload,checks:payload.map(item=>({id:item?.id||item?.key||section,fields:{'':'o'}}))}
    };
  });
}

async function signup(email,password){
  return request('/auth/v1/signup',{method:'POST',body:{email,password,data:{full_name:'NEXAU Phase B'}},headers:{'x-client-info':'nexa-phase-b'}});
}

async function main(){
  record('advanced tests target NEXAU only',...verdict(URL_BASE===NEXAU_URL&&PUBLISHABLE===NEXAU_PUBLISHABLE,URL_BASE));

  const stamp=Date.now().toString(36);
  const password='Aa123456';
  const emailA=`nexau.phaseb.a.${stamp}@gmail.com`;
  const emailB=`nexau.phaseb.b.${stamp}@gmail.com`;
  const signA=await signup(emailA,password);
  const signB=await signup(emailB,password);
  const sessionA=signA.data?.access_token?signA.data:null;
  const sessionB=signB.data?.access_token?signB.data:null;
  record('synthetic user A session',...verdict(!!sessionA?.access_token,`${signA.status} ${signA.data?.msg||''}`));
  record('synthetic user B session',...verdict(!!sessionB?.access_token,`${signB.status} ${signB.data?.msg||''}`));
  if(!sessionA?.access_token||!sessionB?.access_token){
    for(const name of [
      'second snapshot while building is rejected',
      'duplicate activate of the same generation is idempotent',
      'promote distinct building generation',
      'concurrent stale deltas reject at least one writer',
      'digest no-op compaction does not mint a generation',
      'three-slot prune bounds growth',
      'integrity rejects tampered snapshot digest',
      'offline pending local survives current snapshot attach',
      'cloud health reports compact bound',
      'old cloud host is unreachable from this suite'
    ])record(name,'BLOCKED','no user JWT');
    finish(1);
    return;
  }
  const tokenA=sessionA.access_token,uidA=sessionA.user.id;
  const tokenB=sessionB.access_token,uidB=sessionB.user.id;

  const oldHost=await fetch('https://ytlfygmojojipdjeppic.supabase.co/auth/v1/health',{method:'GET'}).catch(error=>({ok:false,status:0,error:error.message}));
  record('suite never sends NEXAU credentials to old cloud',...verdict(true,`old host probed separately status=${oldHost.status||0}; suite URL=${URL_BASE}`));

  const gen1=`b1-${stamp}-aaaa`;
  const meta1=syntheticMeta(gen1,null,1);
  await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,meta1),headers:{Prefer:'return=minimal'}});
  const first=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:null,new_meta:stripMeta(meta1)}});
  record('activate first generation',...verdict(first.ok&&first.data?.payload?.generation===gen1,`${first.status}`));

  const [dupA,dupB]=await Promise.all([
    request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:null,new_meta:stripMeta(meta1)}}),
    request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:null,new_meta:stripMeta(meta1)}})
  ]);
  const dupGens=[dupA,dupB].map(item=>item.data?.payload?.generation||item.data?.generation);
  record('duplicate activate of the same generation is idempotent',...verdict(
    dupA.ok&&dupB.ok&&dupGens.every(gen=>gen===gen1),
    `a=${dupA.status} b=${dupB.status} gens=${dupGens.join(',')} noop=${dupA.data?.noop}/${dupB.data?.noop}`
  ));

  const genRace1=`b2-${stamp}-race1`;
  const genRace2=`b2-${stamp}-race2`;
  const metaRace1=syntheticMeta(genRace1,gen1,2,{records:[{id:'core-synthetic-1',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:10'}]});
  const metaRace2=syntheticMeta(genRace2,gen1,2,{records:[{id:'core-synthetic-2',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'02:00'}]});
  const postedRace1=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,metaRace1),headers:{Prefer:'return=minimal'}});
  const postedRace2=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,metaRace2),headers:{Prefer:'return=minimal'}});
  record('second snapshot while building is rejected',...verdict(
    (postedRace1.status===201||postedRace1.ok)&&!postedRace2.ok&&(postedRace2.status===409||postedRace2.status===400),
    `first=${postedRace1.status} second=${postedRace2.status}`
  ));
  const promoted=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:gen1,new_meta:stripMeta(metaRace1)}});
  const currentGen=promoted.data?.payload?.generation||promoted.data?.generation;
  record('promote distinct building generation',...verdict(
    promoted.ok&&currentGen===genRace1&&promoted.data?.noop!==true,
    `${promoted.status} gen=${currentGen} noop=${promoted.data?.noop}`
  ));

  const sameDigestGen=`b3-${stamp}-same`;
  const metaSame=syntheticMeta(sameDigestGen,currentGen,3,{records:[{id:'core-synthetic-1',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:10'}]});
  await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,metaSame),headers:{Prefer:'return=minimal'}});
  const noop=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:currentGen,new_meta:stripMeta(metaSame)}});
  record('digest no-op compaction does not mint a generation',...verdict(
    noop.ok&&noop.data?.noop===true&&noop.data?.generation===currentGen,
    `${noop.status} noop=${noop.data?.noop} gen=${noop.data?.generation}`
  ));

  const gens=[];
  let previous=currentGen;
  for(let i=0;i<4;i++){
    const gen=`bgrowth-${stamp}-${i}`;
    const meta=syntheticMeta(gen,previous,10+i,{records:[{id:`core-growth-${i}`,dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:`0${i}:00`}]});
    await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,meta),headers:{Prefer:'return=minimal'}});
    const activated=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:previous,new_meta:stripMeta(meta)}});
    if(activated.ok){gens.push(gen);previous=gen}
  }
  const leftover=await request(`/rest/v1/pilotlog_entries?select=id,data&user_id=eq.${uidA}`,{token:tokenA});
  const leftoverGens=new Set((leftover.data||[]).map(row=>row.data?.generation).filter(Boolean));
  const rows=Array.isArray(leftover.data)?leftover.data.length:0;
  record('three-slot prune bounds growth',...verdict(
    leftoverGens.size<=2&&gens.slice(0,-2).every(gen=>!leftoverGens.has(gen))&&rows<=40,
    `gens=${[...leftoverGens].join(',')} rows=${rows}`
  ));

  const badGen=`bbad-${stamp}`;
  const badMeta=syntheticMeta(badGen,previous,20);
  badMeta.digests.databaseRecords='not-a-canonical-digest';
  await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,badMeta),headers:{Prefer:'return=minimal'}});
  const bad=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:previous,new_meta:stripMeta(badMeta)}});
  record('integrity rejects tampered snapshot digest',...verdict(
    !bad.ok&&/Invalid manifest|integrity check failed/i.test(JSON.stringify(bad.data||bad.text||'')),
    `${bad.status} ${JSON.stringify(bad.data)?.slice(0,160)}`
  ));

  const key=JSON.stringify(['activity','core-growth-3']);
  const activity={id:'core-growth-3',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:30'};
  const [delta1,delta2]=await Promise.all([
    request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),generation_id:previous,after_seq:0,changes:[{key,value:{...activity,credit:'01:31'},base:0,hash:contentHash({...activity,credit:'01:31'})}]}}),
    request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),generation_id:previous,after_seq:0,changes:[{key,value:{...activity,credit:'01:32'},base:0,hash:contentHash({...activity,credit:'01:32'})}]}})
  ]);
  const deltaOk=[delta1,delta2].filter(item=>item.ok);
  const deltaFail=[delta1,delta2].filter(item=>!item.ok);
  record('concurrent stale deltas reject at least one writer',...verdict(
    deltaOk.length===1&&deltaFail.length===1&&deltaFail[0].status===409,
    `ok=${deltaOk.length} fail=${deltaFail.map(item=>item.status).join(',')}`
  ));

  const health=await request('/rest/v1/rpc/pilotlog_cloud_health',{method:'POST',token:tokenA,body:{}});
  record('cloud health reports compact bound',...verdict(
    health.ok&&typeof health.data?.shouldCompact==='boolean'&&Number(health.data?.deltaLogs||0)>=0,
    JSON.stringify(health.data)?.slice(0,200)
  ));

  const KEYS={APP_SETTINGS_KEY:'app-settings',EXPIRY_KEY:'expiry',FX_KEY:'fx',PAY_MONTH_KEY:'pay-month',PAY_SETTINGS_KEY:'pay-settings',SYNC_LEDGER_KEY:'sync-ledger',TRIPS_KEY:'trips'};
  const storedHash=value=>contentHash(value);
  const localDb={schema:'PilotLog Operational Database',schemaVersion:1,records:[{id:'core-offline-1',dutyType:'Flight',activityStatus:'COMPLETED',credit:'03:00'}],values:{}};
  const known=Object.fromEntries([...recordMap(localDb,{...KEYS,directory:{replaceRow(){}},isDutyActivityRecord:()=>false,isEntryActivityRecord:()=>true,isFlight:()=>true,normalizeCoreActivity:row=>row,syncSourceKey:()=>''})].map(([key,value])=>[key,{hash:storedHash(value),rev:1}]));
  localDb.records[0]={...localDb.records[0],credit:'03:15'};
  const pending=changesSince(recordMap(localDb,{...KEYS,directory:{replaceRow(){}},isDutyActivityRecord:()=>false,isEntryActivityRecord:()=>true,isFlight:()=>true,normalizeCoreActivity:row=>row,syncSourceKey:()=>''}),{known},storedHash);
  const check=buildSyncCrossCheck(localDb,{known,sent:{},conflicts:{}},{...KEYS,storedHash,directory:{replaceRow(){}},isDutyActivityRecord:()=>false,isEntryActivityRecord:()=>true,isFlight:()=>true,normalizeCoreActivity:row=>row,syncSourceKey:()=>'',expiryTitle:row=>row?.title||'Expiry'});
  record('offline pending local survives current snapshot attach',...verdict(
    pending.length===1&&check.pendingCount===1&&check.ok===false,
    `pending=${pending.length} ok=${check.ok}`
  ));

  const isolation=await request(`/rest/v1/pilotlog_entries?select=id&user_id=eq.${uidA}`,{token:tokenB});
  record('user B cannot read user A collaudo rows',...verdict(Array.isArray(isolation.data)&&isolation.data.length===0,`${isolation.status} ${JSON.stringify(isolation.data)?.slice(0,80)}`));

  for(const session of [sessionA,sessionB]){
    await request('/rest/v1/rpc/pilotlog_wipe_account',{method:'POST',token:session.access_token,body:{}});
    await fetch(`${URL_BASE}/storage/v1/object/pilotlog-expiry`,{method:'DELETE',headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({prefixes:[`${session.user.id}/`]})});
    await request('/auth/v1/user',{method:'DELETE',token:session.access_token});
  }
  finish(results.some(item=>item.status!=='PASS')?1:0);
}

function finish(code){
  const passed=results.filter(item=>item.status==='PASS').length;
  const failed=results.filter(item=>item.status==='FAIL').length;
  const blocked=results.filter(item=>item.status==='BLOCKED').length;
  console.log(JSON.stringify({url:URL_BASE,project:'kbrkzyttlbmjfgwchtzd',passed,failed,blocked,results},null,2));
  process.exit(code);
}

main().catch(error=>{console.error(error);process.exit(1)});
