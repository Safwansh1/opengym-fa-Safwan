# OpenGym Projekt- und Handoff-Dokument

> Ziel: lückenlose Übergabegrundlage für eine andere KI, einen neuen Chat oder die eigene Entwicklungsumgebung.
> Stand: 20.12.2026, Branch `main`, letzter Commit `5d2517a7e`.
> Wichtige Markierungen:
> - **[BESTÄTIGT aus Chat]** = wurde im bisherigen Verlauf konkret besprochen, umgesetzt oder verifiziert.
> - **[ANNAHME]** = plausible Arbeitshypothese, aber nicht im Chat entschieden oder bewiesen.
> - **[OFFEN/IM CHAT NICHT GEKLÄRT]** = fehlt; nichts erfinden.

---

## 1. Executive Summary

OpenGym ist eine selbst-gehostete Gym- und Körpergewichts-App (React-Frontend, Node-API, optionales Health-Hub-Modul) mit Passkey-Login, PWA und Capacitor-Apps für Android/iPhone; Server und Daten bleiben beim Nutzer, es gibt kein Drittanbieter-Konto und keine Telemetrie. Der bisherige Chat hat daraus ein deutlich breiteres System gemacht: Health-Hub mit 30-Minuten-Server-Sync, deduplizierten Schritten aus Huawei/Health Sync, Schlaf-`wakeTime`, Stay-Fit-Ernährung mit Rezepten und Kochassistent, Ernährungsbericht in Statistik, Handy-Widgets (JSON-Feed, HTML-Seite, drei native Android-Widgets), Code-Login ohne Passkey für die Android-WebView und eine APK, die direkt den eigenen Server lädt. [BESTÄTIGT aus Chat]

Die im Chat mehrfach genannte „geplante Watch-Integration“ wurde in diesem Verlauf **nicht** als eigenes Watch-Feature entschieden oder gebaut; im Repo existieren nur die im CLAUDE.md-Projektüberblick genannten Watch-Schalen (Apple Watch, Wear OS, Garmin, Zepp OS) als vorhandene Pfade, ohne dass dieser Chat deren Protokoll, Datenmodell oder Sync-Verhalten festgelegt hätte. [OFFEN/IM CHAT NICHT GEKLÄRT]

**Aktueller Stand in einem Satz:** `main` steht auf `5d2517a7e` (Doku-Commit), die Container `api`/`web`/`health-hub` sind healthy, die Sideload-APK lädt `https://pop-os.tail94eb9d.ts.net` direkt, und die letzten fünf Code-Commits (Widget-Panel-Eingabe, Server-URL/Token-Extraktion, Code-Login, Schritte-Dedupe, wakeTime) plus die Widget-Fixes (echter Verbrauch, Farb-Tacho, kompaktere Layouts) sind umgesetzt, getestet und auf `fork main` gepusht. [BESTÄTIGT aus Chat]

---

## 2. Chronologie & bisherige Änderungen

Die Reihenfolge folgt den Commits und den Chat-Aufträgen. „Verworfen/ersetzt“ steht dabei, wo eine Lösung bewusst durch eine andere abgelöst wurde.

### A. Vor Chat-Beginn bereits im Repo (aus Commit-Historie sichtbar)

- `e15957344` Stay Fit: Gauge-Arc als fünf direkte Hex-Segmente.
- `64a181f8c`, `9d5c35198`, `e0e4fe5cd`, `37c761237` Health Hub + Stats: Konto-Tabbar, Crash-Fixes, Health-/Ernährungs-Sektionen, detaillierte Health-Reports, anonymisierte KI-Analyse.
- `114303d3d`, `fec288217` AI-Program-Studio: vollständiger Daten-Snapshot, Figurozonen, echte Plan-Übergabe; Gemini 3.8, kompletter Wochen-Ernährungsplan und Plan-Ansichten für Ernährung/Einkaufsliste.
- `c291a1fa7` Meal Plan: wöchentliche Rotation, Reroll, Kochschritte.
- `558fc0c6b` Tagesablauf & Kalender: Arbeitszeiten, Kalender-Feed, Mobilitätsimpulse.
- `13d8302f7` `.gitignore`: lokale Secrets, Build-Output und lokale Datenbanken abgedeckt.
- `c2794f9b3`, `4e1f1d68b` Stay Fit: BLS 4.0, CSV-Import, Supermarkt-Suche, WHO-BMI; volle BLS-Werte und Paket-Anteil-Rechner.

### B. Plan: Indoor-Routinen und Kalender-Verschiebungen (`aadb3817c`)

- [BESTÄTIGT aus Chat] Plan bekommt die eigene Kategorie `🏠 Routine · Indoor (Zuhause, ohne Geräte)`, täglich nach Tageszeit: Morgen-Routine `07:15–07:25` (Aktivierung) und Abend-Routine `22:15–22:30` (Haltung/Rücken). Eigene Indoor-/Outdoor-Routinen sind im Routine-Editor per `Ort` (`Fitnessstudio`/`Outdoor`/`Indoor · Zuhause`) markierbar (`r.kind`).
- [BESTÄTIGT aus Chat] Der `Los`-Schnellstart gruppiert `🏠 Routinen (Indoor · Zuhause, ohne Geräte)` getrennt von `🏋️ / 🏃 Trainings (Fitnessstudio & Outdoor)` plus Outdoor-GPS.
- [BESTÄTIGT aus Chat] Importierte Kalender (Google/Apple/Outlook, `.ics`/Feed) verschieben blockierte Trainingstage automatisch auf den nächsten freien Wochentag; Teiltag bleibt gleiche Zeit über die vorhandene Fensterlogik verschoben. Handy-Benachrichtigungen für Routinen und Verschiebungen laufen über die vorhandene `syncReminder`-Infrastruktur.
- Neue reine Helfer: `frontend/src/lib/indoor-routines.js`, `frontend/src/lib/calendar-plan.js`, Tests daneben. Siehe `docs/STATUS.md` („Plan & Kalender“).

### C. Ernährung: Fotos, Kochassistent, Ernährungsbericht (`ad0ce786f`)

- [BESTÄTIGT aus Chat] Rezept-Import (Ernährungs-Docs/TK, Open Food Facts/Rezept-APIs, Gemini-KI) übernimmt Hauptfoto `imageUrl` (mit Fallback ohne Bild) und Schritt-Fotos `steps: [{title, desc, img}]`. Neuer Endpunkt `POST /nutrition/recipes/import`; Migration `017_recipe_images`; `cleanSteps`/`importRecipes` in `store.js`; KI-Programm fragt Schritt-Objekte ab; eingebaute String-Schritte bleiben lesbar.
- [BESTÄTIGT aus Chat] Plan → Ernährungsplan (Mo–So): Jedes Gericht zeigt Foto + Button `👨‍🍳 Schritt-für-Schritt Zubereitung starten`. Assistent: Schritt 1 Zutaten-Check (`✓ Alles einchecken` + Einzelchecks, skaliert auf 1–6 Personen; nicht abgehakte Zutaten → Einkaufsliste), Schritte 2..N einzeln mit Schritt-Foto, letzter Schritt mit eigenen Werten für ½/1/1,5/2 Portionen und Eintrag in Stay Fit (`✓ Abschließen & in Stay Fit für heute eintragen`).
- [BESTÄTIGT aus Chat] Statistik: Tab `🥗 Ernährung & Berichte` mit Heute (1 Tag), 1 Woche (7), 1 Monat (30), 1 Jahr (365); KPI-Karten, Vergleichstabelle und Diagramme für kcal, Eiweiß, Kohlenhydrate, Fett, Ballaststoffe. Mahlzeiten speichern `fiber_g` (Migration `016`, rückwirkend gefüllt), `intakeByDay`/`nutritionSummary` liefern es.

### D. Schritte-Deduplizierung, Basis + Hintergrund-Sync (`ad0ce786f`)

- [BESTÄTIGT aus Chat] Symptom: ~9.000 statt echte 5.000 Schritte. Ursache: Tages-Summary **und** Stunden-Intervalle wurden addiert.
- [BESTÄTIGT aus Chat] Fix Teil 1: `value_kind` (`total`/`delta`, Migration `018_sample_value_kind.sql`); der Tages-Rebuild nimmt den höchsten Tageswert oder die summierten Intervalle, nie beides. Der Parser markiert datums-only-Zeilen als `total`, Zeilen mit Uhrzeit/Ende als `delta`; Alt-Daten ohne Kind behalten einen Legacy-Guard.
- [BESTÄTIGT aus Chat] Server-Hintergrund-Sync alle 30 Minuten (`HEALTH_SYNC_MINUTES`, Default 30), unabhängig von Laptop/Browser; Button `🔄 Jetzt synchronisieren` im Health Hub; Auto-Refresh beim Sichtbarwerden; 3-Schritte-Checkliste für die Health-Sync-Android-App in „Konto → Sync & Integrationen“. Demo-/Seed-Schritte wurden geprüft: Es gab keine. Sync-Diagnose zeigt exakten Wert, Quelle und Zeitstempel.

### D2. Health-Connect-Ingest-MVP: Handy → `POST /health-hub/api/ingest` (ungepusht committet, Live-Test erfolgreich)

- [BESTÄTIGT aus Chat] Ziel: Android liest Schritte, Herzfrequenz und Schlaf lokal aus Health Connect und pusht sie idempotent an den Server; die bestehenden Pfade (Google Drive `GDRIVE_*`, lokaler Ordner `HEALTH_LOCAL_DIR`, manueller Upload) bleiben unverändert daneben.
- Endpunkt `POST /health-hub/api/ingest` (`modules/health_hub/src/sync/ingest.js`, Route in `routes.js`): Batch aus `{metric, start_at, end_at, value, unit, source: "health_connect", value_kind, idempotency_key}`; nur `steps` (`count`, `delta`/`total`), `heart_rate` (`bpm`) und `sleep` (`min`, `total`) werden angenommen. Der Key wird als `external_id` gespeichert (Unique-Index `samples_external`); ein Retry desselben Batches ist ein Duplikat (`inserted`/`duplicates` in der Antwort), auch über einen Absturz hinweg.
- Auth: bestehendes Modell — Session-Cookie oder gepaartes Handy-Bearer über den Core (`GET /api/me`), beschränkt auf `HEALTH_HUB_UID`. Der lesende Widget-/Kalender-Feed-Token und `ogt_`-Token sind keine Session und bekommen eine klare `403`-Meldung, ohne Session `401`. Rate-Limit 60 Anfragen/Minute pro Konto → `429` mit `Retry-After` (Header und Body `retryAfter`); Batch max. 1000 Samples.
- Dedupe im Tages-Rebuild (`importer.js`): Schritte wie bisher pro Quelle (vollste Quelle gewinnt — Drive-Tag + Handy-Intervalle zählen einmal). Schlaf jetzt neu pro Quelle summiert, über Quellen vollste Quelle gewinnt (gleiche Nacht aus Drive und Health Connect zählt einmal; Nickerchen bleibt innerhalb seiner Quelle). Schlaf-Tag = Aufwacht-Tag in `HEALTH_TZ`; Schritt-Tag = Start-Tag des Intervalls.
- Handy: `HealthConnectPlugin.readIngest({from,to})` (nur freigegebene Typen; Manifest-Rechte `READ_STEPS`/`READ_HEART_RATE`/`READ_SLEEP` existierten schon), `lib/health-ingest.js` baut Samples mit stabilen Keys aus den Record-IDs (Herzfrequenz-Key inkl. Sample-Zeit), `lib/health-sync.js` puffert Unbestätigtes in `opengym-health.json` (`ingestQueue`/`ingestCursor`/`ingestRetryAt`) und sendet in 500er-Batches. Trigger nur App-Start, Vordergrund und manuelles „Sync now“ — bewusst kein WorkManager-Hintergrundjob im MVP. Fenster: erster Sync 24 h, danach Cursor −5 min, max. 7 Tage zurück. Gilt nur, wenn der Vitalwerte- oder Herzfrequenz-Schalter an ist.
- Grenzen/offen: nur Android (kein Apple-Health-Ingest), keine HRV/Ruhepuls/Schlafphasen, bestätigte Samples werden per Key nicht nachträglich korrigiert, Play-Deklaration der Health-Rechte unverändert beim bestehenden Vitals-Read. Guava-/WorkManager-Buildkonfiguration nicht angefasst. Der Live-Test der Sideload-APK mit Health Connect (Schritte, Herzfrequenz, Schlaf) war erfolgreich.

### E. Handy-Widgets: Konto-Bereich, JSON-Feed, HTML-Seite (`cbe0b4d23`, `61993153d`)

- [BESTÄTIGT aus Chat] Neuer Bereich `Konto → 📱 Handy-Widgets`: je Widget ein-/ausschaltbar, Zeitraum Woche (7) / Monat (30), kein Jahr, Live-Vorschau im Handy-Format, Button `🔗 Widget-Link / Feed kopieren`.
  1. `🟩 Trainings-Aktivitäten (GitHub-Heatmap)`: 7/30 Zellen dunkel → Limettengrün `#A3E635` nach Intensität, oben Streak (z. B. `🔥 4 Wochen Serie`) + Trainingsanzahl; Deep-Link `#/statistik?tab=gym`.
  2. `🥗 Stay Fit · Ernährung`: Halbkreis-Tacho mit Defizit, Aufnahme, Verbrauch; `+ Essen` → `#/health-hub?sub=nutrition&action=add`; `📷 Foto-Scan` → `#/health-hub?sub=nutrition&action=scan`.
  3. `❤️ Health Kompakt-Box`: Herzfrequenz (`74 bpm`), Schlaf (`6h 45m`), SpO₂ (`98 %`), Hauttemperatur (`31,2 °C`) nebeneinander, optional Gewicht/Stress; Deep-Link `#/health-hub`.
- [BESTÄTIGT aus Chat] Backend: `GET /health-hub/api/widgets/summary?range=week|month&token=...` liefert `heatmap` (`date`, `level 0..3`, `streakWeeks`), `stayFit` (`intakeKcal`, `burnKcal`, `deficitKcal`, `targetKcal`, `proteinG`), `health` (`heartRateBpm`, `sleepMinutes`, `spo2Pct`, `skinTempC`, plus `weightKg`, `stressScore`). Schalter/Zeitraum in `widget_settings` (Migration `019`) + `localStorage`-Spiegel.
- [BESTÄTIGT aus Chat] Fertige HTML-Seite `GET /health-hub/widgets?range=week|month&token=...` (`widget-page.js`) rendert dieselben drei dunklen Widgets im Handy-Browser statt rohem JSON; der Web-Container proxyt den exakten Pfad.

### F. Native Android-Widgets + WorkManager (`90897fb0c`, Build-Fix `cbe54baba`)

- [BESTÄTIGT aus Chat] Drei echte `AppWidgetProvider` + `RemoteViews` unter `frontend/android/app/src/main/java/ch/duartesantos/opengym/widgets/` (`ActivitiesWidgetProvider`, `StayfitWidgetProvider`, `HealthWidgetProvider`), dunkles Design `#0F141C`, Limettengrün `#A3E635`, abgerundete Ecken, eigene `res/xml/*_info.xml`, im Manifest registriert → erscheinen unter Widget → MeineWidgets → openGym.
- [BESTÄTIGT aus Chat] Refresh per WorkManager alle 30 Minuten und per `↻`-Button im Widget (`PhoneWidgetWorker`, `PhoneWidgetScheduler`, `PhoneWidgetRefreshReceiver`) über denselben Summary-Endpunkt. Server-URL/Token einmal hinterlegen → alle Widgets versorgt.
- [BESTÄTIGT aus Chat] Build-Fix: das neue Gradle-Dependency `androidx.work:work-runtime` plus `guava:31.1-android` (runtime) und `compileOnly listenablefuture:1.0`; der frühere `force`-Ansatz wurde ersetzt (`cbe54baba`). Sideload-APK-Pfad: `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk`.

### G. Widget-Panel-Eingabe, Server-URL, Token-Extraktion (`327223a5c`, `9b894ac8c`)

- [BESTÄTIGT aus Chat] Im Panel Server-URL (Default `https://pop-os.tail94eb9d.ts.net`) und Feed-Token eingebbar; Button `Speichern & Widgets aktualisieren` übergibt per `WidgetBridgePlugin.setWidgetFeed` an die nativen Widgets; Bereich rendert auch im Gastmodus (nicht mehr hängen auf „Laden…“).
- [BESTÄTIGT aus Chat] `capacitor.config.json`: `server: { url: "https://pop-os.tail94eb9d.ts.net", cleartext: false, allowNavigation: ["pop-os.tail94eb9d.ts.net"] }` — die APK lädt direkt den Server, gleiche Origin/Login wie im Browser.
- [BESTÄTIGT aus Chat] `extractWidgetToken` zieht beim Speichern den reinen Token aus einem versehentlich eingefügten Gesamtlink (`.../summary?token=...`).

### H. Login ohne Passkey (Android-WebView) (`29b827f7a`)

- [BESTÄTIGT aus Chat] Die Android-WebView kann kein WebAuthn. Neuer Endpunkt `POST /api/device-link/session`: Der Einmal-Code (gleiche Erzeugung mit Owner-Beweis wie beim Passkey-Link) wird verbrannt und gegen das normale Session-Cookie getauscht, ohne Passkey anzulegen.
- [BESTÄTIGT aus Chat] Login-Seite zeigt unter der Passkey-Meldung `Mit Feed-Token / Code anmelden`; Sheet akzeptiert Code oder ganzen Link; danach ist die APK dauerhaft als Account eingeloggt (kein „Ohne Konto fortfahren“ mehr). Die APK wird dadurch nicht neu gebaut in den Web-Container geholt — sie lädt live vom Server.

### I. Schritte: zweite Verdopplung gefunden und behoben (`250c08432`)

- [BESTÄTIGT aus Chat] Neue Meldung: Huawei 10.493 Schritte, Health Hub 19.425. Live-Datenprüfung: **eine** Drive-Datei, 265 `delta`-Lesungen — die Uhr liefert minutengenaue Lesungen (Sekunden `:00`, Summe 10.528), das Handy Schritt-Events (krumme Sekunden, Summe 8.967) für dieselben Spaziergänge. Summiert = 19.425.
- [BESTÄTIGT aus Chat] Fix: Gruppierung pro Quelle **und Datei**; Tages-Total schlägt Intervalle in der Datei; dominiert ein minuten-gleicher Stream eine Datei, zählt nur er (der Stream, den Huawei selbst zählt); über Quellen wird nie summiert (vollste einzelne Quelle gewinnt). Rebuild beim Boot (letzte 7 Tage) repariert gespeicherte Werte per Deploy. Live danach: heute 10.528 (≈ Huawei), Dec 14/15/16 analog korrigiert.

### J. `wakeTime` in der Overview (`1eef7a9ec`)

- [BESTÄTIGT aus Chat] „Aufstehen“ zeigte `-`, obwohl Sleep vollständig mit Phasen vorhanden war (6h 16m). Ursache: Die Kachel holte die Zeit nur per Extra-Fetch der Segmente.
- [BESTÄTIGT aus Chat] Fix: `wakeTimesByDay` in `overview()` — Ende des letzten Schlafsegments zuerst, sonst Session-Ende bzw. Start + Schlafdauer, in der Profil-Zeitzone; Nacht über Mitternacht zählt zum Aufsteh-Tag. Live: heute `09:24` statt `-`.

### K. Widget-Verbrauch 0, Farb-Tacho, Layouts (`27e960095`, `64c91c8a2`, `51a6ae5f9`, `16c48f0fe`, `883bc9687`)

- [BESTÄTIGT aus Chat] Widget zeigte Verbrauch/Defizit 0, In-App-Tacho den echten Wert (2.713 kcal). Ursache 1: `Number(s.deficit)` auf dem Gauge-**Objekt** = `NaN` → 0. Ursache 2: Token-Pfad ohne Session fand kein Gewicht bis zum Tag → BMR null → Verbrauch 0.
- [BESTÄTIGT aus Chat] Fix: `deficit.value` lesen; Token-Pfad seedet die Gewichtshistorie aus `daily_metrics`. Live heute: `burnKcal`/`deficitKcal` 2.795 statt 0.
- [BESTÄTIGT aus Chat] Nativer Tacho: 5-Farb-Bogen (Rot `#EF4444` → Orange `#F97316` → Gelb `#FACC15` → Limette `#A3E635` → Grün `#10B981`) mit weißem Zeiger und Zielstrich bei +900, Skala −1200…+1200 wie in-app; reine Helfer `gaugePct`/`gaugeSegmentColor` unit-getestet.
- [BESTÄTIGT aus Chat] In-App-Tacho: Skalen-Labels folgen dem Bogen (Mitte über der Zahl, Enden niedrig), `0` überlappt die große Zahl nicht mehr; Abstand harmonisiert.
- [BESTÄTIGT aus Chat] Alle 3 nativen Widget-Layouts kompakter/vertikal zentriert (Root `gravity="center_vertical"`, Stay-Fit-Gauge-Slot ans Bitmap-Verhältnis, Buttons per Spacer unten).

### L. Doku (`030a842e9`, `5d2517a7e`)

- [BESTÄTIGT aus Chat] `PROGRESS.md`, `docs/STATUS.md`, `docs/BUGFIXES.md` angelegt, später um die Widget-Fixes ergänzt; Index-Zeilen in `docs/README.md`. Danach auf `fork main` gepusht (bis `5d2517a7e`).

### Was verworfen/resümiert wurde

- [BESTÄTIGT aus Chat] Demo-/Seed-Schritte: geprüft, nicht gefunden — Verdacht gegenstandslos.
- [BESTÄTIGT aus Chat] Gebündelter Gast-Start der APK ohne Server: durch `server.url` ersetzt (kein getrennter Gastmodus in der APK).
- [BESTÄTIGT aus Chat] Passkey-Zeremonie beim WebView-Login: durch reinen Session-Tausch ersetzt; der Passkey-Weg bleibt für Browser bestehen.
- [BESTÄTIGT aus Chat] `force('listenablefuture')` im Build: durch Guava-`implementation` + `compileOnly` ersetzt.
- [BESTÄTIGT aus Chat] `PROGRESS.md` jetzt als Übergabepunkt; Modellwechsel über `/handoff` → `/model` vorgesehen.

---

## 3. Architektur & Komponenten

```
                         ┌─────────────────────────────────────────────┐
                         │  Handy (Android APK, Capacitor)             │
                         │  server.url = https://pop-os…ts.net         │
                         │  WebView (kein WebAuthn)                    │
                         │  native Widgets ──┐                         │
                         └───────────────────┼─────────────────────────┘
                                             │ HTTPS (gleiches Origin/Login)
                                             ▼
                         ┌─────────────────────────────────────────────┐
                         │  web (nginx, :8080)                         │
                         │  SPA + /api → api, /health-hub/api → hh,    │
                         │  /health-hub/widgets → hh (HTML),           │
                         │  /mcp → mcp (optional)                      │
                         └──────────┬──────────────────┬───────────────┘
                                    │                  │
                          ┌─────────▼─────────┐  ┌─────▼──────────────────┐
                          │ api (node:http)   │  │ health-hub             │
                          │ users, state-<uid>│  │ SQLite (health.sqlite) │
                          │ Passkeys, Session │  │ Parser, Importer,      │
                          │ Token, Pairing    │  │ Scheduler (Drive/lokal)│
                          │ device-link       │  │ Stay Fit, Widgets      │
                          └─────────┬─────────┘  └──────────┬───────────┘
                                    │ DATA_DIR (./data)     │ data/health-hub
                                    ▼                       ▼
                          state-*.json, db.json,    samples, daily_metrics,
                          qrnauthn, uploads/        meals, recipes, sync_runs
```

Wichtige Trennungen [BESTÄTIGT aus Chat]:

- **Frontend** (`frontend/`): React 19 + Vite, Zustand-Store `S` in `localStorage` (`gym_state_v1`), Debounce-Sync zur API; reine Helper in `src/lib/` mit Tests daneben; Health-Hub-UI in `modules/health_hub/ui/` wird ins Web-Image kompiliert und ist eine Route der SPA.
- **API** (`api/`): plain `node:http`, Routen-Objekt `'METHOD /path'`, JSON-Dateien unter `DATA_DIR` (`db.json`, `state-<uid>.json`), temp-then-rename. Auth: WebAuthn-Passkeys (HPM mit `DATA_DIR/secret`), optionales Passwort, signierte Session-Cookie; gepaarte Phones per Bearer. Semantischer Sync mit Revision + Feld-Merge bei 409 (`sync-merge.js` ↔ `api/sync-stamps.js`, Pariäts-Test).
- **Health Hub** (`modules/health_hub/`): eigener Container mit eigener SQLite; liest Core-State read-only (`GET /api/data`) für Stärke-Sessions; Parser (CSV/FIT/GPX/TCX/KML), Importer mit `source_files`-Dedupe und Sample-Upsert, Scheduler (Drive/lokal, unique Lock), Energie-/Erholungsmodelle, Stay-Fit-Store, Widget-Summary, HTML-Widget-Seite.
- **MCP** (`mcp/`): Stdio-Bridge (liest `DATA_DIR`) + opt-in HTTP hinter `/mcp` mit scoped Tokens; einziger Write-Tool `log_workout` geht über die API wie ein Gerät, nie direkt in Dateien.
- **Web** (`web/`): Multi-Stage-Dockerfile bufft Frontend + Katalog/Medien, nginx mit `BASE_PATH`-Prefix-Stripping und per-request resolved Upstreams (`/api`, `/health-hub/api`, `/health-hub/widgets`, `/mcp`).
- **Android** (`frontend/android/`): Capacitor-App; zusätzlich native Widgets (Java, `AppWidgetProvider`/`RemoteViews`), WorkManager-Refresh, `WidgetBridgePlugin` für Snapshot/Set-Queue; APK lädt per `server.url` den Server. Release-Bau wie gehabt auf der Release-Maschine.
- **Watch** (`frontend/android/wear/`, `frontend/ios/…/Watch`), Widgets, Garmin (`garmin/`), Zepp (`watch-zepp/`): im CLAUDE.md-Projektüberblick als vorhandene Pfade genannt (Watch-App, Widgets, Animation-Pack-Downloader; Wear OS auf demselben Watch-Protokoll wie Apple Watch via `lib/watch-sync.js`; Garmin auf cut-down Snapshot via `lib/garmin-snapshot.js`). [BESTÄTIGT aus Chat als Pfade genannt; Protokoll-/Sync-Details im Chat nicht festgelegt.]

---

## 4. Datenmodelle, Schnittstellen & Integration

### Auth & Session

- **Passkey (WebAuthn):** `RP_ID`-gebunden, HTTPS nötig (localhost ausgenommen). Passkeys sind auf einem exakten Hostnamen gebunden [BESTÄTIGT aus Chat].
- **Session:** signiertes HMAC-Cookie (`uid:expiry:version`) mit `DATA_DIR/secret`; gepaarte Phones bekommen dieselbe Session als Bearer-Token [BESTÄTIGT aus Chat].
- **WebView-Login ohne Passkey:** `POST /api/device-link/session` — der Einmal-Code (vom eingeloggten Browser unter Einstellungen → Account → Anderes Gerät hinzufügen erstellt) wird verbrannt und gegen das normale Session-Cookie getauscht. 10 Minuten gültig, einmalig, `link`-Rate-Limit, CSRF-ausgenommen wie Pair-Redeem, auditiert als `auth.link.session`. Kein Passkey wird angelegt; der Passkey-Weg (`/api/device-link/options` + `/verify`) bleibt für Browser bestehen [BESTÄTIGT aus Chat].
- **Scoped API-Tokens:** `ogt_`-Tokens (`tokens.js`) sind nie eine Session und nur für `/api/token/*` nutzbar [BESTÄTIGT aus Chat].
- **Optionale Gates per Env:** `ADMIN_UIDS`, `INVITE_ONLY`, `ALLOW_GUEST`, `PASSWORD_LOGIN`, `AUDIT_*`, `API_TOKENS`, `INTEGRATIONS` [BESTÄTIGT aus Chat].

### Sync- & Import-Pfade (Health Hub)

- **Quellen:** Google Drive (Service-Account, read-only, `GDRIVE_*`), lokaler Ordner (`HEALTH_LOCAL_DIR`), Upload (CSV/FIT/GPX/TCX/KML). Alle in `samples(uid, metric, start_at, end_at)` mit Upsert; Datei-Dedupe per SHA-256 und (Drive) Remote-ID + modifiedTime/md5. Geänderte Drive-Datei ersetzt ihre Samples per `file_id` [BESTÄTIGT aus Chat].
- **Schritte-Aggregation:** Parser markiert `value_kind`: `total` = Tages-Summe (Datum ohne Uhrzeit), `delta` = Intervall (mit Uhrzeit/Ende). Rebuild gruppiert pro Quelle und Datei, nimmt pro Datei das Total oder die Intervalle, bei zwei Streams den minuten-gleichen Primär-Stream, über Quellen die vollste Quelle — nie Summierung. Alt-Daten ohne Kind bekommen Legacy-Guards. Boot-Rebuild repariert die letzten 7 Tage [BESTÄTIGT aus Chat].
- **Diagnose:** `/status` liefert `steps` (Wert, Quelle-Label, Zeitstempel des letzten Imports); die gewinnende Quelle wird in den Verbindungen angezeigt [BESTÄTIGT aus Chat].
- **Offline-Verhalten der Uhr/Watch:** [OFFEN/IM CHAT NICHT GEKLÄRT]

### Watch-spezifische Schnittstellen

- `lib/watch-sync.js` (Apple Watch ↔ Wear OS, gemeinsames Watch-Protokoll) und `lib/garmin-snapshot.js` (Garmin, cut-down Snapshot) sind im CLAUDE.md-Projektüberblick als existente Module genannt; ihr konkretes Payload-Modell (Felder, Zeitstempel, Idempotenz-Schlüssel) wurde in diesem Chat nicht besprochen [OFFEN/IM CHAT NICHT GEKLÄRT].
- Wear OS: `frontend/android/wear/` (Kotlin/Compose). iOS Watch: `frontend/ios/` mit `Watch`, `WatchCore`, `WatchWidgets`. Garmin: `garmin/` (Monkey C). Zepp OS: `watch-zepp/` [BESTÄTIGT aus Chat als Pfade genannt].
- Welche der drei Health-Werte (Schritte, Schlaf, HF) die Watch heute liefert/zurückschreibt und ob live oder batch: [OFFEN/IM CHAT NICHT GEKLÄRT]
- Kopplung Watch → Telefon → Cloud → Server (Reihenfolge, Retries, Reihenfolge bei Konflikten): [OFFEN/IM CHAT NICHT GEKLÄRT]
- Die Widget-/Feed-APIs (Abschnitt unten) sind **nicht** als Watch-Schnittstelle entschieden; Wiederverwendung wäre [ANNAHME].

### Widget-Feed & HTML-Seite

- `GET /health-hub/api/widgets/summary?range=week|month&token=...`: `heatmap[] {date, level 0..3, trainings, trainingMin}`, `streakWeeks`, `trainings`, `stayFit {intakeKcal, burnKcal, deficitKcal, targetKcal, proteinG}`, `health {heartRateBpm, sleepMinutes, spo2Pct, skinTempC, weightKg, stressScore}`, `settings`, `range`, `day`, `generatedAt`. Token = Feed-Token (Kalender-Feed, nur lesend, auch ohne Session nutzbar); ohne gültigen Token 401 [BESTÄTIGT aus Chat].
- `GET /health-hub/widgets?range=week|month&token=...`: dieselben Daten als fertige dunkle HTML-Seite (Heatmap, Stay-Fit-Tacho mit `+ Essen`/`📷 Foto-Scan`, Health-4er-Box), `Cache-Control: no-store`; Web-Proxy auf exakten Pfad [BESTÄTIGT aus Chat].
- Native Widgets fetchen denselben Endpunkt per WorkManager (30 Min) und `↻`-Refresh; Server-URL/Token einmal in Konto → Handy-Widgets hinterlegt und per `WidgetBridgePlugin.setWidgetFeed` übergeben [BESTÄTIGT aus Chat].

### Stay Fit & Verbrauchs-Modell

- `nutritionSummary`: `consumption = TDEE (BMR×1.15 + Aktivität) + ownCardio`; `deficit = deficitGauge(intake, burn)` mit `value`, `clamped ±1200`, `pct`, `tone`. In-app nutzt `ampelOf` (Verbrauch/Intake/Rest) für die Ampel, das Widget liest `deficit.value` [BESTÄTIGT aus Chat].
- Token-Pfad ohne Session seedet die Gewichtshistorie aus `daily_metrics`, wenn kein Core-Gewicht vorliegt; Core-Gewicht gewinnt per Aktualität [BESTÄTIGT aus Chat].

### Weitere Schnittstellen (Kontext)

- Plan/Calendar-Feed (`.ics`), MCP (stdio + HTTP mit scoped Tokens), Web Push (VAPID), API-Tokens (`ogt_`), Pairing (`/api/pair/redeem`), OIDC, Watch-Pairing (`/api/watch/pair`, `/api/watch/redeem`, `/api/watch/box`) existieren im Server; Details zu Watch-Endpunkten wurden in diesem Chat nicht ausgearbeitet. [OFFEN/IM CHAT NICHT GEKLÄRT für Watch-Payloads]

---

## 5. Offene Entscheidungen, Annahmen & Markierungen

### [BESTÄTIGT aus Chat]

- Android-APK lädt per `server.url` direkt den Server (gleiche Origin/Login wie Browser); gebündelter Gast-Start wurde verworfen [BESTÄTIGT aus Chat].
- WebView-Login über Einmal-Code ohne Passkey-Zeremonie (`/api/device-link/session`); der Code wird verbrannt, ein normales Session-Cookie gesetzt, kein Passkey angelegt [BESTÄTIGT aus Chat].
- Schritte pro Tag werden genau einmal gezählt: Tages-Total schlägt Intervalle in der Datei, dominanter Minuten-Stream schlägt Handy-Events derselben Datei, vollste Quelle schlägt andere Quellen; Quellen werden nie summiert [BESTÄTIGT aus Chat].
- `wakeTime` kommt aus der Overview-Ableitung (Segmente → Session-Ende → Start + Dauer), nicht nur per Extra-Fetch [BESTÄTIGT aus Chat].
- Widget-Verbrauch/Defizit sind echte Tagesmodell-Werte (`deficit.value`, Gewicht-Seed im Token-Pfad), keine Null-Form [BESTÄTIGT aus Chat].
- Nativer Stay-Fit-Tacho: fünf Segmente `#EF4444/#F97316/#FACC15/#A3E635/#10B981`, Skala −1200…+1200, Zielstrich bei +900 (`pct 0.875`), weißer Zeiger [BESTÄTIGT aus Chat].
- Handy-Widgets sind einzeln schaltbar, Zeitraum nur Woche (7) oder Monat (30), kein Jahr; Token-Feed und HTML-Seite sind token-gesichert und teilen sich den Feed-Token mit dem Kalender-Feed [BESTÄTIGT aus Chat].
- Rezept-Import behält Foto und Schritt-Bilder; Kochassistent führt Zutaten-Check (fehlende → Einkaufsliste) → Schritte mit Fotos → Abschluss in Stay Fit aus [BESTÄTIGT aus Chat].
- Push nur auf `fork main` und nur auf ausdrückliche Anweisung; `data/` und die generierten Capacitor-Gradle-Dateien werden nicht committet [BESTÄTIGT aus Chat].

### [ANNAHME]

- Die Watch-Integration soll die bereits vorhandene Watch-Sync-Infrastruktur (`lib/watch-sync.js`, Watch-Pairing) wiederverwenden statt neuer Endpunkte [ANNAHME].
- Die Widget-Werte (`steps`-Heatmap, Stay-Fit, Health-4er-Box) sind die gewünschte Watch-Anzeige-Menge [ANNAHME].
- `server.url` + `pop-os.tail94eb9d.ts.net` bleibt der produktive Heimserver der Watch-App [ANNAHME].

### [OFFEN/IM CHAT NICHT GEKLÄRT]

- Welche Watch-Plattform(en) gebaut werden sollen: Apple Watch, Wear OS, Garmin, Zepp OS oder mehrere? [OFFEN/IM CHAT NICHT GEKLÄRT]
- Soll die Watch Daten **schreiben** (Schritte/HF/Workouts), **nur anzeigen** (Plan/Rest-Timer/Widgets) oder beides? [OFFEN/IM CHAT NICHT GEKLÄRT]
- Live-Sync-Intervall der Watch (Echtzeit vs. Batch) und Offline-Puffer-Größe/Idempotenz-Schlüssel bei Doppeleinlieferung: [OFFEN/IM CHAT NICHT GEKLÄRT]
- Auth der Watch gegenüber Server/Telefon (Pairing-Code, Token, Passkey?): [OFFEN/IM CHAT NICHT GEKLÄRT]
- Konkrete Payloads (Feldnamen, Zeitstempel/Zeitzone, Einheiten) Watch → Phone → Cloud → OpenGym: [OFFEN/IM CHAT NICHT GEKLÄRT]
- Ob Schritte von der Watch über Health Sync/Drive laufen oder direkt an `health-hub` gehen: [OFFEN/IM CHAT NICHT GEKLÄRT]
- Release-/Signierweg der Watch-Apps (Store vs. Sideload) und Testgeräte: [OFFEN/IM CHAT NICHT GEKLÄRT]

---

## 6. Technische Schulden, Risiken & Edge Cases

- **Doppelte Schritt-Streams:** Zwei Geräte (Uhr + Handy) im selben Export, Quellen-Summierung und Tages-Summe + Intervalle sind reale Verdopplungsquellen; die aktuelle Regel ist defensiv (vollste Quelle/Datei gewinnt), muss aber gegen neue Export-Formen geprüft werden [BESTÄTIGT aus Chat].
- **Sekunden-genaue Klassifikation:** Die Primär-Stream-Regel erkennt den Uhr-Stream an `getUTCSeconds() === 0`. Exporte mit anderer Ausrichtung (z. B. alle Lesungen auf `:00` von beiden Geräten) würden diese Heuristik umgehen [ANNAHME als Risiko identifiziert; im Chat nicht als entschieden behandelt].
- **Batterie/Latenz:** WorkManager-Periode 30 Minuten und der Server-Scheduler 30 Minuten sind bewusste Kompromisse; Echtzeit-Werte auf der Watch sind ohne eigenen Push-Kanal nicht möglich [BESTÄTIGT aus Chat für Widget-Pfade; Watch-Latenz OFFEN].
- **Berechtigungen:** Health Connect/Health Sync brauchen pro Metrik eigene Freigaben; Drive/Service-Account braucht Ordner-Freigabe. Ohne Konfiguration läuft der Scheduler idle [BESTÄTIGT aus Chat].
- **Rate Limits / Throttling:** Link-Einlösung („link“-Bucket mit Adress-Pause) und Passkey-Routen sind gedrosselt; falsche Codes pausieren die Adresse. Ein falsch getakteter Watch-Retry kann sich selbst aussperren [BESTÄTIGT aus Chat für Link-Routen].
- **Token-Hygiene:** Feed-Token ist langlebig und nur lesend; er darf nicht in Doku/Commits landen. Die Extraktion (`extractWidgetToken`) verhindert versehentliche Gesamtlinks, ändert aber nichts an der Langlebigkeit [BESTÄTIGT aus Chat].
- **WebView ohne WebAuthn:** Passkeys sind dort grundsätzlich nicht nutzbar; der Code-Login setzt eine Session, legt aber keinen Passkey an — bei Session-Verlust muss erneut ein Code erstellt werden [BESTÄTIGT aus Chat].
- **Bekannte Testschulden:** Vorbestehende, unrelated Frontend-Fehler (zuletzt 14: `color-mix`, `Glyph`, `StartSheets`, `rest-alert.native`, `History.grow`, `settings-pages`, datumsabhängige `StreakCalendar`). Die von den letzten Features berührten Suites sind grün [BESTÄTIGT aus Chat].
- **Generierte Dateien:** `capacitor.build.gradle`/`capacitor.settings.gradle` sind Sync-Artefakte und werden lokal als modifiziert gezeigt; versehentliches Committen würde fremde Plugin-Listen einziehen [BESTÄTIGT aus Chat].
- **Release-Weg:** APKs/IPAs werden auf der Release-Maschine gebaut/signiert, nicht in CI; lokale Debug-APK ist kein Store-Artefakt [BESTÄTIGT aus Chat].

## 7. Konkreter nächster Schritt / Backlog

### P0 — Watch-Entscheidung und Datenfluss festlegen (vor jeder Implementierung)

- [ ] Plattform(en) festlegen (Apple Watch / Wear OS / Garmin / Zepp OS) und Ziel (nur Anzeige vs. Schreiben von Schritten/HF/Workouts) schriftlich bestätigen.
- [ ] Payload und Idempotenz definieren: pro Messung `metric`, `start_at`/`end_at`, `value`, `unit`, `source`, stabiler Idempotenz-Schlüssel; Zeitzone und Tages-Zuordnung analog zu `value_kind`/Segmente-Regeln.
- [ ] Auth-Weg festlegen (Pairing-Code wie `/api/watch/pair` vs. Token vs. Session) inkl. Ablauf und Widerruf.
- **Akzeptanz:** Dokumentierter Datenfluss Watch → Phone → Cloud/Server → `health-hub`, mit Endpunkt, Auth und Dedupe-Regel; keine Codeänderung nötig.

### P1 — Minimaler Watch-Datenpfad (nach P0)

- [ ] Eine Test-Messung (z. B. Schritte eines Tages) von der Watch bis `daily_metrics`/Anzeige durchreichen.
- [ ] Dedupe-Test wie bei den Widgets: dieselbe Messung zweimal einsenden → Tag bleibt einmal gezählt (Vorbild: `250c08432`-Tests).
- [ ] Offline-Test: Watch/Telefon offline → Puffer → Reconnect → genau einmal importiert, kein Verlust, keine Verdopplung.
- **Akzeptanz:** Unit-Test (Import/Dedupe) + manueller Gerätetest; Schritte des Testtags stimmen 1:1 mit der Uhr überein.

### P1 — Anzeige-Widgets auf der Watch (nach P0)

- [ ] Heatmap/Streak, Stay-Fit-Tacho und Health-Werte aus den vorhandenen Summary-Daten (`phoneWidgetSummary`) auf der Watch rendern oder begründet eigene Komplikation definieren.
- **Akzeptanz:** Watch zeigt dieselben Werte wie Handy-Widget/HTML-Seite zum selben Zeitpunkt (Toleranz nur durch Sync-Intervall begründet).

### P2 — Feinschliff und Härtung

- [ ] Retry-/Backoff-Verhalten und Rate-Limit-Schutz der Watch dokumentieren und testen (kein Selbst-Aussperren durch zu häufige Retries).
- [ ] Batterieprofil messen: Sync-Intervall der Watch gegen Intervall 30 Min der Widgets abgrenzen.
- [ ] Vorbestehende Frontend-Testfehler triagieren, falls Watch-Tests sie berühren.
- **Akzeptanz:** Verhalten bei Offline, Doppel-Sync und abgelaufenem Token ist dokumentiert und per Test/Manuellem Lauf belegt.

## 8. Copy-Paste-Prompt für den nächsten Chat

```text
Lies zuerst PROGRESS.md, docs/STATUS.md, docs/BUGFIXES.md und dieses Handoff-Dokument
(docs/OPEN_GYM_PROJECT_HANDOFF.md). Arbeite auf Branch main, letzter Commit 5d2517a7e,
Push nur auf fork main und nur auf meine ausdrückliche Freigabe. Ändere keine Dateien,
bevor du den Watch-Plan (Plattform, Schreiben vs. nur Anzeige, Payload/Idempotenz,
Auth, Offline-Verhalten) mit mir abgestimmt hast. Nutze packaging-freie, dependency-leichte
Lösungen, keine Secrets in Doku/Commits, und halte die bekannten Regeln ein:
gitleaks vor Commit, git diff --check, explizite Dateilisten, die zwei generierten
Capacitor-Gradle-Dateien und data/ nicht committen.
```

## 5 wichtigste Rückfragen für die Watch-Integration

1. Welche Watch-Plattform(en) sind das Ziel (Apple Watch, Wear OS, Garmin, Zepp OS) — und auf welchem Gerät wird getestet?
2. Soll die Watch Daten schreiben (Schritte, Herzfrequenz, Schlaf, Workouts) oder primär anzeigen (Plan, Rest-Timer, Widgets)?
3. Über welchen Weg sollen Watch-Daten den Server erreichen: Phone-App als Relay, Drive/Health-Sync-Export oder direkter `health-hub`-Endpunkt?
4. Wie wird die Watch autorisiert (Pairing-Code, Token oder Session) und wie werden abgelaufene Credentials erneuert/widerrufen?
5. Welche Sync-Toleranz ist akzeptabel: Live (Sekunden), 30-Minuten-Batch wie bei den Widgets, oder nur beim Öffnen der App — inkl. Offline-Verhalten und Dedupe-Schlüssel?
