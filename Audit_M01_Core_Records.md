# M01 — Core Records · NexA Universal
01/12/2026 · Audit ante intervento. MAIN indica Common/pilotlog-16.12.js del progetto Universal. Nessuna implementazione effettuata.

## Inventario e decisioni
| Punto | Evidenza corrente | Proposta |
|---|---|---|
| 1 · Numero volo | Common/modules/core-records.mjs, 6 e 172–176. Entrambe estraggono le ultime 2–4 cifre. Solo normalizedFlightDigits compatta gli spazi. «MAC4 58 » produce rispettivamente stringa vuota e «458». | Condividere eventualmente la sola estrazione del suffisso. Mantenere i due ingressi e il trattamento distinto degli spazi e degli zeri. |
| 2 · Merge | 81–114 e 145–171. Merge Core sceglie per timestamp, revisione e autorità. Merge duplicati sceglie per completezza. Solo il secondo combina i lock con OR e imposta revisione massima e ultimo timestamp. Il primo normalizza il risultato. | Estrarre soltanto la combinazione dei campi e della provenienza. Lasciare scelta del record primario, ID, status, lock, timestamp e normalizzazione ai rispettivi chiamanti. |
| 3 · Classificazioni | Riga 1 importa tre simboli da activity-menu.mjs. Alias 31–57, canonicalDutyType, inferGroundDutyType e migrateActivityFields convivono con colori, etichette e preferenze del menu. | Isolare la tassonomia operativa dalle presentazioni. Preservare gli export pubblici del menu per i chiamanti attuali e verificare che Core possa essere importato senza UI. |
| 4 · Scritture | MAIN 226–256. commit normalizza, confronta hash, aggiorna revisione, notifica Crew Directory e installa i record. replace conserva gli ID fuori selezione e quelli assenti dall’input. upsert richiama Duty e notifica Sync per modifiche derivate. remove richiede manual:true. persist attende flush. replaceEntryActivitiesDurable compone sostituzione e flush. | Trasferire una sola implementazione per operazione. Preservare chiamanti, ordine, risultati e propagazione errori. Iniettare accesso al database, indicizzazione Crew, ricalcolo Duty, notifica Sync e persistenza. M02 mantiene il salvataggio fisico. Distinguere il commit delle attività dalla sostituzione dell’intero database in ripristino/sync. |
| 5 · Legacy | 25–54. Vedi matrice seguente. | Primo intervento proposto: conservare i sei campi senza conversione attestata quando presenti. Evitare conversioni speculative, non aggiungerli alle nuove entry e verificare gli effetti su hash, merge e authority score prima di dichiarare la soluzione compatibile. |
| 6 · Contratti sensibili | 31–80, 115–144, 177–207. Match diretto, unicità, fallback schedulato, punteggi e exactOperationalMatch hanno finalità diverse. | Congelare regole e tolleranza. Coprire parità di punteggio, ambiguità, zero manuale, LogTen, stato locked, orari a cavallo della mezzanotte e origini con ID diversi prima del refactoring. |
| 7 · Dipendenze | Factory Core riga 5, cablaggio MAIN 376. makeActivityId genera identità assente; recordRevision e entryManualField governano revisione e precedenze; canonicalDutyType e upper normalizzano; isFlight, isDhd, isSim, isGround, isStby selezionano il ramo di confronto. | Preservare firma, semantica e valutazione dei predicati. Nel MAIN entryManualField include timeOverrides oltre a manualFields (553–556). |

## Matrice dei campi legacy trattati da stripLegacyActivityFields
| Campo | Esito nel normalizzatore |
|---|---|
| status | canonicalActivityStatus produce activityStatus secondo priorità esistenti, inclusi locked, origine LogTen e marker di completamento. Valori sconosciuti ricadono in PLANNED. |
| std | Fallback di schedOut |
| sta | Fallback di schedIn |
| report | Fallback di onDuty |
| end | Fallback di offDuty |
| minutes | Fallback numerico di totalDuty, dopo totalDuty e dutyMinutes |
| notes | Fallback di remarks |
| scheduleTotal | Fallback di schedBlock quando assente o vuoto; lo zero canonico prevale |
| flight | Eliminato senza destinazione verificata |
| instructionType | Eliminato senza destinazione verificata |
| trainingSector | Eliminato senza destinazione verificata |
| instructorFlightTime | Eliminato senza destinazione verificata |
| instructorExaminer | Eliminato senza destinazione verificata |
| multiCrew | Eliminato senza destinazione verificata |

La matrice descrive il percorso che passa per normalizeCoreActivity. Un database già normalizzato può essere caricato direttamente. La prova con valori sentinella mostra la perdita nella trasformazione, senza stabilire che uno specifico archivio reale contenga tali campi o che il loro significato coincida con un campo moderno.

## Riscontri e limiti
- Suite corrente: 41 test superati. Prova aggiuntiva sul modulo reale in memoria con dipendenze iniettate e nessun caricamento di Payroll o Sync.
- Un record sintetico ha mantenuto ID e input originale, convertito otto alias ed eliminato sei valori sentinella. Due record in conflitto hanno prodotto ID primari differenti secondo il merge, preservando il credito manuale zero. Match schedulato positivo a 15 minuti e negativo a 16.
- Lo stesso file Core compare in Common, Web e nelle risorse iOS e Android (hash identico). Electron usa Web. Nessuna build richiesta dall’audit.
- Non verificati un backup reale 16.12, tutte le scritture a runtime o l’isolamento dell’intera applicazione da Sync. Prima della chiusura servono prove mirate di consultazione senza persistenza, import/ripristino, upsert, sostituzione, cancellazione esplicita, flush fallito e compatibilità multipiattaforma.
- Ogni intervento richiede checkpoint locale e due sì specifici. La versione congelata resta fuori perimetro.

## Intervento autorizzato · punto 5 · 01/12/2026

Il Core conserva sul record i sei campi legacy con nome e valore originali, anche se zero, false o null. Non li aggiunge se assenti. Il conteggio dei campi per l’autorità del record li esclude per mantenere le precedenze precedenti sui record normalizzati. I dati restano inclusi nel normale hash del contenuto.

Checkpoint prima dell’intervento. Suite locale 43/43, incluse due nuove prove di regressione. Snapshot sintetico nella struttura legacy flights, successivo ripristino del database normalizzato, consultazione e commit senza variazioni verificati in memoria su Common e sui tre output Web, iOS e Android. ID e revisione invariati. Electron serve l’output Web. Nessun backup personale o dispositivo reale utilizzato. Gli altri punti di M01 restano aperti.

## Intervento autorizzato · punto 1 · 01/12/2026

Dopo il checkpoint locale, estratta nel Core la sola lettura delle ultime 2–4 cifre. rawFlightDigits e normalizedFlightDigits mantengono ciascuna la preparazione originale della stringa e gli stessi chiamanti. Confronto diretto con il modulo del checkpoint su 460 input per entrambe le funzioni e 9.660 confronti di matching, tutti equivalenti. Suite 43/43. Verificata identità SHA-256 del Core in Common, Web, iOS e Android. Electron utilizza Web. Punti 1 e 5 completati; punti 2, 3, 4, 6 e 7 ancora aperti.

## Chiusura tecnica M01 · punti 2, 3, 4, 6 e 7 · 01/12/2026

- **2.** Il Core condivide la combinazione dei campi e della provenienza in mergeActivityFields. La scelta dei due record, le regole di lock/status, revisione e timestamp rimangono quelle specifiche di ciascun merge.
- **3.** activity-types.mjs contiene tipi, alias e migrazione. Il Core importa la tassonomia direttamente. activity-menu.mjs mantiene gli export compatibili, il comportamento del menu e le label.
- **4.** createCoreActivityWriter in core-records.mjs implementa le sei operazioni sulle attività. MAIN collega la stessa istanza a database corrente, Crew Directory, Duty, notifica Sync e flush di Persistence. Il writer acquisisce il database al momento della chiamata anche durante import e restore. La persistenza fisica resta affidata a M02. Il ripristino di un database intero conserva il suo percorso preesistente.
- **6.** Protezione tramite regressioni per normalizzazione, matching, parità di autorità, override manuali, completezza e selezione del vincitore. Sul checkpoint iniziale sono stati confrontati entrambi i merge e tre funzioni di matching su tutte le coppie di 60 record sintetici: 18.000 risultati identici. Verificati anche i limiti 15/16 minuti a cavallo della mezzanotte e il rifiuto dei candidati ambigui.
- **7.** Documentato e verificato il contratto delle dieci dipendenze della factory Core. Il test del writer usa persistenza in memoria senza caricare Payroll o Sync, verifica consultazione isolata, assenza di commit superflui, revisione, sostituzione parziale, cancellazione esplicita e propagazione del fallimento di flush.

Checkpoint locali per i cinque punti. Suite: 45/45. Build allineata nelle tre destinazioni. Prove di importazione e ripristino di uno snapshot sintetico e di reimportazione ICS eseguite separatamente su Common, Web, risorse iOS e risorse Android. Electron serve Web. I sette punti di M01 sono tecnicamente completati. Restano al collaudo generale l’esecuzione sui dispositivi e la verifica con un backup reale 16.12. La versione congelata è esclusa da tutti gli interventi.
