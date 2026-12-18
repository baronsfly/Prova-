import {contentHash,stableHash128} from '../Common/modules/record-digest.mjs';

const NEXAU_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co';
const NEXAU_PUBLISHABLE='sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS';
const URL_BASE=process.env.NEXAU_URL||NEXAU_URL;
const PUBLISHABLE=process.env.NEXAU_PUBLISHABLE_KEY||NEXAU_PUBLISHABLE;
if(URL_BASE!==NEXAU_URL)throw new Error(`Live tests locked to ${NEXAU_URL}`);
if(PUBLISHABLE!==NEXAU_PUBLISHABLE)throw new Error('Live tests locked to NEXAU publishable key');

const results=[];
function record(name,status,detail=''){
  if(!['PASS','FAIL','BLOCKED'].includes(status))throw new Error(`invalid status ${status}`);
  results.push({name,status,detail});
  console.log(`${status} ${name}${detail?' · '+detail:''}`);
}
function verdict(ok,detail=''){
  return [ok?'PASS':'FAIL',detail];
}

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
  return {status:res.status,data,ok:res.ok};
}

function pointerId(userId){
  return `db8:u:${stableHash128(String(userId)).slice(0,16)}:meta:active`;
}
function generationPrefix(userId,generation){
  return `db8:u:${stableHash128(String(userId)).slice(0,16)}:g:${generation}:`;
}

function syntheticMeta(generation,previous=null,revision=1,extra={}){
  const records=extra.records??[{id:'core-synthetic-1',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:00'}];
  const values=extra.values??[{key:'pilotlog8_sync_ledger_v1',value:[{eventId:'tomb-1',action:'delete',collection:'activities',recordId:'gone-id',at:'2026-12-10T00:00:00.000Z'}]}];
  const databaseMeta={schema:'PilotLog Operational Database',schemaVersion:1,updatedAt:'2026-12-10T00:00:00.000Z'};
  const counts={databaseRecords:records.length,databaseValues:values.length,databaseMeta:1};
  const chunkCounts={databaseRecords:1,databaseValues:1,databaseMeta:1};
  const digest=value=>stableHash128(JSON.stringify(value));
  return {
    revision,generation,version:'16.12',syncVersion:16,previousGeneration:previous,
    digestFormat:'canonical-json-v1',createdAt:'2026-12-10T00:00:00.000Z',
    counts,
    digests:{databaseRecords:digest(records),databaseValues:digest(values),databaseMeta:digest(databaseMeta)},
    chunkCounts,rowCount:3,
    _records:records,_values:values,_meta:databaseMeta
  };
}

function chunksFor(userId,meta){
  const prefix=generationPrefix(userId,meta.generation);
  const now=new Date().toISOString();
  const sections=[
    ['databaseRecords',meta._records,true],
    ['databaseValues',meta._values,true],
    ['databaseMeta',meta._meta,false]
  ];
  return sections.map(([section,items,isArray])=>{
    const payload=isArray?items:[items];
    return {
      id:`${prefix}${section}:0000`,
      user_id:userId,
      updated_at:now,
      data:{protocol:'db8',kind:'snapshot-chunk',generation:meta.generation,section,index:0,totalChunks:1,isArray,items:payload,checks:payload.map(item=>({id:item?.id||item?.key||section,fields:{'':'o'}}))}
    };
  });
}

function stripMeta(meta){
  const {_records,_values,_meta,...rest}=meta;
  return rest;
}

async function passwordGrant(email,password){
  return request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},headers:{'x-client-info':'nexa-phase-a'}});
}

async function signup(email,password){
  return request('/auth/v1/signup',{method:'POST',body:{email,password,data:{full_name:'NEXAU Phase A'}},headers:{'x-client-info':'nexa-phase-a'}});
}

function sessionDetail(sign,grant){
  return JSON.stringify({
    signupStatus:sign.status,
    signupMsg:sign.data?.msg||sign.data?.message||sign.data?.error_description||null,
    signupCode:sign.data?.code||sign.data?.error_code||null,
    hasToken:!!(sign.data?.access_token||grant?.data?.access_token),
    confirmedAt:sign.data?.user?.email_confirmed_at||sign.data?.email_confirmed_at||grant?.data?.user?.email_confirmed_at||null,
    grantStatus:grant?.status||null,
    grantMsg:grant?.data?.msg||grant?.data?.error_description||grant?.data?.message||null
  });
}

function hiddenPrivateBucket(res,info){
  const code=info?.code||info?.error||'';
  return res.status===401||res.status===403||res.status===400||res.status===404||code==='NoSuchBucket';
}

async function main(){
  record('live tests target NEXAU only',...verdict(
    URL_BASE===NEXAU_URL&&PUBLISHABLE===NEXAU_PUBLISHABLE&&!URL_BASE.includes('ytlfygmojojipdjeppic'),
    URL_BASE
  ));

  const stamp=Date.now().toString(36);
  const password='Aa123456';
  const emailA=`nexau.phasea.a.${stamp}@gmail.com`;
  const emailB=`nexau.phasea.b.${stamp}@gmail.com`;

  const anonTable=await request('/rest/v1/pilotlog_entries?select=id&limit=1');
  record('anon cannot read entries',...verdict(
    anonTable.status===401||anonTable.status===403||(Array.isArray(anonTable.data)&&anonTable.data.length===0),
    `${anonTable.status} ${anonTable.data?.code||''} ${anonTable.data?.message||''}`.trim()
  ));

  const probeAnon=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',body:{pointer_id:'x',generation_id:null,after_seq:0,changes:[],probe:true}});
  record('probe without user JWT rejected',...verdict(
    probeAnon.status===401||probeAnon.status===403,
    `${probeAnon.status} ${probeAnon.data?.code||''} ${probeAnon.data?.message||''}`.trim()
  ));

  const pruneAnon=await request('/rest/v1/rpc/pilotlog_prune_generations',{method:'POST',body:{uid:'00000000-0000-0000-0000-000000000000',keep_current:'x'}});
  record('prune helper is not executable anonymously',...verdict(
    pruneAnon.status===401||pruneAnon.status===403||pruneAnon.status===404||pruneAnon.data?.code==='PGRST202',
    `${pruneAnon.status} ${pruneAnon.data?.code||''} ${pruneAnon.data?.message||''}`.trim()
  ));

  const expiryAnon=await fetch(`${URL_BASE}/storage/v1/bucket/pilotlog-expiry`,{headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${PUBLISHABLE}`}});
  const payslipAnon=await fetch(`${URL_BASE}/storage/v1/bucket/pilotlog-payslips`,{headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${PUBLISHABLE}`}});
  const expiryAnonInfo=await expiryAnon.json().catch(()=>({}));
  const payslipAnonInfo=await payslipAnon.json().catch(()=>({}));
  record('private expiry bucket hidden from anon',...verdict(
    hiddenPrivateBucket(expiryAnon,expiryAnonInfo),
    `${expiryAnon.status} ${JSON.stringify(expiryAnonInfo).slice(0,180)}`
  ));
  record('private payslips bucket hidden from anon',...verdict(
    hiddenPrivateBucket(payslipAnon,payslipAnonInfo),
    `${payslipAnon.status} ${JSON.stringify(payslipAnonInfo).slice(0,180)}`
  ));

  const signA=await signup(emailA,password);
  const signB=await signup(emailB,password);
  let sessionA=signA.data?.access_token?signA.data:null;
  let sessionB=signB.data?.access_token?signB.data:null;
  let grantA=null,grantB=null;
  if(!sessionA){
    grantA=await passwordGrant(emailA,password);
    if(grantA.ok)sessionA=grantA.data;
  }
  if(!sessionB){
    grantB=await passwordGrant(emailB,password);
    if(grantB.ok)sessionB=grantB.data;
  }
  record('synthetic user A session',...verdict(!!sessionA?.access_token,sessionDetail(signA,grantA)));
  record('synthetic user B session',...verdict(!!sessionB?.access_token,sessionDetail(signB,grantB)));
  if(!sessionA?.access_token||!sessionB?.access_token){
    const blocked='no user JWT after Authentication. Universal not connected.';
    for(const name of [
      'probe protocol 162',
      'user A uploads snapshot chunks',
      'user A cannot insert as user B',
      'activate first generation',
      'identical digest activate is a no-op for the client',
      'active-meta readable by owner',
      'user B cannot read user A pointer',
      'delta writes opaque activity JSON',
      'REST cannot insert delta heads',
      'identical delta is idempotent',
      'tombstone null value accepted',
      'stale base rejected',
      'FX head is unique current row',
      'current and previous generations kept',
      'generation older than previous pruned',
      'expiry object stored for owner',
      'user B cannot read user A expiry object',
      'owner can read expiry object'
    ])record(name,'BLOCKED',blocked);
    const passed=results.filter(item=>item.status==='PASS').length;
    const failed=results.filter(item=>item.status==='FAIL').length;
    const blockedCount=results.filter(item=>item.status==='BLOCKED').length;
    console.log(JSON.stringify({url:URL_BASE,project:'kbrkzyttlbmjfgwchtzd',passed,failed,blocked:blockedCount,results},null,2));
    process.exit(1);
  }
  const tokenA=sessionA.access_token;
  const tokenB=sessionB.access_token;
  const uidA=sessionA.user?.id;
  const uidB=sessionB.user?.id;

  const probeA=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),generation_id:null,after_seq:0,changes:[],probe:true}});
  record('probe protocol 162',...verdict(probeA.data?.protocol===162,JSON.stringify(probeA.data)));

  const gen1=`r1-${stamp}-aaaa`;
  const meta1=syntheticMeta(gen1,null,1);
  const posted=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,meta1),headers:{Prefer:'return=minimal'}});
  record('user A uploads snapshot chunks',...verdict(
    posted.status===201||posted.status===200||posted.ok,
    `${posted.status} ${JSON.stringify(posted.data)?.slice(0,180)}`
  ));

  const forged=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:[{id:'steal',user_id:uidB,updated_at:new Date().toISOString(),data:{protocol:'db8',kind:'snapshot-chunk'}}],headers:{Prefer:'return=minimal'}});
  record('user A cannot insert as user B',...verdict(!forged.ok,String(forged.status)));

  const activate=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:null,new_meta:stripMeta(meta1)}});
  record('activate first generation',...verdict(
    activate.ok&&activate.data?.generation===gen1&&activate.data?.payload?.generation===gen1,
    `${activate.status} ${JSON.stringify(activate.data)?.slice(0,180)}`
  ));

  const genSame=`r1-${stamp}-same`;
  const metaSame=syntheticMeta(genSame,gen1,2);
  const postedSame=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,metaSame),headers:{Prefer:'return=minimal'}});
  const activateSame=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:gen1,new_meta:stripMeta(metaSame)}});
  const afterSame=await request(`/rest/v1/pilotlog_entries?select=id,data&id=eq.${encodeURIComponent(pointerId(uidA))}&limit=1`,{token:tokenA});
  const leftoverSame=await request(`/rest/v1/pilotlog_entries?select=id,data&user_id=eq.${uidA}`,{token:tokenA});
  const leftoverSameGens=new Set((leftoverSame.data||[]).map(row=>row.data?.generation).filter(Boolean));
  record('identical digest activate is a no-op for the client',...verdict(
    postedSame.ok&&activateSame.ok&&activateSame.data?.noop===true&&activateSame.data?.generation===gen1&&afterSame.data?.[0]?.data?.payload?.generation===gen1&&leftoverSameGens.has(gen1)&&!leftoverSameGens.has(genSame),
    `${activateSame.status} gen=${activateSame.data?.generation} leftover=${[...leftoverSameGens].join(',')}`
  ));

  const metaRead=await request(`/rest/v1/pilotlog_entries?select=id,data&id=eq.${encodeURIComponent(pointerId(uidA))}&limit=1`,{token:tokenA});
  record('active-meta readable by owner',...verdict(
    Array.isArray(metaRead.data)&&metaRead.data[0]?.data?.kind==='active-meta',
    JSON.stringify(metaRead.data)?.slice(0,180)
  ));

  const cross=await request(`/rest/v1/pilotlog_entries?select=id&id=eq.${encodeURIComponent(pointerId(uidA))}`,{token:tokenB});
  record('user B cannot read user A pointer',...verdict(
    Array.isArray(cross.data)&&cross.data.length===0,
    `${cross.status} ${JSON.stringify(cross.data)}`
  ));

  const activity={id:'core-synthetic-1',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'01:30',_updatedAt:'2026-12-10T01:00:00.000Z'};
  const key=JSON.stringify(['activity','core-synthetic-1']);
  const hash=contentHash(activity);
  const delta=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{
    pointer_id:pointerId(uidA),generation_id:gen1,after_seq:0,
    changes:[{key,value:activity,base:0,hash}]
  }});
  record('delta writes opaque activity JSON',...verdict(
    delta.data?.protocol===162&&delta.data?.acks?.[0]?.hash===hash&&delta.data?.page?.[0]?.value?.manualFields?.block===true,
    JSON.stringify(delta.data)?.slice(0,300)
  ));

  const restDelta=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:[{
    id:'db8:rest-delta',user_id:uidA,updated_at:new Date().toISOString(),
    data:{protocol:'db8',kind:'delta162',generation:gen1,key,rev:9,value:activity,hash}
  }],headers:{Prefer:'return=minimal'}});
  record('REST cannot insert delta heads',...verdict(!restDelta.ok,String(restDelta.status)));

  const retryDelta=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{
    pointer_id:pointerId(uidA),generation_id:gen1,after_seq:0,
    changes:[{key,value:activity,base:0,hash}]
  }});
  const deltaLogs=await request(`/rest/v1/pilotlog_entries?select=id&user_id=eq.${uidA}&data->>kind=eq.delta162-log`,{token:tokenA});
  record('identical delta is idempotent',...verdict(
    retryDelta.data?.acks?.[0]?.rev===1&&Array.isArray(deltaLogs.data)&&deltaLogs.data.length===1,
    `${retryDelta.status} logs=${deltaLogs.data?.length} ${JSON.stringify(retryDelta.data)?.slice(0,180)}`
  ));

  const tomb=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{
    pointer_id:pointerId(uidA),generation_id:gen1,after_seq:delta.data?.page?.[0]?.seq||0,
    changes:[{key,value:null,base:1,hash:null}]
  }});
  record('tombstone null value accepted',...verdict(
    tomb.data?.acks?.[0]?.rev===2&&tomb.data?.page?.some(item=>item.key===key&&item.value===null),
    JSON.stringify(tomb.data)?.slice(0,300)
  ));

  const occ=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{
    pointer_id:pointerId(uidA),generation_id:gen1,after_seq:0,
    changes:[{key,value:activity,base:0,hash}]
  }});
  record('stale base rejected',...verdict(!occ.ok,String(occ.status)));

  const fxKey=JSON.stringify(['pilotlog7_fx_v1','monthly:2026-12:USD:EUR']);
  const fx={from:'USD',to:'EUR',rate:0.9,locked:true};
  const fxHash=contentHash(fx);
  const fxDelta=await request('/rest/v1/rpc/pilotlog_delta162',{method:'POST',token:tokenA,body:{
    pointer_id:pointerId(uidA),generation_id:gen1,after_seq:0,
    changes:[{key:fxKey,value:fx,base:0,hash:fxHash}]
  }});
  const fxRead=await request(`/rest/v1/pilotlog_entries?select=data&user_id=eq.${uidA}&data->>kind=eq.delta162&data->>key=eq.${encodeURIComponent(fxKey)}&limit=1`,{token:tokenA});
  record('FX head is unique current row',...verdict(
    fxDelta.ok&&Array.isArray(fxRead.data)&&fxRead.data.length===1&&fxRead.data[0].data.value.rate===0.9,
    JSON.stringify(fxRead.data)?.slice(0,200)
  ));

  const ledger=[{eventId:'tomb-1',action:'delete',collection:'activities',recordId:'gone-id',at:'2026-12-10T00:00:00.000Z'}];
  const compactedValues=[
    {key:'pilotlog8_sync_ledger_v1',value:ledger},
    {key:'pilotlog7_fx_v1',value:{'monthly:2026-12:USD:EUR':fx}}
  ];
  const gen2=`r2-${stamp}-bbbb`;
  const meta2=syntheticMeta(gen2,gen1,2,{records:[],values:compactedValues});
  const posted2=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,meta2),headers:{Prefer:'return=minimal'}});
  const activate2=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:gen1,new_meta:stripMeta(meta2)}});
  const leftover=await request(`/rest/v1/pilotlog_entries?select=id,data&user_id=eq.${uidA}`,{token:tokenA});
  const leftoverGens=new Set((leftover.data||[]).map(row=>row.data?.generation).filter(Boolean));
  record('current and previous generations kept',...verdict(
    activate2.ok&&posted2.ok&&leftoverGens.has(gen2)&&leftoverGens.has(gen1),
    `gens=${[...leftoverGens].join(',')} ${JSON.stringify(activate2.data)?.slice(0,180)}`
  ));

  const gen3=`r3-${stamp}-cccc`;
  const meta3=syntheticMeta(gen3,gen2,3,{
    records:[{id:'core-synthetic-2',dutyType:'Flight',activityStatus:'COMPLETED',manualOverride:true,manualFields:{block:true},credit:'02:00'}],
    values:compactedValues
  });
  const posted3=await request('/rest/v1/pilotlog_entries',{method:'POST',token:tokenA,body:chunksFor(uidA,meta3),headers:{Prefer:'return=minimal'}});
  const activate3=await request('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',token:tokenA,body:{pointer_id:pointerId(uidA),expected_generation:gen2,new_meta:stripMeta(meta3)}});
  const leftover3=await request(`/rest/v1/pilotlog_entries?select=id,data&user_id=eq.${uidA}`,{token:tokenA});
  const leftover3Gens=new Set((leftover3.data||[]).map(row=>row.data?.generation).filter(Boolean));
  record('generation older than previous pruned',...verdict(
    posted3.ok&&activate3.ok&&leftover3Gens.has(gen3)&&leftover3Gens.has(gen2)&&!leftover3Gens.has(gen1),
    `gens=${[...leftover3Gens].join(',')}`
  ));

  const expiryPath=`${uidA}/exp-synthetic/document.jpg`;
  const saved=await fetch(`${URL_BASE}/storage/v1/object/pilotlog-expiry/${expiryPath}`,{
    method:'POST',
    headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${tokenA}`,'Content-Type':'image/jpeg','x-upsert':'true'},
    body:Buffer.from('ffd8ffe000104a464946','hex')
  });
  const stolen=await fetch(`${URL_BASE}/storage/v1/object/authenticated/pilotlog-expiry/${expiryPath}`,{
    headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${tokenB}`}
  });
  const own=await fetch(`${URL_BASE}/storage/v1/object/authenticated/pilotlog-expiry/${expiryPath}`,{
    headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${tokenA}`}
  });
  const savedText=await saved.text().catch(()=>'');
  record('expiry object stored for owner',...verdict(saved.ok,`${saved.status} ${savedText.slice(0,180)}`));
  record('user B cannot read user A expiry object',...verdict(
    stolen.status===400||stolen.status===403||stolen.status===404,
    String(stolen.status)
  ));
  record('owner can read expiry object',...verdict(own.ok,String(own.status)));

  const passed=results.filter(item=>item.status==='PASS').length;
  const failed=results.filter(item=>item.status==='FAIL').length;
  const blocked=results.filter(item=>item.status==='BLOCKED').length;
  console.log(JSON.stringify({url:URL_BASE,project:'kbrkzyttlbmjfgwchtzd',passed,failed,blocked,results},null,2));
  if(failed||blocked)process.exit(1);
}

main().catch(error=>{console.error(error);process.exit(1)});
