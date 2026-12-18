const NEXAU_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co';
const NEXAU_PUBLISHABLE='sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS';
const URL_BASE=process.env.NEXAU_URL||NEXAU_URL;
const PUBLISHABLE=process.env.NEXAU_PUBLISHABLE_KEY||NEXAU_PUBLISHABLE;
if(URL_BASE!==NEXAU_URL)throw new Error(`Live status locked to ${NEXAU_URL}`);
if(PUBLISHABLE!==NEXAU_PUBLISHABLE)throw new Error('Live status locked to NEXAU publishable key');

async function get(path,headers={}){
  const res=await fetch(`${URL_BASE}${path}`,{
    method:headers.method||'GET',
    headers:{
      apikey:PUBLISHABLE,
      Authorization:`Bearer ${PUBLISHABLE}`,
      ...(headers.body?{'Content-Type':'application/json'}:{}),
      ...headers
    },
    body:headers.body?JSON.stringify(headers.body):undefined
  });
  const text=await res.text();
  let data=text;try{data=JSON.parse(text)}catch{}
  return {status:res.status,data};
}

const auth=await get('/auth/v1/settings');
const buckets=await get('/storage/v1/bucket');
const table=await get('/rest/v1/pilotlog_entries?select=id&limit=1');
const delta=await get('/rest/v1/rpc/pilotlog_delta162',{method:'POST',body:{pointer_id:'x',generation_id:null,after_seq:0,changes:[],probe:true}});
const activate=await get('/rest/v1/rpc/pilotlog_activate_v16',{method:'POST',body:{pointer_id:'x',expected_generation:null,new_meta:{}}});
const prune=await get('/rest/v1/rpc/pilotlog_prune_generations',{method:'POST',body:{uid:'00000000-0000-0000-0000-000000000000',keep_generation:'x'}});

const report={
  url:URL_BASE,
  project:'kbrkzyttlbmjfgwchtzd',
  auth:{
    emailEnabled:auth.data?.external?.email===true,
    phoneEnabled:auth.data?.external?.phone===true,
    socialOff:Object.entries(auth.data?.external||{}).filter(([k])=>!['email','phone','anonymous_users'].includes(k)).every(([,v])=>v===false),
    signupEnabled:auth.data?.disable_signup===false,
    autoconfirm:auth.data?.mailer_autoconfirm===true
  },
  bucketsAnonymous:{
    status:buckets.status,
    data:buckets.data,
    note:'Anon Storage GET/list is not proof that a private bucket is missing.'
  },
  table:{status:table.status,code:table.data?.code,message:table.data?.message},
  delta:{status:delta.status,code:delta.data?.code,message:delta.data?.message},
  activate:{status:activate.status,code:activate.data?.code,message:activate.data?.message},
  pruneExposed:!(prune.status===404||prune.data?.code==='PGRST202')
};
console.log(JSON.stringify(report,null,2));
