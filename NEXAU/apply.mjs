import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.dirname(fileURLToPath(import.meta.url));
const schema=readFileSync(path.join(root,'schema.sql'),'utf8');
const projectRef='kbrkzyttlbmjfgwchtzd';
const dbUrl=process.env.NEXAU_DB_URL||'';
const accessToken=process.env.SUPABASE_ACCESS_TOKEN||process.env.NEXAU_ACCESS_TOKEN||'';

function applyWithPsql(url){
  const proc=spawnSync('psql',[url,'-v','ON_ERROR_STOP=1','-f',path.join(root,'schema.sql')],{encoding:'utf8'});
  if(proc.status!==0)throw new Error(proc.stderr||proc.stdout||'psql failed');
  return proc.stdout;
}

async function applyWithManagement(token){
  const res=await fetch(`https://api.supabase.com/v1/projects/${projectRef}/database/query`,{
    method:'POST',
    headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({query:schema})
  });
  const text=await res.text();
  if(!res.ok)throw new Error(`Management SQL ${res.status}: ${text.slice(0,500)}`);
  return text;
}

if(dbUrl){
  console.log(applyWithPsql(dbUrl));
}else if(accessToken){
  console.log(await applyWithManagement(accessToken));
}else{
  console.error('Set NEXAU_DB_URL or SUPABASE_ACCESS_TOKEN to apply NEXAU/schema.sql');
  process.exit(2);
}
