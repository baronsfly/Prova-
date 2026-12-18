const NEXAU_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co';
const NEXAU_PUBLISHABLE='sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS';
const URL_BASE=process.env.NEXAU_URL||NEXAU_URL;
const PUBLISHABLE=process.env.NEXAU_PUBLISHABLE_KEY||NEXAU_PUBLISHABLE;
if(URL_BASE!==NEXAU_URL)throw new Error(`Wipe locked to ${NEXAU_URL}`);
if(PUBLISHABLE!==NEXAU_PUBLISHABLE)throw new Error('Wipe locked to NEXAU publishable key');

const PASSWORD='Aa123456';
const KNOWN=String(process.env.NEXAU_SYNTHETIC_EMAILS||'nexau.phasea.a.mxhy9cjk@gmail.com,nexau.phasea.b.mxhy9cjk@gmail.com')
  .split(',').map(item=>item.trim()).filter(Boolean);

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
  return {status:res.status,ok:res.ok,data,text};
}

async function wipeSession(email){
  const grant=await request('/auth/v1/token?grant_type=password',{method:'POST',body:{email,password:PASSWORD},headers:{'x-client-info':'nexa-phase-b-wipe'}});
  if(!grant.ok||!grant.data?.access_token){
    return {email,status:'SKIP',detail:`grant ${grant.status} ${grant.data?.error_description||grant.data?.msg||grant.text}`.slice(0,180)};
  }
  const token=grant.data.access_token;
  const uid=grant.data.user?.id;
  const wiped=await request('/rest/v1/rpc/pilotlog_wipe_account',{method:'POST',token,body:{}});
  const expiry=await fetch(`${URL_BASE}/storage/v1/object/pilotlog-expiry`,{
    method:'DELETE',
    headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({prefixes:[`${uid}/`]})
  });
  const payslips=await fetch(`${URL_BASE}/storage/v1/object/pilotlog-payslips`,{
    method:'DELETE',
    headers:{apikey:PUBLISHABLE,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({prefixes:[`${uid}/`]})
  });
  const removed=await request('/auth/v1/user',{method:'DELETE',token});
  return {
    email,
    uid,
    status:wiped.ok?'WIPED':'FAIL',
    wipe:wiped.status,
    expiry:expiry.status,
    payslips:payslips.status,
    deleteUser:removed.status,
    deleteUserOk:removed.ok
  };
}

const report=[];
for(const email of KNOWN)report.push(await wipeSession(email));
console.log(JSON.stringify({url:URL_BASE,project:'kbrkzyttlbmjfgwchtzd',report},null,2));
if(report.some(item=>item.status==='FAIL'))process.exit(1);
