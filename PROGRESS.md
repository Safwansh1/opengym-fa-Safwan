# PROGRESS — aktueller Stand von openGym

> Diese Datei ist der Übergabepunkt zwischen Sessions. Lies sie zuerst.
> Details: [STATUS.md](docs/STATUS.md) (was drin ist), [BUGFIXES.md](docs/BUGFIXES.md) (Bug-Verlauf).

## Stand heute

- Datum: 24.12.2026. Aktiver Branch `offline-first` (letzter Commit `b562486a8`, `main` unverändert, kein Push): Local-First-Spike `6652c188d`, Server-Gates `161121f31`, Offline-Cache-Tab `3b659493c`, Transport-Fix P1 `ea4d7908c`, lokale Samples P2a `f13cb66dd`, lokaler StayFit/Chronik-Store P2b `7ca1c1535`, Device-KI P3 `ddb727738`, Zwei-Wege-Sync P4 `0e361b188`, dazu dieser Doku-/Label-Commit. Auf `main` stehen davor `b8d93757f` (Dedupe-Fix), `ff8a1f882` (Doku), `b4b34e662`, `130024ea2`, `54c5a2937`, `6e6610ac7`, `2b0c69485`, `9d323b832` — alle lokal; `5d2517a7e` ist gepusht. Push auf `fork main` steht aus (nur auf ausdrückliche Anweisung). Offen bleibt der Geräte-Test der Offline-First-APK (Background-Berechtigung erteilen, Flugmodus-Start, Cache-/Local-Fallback, Tailscale-Re-Sync inkl. `sync-local`). Live nach dem Dedupe-Fix per Boot-Rebuild verifiziert: 20.12. Schritte 10.119 → 4.941, 19.12. 21 → 4.660, 18.12. unverändert 14.054.
- Push-Ziel ist `fork` (`Safwansh1/opengym-fa-Safwan`); `origin` ist der Upstream (`DuarteSantos8/openGym`) und wird nicht beschrieben.
- Laufende Container: `api`, `web`, `health-hub` (alle healthy). Web auf Port 8080.
- `HEALTH_SYNC_MINUTES=30` steht in der lokalen `.env` (gitignored; im Repo ist der Default inzwischen ebenfalls 30: `docker-compose.yml`, `.env.example`).
- Arbeitsbaum: die Plan-Neugestaltung und die Konto-Verschiebung der Körperdaten (siehe „Zuletzt erledigt“) stehen noch uncommittet. Zusätzlich sind die generierten Capacitor-Dateien `frontend/android/app/capacitor.build.gradle`, `frontend/android/capacitor.settings.gradle` und `frontend/ios/App/Podfile` modifiziert; sie werden bewusst nicht committet, weil sie Listen aus dem hiesigen `node_modules` enthalten und auf der Release-Maschine neu erzeugt werden.
- Die Sideload-APK liegt unter `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk` und lädt beim Öffnen direkt den Server (`server.url` in `frontend/capacitor.config.json`).

## Zuletzt erledigt

- Nicht committet (Branch `offline-first`) — **Plan-Neugestaltung für Web + Android** (`frontend/src/views/Plan.jsx`, `frontend/src/components/PlanTraining.jsx`, `PlanNutrition.jsx`, `PlanPrepView.jsx`, `PlanThemeSwitcher.jsx`, `PlanNutrition.css`, `frontend/src/lib/plan-overview.js`, `frontend/src/lib/glass-theme.js`, `frontend/src/components/Icon.jsx`): ein einziger 3er-Tab `Trainingsplan | Ernährung | Einkaufsliste` statt der doppelten Tab-Leiste, Kopf mit Untertitel, 6-Farben-Glas-Themen-Umschalter und `✨ Plan mit KI`, drei Live-Kacheln, tageszentrierter Trainingsplan mit Wochentagsleiste/Fenster/Indoor-Routinen/Wochenkarten, tageszentrierter Ernährungsplan mit Rezept-Detail und Vollbild-Kochmodus `#prep-view`, Einkaufsliste nach Mahlzeiten mit Live-Zähler. Alle bisherigen Plan-Funktionen (Feste Woche/Rotation, Tagesablauf & Kalender, `.ics`, Google Calendar, Neue Routine, Wöchentliches Muskelvolumen) bleiben unter „Weitere Plan-Optionen“ erreichbar. Dazu „Körperdaten“ in `modules/health_hub/ui/HealthHub.jsx` von „Health-Einstellungen“ nach „Konto → Profil & Körperdaten“ verschoben. Verifiziert: 107/107 Plan-/Design-Tests grün, `npm run build`, `npm run build:mobile`, `docker compose up -d --build web` und `./gradlew :app:assembleSideloadDebug` erfolgreich, Live `https://pop-os.tail94eb9d.ts.net/#/plan` ohne Error Boundary mit genau einem 3er-Tab gerendert, `gitleaks detect --no-git` ohne neue Funde (10 vorbestehende Test-/Daten-Fixtures).
- Dieser Commit (Branch `offline-first`) — „Gesundes Leben · Tagesziele“ ersetzt das alte 4-Blatt-Kleeblatt im Health-Tab: dunkle Glas-Karte mit grünem Schimmer-Rand, Kopfzeile mit „Monatsverlauf ›“-Button, großem lime Fortschrittsring (Ø der 4 Tagesziele) in der Mitte und je zwei farbcodierten Ziel-Pillen links/rechts (Schlaf violett, Achtsamkeit türkis aus den Atem-Sitzungen, Wasser blau, StayFit gelb). Ring oder Monatsverlauf-Button öffnet die saubere Monatsverlauf-Ansicht (eigene Fläche ohne Header-Überlagerung): Monats-Dropdown, Tagesleiste mit 4-farbigem Segmentring je Tag (heute hervorgehoben, Zukunft leer), dieselbe Tagesziele-Karte für den gewählten Tag und 2×2-Detailkarten (Schlaf Std./8,0, Wasser ml, Achtsamkeit Min./10, StayFit kcal) — alles andere im Health Hub unverändert.
- `b7181ee51` — Health Loop: Stehen/Bewegung/Training neu verdrahtet: **Stehen** zählt jetzt Aufsteh-Stunden (Stunden mit Schritten/Puls, Ziel 12×, Anzeige „13×“) statt Aufstehzeit/Stunden; **Bewegung** rechnet Bewegungsminuten aus den Schritten (100 Schritte ≈ 1 Min., Ziel = Schrittziel/100, aktive kcal darüber hinaus zählen anteilig) und füllt sich so auch ohne Workout durchs Gehen; **Training** bleibt echten Workouts vorbehalten und koppelt ans Tagesziel aus dem Plan (Trainingsday: letzte Dauer derselben Routine bzw. Schätzung aus den Übungen; Ruhetag: ein Drittel des üblichen Ziels, Bewegung über Schritte als aktive Erholung).
- `e1bbb4d7b` — Selektiver Rollback auf `38c53287d~1` (alter Stand inkl. Stay Fit auf der Startseite) plus Portierung von Health Loop, Wasser-Tracker, Krankentagebuch und Medikamente; danach wurde Stay Fit von Start nach Health → Stay Fit verschoben (`5c68507d6`). Das volle Redesign liegt auf Branch `backup-health-redesign`.
- `9f3cd0c4b` — Schlafphasen aus Health Connect: `SleepSessionRecord.stages` werden nativ als Codes gelesen und als `sleep_segment` + Stage-Summen lokal gespeichert und per Ingest an den Server geschickt (JS + Worker, gleiche Keys); Aufstehen/Einschlafen aus den echten Segmenten; Schlaf-Score = Dauer des angezeigten Tages gegen 7–9 h (294 Min. → 61 statt 96). Details in `docs/BUGFIXES.md`. Frische Sideload-APK danach gebaut.
- `2fbd71975` — Mitternachts-Fix Health Hub → Heute: das Tab-Datum kam aus `overview.today` (Tag des Server-/Cache-Snapshots) und fror über Nacht auf gestern ein; jetzt ausschließlich Gerätedatum (`isoOf(new Date())`) mit 60-s-/Foreground-Rollover-Prüfung und Sprung aufs neue Heute, wenn man auf dem alten Heute stand. Dazu „Zuletzt gelesen“-Zeile (`lastReadAt`) im Health-Connect-Bereich der Einstellungen, getrennt vom Server-Sync. Details in `docs/BUGFIXES.md`. Frische Sideload-APK danach gebaut.
- `99e604b12` — Crash-Fix Health Hub → Heute: `f4d7e24f0` nutzte `onHealthChange` in der Diagnose-Zeile ohne Import (`ReferenceError` im Effect → Error Boundary); Import ergänzt, ungültige `start_at`-Werte in der Schritt-Herkunfts-Auswertung übersprungen, Regressionstest in `health-hub-render.test.jsx`. Details in `docs/BUGFIXES.md`. Frische Sideload-APK danach gebaut.
- `327223a5c` — Handy-Widgets: Server-URL + Feed-Token im Konto-Panel eingebbar; der Bereich rendert auch im Gastmodus sofort (kein Hängen auf „Laden…“).
- `9b894ac8c` — Die APK lädt `server.url` direkt; ein ganzer Feed-Link im Token-Feld wird auf den reinen Token bereinigt.
- `29b827f7a` — Login ohne Passkey für die Android-WebView: Einmal-Code per `POST /api/device-link/session` wird gegen das normale Session-Cookie getauscht.
- `250c08432` — Schritte werden pro Tag einmal gezählt: Primär-Stream pro Datei, vollste Quelle gewinnt, keine Summierung über Quellen.
- `1eef7a9ec` — `wakeTime` wird in der Overview aus den Schlaf-Samples abgeleitet statt „-“ in der Aufstehen-Kachel.
- `27e960095` + `64c91c8a2` — Widget-Summary liefert echten Verbrauch/Defizit (Defizit war das Gauge-Objekt; Token-Pfad seedet jetzt die Gewichtshistorie aus den eigenen `daily_metrics`, live verifiziert: 2.795 kcal Verbrauch heute statt 0).
- `51a6ae5f9` — Nativer Stay-Fit-Tacho als 5-Farb-Bogen mit Zeiger (dieselbe Skala −1200…+1200 wie in-app).
- `16c48f0fe` — In-App-Tacho: Skalen-Labels folgen dem Bogen, die `0` liegt nicht mehr auf der großen Zahl.
- `883bc9687` — Alle 3 nativen Widget-Layouts kompakter und vertikal zentriert (kein Leerraum unten).
- `030a842e9` — Diese Doku (PROGRESS/STATUS/BUGFIXES + README-Index), ein Commit, nicht gepusht.
- `2b0c69485` — Backup-&-Restore-Runbook (`docs/BACKUP.md`) als eigener Doku-Commit, nicht gepusht.
- Dieser Commit (Branch `offline-first`) — Health-Hub-Labels eingedeutscht (Heute/Atmung/Ziel/Aktivitäten/Daten, aktive Tabs scrollen in die Mitte) und der offene Sprach-Mix in `HealthHub.jsx` bereinigt (Metrik-Labels, Connections-, Goal-, Body-Facts- und Model-Karten, Sync-Verlauf/Dateien, Lade-/Speichertexte); PROGRESS/STATUS auf den Stand der vier Offline-Phasen gebracht.
- `0e361b188` (Branch `offline-first`) — P4 Zwei-Wege-Sync: Migration 021 (`client_id`/`updated_at`/`deleted_at` auf Meals/Medikamente/Krankheitstage), `POST /health-hub/api/sync-local` idempotent per Client-ID + LWW/Tombstones (Rate-Limit wie Ingest), Client-Push (`stayfit-sync.js`) bei Launch/Foreground/„Sync now“ mit Server-ID-Übernahme; Container-Migration live verifiziert (`user_version=21`). Finale Sideload-APK mit P1–P4 gebaut.
- `ddb727738` (Branch `offline-first`) — P3 Device-KI: Gesundheitsanalyse + Ernährungs-Coach direkt vom Handy über die BYOK-Konfiguration (Secure-Storage-Key, Shared-Adapter via `coach-local`), Server-Pfad zuerst mit ehrlichem Hinweis ohne Key; striktes Gate strippt `symptomCounts`/`illnessDays`/Medikamenten-Keys vor jedem Versand.
- `7ca1c1535` (Branch `offline-first`) — P2b lokaler StayFit/Chronik-Store (`stayfit-local.js`: Meals/Meds/Illness mit `clientId`/`updatedAt`/Tombstones, LWW-Merge, Tagessummen, lokaler Arzt-Summary); StayFit- und Health-Hub-Fallback Server → Cache → lokal.
- `f13cb66dd` (Branch `offline-first`) — P2a lokale Health-Connect-Samples (`health-local.js` im Handy-File, Worker schreibt Bridge-Datei `opengym-health-ingest-local.json`, Plugin importiert+leert sie), Health-Tab-Fallback Server → Cache → lokal gerechnete Tageswerte, 4-s-Fetch-Timeout.
- `ea4d7908c` (Branch `offline-first`) — P1 Transport-Fix: Health-Hub-Fetches gehen gepaart an die Server-Basis mit Bearer/CF-Headern (vorher relativ gegen `capacitor://localhost` → „server unreachable“), Health-Hub-CORS nur für App-Origins ohne Credentials, CSRF-Ausnahme für Bearer.
- `3b659493c` (Branch `offline-first`) — Offline-Cache-Tab: letzter erfolgreicher Overview-/Nutrition-Stand im `localStorage` (`health-cache.js`), Banner „Offline · zuletzt synchronisiert …“, Gate auch per vorhandenem Cache offen.
- `161121f31` (Branch `offline-first`) — Health-Hub-Routen/-Einträge ans Pairing gekoppelt (`healthHubAvailable`), Worker-Konfiguration nur mit `remoteAuth()`.
- `6652c188d` (Branch `offline-first`) — Local-First-Spike: `server`-Block aus `capacitor.config.json` entfernt, APK lädt gebündelte Assets statt `server.url`.
- `b8d93757f` — Schritte-Dedupe-Fix + Kalorien-Vereinheitlichung: >200/min-Chunk-Zeilen sind ein zweiter Stream und zählen nicht mehr mit (20.12.: 10.119 → 4.941; Huawei ca. 6.000 — Restdifferenz sind mutmaßlich Uhren-Schritte in Chunk-Fenstern, die im per-Minute-Stream nicht vorkommen); 00:00-`total`-Zeile mit 21 löscht den Tag nicht mehr (19.12.: 21 → 4.660; 18.12. unverändert). Vierblatt-„Aufnahme" liest jetzt `intakeKcal` (Meals vor `kcal_in`) und das Stay-Fit-Ziel aus der Nutrition-Summary statt `daily_metrics.kcal_in` + Overview-Ziel.
- `130024ea2` — Hintergrund-Sync: `HealthConnectSyncWorker` (15 Min., CONNECTED, exponentieller Backoff) + Scheduler, nativer Cursor in SharedPreferences, gleiche Idempotency-Keys wie JS; JS übergibt Server+Header per `configureBackgroundSync` (im Cookie-Modus WebView-Cookie-Fallback); `401/403` ohne Retry-Loop, `429/5xx` mit Retry. Guava/WorkManager-Konfiguration unverändert, Duplicate-Class-Check grün.
- `b4b34e662` — Weitere Ingest-Metriken: SpO₂ (`spo2`, Tagesmittel), Hauttemperatur (`skin_temp`, Baseline+DeltaAvg, Tagesmittel) und Gewicht (`weight`, letzter Tageswert) end-to-end (Backend-SPECS, Importer-AVG, `HealthRead`/Plugin/Worker, JS-Builder, Gates, Manifest +2 Rechte). Körpertemperatur bewusst nicht im Ingest; Stress/Emotion nicht als HC-Typ verfügbar, Ernährung bleibt Stay Fit (STATUS). APK neu gebaut unter `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk`.
- `6e6610ac7` — Schritt 3: Medikamenten-Chronik (Migration 020, `planning.js`, Routen, Health-Hub-UI), 1-Seiten-Arzt-Export (`doctor-summary` + `doctor-print.js` über `print-doc`), KI-Schutz (`includeIllness=false` im Ernährungs-Kontext, Prompt ohne Krankentage, Token-NEVER für Chronik-Keys; Tests in `ai-context-privacy.test.js`, `planning.test.js`, `api/test/tokens.test.js`, `doctor-print.test.js`) und Ingest-Trigger-Fix (`enableRead` startet jetzt einen Ingest-Pass — Ursache für die leeren Live-Daten war: 48 h Web-Log ohne einen einzigen Handy-POST an `/ingest`).
- Lokal, nicht committet — Backup-&-Restore-Dry-Run: [docs/BACKUP.md](docs/BACKUP.md) (Runbook Server + App-Export/Import), isolierte Kopie geprüft (Integrität ok, Probe-Ingest idempotent, keine Duplikate nach Restore). Befund: Produktiv-DB hat noch keine `health_connect`-Zeilen — Handy-Puffer/Paarung prüfen.
- `9d323b832` — Health-Connect-Ingest-MVP: `POST /health-hub/api/ingest` (Schritte/Herzfrequenz/Schlaf, idempotent über `idempotency_key`, `429` + `Retry-After`), Android-`readIngest`, JS-Buffer in `opengym-health.json` mit Flush bei App-Start/Vordergrund und „Sync now“. Drive/lokaler Ordner/Upload unverändert. Live-Test der Sideload-APK mit Health Connect war erfolgreich. Plan: `docs/superpowers/plans/2026-12-20-health-connect-ingest-mvp.md` (lokal, gitignored).

## Offene Punkte

- Die vollständige Frontend-Suite hat vorbestehende, unrelated Fehler (Stand 24.12.: 24 von 10.357 Tests in 11 Dateien: `color-mix-fallback`, `Glyph` (System-Emojis), `StartSheets`, `health-hub-render` Blutdruck, `android-widget-layouts`, `audit`, `pt-br-locale`, `rest-alert.native`, `system-bars`, `History.grow`, `settings-pages` Suchbegriffe). Alle Plan- und Design-Tests sind grün. Ebenfalls vorbestehend: `check-source-strings.mjs --strict` meldet `"Month"` in `src/components/HealthLoop.jsx`; `build-api-docs.mjs --check` meldet `website/api.html` als veraltet.
- Release-Pakete (APK, Play-Bundle, IPA) werden weiterhin auf der Release-Maschine gebaut und signiert, nie in CI.
- Die Health-Sync-Quellen (Google Drive / lokaler Ordner) sind nur aktiv, wenn sie in `.env` konfiguriert sind; ohne Konfiguration loopt der Scheduler ins Leere und sagt das im Log.

## Nächste Schritte (Reihenfolge)

1. APK auf dem Handy installieren und den Code-Login einmal durchspielen (Code im Browser unter Einstellungen → Account erstellen, in der App einlösen).
2. `Konto → Handy-Widgets` prüfen: Server-URL/Token gespeichert, Widgets zeigen Live-Werte.
3. Die generierten Capacitor-Gradle-Dateien beim nächsten `cap sync` ignorieren (nicht committen).
4. Optional: die vorbestehenden Frontend-Testfehler triagieren.
5. Bei jedem neuen Feature: `BUGFIXES.md` um einen Eintrag ergänzen, wenn ein Bug Ursache + Fix hat.

## Modell-Wechsel-Hinweis

Wenn das Kontext- oder Modell-Limit erreicht wird: `/handoff` ausführen und danach mit `/model` wechseln. Diese Datei ist der Übergabepunkt — der neue Kontext liest sie zuerst und kann ohne Rückfragen weitermachen. Wichtigste Fakten für einen nahtlosen Übergang: Branch und letzter Commit oben, Push nur auf `fork main`, nie `data/` committen, keine Secrets in Doku oder Commits.

## Regeln (für jede weitere Session)

- Vor einem Abschluss: `gitleaks detect --no-git` lokal ausführen (nur Pfade/Regeln auswerten, keine Werte ausgeben) und `git diff --check`.
- Vor dem Commit: Ziel-Dateien explizit listen; die zwei Capacitor-Artefakte und `data/` bleiben draußen.
- Push nur auf ausdrückliche Anweisung.

- Design-Fundament: Verschiebung globaler Styles nach `frontend/src/shared/styles/`
  - `tokens.css`: Design-Tokens consolidated (`--bg: #000000`, `--surface: #1c1c1e`, `--surface-2: #2c2c2e`, `--surface-3: #3a3a3c`, Typografie, Radien, Abstände, Akzente)
  - `themes.css`: Alle 7 Theme-Definitionen zentralisiert (Standard + 6 Glas-Themen mit korrigierten `--glass-text`-Werten: Dunkel-Themes erhalten `#ffffff`, Licht-Themes erhalten lesbare Dunkel-Texte)
  - `menu-styles.css`: Standard-Menue & Icon-Kacheln-Menü mit Web/Handy-Breakpoints; Kacheln 3-spaltig ab 768px, kompakt unter 640px
  - `responsive.css`: Gemeinsame Breakpoints mit festen Pixel-Werten (576/768/1024/1440px, keine `var()` in `@media`)
  - Verifiziert: `npm run build`, `docker compose up -d --build web`, alle 5 Routen (`/start`, `/plan`, `/health`, `/konto`, `/security`) ohne Error-Boundary und ohne HTTP 502, Live-Check unter `https://pop-os.tail94eb9d.ts.net`

- Wiederverwendbare Komponente: `frontend/src/shared/ui/SectionMenu.jsx` (Schritt B der Ziel-Architektur)
  - Nutzt `getMenuStyle()` aus `frontend/src/shared/lib/menu-style.js`
  - Rendert exakt EINE Variante: 'standard' (kompakte Tab-Leiste) oder 'tiles' (Glas-Kacheln mit Glow)
  - Desktop 3-spaltig, Handy < 640px kompakt ohne Textabschneiden
  - Build-verifiziert: `npm run build` erfolgreich, alle Routen ohne Error-Boundary

- Schritt C: Modul-Aufteilung HealthHub in AccountView und HealthView
  - frontend/src/features/account/AccountView.jsx: Neue Konto-Ansicht mit 4 Tabs (Profil/Körperdaten, App-Einstellungen, Health-Einstellungen, Aktivitäten-Einstellungen)
    • Nutzt SectionMenu und menu-style aus shared/ Ordner
    • Getrennte goalForm-State-Instanz für Account-Bereich
    • Health-Einstellungen und Aktivitäten-Einstellungen bleiben als eigene Tabs erreichbar
  - frontend/src/features/health/HealthView.jsx: Neue Health-Ansicht mit Heute/Stay Fit/Atmen/Berichte/Aktivitäten
    • Nutzt SectionMenu und menu-style aus shared/ Ordner
    • Eigene Activities-Instanz, unabhängig von Account-View
  - Sowohl AccountView als auch HealthView nutzen relative Imports ../../ (nicht ../../../frontend/src/)
  - Alle API-Logik und Sync-Funktionen 100 % unverändert
  - Build-verifiziert: npm run build, docker compose, alle 5 Routen ohne Error-Boundary

- Schritt C2: Tab-Komponenten-Aufteilung (weiter zur Modularisierung)
  - frontend/src/features/account/: 4 neue Tab-Komponenten erstellt
    • ProfileTab.jsx: Profil & Körperdaten (Avatar + 2 Cards)
    • AppSettingsTab.jsx: App-Einstellungen (SectionMenu, menu-style Toggle)
    • HealthSettingsTab.jsx: Health-Einstellungen (verschobene Logik)
    • ActivitySettingsTab.jsx: Aktivitäten-Einstellungen (Schritt-Ziel, Tracking)
  - frontend/src/features/health/: 5 neue Tab-Komponenten erstellt
    • TodayTab.jsx: Heute-Ansicht (TodayDash)
    • StayFitTab.jsx: Stay Fit Modus
    • BreathingTab.jsx: Atmen / Breathing Exercises
    • ReportsTab.jsx: Berichte (Kalender, Ziel-Analysis, Statistik)
    • ActivitiesTab.jsx: Aktivitäten (DayflowPanel)
  - AccountView.jsx und HealthView.jsx wurden auf schlanker Rahmen reduziert
    (jeweils nur SectionMenu + Tab-Wechsel mit relativen Imports ../../)
  - Alle Imports nutzen ../../ (nicht ../../../frontend/src/)
  - SectionMenu und menu-style aus shared/ Ordner wiederverwendet
  - Build-verifiziert: npm run build, docker compose, alle 5 Routen ohne Error-Boundary

- Schritt D: Plan.jsx Aufteilung in 3 Tab-Komponenten
  - PlanView.jsx: Schlanker Rahmen mit Header, SectionMenu und Tab-Wechsel
    • MenuStyle via getMenuStyle() ('standard' oder 'tiles', nie doppelt)
    • Alle Imports korrekt relativ ../../ (kein ../..//lib/mobile.js)
    • Nutzt SeasonDeco, Button, Icon, aiProgramSheet, scheduleModeOf, isOn, coachAvailable, DEMO, MOBILE
  - TrainingPlanTab.jsx: Trainingsplan mit Schedule/Routines, progChip
  - NutritionTab.jsx: Ernährungsplan mit NutritionPlanView
  - ShoppingListTab.jsx: Einkaufsliste mit PlanShoppingView
  - Build-verifiziert: npm run build, docker compose, alle Routen ohne Error-Boundary

- Schritt E: Berichts- & Tabellen-Bausteine + Start/Stats-Struktur
  - frontend/src/shared/lib/reports.js: buildPeriodReport() für Zeitraum-Aggregation (day/week/month/year)
  - frontend/src/shared/ui/ReportChart.jsx: Diagramm-Baustein (bar/line/gauge, reines JSX)
  - frontend/src/shared/ui/DataTable.jsx: Tabellen-Komponente für Bericht-Darstellung
  - frontend/src/features/start/: StartView.jsx mit 3 Tabs (Übersicht, Berichte, Einstellungen)
    • ActivityRingsOverview.jsx: Ringe-Übersicht (Schritte, kcal, Standing Hours)
    • QuickReportsCard.jsx: Zeitraum-Auswahl + Diagramm (korrigiert: reines JSX, kein TypeScript-as, Durchschnittlich-Schreibfehler behoben)
    • Einstellungen-Zahnrad erhalten bleiben
  - frontend/src/features/stats/: StatsView.jsx mit SectionMenu + 2 Sektoren (Health | Bewegung)
    • health/: 5 kleine Dateien (HeartRate, Temperature, Sleep, Water, Vitals)
    • movement/: 4 kleine Dateien (Steps, Movement, Training, Stand)
    • Alle relativen Imports ../../ bzw. ../../__ (kein ../..//-Doppel-Schrägstrich)
    • WaterStats.jsx und VitalsStats.jsx gehören in features/stats/health/ (nicht features/health/)
  - Bestehende API-Logik und Funktionen 100 % erhalten
  - Build-verifiziert: npm run build, docker compose, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary

- Schritt F: Module-Registry + isolierte Error-Boundaries
  - frontend/src/app/module-registry.js: Zentrale Modul-Anmeldestelle MODULES für alle 6 Bereiche
    • Relative Imports 1 Ebene hoch von frontend/src/app/ → ../features/... (nicht ../../features/...)
    • Jeder Eintrag: id, label, path, icon, component (lazy-loaded via React.lazy), showInNav, showInStats, showInSettings
  - frontend/src/shared/ui/ModuleErrorBoundary.jsx: Isolierte Error-Boundary-Komponente
    • Import React, class mit render()-Methode, benannt + default exportiert
    • Fängt Fehler nur innerhalb des Moduls ab – bricht App nicht herunter
  - frontend/src/app/routes.jsx: Routes mit React.lazy + Suspense + ModuleErrorBoundary
    • () => import(...) nicht direkt als Component-Render, sondern React.lazy(MODULES.start.component)
    • </props> → </ModuleErrorBoundary> korrigiert
  • Bestehende Routen, Navigation und API-Logik 100 % erhalten
  • Build-verifiziert: npm run build, docker compose, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502

- Schritt F2: Plan-Design-Umbau (Design-only in Plan-Bereich, 3 Kleinigkeiten-beachtet)
  - frontend/src/features/plan/plan-redesign.css: Führende Slashes entfernt (.hh-menu-glow .hh-menu-kachel → .hh-menu-glow .hh-menu-kachel), Tab-Ausblendung auf .plan .hh-tabs beschränkt
  - PlanView.jsx: Untertitel <div className="sub">...</div> ausgekommentiert
  - NutritionTab.jsx: handleSelectAll & onToggle mit echten Zutaten-IDs und prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id] Schreibweise
  - Alle bestehenden Functions (Feste Woche|Rotation, .ics, Google Calendar, Routinen, Muskelvolumen) 100 % erhalten
  - Build-verifiziert: npm run build, docker compose, alle Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502
