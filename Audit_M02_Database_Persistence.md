# M02 — Database Persistence
Audit del 02/12/2026. Progetto NexA Universal, dopo M01. MAIN indica Common/pilotlog-16.12.js. Sorgenti esaminati in sola lettura. Prove locali su dati sintetici.

## Riscontri riprodotti
| Prova | Esito attuale |
|---|---|
| Round trip IndexedDB in memoria | Salvataggio e rilettura del record con ID leg, credito manuale 0. Consultazioni successive con stato in memoria identico. |
| Storage non pronto, quota del fallback esaurita | Fallisce setItem sulla sola chiave del database di emergenza. touch e flush restituiscono true. La chiave resta assente. È un falso successo riprodotto. |
| Rimpiazzo interno con oggetto incompatibile | Con un record già persistito, replaceOperationalDatabase({bad:true}) termina e in IndexedDB vengono riletti zero record. Il validatore del Full Backup blocca una sezione database esplicitamente incompatibile. Accetta però un involucro con il solo nome dello schema backup, che migra a zero record. Il ripristino da UI prevede una conferma. |
| Recupero del solo trip legacy | Partenza con storage pronto e coda pulita. Il trip compare in memoria, il marcatore della riparazione 10.5 diventa done, la rilettura dal database durevole restituisce zero trip. |
| Errore della prima scrittura nativa simulata | La coda rigetta l’errore e mantiene la modifica pendente. Il flush successivo riprova e ha successo alla seconda chiamata. Comportamento da preservare. |

## Inventario e proposta
| Punto | Riferimenti correnti, dati e dipendenze | Intervento proposto |
|---|---|---|
| 1 · Centralizzazione | MAIN 86–135, 151–217, 226–267. Apertura, lettura ordinaria/legacy, migrazione, inizializzazione e accesso a values sono ancora nel centrale. M02 contiene già la coda e la scrittura. | Riunire il ciclo di vita e gli accessi tipizzati in M02, mantenendo la normalizzazione delle attività in M01. Separare assenza verificata, errore di lettura e input incompatibile. La lettura legacy oggi può restituire [] in caso di errore. |
| 2 · Organizzazione | Database operativo v1 con records, values e metadati di replica. IndexedDB Web con store e chiave esistenti; fallback locale; due generazioni su file nativi; vault account separato dal database operativo. | Un solo database operativo autorevole per account. Configurazioni, amministrazione e metadati conservano le chiavi esistenti. Preservare ridondanza di recupero, isolamento del vault e schema. Al ritorno di IndexedDB initFlightStore preferisce un primario valido anche se il fallback contiene modifiche successive: prevedere prova di riavvio e riconciliazione esplicita. |
| 3 · Scritture | Vecchia r.236 già trasferita in createCoreActivityWriter, Common/modules/core-records.mjs:232. MAIN 237 scrive values e richiama touch; 260 scrive le review prima del commit record; 1546–1557 gestisce staging/rollback; 4479–4496 cambia account; 6169–6173 recupera trip. La riparazione supplementare 6187–6221 usa già commit + persist. | Conservare il writer M01. Instradare mutazioni di values e cambi di snapshot con conferma durevole. Distinguere aggiornamento delle sole review e commit invariato. Per il cambio account oggi proprietario e stato Sync cambiano prima della scrittura finale: verificare errore in ciascuna fase, ripartenza e isolamento fra due account. Non è stata riprodotta una commistione di account. |
| 4 · Validazione | MAIN 91–95, 190–214, 264–267, 2069–2082. Il normalizzatore sostituisce input incompatibile con database vuoto. Il controllo values accetta anche array; Web e nativo differiscono sulla coercizione della versione. | Validare prima della sostituzione. Ammettere database vuoto intenzionale e backup legacy riconoscibile. Rifiutare involucro privo di sezioni e schema sconosciuto. Mantenere database precedente in memoria e su disco se l’operazione fallisce. |
| 5 · Durabilità | operational-persist.mjs 6–15 attende transazione o bridge; 16–28 serializza e ripristina dirty su errore; 29–35 usa un timer che registra l’errore in console; 36–42 flush restituisce true se non pronto; 43–52 touch ignora errore del fallback. Il marcatore Web a r.13 è accessorio alla transazione già completata. | Priorità immediata. Distinguere modifica in memoria, scrittura programmata e conferma durevole. Fallimento fallback osservabile e dirty preservato fino alla riprova. Riprodurre quota, abort, timer fallito, salvataggio concorrente e successivo riavvio. Mostrare errore al chiamante che conferma all’utente il salvataggio. |
| 6 · Revisione e Sync | touch chiama markLocalRevision prima di programmare il salvataggio; MAIN 3770–3774 scrive la revisione in localStorage e invoca syncDirty; 4195–4204 aggiorna dirty e persistReplica attende una coda che può risolvere false. | Interfaccia di notifica distinta dalla durabilità locale. Un errore del tracciamento Sync deve restare visibile senza impedire la scrittura locale né segnalare sincronizzazione riuscita. Coordinare significato e incremento della revisione con M04. |
| 7 · Adattatori | Web: IndexedDB. Common/src/storage.mjs 6–29: nativo legge la generazione valida più recente e alterna due file. Desktop/main.js 61, 93, 115: Electron usa Web su porta assegnata a ogni avvio. | Preservare bridge e doppia generazione. Verificare su Electron che il rilancio ritrovi gli stessi dati: la porta fa parte dell’origine Web. Riscontro statico, nessuna perdita Electron dimostrata. |

## Verifiche e confini
Suite esistente 46/46. Prove di audit sulle copie Common, Web, iOS e Android con IndexedDB in memoria e bridge nativo simulato. Modulo di persistenza identico per hash. Electron serve Web. Non eseguiti test su dispositivi, account reali, cloud o backup personale 16.12. Lo schema e la 16.12 congelata sono intatti.

Ordine proposto: correggere il falso successo (5), proteggere i rimpiazzi incompatibili (4), rendere durevole il recupero dei trip e verificare i cambi account (3), quindi completare la centralizzazione e il disaccoppiamento (1, 2, 6, 7). Prima di ogni implementazione: doppia autorizzazione specifica e checkpoint locale.

## Fase conclusiva M02 · Protezione locale · Audit READ ONLY del 02/12/2026

La strategia funzionale è approvata. Scelta tecnologica definitiva e implementazione della cifratura richiedono i due ulteriori sì espliciti del pilota. Valgono per NexA Universal unico Core, unico percorso di scrittura e adattatori specifici solo per il sistema operativo. Restano esclusi 16.12 congelata, formule, Supabase, autenticazione e Sync.

### Copertura richiesta

1. Cifrare automaticamente il database operativo e gli archivi locali degli account.
2. Proteggere fallback, backup settimanali, snapshot di recupero e allegati locali, compresi i file e metadati delle buste paga esterni al Core. Inventariare anche archivio LogTen, dati legacy residui e copie temporanee di visualizzazione/esportazione.
3. Generare e custodire automaticamente le chiavi. Nessuna password aggiuntiva per l’uso ordinario.
4. Permettere lettura, scrittura e riapertura offline.
5. Consentire export portabile con o senza password. Mostrare chiaramente che un export senza password è leggibile a chi possiede il file.
6. Ripristinare su altro dispositivo senza dipendere dalla chiave del dispositivo originale. Il backup protetto richiede la password di quell’export. Indicare in anticipo gli allegati inclusi; provare anche il recupero degli archivi separati.
7. Conservare l’ultima copia valida verificata. Scrivere la candidata separatamente, riaprirla, decifrarla, verificarne integrità, schema e contenuto, quindi promuoverla.
8. In caso di indisponibilità della chiave, file corrotto, password errata o errore di I/O, preservare originale e copia verificata. Se esistono dati cifrati, non rigenerare la chiave per tentare l’apertura e non inizializzare un database vuoto.

### Evidenze locali

- Common/modules/operational-persist.mjs 6–14 e 29–51: scrittura di oggetti in IndexedDB e JSON nel fallback localStorage. Nessuna cifratura applicativa individuata nei percorsi esaminati.
- Common/src/storage.mjs 6–48: due generazioni JSON native, vault account separato. Conservare il meccanismo di recupero, aggiungendo verifica di decifrabilità prima di promuovere la candidata.
- Common/pilotlog-16.12.js: export JSON 2064, backup settimanale 3808–3836, copie di recupero 5001–5040 e archivio LogTen separato. Il backup del solo database operativo non dimostra il recupero di tutti i documenti.
- Common/src/payslip-storage.mjs 2–37: directory nativa distinta, documento e metadata.json, salvataggio temporaneo e rilettura prima della promozione.
- Desktop/main.js 61 e 115: origine locale su porta assegnata al lancio. Prima della cifratura verificare accesso alla stessa chiave e allo stesso archivio dopo riavvio. La protezione locale non modifica la visibilità dei dati già trasferiti al cloud.

### Confronto e proposta da approvare

| Soluzione | Ruolo proposto |
|---|---|
| Web Crypto / AES-GCM | Formato cifrato autenticato e versionato comune, IV univoco per operazione con la stessa chiave. Limitare la trasformazione al confine della persistenza. |
| Apple Keychain | Custodire il segreto locale con accessibilità coerente con uso offline e ciclo di vita iOS/iPadOS. |
| Android Keystore | Chiave locale non esportabile per proteggere la chiave dati o svolgere l’operazione nativa. |
| Electron safeStorage | Proteggere la chiave nel processo principale. Verificare disponibilità del backend sicuro e riapertura dopo rilancio. Un backend Linux basic_text è inadeguato. |
| IndexedDB / Web-PWA | CryptoKey non esportabile della stessa origine. Uno script che opera nell’origine può comunque usare la chiave; eliminare i dati del sito può cancellarla. Se IndexedDB contenente la chiave è indisponibile, dichiarare l’errore e conservare la copia valida, senza scrivere segreti o dati in chiaro in localStorage. |
| SQLCipher | Cifra database SQLite. Lo storage operativo attuale usa IndexedDB e file. La migrazione aggiungerebbe lavoro non richiesto; non proposta. |
| fflate | Compressione facoltativa se prove sui backup mostrano un beneficio. Non necessaria per la cifratura o il recupero. |

Export protetto proposto: chiave derivata dalla password con salt e parametri versionati, cifratura autenticata. Al ripristino decifrare e verificare prima della sostituzione, poi risalvare con la chiave locale del nuovo dispositivo. Migrazione Universal: leggere il precedente formato, cifrare su copia, verificare ID, valori manuali e allegati su rilettura e solo dopo dismettere le copie in chiaro. Nessuna scrittura sull’app congelata.

### Prove di accettazione ancora da eseguire

Primo avvio e riapertura offline; aggiornamento da un backup 16.12; errore quota durante migrazione; interruzione fra scrittura e promozione; copia alterata; chiave assente; password errata; ripristino fra dispositivi con entrambi i formati; confronto dei contenuti di database e allegati; isolamento tra account; cancellazione dati del browser e recupero da export; riapertura Electron; assenza di copie locali involontarie in chiaro. Il collaudo multipiattaforma generale resta alla fine. Questo audit non esegue una migrazione né certifica le protezioni dei sistemi operativi su dispositivo.

Fonti primarie e riferimenti tecnici: W3C Web Cryptography API (https://www.w3.org/TR/webcrypto/), MDN AesGcmParams e SubtleCrypto.deriveKey, Apple Restricting keychain item accessibility, Android Keystore system, Electron safeStorage, Zetetic SQLCipher e repository 101arrowz/fflate.

## Riscontro dopo l’intervento del 02/12/2026

Checkpoint locale precedente alle modifiche in `Checkpoints/M02-prima-20261202.tar.gz`. Il sorgente comune di persistenza gestisce apertura e lettura, validazione, accesso ai valori, scrittura durevole, staging degli import, installazione delle copie e accesso al vault. Il Core conserva normalizzazione e identità delle attività. La logica applicativa di conversione dei campi legacy usa ancora il Core. Schema operativo v1.

| Caso verificato con dati sintetici | Esito |
|---|---|
| Quota di emergenza esaurita | Errore osservabile sia al tentativo di scrittura sia al flush. |
| Backup privo di sezioni o database incompatibile | Operazione respinta. Il record preesistente resta leggibile. |
| Recupero del solo trip legacy | Trip riletto dal database dopo completamento della riparazione. |
| Import interrotto, cambio da A a B e ritorno ad A | Rollback in memoria. B apre il proprio archivio. Tornando ad A ricompaiono l’ID originario, il credito manuale zero e il trip. |
| Scrittura nativa fallita, troncata o concorrente | Riprova dopo errore, conservazione della precedente generazione e del vault valido, completamento della revisione intervenuta durante una scrittura. Bridge e filesystem simulati. |
| Errore nella notifica Sync | Il test conferma la persistenza locale del record. |
| Consultazione | Proiezione ed elenco Core lasciano identico lo snapshot. |
| Electron | Selezione e riuso della porta verificati simulando l’ingresso Desktop con directory di profilo temporanea. Il lancio del binario macOS ha restituito SIGABRT prima dell’apertura della finestra. Riapertura reale ancora da provare. |

Suite automatica 49/49. Prove di integrazione eseguite su Common, Web, asset iOS e Android con IndexedDB simulato. Build 18.6 del 02/12/2026 09:57, confronto degli asset comuni identico. Electron usa la cartella Web. In caso di divergenza fra primario e copia di emergenza, l’avvio conserva entrambe e richiede recupero esplicito. La verifica con un backup personale 16.12 e il collaudo su dispositivi fisici restano aperti. La fase di cifratura descritta sopra resta da autorizzare e implementare.

## Protezione locale implementata e verifiche del 02/12/2026

Dopo il secondo sì, il lavoro è proseguito sullo stesso sorgente Universal. La build 18.6 delle 14:15 ha prodotto asset comuni identici per Web, iOS e Android. Electron serve Web. Il progetto 16.12 congelato è escluso dall’intervento.

| Ambito | Implementazione e verifica |
|---|---|
| Database, copia di emergenza e account | AES-GCM al confine della persistenza. In IndexedDB la scrittura del primario e della copia verificata usa la stessa transazione. Su nativo restano le due generazioni su file. Una prova ha danneggiato il primario Web: l’avvio è stato bloccato, la copia verificata è rimasta leggibile e il ripristino esplicito ha restituito gli stessi record. Le copie sul medesimo dispositivo condividono la chiave locale. |
| Chiave per dispositivo | Chiave Web Crypto non esportabile in IndexedDB per Web/PWA. Adattatori locali Apple Keychain, Android Keystore per la chiave di avvolgimento, Electron safeStorage. Nessuna seconda password al normale avvio. La WebApp richiede un contesto sicuro e la conservazione dei dati dell’origine. Un programma eseguito con i privilegi dell’app aperta può accedere ai dati decifrati. |
| Documenti e archivi | Protezione degli allegati Expiry nel Core, dei documenti e metadati delle buste paga conservati separatamente, dei backup settimanali, delle copie di recupero e degli originali LogTen. I riferimenti necessari per individuare file e record, fra cui identificativi di documento, restano visibili. I file esportati volontariamente possono essere in chiaro. |
| Backup portabile | L’esportazione comprende Core, allegati Expiry nel Core e buste paga attribuite al profilo locale selezionato. Da disconnessi comprende le buste paga senza proprietario. L’archivio originale LogTen mantiene il proprio export. Password facoltativa per il file, con PBKDF2-SHA-256 e AES-GCM. La prova fra due profili IndexedDB indipendenti verifica il ripristino con password su una nuova chiave locale e il rifiuto della password sbagliata. |
| Prove automatiche | 54/54. Prove di integrazione sul sorgente e sugli asset Web, iOS e Android con storage simulato. Coperti ID e zero manuale, rollback, account, migrazione di un documento, verifica byte LogTen, scrittura fallita, riapertura e integrità del contenuto. |
| Esecuzione nativa | Type-check Swift riuscito con SDK iPhone e framework Capacitor. Java Runtime e SDK Android indisponibili per compilare il plugin in questo ambiente. Avvio di Chrome ed Electron con profili temporanei terminato con SIGABRT prima dell’interfaccia. La simulazione Electron verifica la stabilità dell’origine. La custodia reale delle chiavi, il ciclo chiusura/riapertura e il trasferimento di un backup completo tra dispositivi fisici restano da collaudare. |

Queste verifiche riguardano cifratura locale e backup esportati. La protezione end-to-end di Payroll e dei documenti Expiry nel trasferimento cloud resta una decisione distinta. Nessun servizio di cifratura remoto introdotto.

Checkpoint locali della fase: prima delle modifiche, alla ripresa e dopo la suite da 54 test, sotto Checkpoints.
