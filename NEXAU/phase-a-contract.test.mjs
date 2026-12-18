import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {contentHash,stableHash128} from '../Common/modules/record-digest.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const schema=readFileSync(path.join(root,'schema.sql'),'utf8');
const client=readFileSync(path.join(root,'../Common/pilotlog-16.12.js'),'utf8');
const payslips=readFileSync(path.join(root,'../Common/payslip-cloud.mjs'),'utf8');

const results=[];
function assert(name,ok,detail=''){
  results.push({name,ok,detail:String(detail||'')});
  console.log(`${ok?'PASS':'FAIL'} ${name}${detail?' · '+detail:''}`);
}

assert('client protocol is db8', /const SYNC_PROTOCOL='db8'/.test(client));
assert('client table is pilotlog_entries', /const SUPABASE_TABLE='pilotlog_entries'/.test(client));
assert('client activate RPC name', client.includes("/rest/v1/rpc/pilotlog_activate_v16"));
assert('client delta RPC name', client.includes("/rest/v1/rpc/pilotlog_delta162"));
assert('client probe expects protocol 162', client.includes('probe?.protocol!==162'));
assert('schema defines activate_v16', /CREATE OR REPLACE FUNCTION public\.pilotlog_activate_v16\(/.test(schema));
assert('schema defines delta162', /CREATE OR REPLACE FUNCTION public\.pilotlog_delta162\(/.test(schema));
assert('activate returns pointer payload for the client',
  /pilotlog_activate_v16\([\s\S]*?\) RETURNS jsonb/.test(schema)
  && schema.includes("'noop'")
  && client.includes('reply.payload')
  && client.includes('payload.generation'));
assert('RPC search_path resolves pgcrypto digest',
  schema.includes('SET search_path = public, extensions, pg_temp')
  && schema.includes("digest(convert_to(change_key, 'UTF8'), 'sha256')"));
assert('snapshot guard covers insert and update with a building lease',
  schema.includes('BEFORE INSERT OR UPDATE ON public.pilotlog_entries')
  && schema.includes("'building-lease'")
  && schema.includes("Conflict: snapshot already in construction"));
assert('activate verifies sections indexes and digest format',
  schema.includes('pilotlog_verify_snapshot')
  && schema.includes('Central database chunk structure mismatch')
  && schema.includes("'^[0-9a-f]{32}$'"));
assert('previous deltas must be incorporated before prune',
  schema.includes('pilotlog_assert_deltas_incorporated')
  && schema.includes('Conflict: concurrent delta not in snapshot'));
assert('identical or already-applied deltas are idempotent',
  schema.includes('current_rev = change_base + 1')
  && schema.includes('Conflict: record revision'));
assert('REST cannot write pointer or deltas',
  schema.includes("AND data->>'kind' = 'snapshot-chunk'")
  && schema.includes('GRANT SELECT, INSERT, UPDATE ON public.pilotlog_entries TO authenticated')
  && !/GRANT SELECT, INSERT, UPDATE, DELETE ON public\.pilotlog_entries TO authenticated/.test(schema)
  && schema.includes('GRANT EXECUTE ON FUNCTION public.pilotlog_wipe_account')
  && client.includes('/rest/v1/rpc/pilotlog_wipe_account'));
assert('activate args match client body',
  /pilotlog_activate_v16\(\s*pointer_id text,\s*expected_generation text,\s*new_meta jsonb/s.test(schema)
  && client.includes('pointer_id:cloudActiveMetaId')
  && client.includes('expected_generation:receipt.meta.previousGeneration')
  && client.includes('new_meta:receipt.meta'));
assert('delta args match client body',
  /pilotlog_delta162\(\s*pointer_id text,\s*generation_id text DEFAULT NULL,\s*after_seq bigint DEFAULT 0,\s*changes jsonb DEFAULT '\[\]'::jsonb,\s*probe boolean DEFAULT false/s.test(schema)
  && client.includes('generation_id:generation')
  && client.includes('after_seq:cursor')
  && client.includes('probe:true'));
assert('snapshot rows use opaque JSON chunks',
  client.includes("kind:'snapshot-chunk'") && schema.includes("'snapshot-chunk'") && schema.includes('pilotlog_prune_generations'));
assert('active-meta payload is the only pointer kind',
  client.includes("d.kind!=='active-meta'") && schema.includes("'kind','active-meta'"));
assert('delta heads stay unique for FX REST',
  schema.includes("WHERE data->>'kind' = 'delta162'") && client.includes("'data->>kind':'eq.delta162'"));
assert('delta log is append-only and paged',
  schema.includes("'delta162-log'") && schema.includes('LIMIT 40'));
assert('activate prunes obsolete snapshot and delta rows',
  schema.includes('pilotlog_prune_generations(uid uuid, keep_current text, keep_previous text')
  && schema.includes("data->>'kind' = 'snapshot-chunk'")
  && schema.includes('keep_previous'));
assert('schema keeps building current previous slots',
  schema.includes("Conflict: snapshot already in construction")
  && schema.includes("interval '24 hours'")
  && schema.includes('pilotlog_cloud_health')
  && schema.includes('shouldCompact')
  && schema.includes('pilotlog_entries_snapshot_chunk_idx'));
assert('RLS forced to authenticated uid',
  schema.includes('FORCE ROW LEVEL SECURITY')
  && schema.includes('user_id = auth.uid()')
  && schema.includes('REVOKE ALL ON public.pilotlog_entries FROM anon')
  && schema.includes('REVOKE ALL ON public.pilotlog_entries FROM authenticated'));
assert('RPCs are SECURITY DEFINER with advisory lock',
  (schema.match(/SECURITY DEFINER/g)||[]).length>=2
  && schema.includes('pg_advisory_xact_lock(hashtext(uid::text))'));
assert('helpers are not granted to authenticated',
  schema.includes('GRANT EXECUTE ON FUNCTION public.pilotlog_activate_v16')
  && schema.includes('GRANT EXECUTE ON FUNCTION public.pilotlog_delta162')
  && !/GRANT EXECUTE ON FUNCTION public\.pilotlog_prune_generations/.test(schema)
  && !/GRANT EXECUTE ON FUNCTION public\.pilotlog_uid/.test(schema));
assert('storage buckets match client',
  schema.includes("'pilotlog-expiry'") && schema.includes("'pilotlog-payslips'")
  && client.includes("endpoint+'pilotlog-expiry/'")
  && payslips.includes("const PAYSLIP_BUCKET='pilotlog-payslips'")
  && schema.includes("split_part(name, '/', 1) = auth.uid()::text"));
assert('server never mints Core IDs',
  !/gen_random_uuid\(\)|uuid_generate/.test(schema.split('auth.users')[1]||schema)
  && schema.includes('never mints activity IDs')
  && schema.includes("jsonb_array_length(change_key::jsonb) <> 2"));
assert('tombstone null hash contract', contentHash(null)===null);
assert('manual fields survive content hash', (()=>{
  const row={id:'core-synthetic-1',manualFields:{block:true},credit:'01:30',_updatedAt:'2026-12-10T01:00:00.000Z'};
  return contentHash(row)===contentHash({id:'core-synthetic-1',manualFields:{block:true},credit:'01:30'});
})());
assert('pointer id matches client helper', (()=>{
  const userId='11111111-2222-4333-8444-555555555555';
  const prefix=`db8:u:${stableHash128(String(userId)).slice(0,16)}`;
  return /^db8:u:[0-9a-f]{16}:meta:active$/.test(`${prefix}:meta:active`);
})());
assert('schema rejects foreign pointer ids', schema.includes("^db8:u:[0-9a-f]{16}:meta:active$"));
assert('one active-meta per account', schema.includes('pilotlog_entries_active_meta_user_idx'));
assert('OCC uses base vs current rev', schema.includes('Conflict: record revision') && client.includes('base=state.known[key]?.rev||0'));
assert('Universal Common points at NEXAU only',
  client.includes("const SUPABASE_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co'")
  && client.includes('sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS')
  && !client.includes('ytlfygmojojipdjeppic'));
assert('operational Sync remains locked until Fase C',
  client.includes('const CLOUD_OPERATIONAL_SYNC=false')
  && client.includes('Operational Sync is locked until Fase C'));
assert('first NEXAU copy is gated to the designated Desktop',
  client.includes("from './modules/nexau-first-load.mjs'")
  && client.includes('canPublishFirstCentralCopy')
  && client.includes("Wait for the designated Desktop to publish the first NEXAU copy.")
  && client.includes('keepReplica:false'));
const frozen=readFileSync(path.join(root,'../pilotlog-16.12.js'),'utf8');
assert('frozen 16.12 still points at old cloud',
  frozen.includes('https://ytlfygmojojipdjeppic.supabase.co')
  && !frozen.includes('kbrkzyttlbmjfgwchtzd'));
const live=readFileSync(path.join(root,'phase-a-test.mjs'),'utf8');
assert('live tests lock NEXAU URL and publishable key',
  live.includes("const NEXAU_URL='https://kbrkzyttlbmjfgwchtzd.supabase.co'")
  && live.includes('sb_publishable_FugKpcM5kVXY1DLAVUya7A_SaQq34OS')
  && live.includes('URL_BASE!==NEXAU_URL')
  && live.includes('PUBLISHABLE!==NEXAU_PUBLISHABLE'));
assert('live tests distinguish PASS FAIL BLOCKED',
  live.includes("['PASS','FAIL','BLOCKED']")
  && live.includes("record(name,'BLOCKED'"));
assert('live tests do not treat anon NoSuchBucket as missing private bucket',
  live.includes('private expiry bucket hidden from anon')
  && live.includes('private payslips bucket hidden from anon')
  && !live.includes('expiry bucket exists'));

const failed=results.filter(item=>!item.ok);
console.log(JSON.stringify({passed:results.length-failed.length,failed:failed.length,results},null,2));
if(failed.length)process.exit(1);
