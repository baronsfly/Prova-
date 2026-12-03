# NexA Universal — audit preliminare Single Source / On-Demand Build

02/12/2026. File di lavoro successivo alla validazione M02 per il passaggio di fase. Ispezione dei sorgenti in lettura. Esecuzioni e build in una copia temporanea fuori dal progetto, con le dipendenze già installate. Nessun dato personale impiegato. Baseline funzionale aperta.

## Stato dei punti del mandato

| Punto | Esito attuale |
|---|---|
| 1 · Posizionamento | Accettato dopo M02, prima di Quality Control e Acknowledgements e M03. |
| 2 · Obiettivo | Inventario completato. Riduzione delle copie ancora da implementare e misurare. |
| 3 · Audit | Inventario, hash, dimensioni, test, rischi e proposta disponibili. Baseline non validata per i controlli sotto indicati. Checkpoint Git della baseline rinviato. |
| 4 · Architettura | Piano proposto. Implementazione da autorizzare. |
| 5 · Vincoli | Rispettati durante l’audit. Equivalenza da verificare dopo l’intervento. |
| 6 · Rischi | Identificati. Mitigazioni da implementare e provare. |
| 7 · Accettazione | Disponibile la build pulita di riferimento. Mancano le prove della nuova struttura, gli avvii e i pacchetti reali. |
| 8 · Report finale | Da redigere al termine con confronto prima/dopo e rollback verificato. |
| 9 · Benefici | Stima limitata alle copie degli asset nella directory di sviluppo. |

## Inventario misurato

Misura dei byte logici e SHA-256 per percorso relativo, esclusi i metadati .DS_Store. Nessuna equivalenza ipotizzata fra dimensione logica e spazio fisico APFS.

| Percorso | File | Byte | Ruolo osservato |
|---|---:|---:|---|
| Common | 259 | 15.920.365 | Sorgenti, moduli, documenti Web, risorse, vendor e quattro sorgenti in src. |
| Web | 256 | 15.977.630 | Output servito da Desktop/main.js e indicato come webDir da Capacitor. |
| IOS/App/App/public | 258 | 15.977.630 | Risorsa cartella incorporata dalla fase Resources di Xcode. |
| Android/app/src/main/assets/public | 258 | 15.977.630 | Asset del modulo app inclusi da Gradle. |
| Desktop | — | — | Finestra, server locale, preload, IPC e assistente roster specifici. Riutilizza Web senza una quarta copia di questi asset. |

Tutti i 256 percorsi Web coincidono per hash in entrambe le destinazioni mobili. Le due destinazioni hanno inoltre cordova.js e cordova_plugins.js di zero byte ciascuno. Dei 256 file Web, 252 sono identici ai rispettivi originali Common (15.318.136 byte). Gli altri quattro sono native.js compilato da esbuild, index.html con badge versione, pilotlog-16.12.js con versione e build ID, sw-16.12.js con cache e liste PWA. Il manifest Web punta alla radice relativa e alle icone distribuite.

Con un unico output su richiesta al posto di tre copie permanenti, la differenza lorda per le due copie mobili è 31.955.260 byte e 512 istanze di asset condivisi. Dopo pulizia di tutti e tre gli output il massimo teorico lordo è 47.932.890 byte. Esclusi manifest futuri, cache di build, dipendenze e pacchetti installabili. Nessuna misura dei crediti IA o del peso installato.

## Percorsi e limiti attuali

- scripts/build.mjs usa Common, crea una directory temporanea, genera gli asset, copia nelle tre destinazioni e confronta gli hash fra destinazioni. Il confronto finale non attesta da solo che un output già su disco sia attuale rispetto al sorgente. La copia successiva nelle tre directory può interrompersi a metà. La funzione mirror elimina anche i file extra nella destinazione salvo le due eccezioni Cordova.
- package.json espone build, dev, sync, test, test:browser, ios e android. dev richiama scripts/dev.mjs, assente. sync avvia il build e capacitor sync. Gli script ios e android aprono gli IDE.
- IOS/App/App.xcodeproj/project.pbxproj incorpora public nella fase Resources. Non è presente una fase di generazione del Common prima della copia. Conservare storyboard, asset catalog, configurazioni, privacy manifest, plugin Swift e risorse native.
- Android/app/build.gradle usa gli asset della struttura standard e applica capacitor.build.gradle. Non è emersa una dipendenza Gradle dalla generazione Common. Conservare manifest, plugin Java, risorse Android e configurazione Capacitor.
- Desktop/package.json avvia desktop-entry.js che carica main.js. Il server usa ../Web senza un controllo preventivo di provenienza. Nessun comando di packaging Electron dichiarato in Desktop/package.json. La distribuzione standalone richiede una verifica di come il pacchetto includa le risorse oggi esterne a Desktop.
- Git HEAD 423d8a3. Nessun file Common tracciato all’audit, 252 percorsi Web tracciati e 37 percorsi Main nell’indice. Gli output mobili sono già ignorati. Prima di togliere Web dal versionamento occorre un checkpoint locale che includa i sorgenti reali, gli adattatori e i test. Escludere credenziali, dati utente e dipendenze. Il checkpoint M02 in formato tar resta disponibile.

## Baseline eseguita

| Controllo | Esito |
|---|---|
| npm test | 54/54 superati. |
| node tests/credit-hours-night.mjs | Superato. |
| node tests/trip-hourly-rate.mjs | Fallito alla prima asserzione, che attende 1.440 minuti di layover per 24 ore senza attività. Il test autonomo non rientra nel glob npm test. Serve distinguere fixture, aspettativa storica e comportamento corrente. Nessuna modifica alle formule autorizzata da questo file. |
| npm run test:browser | Fallito con “No tests found”. Il runner tenta di caricare file node:test; non è dimostrato alcun test Playwright superato. |
| npm run dev | Fallito per l’assenza di scripts/dev.mjs. |
| npm run build | Superato partendo da Common senza Web e senza output mobili. Tre destinazioni identiche. Tempo reale 0,58 s in una singola esecuzione con dipendenze già disponibili. Il checkout temporaneo usa il suffisso local perché privo di .git. |
| Avvio e packaging su piattaforme | Non attestati da questa build. In M02 erano stati verificati i sorgenti Swift con l’SDK; mancava Java per Android e Chrome/Electron si fermavano prima dell’interfaccia con SIGABRT. Nessun collaudo reale conteggiato in questa baseline. |

## Proposta da approvare dopo la baseline

1. Diagnosticare il test Trips con fixture sintetiche, confrontandone gli input con il chiamante reale. Per il runner browser predisporre un controllo Playwright eseguibile sul normale ingresso Web. Ripristinare il comando dev. Registrare un esito per ogni comando; trattare eventuali modifiche funzionali a Trips separatamente.
2. Dopo la validazione, creare un checkpoint Git locale ripristinabile con Common e gli adattatori nativi; verificare il ripristino in un checkout temporaneo prima di rimuovere copie tracciate.
3. In scripts/build.mjs generare una directory di staging e un manifest con hash degli input, configurazione, strumenti e output trasformati. Verificare completezza e hash prima della pubblicazione; preservare l’ultima build valida su errore. La chiave di riuso deve rilevare modifiche locali anche senza commit. Generare una volta per contenuto e solo per la destinazione richiesta.
4. Collegare gli ingressi Web e Desktop con package.json, Desktop/package.json e Desktop/main.js. Conservare la porta locale stabile di M02. Per Xcode verificare una fase precedente a Resources e il percorso effettivo nel bundle; per Gradle usare una dipendenza della fase di merge degli asset per variante. Verificare il percorso in Archive e nei pacchetti Android/Electron, oltre all’avvio dagli IDE.
5. Aggiornare capacitor.config.json e le regole Git solo dove richiesto dal percorso prescelto. Comando di pulizia limitato a directory esplicitamente marcate come generate; rifiutare percorsi esterni, link simbolici o directory senza marcatore. Verifica indipendente degli asset nei pacchetti.
6. Eseguire build fredda e incrementale, modifica reversibile di un fixture, risorsa assente/alterata, build interrotta, riapertura offline e regressioni M02. Misurare prima/dopo. Consegna e accettazione prima del checkpoint finale e del modulo successivo.

Il piano non richiede nuove librerie o servizi. I percorsi finali e la fattibilità dei passaggi nativi richiedono prove prima della rimozione di qualsiasi directory.

### Diagnosi del controllo Trips del 02/12/2026

Riprodotto lo stesso intervallo sintetico (18 dicembre ore 10:00 → 19 dicembre ore 10:00, nessuna attività). Il test autonomo inietta layoverRate. Il chiamante attuale in Common/pilotlog-16.12.js usa layoverAllowance ed engineLayoverConfig, che legge le opzioni di Settings / Payroll.

| Configurazione provata | Minuti trip | Minuti pagabili | Importo lordo |
|---|---:|---:|---:|
| Parametro storico del test, layoverRate 25 | 1.440 | non attivati | 0 |
| Configurazione Universal, ore abilitate, zero deduzioni, tariffa 25 | 1.440 | 1.440 | 600 |
| Stessa configurazione con tariffa 40 | 1.440 | 1.440 | 960 |

Prova eseguita in Node con il normalizzatore Universal, la funzione di configurazione estratta dal chiamante effettivo e il motore comune. La lettura di un trip sintetico già salvato conserva l’importo 999. Il test storico si aspetta anche una tariffa come quinto argomento, ricalcolo in lettura e azzeramento automatico in presenza di contanti: queste aspettative richiedono controlli distinti sui percorsi correnti, inclusi importi manuali e inclusione nel cedolino. La prova isola la causa del primo fallimento. Nessuna convalida generale di Layover, UI o Sync.

Proposta per la baseline: aggiornare il test Trips ai contratti correnti conservando i casi di durata, tariffa, importo manuale e contanti; predisporre runner e smoke test Web e ripristinare il comando dev. Conservare il controllo come parte della suite ordinaria. Verificare gli esiti prima di un checkpoint Git della baseline. Nessun intervento sulle formule o sulla struttura autorizzato dalla sola diagnosi.

## Verifica del 03/12/2026 — generazione per destinazione

La prova in una copia temporanea di Universal, con dipendenze locali già installate e directory di output inizialmente assenti, ha generato 256 file Web e le risorse equivalenti iOS e Android. Una singola misura della build condivisa completa ha richiesto 0,98 s. La rigenerazione dopo cancellazione di un CSS Web e alterazione del corrispondente CSS iOS ha richiesto 0,72 s. Entrambi sono tornati identici al sorgente.

La modifica di un CSS nella copia temporanea è arrivata a Web, iOS e Android con i rispettivi comandi di build. Ogni comando ha modificato solo la destinazione richiesta. Il ripristino del fixture ha restituito il precedente identificativo di build. Electron usa Web. Questa prova copre la generazione degli asset e non misura l'avvio o il packaging delle app.

Xcode ha interrotto la risoluzione SwiftPM prima della fase asset: accesso alla cache negato; al secondo tentativo con cache temporanea, sandbox_apply non consentito. L'ambiente non ha individuato un runtime Java per la build Gradle. Restano aperti packaging nativo, avvio effettivo Electron, pubblicazione resistente alle interruzioni, pulizia verificata e riduzione misurata delle copie permanenti. Nessuna copia permanente eliminata in questa verifica.

### 03/12/2026 — Interruzione prima dello scambio

Su macOS, in copia temporanea 18.6, errore simulato del processo di scambio (uscita 77) separatamente per Web, iOS e Android. Dopo ciascun errore i 774 percorsi e SHA-256 complessivi della build con fixture CSS sono rimasti identici. Nessuna directory .nexa-stage-* residua a fine prova. Rimossa la fixture, la build completa ha ripristinato ec844f24994db5c2-local sulle tre destinazioni. Electron condivide Web, avvio non verificato. La prova riguarda un errore gestito prima dello scambio. Restano da verificare arresto forzato e coerenza tra destinazioni durante una pubblicazione sequenziale interrotta.

Prova successiva con SIGKILL del processo Node prima dello scambio iOS (137). Web aggiornato, iOS e Android ancora alla versione precedente, staging iOS residuo. La successiva build completa riallinea le tre destinazioni. Coerenza globale durante interruzione NON garantita.

### 03/12/2026 — Recupero installato in scripts/build.mjs

La build completa lascia /.nexa-build-pending (escluso in .gitignore) fino alla verifica di tutte le destinazioni. In copia isolata dello script installato, tre SIGKILL prima dello scambio iOS hanno prodotto uscita 137. Ripartenze Web, iOS e Android provate separatamente, ciascuna con tre destinazioni verificate, CSS e manifest identici e indicatore rimosso. Successiva build Web limitata a Web. Per recupero manuale eseguire npm run build. Il recupero avviene alla build successiva. Non garantisce simultaneità, pulizia degli staging orfani o protezione da build concorrenti. Avvio e packaging nativi esclusi dalla prova.

### 03/12/2026 — Esito della prova di pulizia

Checkpoint parziale locale 9cd9b21 in Checkpoints/SingleBuild-audit-20261203-062929.git. Ripristino dei 260 file Common verificato con diff. Il repository principale ha indice in sola lettura, 0 file Common e 252 Web tracciati, 15 dei quali modificati. Nessuna rimozione nel progetto principale. Prima e dopo restano 756 copie identiche per 45.954.042 byte. Cinque file per piattaforma differiscono dalla nuova generazione, inclusi bundle, manifest e risorse trasformate. Conservare gli originali fino alla riconciliazione.

Nella copia temporanea i comandi node scripts/build.mjs web, ios e android hanno impiegato rispettivamente 0,55, 0,45 e 0,44 secondi. Dopo verifica SHA-256 e rimozione dei soli output generati nella copia, sono rimasti quattro file Cordova. npm run build (script Node eseguito direttamente) ha ricostruito in 1,05 s tutti i 775 file con hash identici alla prima generazione isolata. Nessun guadagno di prestazioni dimostrato. Per avvio usare npm run dev oppure npm --prefix Desktop start. Non verificati packaging e avvii nativi.

Validazione sospesa. quality/run.mjs richiede Web prima della scansione e tre output per shared-assets. Occorre integrare la rigenerazione prima della scansione preservando la rilevazione delle alterazioni. NQC completo non eseguito per il divieto di avviare Chrome via Playwright. 54/54 test Node superati, test separato trip-hourly-rate fallito e fuori ambito. Nessun checkpoint finale. Per recuperare Common in una cartella vuota usare git --git-dir=Checkpoints/SingleBuild-audit-20261203-062929.git archive 9cd9b21 Common | tar -xf - -C "$DEST" con DEST impostata a una directory vuota.

### 03/12/2026 06:34 — Stato aggiornato dopo la pulizia effettiva

Questa sezione aggiorna i risultati preliminari. Modificati scripts/build.mjs (controllo file locali, serializzazione tramite flock in Python 3 su macOS, pulizia verificata), package.json (clean:assets, prequality, pretest:browser), .gitignore e questo rapporto. Nessuna modifica a Common. Prima della pulizia, archivio Git locale Checkpoints/SingleBuild-clean-20261203-063300.git, commit b706331. Estrazione e confronto ricorsivo riusciti su Common e le tre directory di output. Il checkpoint è parziale e non sostituisce il repository principale.

Sul Main npm run build, npm run clean:assets, npm run prequality hanno ricreato lo stesso identificativo 3935e6d60372a6a4-423d8a3. SHA-256 dei tre manifest identico. Pulizia finale eseguita. Da 775 file (48.241.641 byte logici) a quattro bridge Cordova vuoti mantenuti nelle directory native. Rimossi 756 duplicati e 15 prodotti trasformati o manifest. Spazio effettivamente liberato sul disco non misurato. La generazione ricrea le copie richieste fino al successivo npm run clean:assets. In copia isolata verificati blocco su file inatteso, avvii concorrenti Web e iOS e ripresa Android dopo SIGKILL su iOS. 54/54 test Node superati.

Avvio con npm run dev, npm --prefix Desktop start, build Xcode o Gradle. npm run quality genera prima le tre destinazioni. Per ripristinare gli output correnti usare npm run build. Per estrarre la versione precedente eseguire git --git-dir=Checkpoints/SingleBuild-clean-20261203-063300.git archive b706331 | tar -xf - -C "$DEST" con DEST cartella vuota, poi confrontare prima di ripristinare.

Validazione sospesa. L'indice Git principale è in sola lettura. Le 252 voci Web già tracciate risultano cancellate nel working tree e Common resta non tracciato. Prima del commit occorre includere Common e rimuovere Web dall'indice verificando il diff. Non effettuare un commit delle sole cancellazioni. Il controllo completo richiama Chrome tramite Playwright, vietato in questa sessione. Restano test Trips separato, avvio e packaging nativi, verifiche offline e dati, validazione finale e checkpoint di accettazione. Nessuna distribuzione.

### Verifiche supplementari 03/12/2026

Build Web temporanea 84b8e7edbcf507e8-local avviata nel browser integrato con profilo vuoto. Da Roster, Settings mostra Account Settings. Prova manuale distinta dal test automatico Chrome. Esecuzioni separate con esito positivo di fast-check, Dependency Cruiser (0 violazioni), Vitest (3/3), credit-hours-night e benchmark. jscpd rileva 15 corrispondenze. Knip termina con codice 1 e segnala 6 file. Nessuna deroga applicata. Java non disponibile. Indice Git principale ancora in sola lettura.

### 03/12/2026 — Coerenza Electron e prova Git

Le 15 corrispondenze jscpd si distribuiscono fra ACARS/Alarm (2), screenshot-grid e integrazione (6), CSS (2), JS centrale (3) e test (2). Knip segnala 16 esportazioni in sei moduli applicativi. Nessuna di queste segnalazioni riguarda scripts/build.mjs. Nessuna esclusione applicata.

In clone locale temporaneo con indice separato, 259 file Common (escluso .DS_Store), zero Web tracciati, generazione completa e 54/54 test riusciti con dipendenze locali. La simulazione non aggiorna l'indice principale. Anche 37 percorsi Main risultano già assenti dal working tree originale. Non includere automaticamente tali cancellazioni.

Rilevata differenza di bundle fra avvio da Desktop e da radice. Impostata absWorkingDir alla radice di progetto in scripts/build.mjs. Sul progetto principale entrambe le invocazioni ora producono 04dffe9b6bd15364-423d8a3, con tre manifest identici byte per byte. 54/54 test Node superati dopo la modifica. Pulizia finale di 771 file. La prova Desktop riguarda la generazione delle risorse, non l'avvio del processo Electron.

### 03/12/2026 06:38 — Passaggio Git e diagnosi NQC

Git principale rifiuta anche git add --dry-run per index.lock (Operation not permitted). Il comando locale NexA Single Build Git.command prepara l'indice senza commit, rimuove solo Web dal versionamento e lascia Main fuori dalle operazioni. Verificato in clone isolato con indice inizialmente pulito, 259 file Common e zero Web tracciati. Estrazione dell'indice, generazione di tre destinazioni e 54 test riusciti. Prima di un eventuale commit controllare git diff --cached e le modifiche native preesistenti ancora fuori indice. La prova non costituisce un checkpoint finale.

quality/run.mjs supporta npm run quality -- --diagnostic-no-chrome. Questa modalità registra obbligatoriamente FAIL per browser non eseguito. Il comando ordinario resta invariato. Report QualityReports/2026-12-03T06-38-21-357Z-4025 con 7 PASS, 1 WARNING (jscpd), 3 FAIL (Knip, trip-hourly-rate, browser non eseguito). Il test storico passa un valore numerico al posto della configurazione attuale e attende il ricalcolo di record che oggi vengono copiati. Nessun intervento su Layover. Controlli sintattici Swift, progetto Xcode e JS Desktop superati. Pulizia finale effettuata. Validazione e rilascio sospesi.
