# NEXAU — Sync & Database Maintenance

Stato: **autorizzata e implementata su Common + `NEXAU/schema.sql`. SQL cloud non ancora applicato. 16.12 congelata.**  
16.12 congelata. NEXAU parte vuoto. Nessun import dal vecchio Supabase. Nessun motore alternativo.

**Non eseguire `NEXAU/schema.sql` così com’è.** Il prune attuale tiene una sola generazione e non contempla la generazione *in costruzione*.

---

## Audit SQL (progetto precedente) — fatto verificato

| Misura | Valore |
|---|---|
| Generazioni snapshot | 62 |
| Snapshot chunks | 3.585 (~58 chunk/generazione) |
| Volume snapshot | 345 MB |
| Active-meta | 1 riga |
| Stessa revisione su più generation id | confermato |
| 19/11/2026 | 18 generazioni nello stesso giorno |
| Peso di una generazione | da ~5 MB a ~30 MB (×6) |

3585 / 62 ≈ 58 chunk. Con `SNAPSHOT_CHUNK_ITEMS=40` sono ~2.300 voci/snapshot (records + values + meta + `checks`). Non è un logbook da 140k attività. È **la stessa copia ripubblicata decine di volte** e mai cancellata.

---

## 1. Perché più generazioni con la stessa revisione

`revision` e `generation` non sono la stessa cosa.

```4300:4311:Common/pilotlog-16.12.js
function buildSnapshotGeneration(revision,userId){
  const generation=`r${revision}-${Date.now().toString(36)}-${Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(36)).join('-')}`,...
  const meta={revision,generation,... previousGeneration:null, ...};
}
```

```4400:4402:Common/pilotlog-16.12.js
async function publishLocalSnapshot(session,remoteMeta,silent){
  const revision=(remoteMeta?.revision||0)+1, ...
  built.meta.previousGeneration=remoteMeta?.generation||null;
```

- `revision` = intero CAS: se il puntatore manca, è sempre **1**.
- `generation` = `r{revision}-{timestamp}-{random}`: **nuovo a ogni chiamata**, anche a parità di revisione.

`publishLocalSnapshot` è invocato solo se `fetchActiveMeta` torna `null` (primo publish). Ogni Sync Now in quello stato mint una generation nuova con `revision=1`.

Il receipt locale dovrebbe evitare il remint:

```5027:5033:Common/pilotlog-16.12.js
if(!active&&receipt?.user===session.user.id&&receipt.meta?.previousGeneration===null&&receipt.revision===1){
  await activateVerifiedGeneration(session,receipt);...
}
if(!active){
  ... await publishLocalSnapshot(session,null,false);
```

Il retry di `activate` è **troppo stretto**: solo `revision===1` e `previousGeneration===null`. Se il receipt manca (altro browser, clear storage, crash prima di `setItem`, device diverso) il client **non riprende i chunk già caricati**: ne carica un’altra generation, stessa revisione.

Il 19/11 (18 generation) è questo loop in un solo giorno: Sync fallito → puntatore ancora assente → nuovo id.

Non è un secondo motore. È lo stesso write path con identità di generation non stabile.

---

## 2. Perché le obsolete non vengono eliminate

Due buchi, uno client e uno server.

**Server (vecchio SQL):** `pilotlog_activate_v16` aggiorna l’unica riga `active-meta` e **non DELETE** gli `snapshot-chunk` delle generation precedenti. Un activate riuscito lascia tutte le copie. Coerente con 1 active-meta e 62 generation.

**Client:** i chunk si caricano con `POST` (insert). Nessun upsert sulla generation in costruzione. Nessun `DELETE` delle generation non attivate. `wipeCurrentUserCloud` è solo cancellazione totale esplicita.

NEXAU/`schema.sql` attuale prune “keep one” **dopo** activate: troppo tardi per i 61 upload mai attivati, e troppo aggressivo sulle due copie verificate.

---

## 3. Perché gli snapshot sono diventati ×6 (5 MB → 30 MB)

Crescita **per generazione**, non solo per numero di generation.

`snapshotSections()` mette in cloud:

```4297:4297:Common/pilotlog-16.12.js
databaseRecords: db.records senza DRAFT
databaseValues:  TUTTE le chiavi di db.values tranne i due draft
```

Entra nel payload, quindi nel peso:

| Incluso | Serve al Sync? | Effetto size |
|---|---|---|
| Core activities (no DRAFT) | sì | cresce col logbook |
| trips, pay, fx, settings operativi | sì | contenuto |
| `profilePhotoData` (data URL in settings) | no — c’è già Storage? no, la foto profilo non va nel bucket expiry; è inline | **MB** |
| `expiry[].photoData` (JPEG/PDF base64) | no — copia privata è su `pilotlog-expiry` | **MB, causa principale ×6** |
| `pilotlog8_sync_ledger_v1` intero | sì (tombstone) | cresce sempre |
| `pilotlog7_local_delete_queue_v1` | no — legacy, il ledger l’ha sostituito | duplicato |
| `pilotlog9_reconciliation_review_v1` | no al catch-up | rumore |
| `pilotlog7_logten_archive_meta_v1`, `pilotlog7_aeroline_config_v1` | config locale | piccolo |
| `checks` per ogni item (`syncFieldChecks`) | integrità chunk, duplica l’albero campi | overhead, non ×6 |
| `replica162` / `preSync162` | **no** — esclusi da `snapshotSections` | non in cloud |
| Weekly backup, payslip blob | **no** — backup locale / bucket `pilotlog-payslips` | non in snapshot |

Non viene copiato un secondo database. Viene serializzato **un** Core + **values** con allegati inline che il bucket Storage dovrebbe già coprire. Un PDF expiry in data URL da 2–4 MB, più foto profilo, spiegano 5→30 MB a parità di attività.

---

## 4. Ridondanze nel payload (sintesi)

- **Sì, allegati inline** (`photoData`, `profilePhotoData`) oltre allo Storage.
- **Sì, coda tombstone legacy** accanto al ledger.
- **Sì, `checks`** (mappa integrità) insieme a `items` — utile, ma va tenuto stretto; non è una seconda copia del DB.
- **No** `replica162` nel snapshot cloud (resta sul device).
- **No** dump IndexedDB / weekly backup / payslip file nello snapshot.

NEXAU deve snapshotare solo: records Core, values di sync (trips, expiry **senza** binari, ledger, fx, pay, settings **senza** foto profilo), meta. I binari restano sui bucket `{uid}/…`.

---

## 5. Sync fallito → generation incomplete

Sì, in modo strutturale.

`pushCloudRows` carica a batch (`maxRows=3`, `maxBytes=350000`). Un timeout a metà lascia chunk `index` buchi. `activate` (lato NEXAU già previsto) rifiuta se `COUNT(*) <> rowCount`. I chunk restano.

Poi il client, senza receipt utile, **non riprende quella generation**: ne crea un’altra. La precedente resta incompleta per sempre (nessun GC sul vecchio SQL).

Retry `activate` con receipt avviene **solo** per revision 1. Una compattazione futura (revision 2+) oggi non riprenderebbe nemmeno l’activate.

---

## 6. Impedire snapshot identici

Stesso motore, tre lucchetti (niente path parallelo):

1. **Client:** se `fetchActiveMeta` esiste e `sectionDigest` di records/values/meta è uguale a `meta.digests`, **non** chiamare `publishLocalSnapshot`. I delta bastano.
2. **Client:** se esiste `SYNC_RECEIPT` per questo user e il puntatore è assente o `expected_generation` coincide, **solo** `activateVerifiedGeneration` — vietato mintare un altro `generation` id.
3. **Server:** `activate` rifiuta se i digest della generation da attivare sono identici alla current già attiva (no-op, poi GC della building). Unique `(user_id, generation)` sui chunk: il resume usa gli **stessi** id, `POST` con conflitto → retry per id, non nuova generation.

---

## 7. Regime: due generation verificate + una in costruzione

Per account, al massimo tre slot, tutti nello stesso `pilotlog_entries`:

```
building   snapshot-chunk della generation del receipt (incompleta o completa, non ancora puntatore)
current    snapshot-chunk + delta162 head + delta162-log     [active-meta.generation]
previous   solo snapshot-chunk                               [active-meta.previousGeneration]
```

- `activate` atomico: building verificata → diventa current; ex-current → previous; ex-previous → DELETE (se nessun lease vivo, vedi §8).
- Una sola `building` per user: un nuovo upload con generation diversa mentre ne esiste già una non attiva **non** è permesso, salvo che la building sia GC (TTL) o coincida col receipt.
- Delta solo sulla current.

`NEXAU/schema.sql` va portato da “keep 1” a questo modello **prima** dell’apply.

---

## 8. GC incomplete/obsolete vs dispositivi offline

| Cosa | Quando si cancella | Cosa non si tocca |
|---|---|---|
| `building` incompleta o non attivata | `updated_at` > 24 h **e** non è current/previous | receipt locale: se ancora valido, il client deve activate prima dello scadere, o ripubblicare **gli stessi id** |
| generation < previous | subito all’activate se nessun lease `devices[id].generation` su di essa; altrimenti quando `seenAt` > 45 giorni | current, previous |
| delta della previous | all’activate della nuova current (sono già nello snapshot nuovo) | log della current |
| current / previous | mai dal GC automatico | recovery |

Dispositivo offline lungo: **non** legge previous e **non** replay del log. Scarica lo snapshot **current** (`attachReplica` + rebase dei pending locali). Previous è solo rollback di emergenza (integrity/activate sbagliato), non catch-up.

Lease: `syncDeviceId()` già esistente, aggiornato da probe/delta/activate. Il server non emette Core ID.

---

## Architettura (stesso motore db8)

Un solo write path:

1. Snapshot a chunk + puntatore `active-meta`
2. Delta OCC (`delta162` head unica + `delta162-log`)
3. Probe `{protocol:162}`
4. Core JSON opaco; tombstone `value=null`; ledger

Compattazione = `publishLocalSnapshot` esistente, solo se i digest **differiscono** e health lo chiede; con rebase dei pending, non throw `central baseline changed`.

Piattaforme: solo `Common/` (Web/PWA, iOS, iPad, Android, Electron). Nessun fork. Nessuna copia in `Desktop/Release/` (16.12).

---

## Resto della specifica (invariato nel merito)

Hash di contenuto **prima** di `_updatedAt` / `_syncRev` (`resolveReplicatedActivity`, `newerSyncRecord`, `mergeCoreActivities`). Dirty solo da `contentHash`. Niente stamp expiry identica. Firma roster operativa. `commitCoreActivities` resta il gate di write. Tombstone e credit manuali restano. Health RPC. Autovacuum sulla tabella (VACUUM non gira dentro una transazione RPC). NEXAU vuoto: niente import del vecchio cloud.

---

## Codice da eliminare o correggere (dopo autorizzazione)

### NEXAU SQL — prima di applicare

| Azione | Perché |
|---|---|
| Prune: current + previous + una building | §7; lo schema attuale keep-one è sbagliato |
| GC building > 24 h; unique `(user_id, generation)` sui chunk | §2, §5, §8 |
| `activate` no-op se digest == current | §6 |
| `payload.devices` + TTL 45 g | §8 |
| `pilotlog_cloud_health` | conteggio generation, chunk incompleti, size, shouldCompact |
| Snapshot senza binari (foto in Storage) | §3–4 — **client** deve smettere di metterli in `snapshotSections`; SQL da solo non li toglie |
| Non importare dump/delta/conflitti vecchi | NEXAU vuoto |

### Common (Universal, non 16.12)

| Azione | Dove |
|---|---|
| Receipt: qualsiasi `!active` + receipt dello stesso user → solo activate, mai nuovo `generation` | `syncSupabase` ~5027 |
| `buildSnapshotGeneration`: riusare `receipt.generation` se in costruzione | `publishLocalSnapshot` |
| Non pubblicare se digest == active | `syncSupabase` / compact |
| `snapshotSections`: escludere `photoData`, `profilePhotoData`, tombstone legacy, review | ~4297 |
| Rebase `attachReplica` invece del throw | ~4605 |
| Hash contenuto prima dei metadati | `sync-engine.mjs`, `core-records.mjs` |
| `storedHash` non su oggetti mutati | `record-digest.mjs` |
| Expiry identica senza stamp; firma roster operativa | ~1857, `rosterSourceSignature` |

---

## Ordine di lavoro (quando autorizzato)

1. Riscrivere `NEXAU/schema.sql` (3 slot, GC, health, no-op digest).
2. Correggere Common come tabella + test sintetici.
3. Applicare SQL su NEXAU **vuoto**.
4. Test isolamento / prune / building TTL / skip identici.
5. Stop. Primo carico da un solo database locale verificato. Fase B e Sync reale da autorizzare.

## Fuori ambito

- Non copiare 345 MB / 62 generation / conflitti dal vecchio cloud.
- Non resettare i metadati Sync dei device finché Common non punta a NEXAU.
- Non modificare la 16.12.
