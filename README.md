# 5AHub — Portale classe 5A

Portale statico distribuito tramite **GitHub Pages** con contenuti condivisi tramite Supabase. La pubblicazione non richiede email, password o registrazione: il browser crea una sessione anonima automaticamente.

## Sezioni attive

- **Panoramica:** comunicazioni della classe
- **Ebook:** libri di testo 2026/27 per materia con il link alla piattaforma dell'editore (`site/assets/libri.js`)
- **Calendario:** Google Calendar incorporato, senza agenda settimanale separata
- **Maturità:** carica e condividi PDF, Word, PowerPoint, Excel e immagini (fino a 15 MB)
- **Orientamento:** opportunità e annunci
- **Assemblee:** idee e argomenti, con possibilità di pubblicare
- **Segnala:** Google Forms incorporato direttamente nella pagina

I moduli di pubblicazione scelgono automaticamente la categoria dalla sezione in cui ti trovi; non esiste un menu per selezionare la categoria. La rimozione dei propri post resta consentita alla sessione anonima originale.

## Lavagna di classe (`lavagna.html`)

Vista a schermo intero per la lavagna interattiva (Android o qualsiasi browser): si apre da **https://5ahub.it/lavagna.html** o dalla voce «Lavagna di classe» del menu. Dal browser della lavagna si può anche **installare come app** (menu → Installa app / Aggiungi a schermata Home).

- **Schermo:** orologio, conti alla rovescia (vacanze, 100 giorni, gita, fine scuola, maturità), ora in corso con conto alla rovescia alla campanella, orario di oggi, verifiche e interrogazioni dei prossimi 3 giorni di scuola (da Notion) e prossimi impegni (Google Calendar in modalità agenda). Tiene lo schermo acceso.
- **Ebook:** i libri di testo divisi per materia, ognuno col link alla piattaforma dell'editore (anche nella sezione Ebook del sito). I dati sono in `site/assets/libri.js`.
- **Verifica:** modalità a schermo intero con materia, ora di consegna e tempo rimasto; propone la materia della verifica di oggi e la fine dell'ora in corso.
- **Estrai:** estrattore per le interrogazioni che non ripete nessuno finché non sono usciti tutti (giro); assenti del giorno con un tocco; «Annulla ultima».
- **Timer:** conto alla rovescia con preset, ±1 minuto e suono finale; continua anche se si cambia strumento.
- **Gruppi:** gruppi casuali bilanciati per numero di gruppi o persone per gruppo, esclusi gli assenti.
- **Impostazioni:** elenco studenti, campanelle, orario settimanale (già impostato con l'orario della 5A INF), storico, backup in un file JSON.

Senza sincronizzazione, elenco studenti, orario e storico restano **solo nel browser** del dispositivo (localStorage).

### Stesse impostazioni su tutti i dispositivi

1. In `database/lavagna_sync.sql` sostituisci `CAMBIA-QUESTO-CODICE` con un codice lavagna (almeno 8 caratteri) ed esegui lo script nel SQL Editor di Supabase. Non salvare il file con il codice vero nel repository.
2. Su ogni dispositivo: lavagna → **Impostazioni → Sincronizzazione** → inserisci il codice → **Collega**.

Si sincronizzano studenti, campanelle, orario, conti alla rovescia, video di sfondo, giro delle interrogazioni (estratti, storico, assenti), gruppi e modalità verifica; i dispositivi collegati si aggiornano ogni 30 secondi. I dati stanno nello schema `private` e si leggono/scrivono solo con il codice tramite `hub_board_load` / `hub_board_save` (codice cifrato con bcrypt, blocco dopo 20 tentativi errati in 15 minuti). Per cambiare codice riesegui l'ultima istruzione dello script: i dispositivi andranno ricollegati.

### App Android (APK)

La cartella `android/` contiene una piccola app (`it.fiveahub.lavagna`, «Lavagna 5A») che apre `https://5ahub.it/lavagna.html` a schermo intero, con schermo sempre acceso. Tutto il contenuto arriva dal sito: orario, strumenti e video si aggiornano senza reinstallare l'app. Per ricompilarla su Ubuntu:

```bash
sudo apt install android-sdk-build-tools android-sdk-platform-23 dalvik-exchange apksigner zipalign
android/build.sh            # crea android/Lavagna-5A.apk
```

Dalla versione 1.4:

- **Browser integrato** (`BrowserActivity`): i link esterni e il pulsante «Browser» della lavagna aprono un browser dentro l'app, con barra indirizzi e ricerca Google, avanti/indietro, zoom, siti in versione desktop (o mobile), video a schermo intero, download nella cartella Download e caricamento file. Il pulsante «✕ Lavagna» torna alla lavagna.
- **Avvio automatico** (`BootReceiver`): all'accensione la lavagna apre l'app. Da Android 10 serve il permesso «Mostra sopra altre app», che l'app chiede al primo avvio (anche da Impostazioni → Avvio automatico). L'app va aperta almeno una volta dopo l'installazione.

Dalla versione 1.5:

- **Schermata Home** (consigliato): Impostazioni → Avvio automatico → «Usa come schermata Home». Android apre la lavagna da solo a ogni accensione, senza permessi speciali. Le altre app si aprono dal pulsante **App** della barra laterale; «Torna alla Home originale» annulla. Finché l'avvio non è sistemato, l'app lo chiede a ogni apertura (con «Non chiedere più»).
- **Disegna** (`site/assets/disegna.js`): lavagna per scrivere con penna o dita. Penna con pressione e tasto gomma, evidenziatore, gomma, gomma per tratti interi, linee/frecce (si raddrizzano a 0°/45°/90°), rettangoli, cerchi, 8 colori, 4 spessori, 5 sfondi, più pagine, annulla/ripeti, schermo intero. Il palmo appoggiato cancella e, mentre si usa la penna, le dita non scrivono. Più persone possono scrivere insieme. Il disegno è salvato come vettori nel dispositivo (IndexedDB): se la scheda grafica perde la tela o l'app va in secondo piano, si ridisegna da solo; un controllo chiude i tratti rimasti a metà e ogni errore ripristina la lavagna invece di bloccarla.
- **Disegna: foto e PDF.** «Importa» apre una foto o un PDF (fino a 40 pagine, una pagina della lavagna per ogni pagina del PDF) da annotare. Le immagini restano nel dispositivo.
- **Appunti con QR.** «Appunti» trasforma le pagine in PDF, lo carica nella cartella pubblica `appunti` di Supabase (funzione `lavagna-appunti`, che controlla il codice lavagna) e mostra un QR code. I file si cancellano dopo 120 giorni.
- **Proietta** (`proietta.html`, `assets/proietta.js`): dal PC si condivide lo schermo, dal telefono la fotocamera, senza cavi. La lavagna mostra un codice di 6 cifre e un QR e accetta ogni richiesta. Il video va diretto con WebRTC quando possibile; altrimenti passa dal relay TURN di Cloudflare (gratis fino a 1000 GB al mese), così funziona anche da reti diverse o con i dati del telefono. La segnalazione passa da Supabase Realtime. Con il cavo si usa l'ingresso HDMI della lavagna.
  - Attivare il relay: crea un account gratuito su dash.cloudflare.com → *Realtime* → *TURN* → *Create*, copia **Turn Token ID** e **API Token**, aggiungili in GitHub → Settings → Secrets and variables → Actions come `CF_TURN_KEY_ID` e `CF_TURN_API_TOKEN`, poi avvia a mano il workflow *Distribuisci appunti della lavagna*. Al massimo 150 credenziali all'ora (`private.hub_ice_issued`).
- **Riposo a fine giornata** (Impostazioni): dopo l'ultima ora, nei weekend e in vacanza lo schermo si oscura; la mattina (20 minuti prima della prima ora) si riaccende. Con l'app 1.6 lo schermo si spegne davvero e una sveglia lo riaccende. Mai durante timer, verifica o proiezione.
- **Registro errori** (`database/lavagna_extra.sql`): errori JavaScript, blocchi della pagina oltre 2,5 s e crash dell'app finiscono in `private.hub_board_errors` con modello della lavagna e versione; si leggono e si svuotano da Impostazioni → Registro errori (con il codice lavagna).
- **Aggiornamento dell'app**: `site/app/version.json` + `site/app/Lavagna-5A.apk` (compilato con `PUBBLICO=1 ./build.sh`, senza elenco studenti). La lavagna mostra «Aggiorna app» e dalla 1.6 installa con un tocco. Per pubblicare una nuova versione: alza `versionCode` in `AndroidManifest.xml` e `MainActivity.VERSION_CODE`, compila con `PUBBLICO=1`, copia l'APK in `site/app/` e aggiorna `version.json`.
- **Fluidità** (Impostazioni → Fluidità, per dispositivo): Automatico misura i fotogrammi al secondo e, se la lavagna rallenta, spegne neve e luci animate; Leggera/Minima le spengono sempre (Minima mostra l'immagine del video al posto del video). Gli addobbi sono animazioni CSS sulla GPU, senza canvas.

Per aggiornare un'app già installata serve la stessa chiave di firma (keystore): altrimenti va disinstallata prima, e i dati della lavagna si perdono (esporta prima il backup dalle impostazioni).

### App Android separata: 5AHub Proietta

La cartella `android-proietta/` contiene l'app mittente per telefoni e tablet Android, separata dall'app **Lavagna 5A**. Usa `MediaProjection` per acquisire lo schermo intero e un servizio in primo piano di tipo `mediaProjection` per mantenere la condivisione attiva quando si passa ad altre app. Il flusso video viene inviato con WebRTC e usa lo stesso canale Supabase Realtime `proietta-CODICE` della lavagna.

- Package: `it.fiveahub.proietta`; nome: **5AHub Proietta**.
- La richiesta di autorizzazione Android viene mostrata a ogni nuova sessione; Android 14+ non consente di riutilizzare il token MediaProjection.
- L'app Lavagna non include il servizio MediaProjection e non può avviare la cattura dello schermo. La sua scheda «Proietta» resta solo ricevitore.
- Build locale: da `android-proietta/` esegui `gradle :app:assembleDebug` con JDK 17 e Android SDK.
- Build automatica: GitHub Actions → **Build 5AHub Proietta Android**. L'APK di test è disponibile come artifact `5AHub-Proietta-debug` per 30 giorni.

L'APK generato dalla CI è una build debug per test. Prima di distribuirlo stabilmente occorre configurare una chiave di firma release e verificare la connessione su dispositivi Android reali e su reti differenti.

### Addobbi

La lavagna si addobba da sola in base alla festività vicina: **Natale** (1° dicembre – Epifania: neve e lucine), **Carnevale** (fino al sabato grasso ambrosiano: coriandoli e bandierine), **Pasqua** (le due settimane prima fino al martedì dopo Pasquetta: petali e bandierine pastello), **Estate** (20 maggio – 15 settembre: sole e bolle). La data di Pasqua è calcolata per ogni anno. Dalle Impostazioni si può scegliere un tema fisso o nessuno; durante la modalità verifica gli addobbi sono nascosti.

### Video di sfondo

I video stanno in `site/assets/sfondi/` e sono elencati in `site/assets/sfondi/sfondi.json`. Per aggiungerne o cambiarne uno:

1. copia il file `.mp4` nella cartella (nome senza spazi, es. `pasqua-2027.mp4`; meglio sotto i 20 MB);
2. aggiungi una voce in `sfondi.json`:
   ```json
   { "file": "pasqua-2027.mp4", "titolo": "Buona Pasqua", "dal": "03-20", "al": "04-10" }
   ```
   `dal`/`al` sono mese-giorno e valgono ogni anno (anche a cavallo di capodanno, es. `12-01` → `01-06`). Senza date il video vale tutto l'anno. `poster` (immagine mostrata mentre il video carica) è facoltativo.
3. pubblica: la lavagna se ne accorge da sola entro 5 minuti.

In modalità «Automatico» si vede il video con le date di oggi; dalle impostazioni della lavagna si può anche scegliere un video fisso o nessuno. Il video parte senza audio: le due icone in basso a destra attivano l'audio e lo mettono a schermo intero.

Le verifiche arrivano dalla funzione `notion-calendar` (`GET …/functions/v1/notion-calendar?upcoming=1`, pubblica e in sola lettura: giorno, ora, tipo, materia e titolo dei prossimi 14 giorni, come nei calendari Google pubblici). I giorni senza lezione 2026/27 sono in `NO_SCHOOL` dentro `site/assets/lavagna.js`.

## Pubblicazione su GitHub Pages

Repository: https://github.com/ambrogiocorti/5AHub

In **Settings → Pages → Build and deployment**, seleziona **GitHub Actions**. Il workflow in `.github/workflows/pages.yml` pubblica la cartella `site` su https://5ahub.it/.

## Configurazione Supabase

1. Abilita **Allow new users to sign up** e **Allow anonymous sign-ins**.
2. In `site/config.js` inserisci solo Project URL e chiave **publishable**, mai chiavi segrete.
3. Per una prima installazione esegui `schema.sql` su un database vuoto.
4. Proteggi il servizio dall'abuso: la piattaforma pubblica non può verificare chi appartiene realmente alla classe.

## Google Forms

Il modulo per le segnalazioni è incorporato in pagina con l'URL `googleFormEmbed` di `site/config.js` e non richiede di aprire una nuova scheda. Se Google ne impedisce l'incorporamento, verifica le impostazioni del modulo e il relativo URL.

## Installazione come web app (PWA)

La cartella `site/` include `manifest.webmanifest`, `sw.js` e icone PNG 192/512. Con GitHub Pages (HTTPS):

- **Android / Chrome:** apri il sito, scegli **Installa** o menu Chrome → **Installa app**.
- **iPhone / Safari:** apri la pagina, tocca **Condividi** → **Aggiungi alla schermata Home** (l'installazione non parte automaticamente su iOS).
- **Windows / Edge / Chrome:** usa il pulsante **Installa** o l'icona di installazione accanto alla barra indirizzi.

Il Service Worker mantiene in cache il guscio grafico dell'app: **contenuti Supabase, Google Calendar e Google Forms richiedono internet**. Per testare la PWA va usato HTTPS o localhost, non un file aperto con `file://`.

## Notifiche push immediate

- **Materiali, comunicazioni, orientamento, assemblee:** i nuovi contenuti vengono inviati in push attraverso un trigger `pg_net` che chiama la Edge Function Supabase `hub-notifications` immediatamente dopo il salvataggio. Tempi di consegna soggetti al browser e alla rete.
- **Google Calendar:** il job Supabase Cron `5ahub-calendar-one-minute` confronta il feed iCal ogni minuto e notifica i nuovi eventi. Il feed di Google può avere ritardi indipendenti.
- **Campanella:** consente di abilitare/disabilitare le notifiche, consultare gli aggiornamenti recenti e impostare le preferenze per contenuti e calendario. Gli avvisi arrivano anche con la PWA chiusa, se il dispositivo supporta Web Push.
- **Android:** icona monocromatica `site/assets/badge-96.png` con solo «5A»; l'aspetto può dipendere dal sistema operativo.
- **Sicurezza:** le credenziali restano su Supabase/GitHub Actions Secrets, mai nel frontend. Non modificare la coppia VAPID per cambiare dominio.

### Dominio ufficiale

Il sito ufficiale è **https://5ahub.it/**, configurato come custom domain di GitHub Pages. La Edge Function usa lo stesso dominio per i collegamenti nelle notifiche. Il codice della funzione viene distribuito automaticamente dal workflow `.github/workflows/deploy-edge.yml` quando cambia `supabase/functions/hub-notifications/**`.


Il vecchio invio programmato da GitHub Actions (`server/worker.mjs`) è stato rimosso: le notifiche partono solo da Supabase.

### Aggiornamento database di dicembre 2026

Esegui una volta `database/fixes_2026_12.sql` nel SQL Editor di Supabase. Serve a:

- riattivare le notifiche su un dispositivo anche dopo che lo studente ha cancellato i dati del sito o reinstallato la PWA;
- limitare a 20 i file caricati nello Storage ogni 24 ore da una stessa sessione;
- rinominare le materie dei materiali già caricati (`Inglese` → `English`, `TPSI` → `T.P.S.I.`), come in Notion.

Finché lo script non è eseguito il sito continua a funzionare come prima.

### CAPTCHA (hCaptcha)

Chiunque può aprire una nuova sessione anonima e ripartire da zero con i limiti. Per questo il sito chiede una verifica **hCaptcha invisibile** quando un browser non ha ancora una sessione (di solito lo studente non vede nulla). La site key pubblica è `hcaptchaSiteKey` in `site/config.js`; la **secret key** va inserita solo in Supabase → Authentication → Attack Protection (provider hCaptcha), mai nel repository.

Ordine: prima si pubblica il sito con la site key, poi si attiva il CAPTCHA in Supabase. Al contrario, nessuno potrebbe creare sessioni nuove. Chi ha già una sessione non viene toccato, e la lettura dei contenuti non richiede mai la verifica.

## Compiti da Notion → Google Calendar (colorati per materia)

La Edge Function `notion-calendar` legge ogni minuto il database Notion **Calendario Scuola** e crea su Google Calendar un evento per ogni elemento compilato (titolo, data e materia):

- **Titolo:** `$Tipo di $Materia - $Titolo`, es. `Compito di Italiano - Es. Pag. 220 n° 1 - 2 - 3 - 4, pag. 245 n° 1` (senza Tipo: `Italiano - …`).
- **Data:** giornata intera, oppure un'ora se in Notion c'è anche l'orario. Gli intervalli restano intervalli.
- **Colori visibili a tutti:** Google mostra il colore del singolo evento solo al proprietario, mai nel calendario incorporato. Per questo ogni materia ha un **calendario pubblico** dedicato (`5A · Italiano`, …), creato automaticamente al primo compito di quella materia. Il sito legge `hub_calendar_sources` e aggiunge questi calendari con il loro colore al calendario incorporato.
- **Modifiche ed eliminazioni:** se cambi titolo, data, tipo o materia in Notion l'evento si aggiorna (o si sposta nel calendario della nuova materia); se elimini l'elemento in Notion, l'evento sparisce. Gli eventi inseriti a mano su Google non vengono mai toccati.
- **Notifiche:** ogni nuovo compito genera una notifica push «Calendario». Al primo avvio i compiti già presenti non vengono notificati.

| Materia | Colore Notion | Colore calendario |
|---|---|---|
| Educazione civica | marrone | Cacao `#795548` |
| English | viola | Vinaccia `#8E24AA` |
| GPOI, Telecomunicazioni | giallo | Banana `#F6BF26` |
| Informatica | grigio | Grafite `#616161` |
| Italiano | verde | Salvia `#33B679` |
| Matematica | blu | Pavone `#039BE5` |
| Motoria | predefinito | Betulla `#A79B8E` |
| Sistemi e Reti | arancione | Mandarino `#F4511E` |
| Storia | rosso | Pomodoro `#D50000` |
| T.P.S.I. | rosa | Fenicottero `#E67C73` |

I colori si cambiano in `supabase/functions/notion-calendar/mapping.ts` (`SUBJECT_COLORS`).

### Configurazione (una volta)

1. **Notion:** su https://www.notion.so/profile/integrations crea un'integrazione interna, copia il token (`ntn_…`). Poi apri il database *Calendario Scuola* → `•••` → **Connessioni** → aggiungi l'integrazione.
2. **Google:** su https://console.cloud.google.com crea un progetto, abilita **Google Calendar API**, crea un **account di servizio** e scarica una chiave **JSON**.
3. **GitHub → Settings → Secrets and variables → Actions**, aggiungi:
   - `NOTION_TOKEN`: il token Notion;
   - `GOOGLE_SERVICE_ACCOUNT_JSON`: tutto il contenuto del file JSON;
   - `GOOGLE_OWNER_EMAIL` (facoltativo): il tuo indirizzo Gmail, per diventare proprietario dei calendari per materia e vederli nel tuo Google Calendar.
4. Esegui il workflow **Distribuisci sincronizzazione Notion → Google Calendar** (Actions → Run workflow).
5. Nel SQL Editor di Supabase esegui `database/notion_calendar_setup.sql`.

Verifica: `select * from public.hub_calendar_sources;` deve mostrare una riga per ogni materia con compiti, e la pagina Calendario del sito mostra gli eventi colorati.

### Solo compiti da oggi in poi

La sincronizzazione copia solo gli elementi Notion con data da oggi in avanti. I compiti passati restano nel calendario così come sono.

### Eliminare i doppioni fatti a mano in 5AINF

Considera solo gli eventi da oggi in poi: quelli passati non vengono più sincronizzati, quindi la copia in 5AINF è l'unica e resta.

1. In Google Calendar apri 5AINF → **Impostazioni e condivisione** → **Condividi con persone specifiche** e aggiungi l'email dell'account di servizio (`…@….iam.gserviceaccount.com`) con **Apporta modifiche agli eventi**.
2. Anteprima, nel SQL Editor di Supabase:
   ```sql
   select net.http_post(
     url := replace((select decrypted_secret from vault.decrypted_secrets where name='hub_notify_endpoint'),'/hub-notifications','/notion-calendar'),
     headers := jsonb_build_object('Content-Type','application/json','x-5ahub-secret',(select decrypted_secret from vault.decrypted_secrets where name='hub_notify_token')),
     body := '{"action":"duplicates"}'::jsonb, timeout_milliseconds := 60000);
   ```
   e dopo qualche secondo `select content from net._http_response order by created desc limit 3;` mostra l'elenco (`list`).
3. Se l'elenco è giusto, rilancia la prima query con `'{"action":"duplicates","confirm":true}'`. Gli eventi eliminati restano 30 giorni nel cestino di Google Calendar.

## Lavagna per più classi

La stessa lavagna (`lavagna.html`) serve più classi, con lo stesso database e senza domini nuovi.

- **Configurazione solo dall'amministratore**: una lavagna nuova mostra «Configura questa lavagna». Inserisci il codice amministratore, scegli o crei la classe, e la lavagna riceve una **chiave sua** valida solo per quella classe. Il codice amministratore non resta sulla lavagna; la lavagna non può cambiare classe e le sue impostazioni non hanno sezioni di amministrazione.
- **Pannello riservato** `gestione.html` (non collegato dal sito, escluso dai motori di ricerca): classi (crea, rinomina, elimina), riepilogo di ogni classe, lavagne collegate con «Scollega», registro errori di tutte le classi. Il codice resta solo nella scheda e si cancella dopo 30 minuti di inattività.
- **Dati per classe**: studenti, campanelle, orario, conti alla rovescia, estrazioni, gruppi, verifica in corso e profilo (nome, anno, colore, video caricato, Google Calendar, giorni senza lezione in più), modificabili dalle Impostazioni della lavagna di quella classe.
- **Calendario**: la 5A usa Notion per le verifiche; le altre classi incollano il link pubblico del loro Google Calendar. Gli eventi con «Verifica» o «Interrogazione» nel titolo vanno in «Verifiche in arrivo».
- **Video**: ogni classe carica il suo (MP4/WebM, max 50 MB) nella cartella pubblica `sfondi/<classe>/`. In `sfondi.json` il campo `classi` limita un video ad alcune classi.
- **5A**: le lavagne già collegate con il codice lavagna della 5A continuano a funzionare come prima.
- **Installazione**: scrivi il codice amministratore in `database/lavagna_classi.sql` ed eseguilo nel SQL Editor; poi esegui `database/lavagna_dispositivi.sql`.

## App 5AHub Proietta (telefono Android)

- La scheda **Proietta** della lavagna mostra in basso a destra un QR per scaricare l'app. Il link viene da `site/app/proietta.json`: `apk` (ora) oppure `playStore` (quando c'è, ha la precedenza).
- La pubblicazione del sito copia in `site/app/5AHub-Proietta.apk` l'ultima build riuscita su main (workflow «Build 5AHub Proietta Android»), e si ripete a ogni nuova build.
- **Firma fissa** (facoltativa, consigliata): con i Secrets `PROIETTA_KEYSTORE_B64`, `PROIETTA_KEYSTORE_PASSWORD` e `PROIETTA_KEY_ALIAS` ogni nuova versione si installa sopra la precedente. Senza, ogni build ha una firma diversa e per aggiornare l'app va disinstallata.
