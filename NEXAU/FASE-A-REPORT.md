# Fase A — NEXAU · rapporto

Progetto: `kbrkzyttlbmjfgwchtzd` (`https://kbrkzyttlbmjfgwchtzd.supabase.co`)  
Data: 2026-12-10  
Ambito rispettato: nessuna modifica a NexA 16.12, vecchio Supabase, Common, database locali, motori di calcolo, metadati Sync dei dispositivi. Nessun trasferimento operativo. Nessun Sync reale.

## Esito

Fase A **non è chiusa sul cloud**. Lo schema, le RPC, gli indici, RLS e Storage sono pronti in repository e verificati sul contratto del motore Sync. **Non risultano applicati** sul progetto NEXAU: la chiave publishable non può eseguire DDL; mancano password database o PAT Management API.

| Superficie | Stato live NEXAU |
|---|---|
| Authentication (email/password, signup on, social off, autoconfirm off) | già conforme |
| Tabella `pilotlog_entries` | assente (PGRST205) |
| RPC `pilotlog_delta162` / `pilotlog_activate_v16` | assenti (PGRST202) |
| Helper `pilotlog_prune_generations` esposto | no |
| Bucket `pilotlog-expiry` / `pilotlog-payslips` | assenti (`[]`) |

## Artefatti (solo cartella `NEXAU/`)

- `schema.sql` — tabella, indici, RLS FORCE, RPC atomiche, prune generazioni, Storage privato
- `apply.mjs` — applica lo schema con `NEXAU_DB_URL` oppure `SUPABASE_ACCESS_TOKEN`
- `phase-a-contract.test.mjs` — compatibilità RPC/client senza toccare Common
- `phase-a-test.mjs` — test sintetici live (isolamento, OCC, tombstone, prune, Storage)
- `phase-a-live-status.mjs` — sonda read-only dello stato cloud

## Compatibilità RPC ↔ motore Sync (verificata sul contratto)

26/26 test contratto **PASS**. Allineamento con `Common/pilotlog-16.12.js` (solo lettura):

- Protocollo `db8`, `syncVersion` 16, `digestFormat` `canonical-json-v1`, probe `{protocol:162}`
- `POST /rest/v1/rpc/pilotlog_activate_v16` `{pointer_id, expected_generation, new_meta}`
- `POST /rest/v1/rpc/pilotlog_delta162` `{pointer_id, generation_id, after_seq, changes, probe}`
- Snapshot: POST REST di `snapshot-chunk`; puntatore `active-meta.payload`
- FX: GET `kind=delta162` + `key` `limit=1` → head unica; log `delta162-log` per paging 40
- Tombstone: `value=null` e `hash=null` (`contentHash(null)===null`)
- Core opaco: il server non genera ID, non legge `manualFields`, non ricalcola
- Common continua a puntare al vecchio cloud `ytlfygmojojipdjeppic` (Fase B non autorizzata)

## Garanzie nello schema (da applicare)

- **Atomicità**: `SECURITY DEFINER` + `pg_advisory_xact_lock` per account; activate CAS su generazione; delta OCC `base` vs `rev`
- **Isolamento**: RLS FORCE `user_id = auth.uid()`; `anon` revocato; RPC usano solo `auth.uid()`; Storage `split_part(name,'/',1)=auth.uid()`
- **Crescita**: activate tiene solo la generazione corrente; cancella `snapshot-chunk`, `delta162`, `delta162-log` obsoleti
- **ONE ACTIVITY — ONE CORE ID — ONE CORE — ONE WRITE PATH**: JSON opaco del client; chiave `["activity", coreId]`; nessun mint server-side
- **Tombstone / manuali**: null conservato; `manualFields` round-trip; hash canonico ignora `_updatedAt`

## Authentication live

Già corretta, non modificata: email on, telefono off, social off, signup on, `mailer_autoconfirm=false` (come 16.12: conferma via email).

## Test sintetici live

**Non eseguiti**: richiedono tabella/RPC/bucket e utenti confermati via SQL. Lo script è pronto e usa solo dati fittizi (`core-synthetic-1`, ledger di delete, FX mensile sintetico).

## Blocco per chiudere la Fase A

Serve **una** di queste credenziali **solo NEXAU** (non il vecchio progetto):

1. `NEXAU_DB_URL` (connection string Postgres del progetto `kbrkzyttlbmjfgwchtzd`)
2. `SUPABASE_ACCESS_TOKEN` con `database_write` su quel progetto
3. esecuzione manuale di `NEXAU/schema.sql` nell’editor SQL del progetto, poi autorizzazione a lanciare `phase-a-test.mjs`

Fase B (URL/chiave in Common) e Sync Now restano **non autorizzate**.
