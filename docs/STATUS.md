# STATUS — was aktiv drin ist, was bewusst ersetzt wurde, was hakt

Kurzfassung des aktuellen Zustands von `main` (Stand 19.12.2026, letzter Commit `1eef7a9ec`).
Jede Aussage ist an einen Commit oder eine Config-Stelle gebunden; die Bug-Verläufe stehen in [BUGFIXES.md](BUGFIXES.md), der Übergabestand in [../PROGRESS.md](../PROGRESS.md).

## Aktiv drin

### Health Sync (Server läuft ohne Browser)

- Server-seitiger Hintergrund-Job alle 30 Minuten (`HEALTH_SYNC_MINUTES`, Default 30 in `docker-compose.yml` und `.env.example`; `modules/health_hub/src/sync/scheduler.js`).
- Quellen: Google-Drive-Ordner (Service-Account, read-only) und lokaler Ordner (`HEALTH_LOCAL_DIR`). Beide sind nur aktiv, wenn in `.env` gesetzt; der Scheduler loggt sonst „idle“.
- Fingerzeige in der UI: `GET /wear`-Status plus Sync-Diagnose (Quelle + Zeitstempel des letzten Imports) in den Verbindungen; „Jetzt synchronisieren“ im Health Hub und Auto-Refresh beim Sichtbarwerden.

### Health Connect Ingest (Handy → Server)

- `POST /health-hub/api/ingest` nimmt Schritte, Herzfrequenz, Schlaf, SpO₂, Hauttemperatur und Gewicht aus Health Connect (Android) entgegen; Quelle `health_connect`, je Sample ein `idempotency_key`, der als `external_id` in `samples` landet. Ein Retry (z. B. nach Absturz zwischen Server-Antwort und Handy-Puffer) ist ein Duplikat, kein zweiter Messwert. SpO₂/Hauttemperatur werden als Tagesmittel (`spo2_avg`/`skin_temp_c`) verdichtet, Gewicht nimmt den letzten Wert des Tages (`weight_kg`). Die Hauttemperatur ist der absolute Mittelwert (Baseline + Delta aus `SkinTemperatureRecord`); Körpertemperatur-Records werden bewusst nicht übernommen (kein eigenes Feld, würde `skin_temp_c` verfälschen).
- Auth wie alle Health-Hub-Routen: Session-Cookie oder gepaartes Handy-Bearer über den Core. Der lesende Widget-/Kalender-Feed-Token und `ogt_`-API-Token werden mit klarer `403`-Meldung abgewiesen (kein Ingest-Recht), ohne Session `401`. Limit: 60 Anfragen/Minute pro Konto, darüber `429` mit `Retry-After`; Batch max. 1000 Samples.
- Tageswerte (`rebuildDay`): Schritte pro Quelle dedupliziert (vollste Quelle gewinnt, Drive + Handy zählen nie doppelt); Schlaf zählt pro Quelle die Sessions zusammen (Nacht + Nickerchen), über Quellen gewinnt die vollste — dieselbe Nacht aus Drive und Health Connect zählt einmal. Schlaf gehört zum Aufwacht-Tag in `HEALTH_TZ`.
- Handy: `readIngest` im Health-Connect-Plugin (nur was freigegeben ist), JS baut stabile Keys aus den Record-IDs, puffert nicht bestätigte Batches in `opengym-health.json` und sendet in 500er-Batches. Trigger: App-Start, Rückkehr in den Vordergrund, „Sync now“ (Server-Bereich und Health-Connect-Karte) und Hintergrund-Worker alle 15 Minuten (`HealthConnectSyncWorker`, eigener nativer Cursor in SharedPreferences, gleiche Keys — Server dedupliziert die Überschneidung; `401` stoppt ohne Retry-Loop, `429`/`5xx` mit Backoff; ohne Background-Berechtigung bleibt der Worker ein No-Op). Erst-Sync liest 24 h zurück, danach Cursor −5 min, max. 7 Tage zurück. Gesteuert über die Schalter „Vitalwerte“, „Herzfrequenz von der Uhr“ und „Wiegen aus anderen Apps“ (Gewicht). SpO₂/Hauttemperatur werden mit dem Vitalwerte-Schalter angefragt (Manifest-Rechte dafür neu), lokal aber nicht angezeigt.
- Grenzen: nur Android (kein Apple-Health-Ingest), keine HRV/Ruhepuls/Schlafphasen im Ingest, keine nachträgliche Korrektur bereits bestätigter Samples (gleicher Key = Duplikat). **Stress/Emotion ist nicht über Health Connect verfügbar** (kein Standard-Datentyp) und **Ernährung bleibt in OpenGym Stay Fit** — beides wird hier nicht erzwungen. Drive/lokaler Ordner/Upload bleiben unverändert daneben.

### Offline-First (Branch `offline-first`, Local-First-Sideload)

Eigener Branch ab `main` @ `3224938f3` (`main` unverändert, kein Push): Die APK lädt gebündelte Assets statt `server.url` (`6652c188d`), Health Hub und Worker-Konfiguration sind an eine Server-Verbindung gekoppelt (`161121f31`), und der Health-Tab bleibt unterwegs sichtbar — zuerst mit dem letzten Server-Cache (`3b659493c`), danach mit echten lokalen Daten.

- **P1 Transport (`ea4d7908c`):** Health-Hub-Fetches gehen gepaart an die Server-Basis (Tailscale) mit Bearer/CF-Headern statt relativ gegen `capacitor://localhost` (der „server unreachable“-Bug); Health-Hub-CORS nur für App-Origins ohne Credentials, CSRF-Ausnahme für Bearer.
- **P2a Lokale Samples (`f13cb66dd`):** Foreground-Read und `HealthConnectSyncWorker` schreiben Health-Connect-Samples in den Handy-Speicher (`localSamples` im Health-File, Worker-Bridge `opengym-health-ingest-local.json`); der Health-Tab rechnet daraus Tageswerte (Schritte, Schlaf/Wake, Puls, SpO₂, Hauttemperatur, Gewicht) und zeigt sie unterwegs aktuell — mit 4-s-Fetch-Timeout statt hängendem Laden.
- **P2b Lokaler StayFit/Chronik-Store (`7ca1c1535`):** Meals, Medikamente und Krankheitstage lokal in `opengym-stayfit.json` (stabile `clientId`, `updatedAt`, Tombstones, Merge per ID). Stay Fit und Krankentagebuch funktionieren vollständig offline; der Arzt-Export baut seine Summary dann aus lokalen Daten.
- **P3 Device-KI (`ddb727738`):** Gesundheitsanalyse und Ernährungs-Coach laufen ohne Laptop direkt vom Handy über die BYOK-Konfiguration (eigener Schlüssel im Secure Storage, geteilte Provider-Adapter). Datenschutz-Gate im Client: `symptomCounts`, `illnessDays` und alle Medikamenten-/Chronik-Keys werden vor dem Versand entfernt.
- **P4 Zwei-Wege-Sync (`0e361b188`):** Migration 021 (`client_id`/`updated_at`/`deleted_at` auf `meals`/`medications`/`illness_days`), `POST /health-hub/api/sync-local` idempotent (Upsert per Client-ID, `updatedAt`-LWW, Soft-Delete-Tombstones, Rate-Limit wie Ingest). Der Client pusht Pending-Einträge bei Launch/Foreground/„Sync now“ und übernimmt Server-IDs; wiederholter Sync erzeugt keine Duplikate. Core-Doc-Sync und Sample-Ingest unverändert.
- Grenzen: Stay-Fit-Rezepte/Barcode-Suche, Foto-Scans, Drive-Import und Arztberichte bleiben Server-Features; die Offline-Ansicht zeigt derweil die lokalen Stände mit Banner. Geräte-Test (Flugmodus, Worker-Background-Grant, Tailscale-Re-Sync) steht aus.

### Chronik, Medikamente & Arzt-Export (Schritt 3)

- Medikamenten-Chronik im Health Hub: Tabelle `medications` (Migration 020; Name, Dosis, Zeit, Häufigkeit, Zeitraum, Notiz, aktiv), Store in `health/planning.js`, Endpunkte `GET/POST /medications`, `PUT/DELETE /medications/:id`; Formular und Liste auf der Krankentagebuch-Seite der Health-Hub-UI.
- Arzt-Export: `GET /health-hub/api/doctor-summary?days=7|14|30` liefert Krankheitstage, aktive Medikamente der Periode und Vital-Mittel (Schlaf, Ruhepuls, Puls, SpO2, Schritte) aus `daily_metrics`; `frontend/src/lib/doctor-print.js` baut daraus über `printShell`/`printDocument` eine einseitige Druck/PDF-Seite, Knöpfe auf der Krankentagebuch-Seite.
- KI-Schutz: Der Ernährungs-KI-Kontext (`buildAiContext`) enthält Krankheitstage/Symptome nur noch mit explizitem `includeIllness=true` — kein Aufrufer setzt das (Default aus, per Test gepinnt); das Programm-Prompt nennt keine Krankentage mehr. Medikamente werden im Kontext gar nicht abgefragt. Zusätzlich schließt `api/tokens.js` (NEVER-Muster) `medication|illness|symptom|chronic`-Keys aus jedem `ogt_`-Token-Read aus, falls so etwas je im Core-Dokument landet (Test in `api/test/tokens.test.js`). Der separat vom Nutzer gestartete Health-AI-Analysen-Payload (`anonymized-stats`, nur Zähler) bleibt unverändert.
- Live-Befund Ingest (20.12.): In 48 h Web-Log kein einziger Handy-POST an `/ingest` (nur unsere curl-Tests 401/403); Handy war paired online. Ursache im Code gefunden und behoben: `enableRead` startete nach dem Einschalten nur den lokalen Read, nie den Ingest — der Launch-Pass lief mit Schaltern aus ins Leere. Jetzt startet `enableRead('vitals'|'hr')` einen Ingest-Pass (Test in `health-sync.read.test.js`). Nach APK-Update einmalig „Sync now“ in der Health-Connect-Karte tippen; Push auf `fork main` steht weiter aus.

### Backup & Restore (verifiziert per Dry-Run)

- Runbook: [BACKUP.md](BACKUP.md) — Server (`./data` inkl. `state-<uid>.json`, `db.json`, `secret`, Health-Hub-SQLite) gestoppt sichern und zurückspielen; App-Export (JSON/ZIP) getrennt davon, ohne Health-Hub-Samples.
- Dry-Run 20.12.2026 gegen eine isolierte Kopie: SQLite-Integrität ok, Core-JSON parst, Probe-Ingest idempotent (1× eingefügt, Wiederholung Duplikat) — `external_id` schützt nach Restore vor Doppelzählungen.
- Hinweis: Produktiv-DB enthält derzeit noch keine `health_connect`-Zeilen; der erfolgreiche Live-Test war der lokale Read, der Ingest hängt vermutlich im Handy-Puffer (Paarung/Session prüfen).

### Schritte & Aktivität (korrekt, 1× pro Tag)

- `value_kind` unterscheidet Tages-Summe (`total`) vom Intervall (`delta`); der Tages-Rebuild zählt pro Quelle und Datei (`modules/health_hub/src/sync/importer.js`, Migration `018_sample_value_kind.sql`).
- Innerhalb einer Datei schlägt die Tages-Summe die Intervalle; bei zwei Streams (Uhr-Minuten + Handy-Events) zählt nur der dominierende Minuten-Stream.
- Über Quellen wird nie summiert: die vollste einzelne Quelle gewinnt. Beim Boot werden die letzten 7 Tage unter den aktuellen Regeln neu gerechnet (`scheduler.js`), sodass Deployments Alt-Tage reparieren.
- Die Diagnose-Zeile in den Verbindungen zeigt die Quelle, die den Tag gewonnen hat.

### Schlaf & Aufstehzeit

- `wakeTime` wird in der Overview abgeleitet: Ende des letzten Schlafsegments der Nacht, sonst Session-Ende, sonst Start + Schlafdauer (`wakeTimesByDay` in `modules/health_hub/src/health/summary.js`).
- Die „Aufstehen“-Kachel des 4-Blatt-Kleeblatts liest diesen Wert; die Segment-Abfrage des Frontends bleibt Fallback.

### Handy-Widgets (drei Wege, ein Feed)

- Konto → Handy-Widgets: Server-URL (Default `https://pop-os.tail94eb9d.ts.net`) und Feed-Token eingebbar, Schalter pro Widget, Zeitraum Woche (7) / Monat (30), Speichern übergibt die Werte an die nativen Widgets.
- JSON-Feed `GET /health-hub/api/widgets/summary?range=week|month&token=...`, token-gesichert (gleiches Token wie der Kalender-Feed, nur lesend).
- Fertige HTML-Seite `GET /health-hub/widgets?range=week|month&token=...` rendert dieselben drei dunklen Widgets (Heatmap, Stay-Fit-Tacho mit `+ Essen` / `📷 Foto-Scan`, Health-4er-Box) im Handy-Browser.
- Drei native Android-Widgets (`frontend/android/app/src/main/java/ch/duartesantos/opengym/widgets/`): Aktivitäten & Streak, Stay Fit Ernährung, Health 4er-Box. Refresh per WorkManager alle 30 Minuten plus `↻`-Button im Widget; Server-URL/Token einmal in den Einstellungen hinterlegt.
- Der native Stay-Fit-Tacho zeichnet denselben 5-Farb-Bogen mit Zeiger wie in-app (Skala −1200…+1200, Zielstrich bei +900); die Widget-Summary liefert dazu echten Verbrauch/Defizit (live heute 2.795 kcal statt 0).
- In-app der Stay-Fit-Tacho: Skalen-Labels folgen dem Bogen und liegen außerhalb der Mittelzahl; die drei Widget-Layouts sind vertikal zentriert und kompakter (kein Leerraum unten).

### Android-App lädt den Server direkt

- `server: { url: "https://pop-os.tail94eb9d.ts.net", cleartext: false }` in `frontend/capacitor.config.json` — die APK öffnet dieselbe Origin und denselben Login wie der Browser.
- Login ohne Passkey: Die Login-Seite zeigt „Mit Feed-Token / Code anmelden“; die Eingabe wird per `POST /api/device-link/session` gegen das normale Session-Cookie getauscht (Einmal-Code wie beim Passkey-Link, ohne Zeremonie). Die gleiche Extraktion gilt für einen versehentlich eingefügten Gesamtlink im Token-Feld (`extractWidgetToken`).
- Sideload-APK: `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk` (Debug, wird auf der Release-Maschine signiert neu gebaut).

### Ernährung & Bericht

- Rezept-Import übernimmt Hauptfoto (`imageUrl`) und Schritt-Fotos (`steps: [{title, desc, img}]`) von externen Quellen, APIs und der KI; neuer Endpunkt `POST /nutrition/recipes/import`.
- Plan → Ernährungsplan mit Foto je Gericht und geführtem Kochassistenten (Zutaten-Check mit „Alles einchecken“, fehlende Zutaten auf die Einkaufsliste, Schritte mit Bildern, Abschluss mit eigenen Werten in Stay Fit).
- Statistik: Tab „Ernährung & Berichte“ mit Heute / 1 Woche / 1 Monat / 1 Jahr, Gesamt- und Durchschnittswerte für kcal, Eiweiß, Kohlenhydrate, Fett und Ballaststoffe.
- Ballaststoffe sind als `fiber_g` an Mahlzeiten gespeichert (Migration `016_meal_fiber.sql`, rückwirkend aus den Zeilen gefüllt).

### Plan & Kalender

- Der Plan ist tagzentriert aufgebaut (Web + Android): ein einziger 3er-Umschalter `Trainingsplan | Ernährung | Einkaufsliste`, drei Kacheln mit Live-Status (nächstes Training, Tages-kcal, offene Einkaufszutaten) und ein 6-Farben-Glas-Theme-Umschalter im Kopf (Champagner Gold, Eisblau, Salbei, Neon Dark, Midnight Ozean, Obsidian Gold + Standard, synchron mit Konto → Design).
- `Trainingsplan`: Wochentagsleiste mit `(Heute)`, einklappbares `⏱ Fenster` mit live `Von`/`Bis`, Tageseinheit mit `Verschieben`, `Heute keine Lust` / `Doch machen`, Erinnerung und `▶ Los`, Morgen-/Abend-Routine sowie sieben Wochenkarten (`Diese Woche (Mo–So)`). Die ursprünglichen Ansichten `Feste Woche | Rotation`, `Tagesablauf & Kalender`, `+ Neue Routine`, `.ics`/Google-Calendar-Import und `Wöchentliches Muskelvolumen` bleiben unter „Weitere Plan-Optionen“ vollständig erreichbar.
- `Ernährungsplan (Mo–So)`: Tagesauswahl mit Kaloriensumme, `Woche würfeln`, `Anpassen`, Ausschlüsse, drei Mahlzeitskarten mit Bild, Macros und Einzel-Tausch (`↻`). Rezept-Detail ohne „In Stay Fit eintragen“; stattdessen führt `👨🍳 Rezept vorbereiten (Schritt für Schritt)` in die Vollbild-Ansicht `#prep-view` (Zutaten-Checkliste → Schritte → `+ In Stay Fit eintragen & schließen`).
- `Einkaufsliste`: Tages- und Alle-Tage-Ansicht, Schnelleingabe mit Mahlzeit-Auswahl, Gruppierung nach `🍳 Frühstück` / `🍲 Mittagessen` / `🍽️ Abendessen`, Export; abgehakte Zutaten werden durchgestrichen, die Kachel oben zählt live mit.
- Indoor-Routinen (Morgen `07:15`, Abend `22:15`) als eigene Kategorie `🏠 Routine · Indoor`; Zeiten im Plan änderbar, Erinnerungs-Schalter im selben Bereich.
- Kalender-Import verschiebt blockierte Trainingstage automatisch auf den nächsten freien Tag der Woche, mit German-Hinweis im Plan und Handy-Benachrichtigung für die Verschiebung.
- Im Health Hub liegt „Körperdaten“ (Geschlecht, Geburtsjahr, Größe, Gewicht, Zielgewicht) jetzt unter **Konto → Profil & Körperdaten** statt unter „Health-Einstellungen“; die Ziel- und Modell-Einstellungen bleiben in „Health-Einstellungen“.

## Bewusst entfernt / ersetzt / deaktiviert

- **Gebündelter Start der APK ohne Server** wurde durch `server.url` ersetzt (`9b894ac8c`). Die App ist damit immer auf dem eigenen Server; offline startet sie nicht mehr in einen Gast-Stand.
- **Passkey-Zeremonie beim Code-Einlösen** ist für WebView-Geräte durch den reinen Session-Tausch ersetzt (`29b827f7a`), weil die Android-WebView kein WebAuthn kann. Der Passkey-Weg (`device-link/options` + `verify`) bleibt für Browser unverändert bestehen.
- **`force('listenablefuture')` im Gradle-Build** wurde durch eine direkte `guava:31.1-android`-Abhängigkeit plus `compileOnly listenablefuture:1.0` ersetzt (`cbe54baba`); der globale Exclude-Block ist raus. Die Runtime trägt die Klasse exakt einmal (aus Guava).
- **Demo-/Seed-Schritte** wurden geprüft und nicht gefunden; es gibt keine statischen Beispiel-Schrittwerte im Importer. (Der frühere Verdacht „Demo-Reste“ war damit gegenstandslos.)
- **Quellensummierung** (Huawei + Handy) ist entfernt; Quellen werden nicht mehr addiert, siehe oben.
- Die zwei generierten Dateien `frontend/android/app/capacitor.build.gradle` und `frontend/android/capacitor.settings.gradle` werden bewusst nicht committet (Sync-Artefakte aus dem lokalen `node_modules`).

## Bekannte Baustellen

- Die vollständige Frontend-Suite meldet vorbestehende, unrelated Fehler (zuletzt 14): `color-mix` (2), `Glyph` (1), `StartSheets` (1), `rest-alert.native` (1), `History.grow` (2), `settings-pages` (5, Advent-Suche) sowie 2 datumsabhängige `StreakCalendar`-Fälle. Keine davon stammt aus den letzten Commits; die betroffenen Suites der letzten Features sind grün.
- Release-Pakete (APK/Play/IPA) entstehen weiterhin auf der Release-Maschine, nicht in CI; die hier gebaute Debug-APK ist eine Dev-/Test-Artefakt.
- Health-Sync-Quellen sind nur aktiv, wenn in `.env` eingetragen (`GDRIVE_*`, `HEALTH_LOCAL_DIR`, `HEALTH_HUB_UID`). Der Scheduler läuft sonst idle und loggt das.
- Im Arbeitsbaum liegen die zwei Capacitor-Artefakte als uncommitted Änderungen; beim nächsten Commit gezielt auslassen.

## Design-System (seit 24.12.2026)

- Gemeinsames Design- & Responsive-Fundament in `frontend/src/shared/styles/` angelegt (Schritt A der Ziel-Architektur)
- `tokens.css`: Alle Design-Tokens gebündelt als CSS-Variablen am `:root` (Farben, Typografie, Geometrie, Motion)
- `themes.css`: Alle 7 Theme-Definitionen (Standard + 6 Glas-Themes) mit korrigierten `--glass-text`-Werten: Dunkel-Themes (`dark-neon`, `dark-midnight`, `dark-obsidian`) erhalten `#ffffff`, Licht-Themes (`light-champagne`, `light-ice`, `light-sage`) erhalten gut lesbare Dunkel-Texte (#1f1b16, #0f172a, #14261c)
- `menu-styles.css`: Standard-Menü & Icon-Kacheln-Menü mit Breakpoints; Kacheln 3-spaltig ab 768px, kompakt 1-spaltig unter 640px ohne abgeschnittenen Text
- `responsive.css`: Gemeinsame Breakpoints mit festen Pixel-Werten (576/768/1024/1440px, CSS-Variablen nicht in `@media` verwendet)
- Verifiziert: Build erfolgreich, alle 5 Routen (`/start`, `/plan`, `/health`, `/konto`, `/security`) laden ohne Error-Boundary und ohne HTTP 502

## SectionMenu (seit 24.12.2026)

- Wiederverwendbare Komponente `frontend/src/shared/ui/SectionMenu.jsx`
- Nutzt `getMenuStyle()` aus `frontend/src/shared/lib/menu-style.js`
- Rendert exakt EINE Variante basierend auf dem user-selected Menu‑Style:
  - `'standard'`: Kompakte Tab-Leiste mit Icon/Emoji + kurzem Text (`hh-tabs`)
  - `'tiles'`: Halbtransparente Glas-Kacheln mit Glow‑Effect, Status-Punkt, max. 1 Info-Zeile
    - Desktop (ab 640px): 3-spaltiges Grid (`plan-overview` + `plan-tile`)
    - Handy (unter 640px): Kompakt 1-spaltig, keine abgeschnittenen Texte (via `menu-styles.css`)
- Importiert ausschließlich Styles aus `menu-styles.css` und `tokens.css`
- Bestehende Views (`Plan.jsx`, `HealthHub.jsx`, `Stats.jsx`) wurden nicht angepasst – der Baustein steht als standalone-Komponente bereit
- Build-verifiziert: `npm run build` erfolgreich, Live-Check aller 5 Routen ohne Error-Boundary

Verwendete Dateien:
- `frontend/src/shared/lib/menu-style.js` – `getMenuStyle()` / `setMenuStyle()`
- `frontend/src/shared/ui/SectionMenu.jsx` – Hauptkomponente
- `frontend/src/shared/styles/menu-styles.css` – Layout & Responsive
- `frontend/src/shared/styles/tokens.css` – Design-Tokens (--bg, --surface, --r-card, --pad, etc.)

## Schritt C – Modul-Aufteilung (seit 24.12.2026)

- HealthHub.jsx Aufteilung in zwei fokussierte Views:
  - frontend/src/features/account/AccountView.jsx: Konto-Wrapper mit 4 Tabs
    • Profil & Körperdaten (2 Geschwister-Karten, 2-Spalten-Grid Desktop, untereinander Handy)
    • App-Einstellungen (Theme, Menü-Stil Toggle via SectionMenu & getMenuStyle)
    • Health-Einstellungen (verschobene Logik aus Health Hub, als Teil von Account)
    • Aktivitäten-Einstellungen (verschobene Logik aus Health Hub, als eigene Tab)
  - frontend/src/features/health/HealthView.jsx: Health Hub mit Heute/Stay Fit/Atmen/Berichte/Aktivitäten
    • Eigenständige Activities-Instanz
    • Nutzt SectionMenu und menu-style aus shared/ (relative Imports ../../)
  - Getrennte goalForm-State-Instanzen: accountGoalForm vs healthGoalForm-Concept
  - Alle bestehenden API-Logik und Sync-Funktionen 100 % unverändert
  - Relative Import-Pfade: ../../store/useStore.js, ../../shared/ui/SectionMenu.jsx, ../../shared/lib/menu-style.js
  - Verifiziert: Build, Docker, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502

Verwendete Dateien:
- frontend/src/features/account/AccountView.jsx – neue Konto-Ansicht (289 Zeilen)
- frontend/src/features/health/HealthView.jsx – neue Health-Ansicht (117 Zeilen)
- frontend/src/shared/ui/SectionMenu.jsx – wiederverwendbares Menü-Komponente (aus Step B)
- frontend/src/shared/lib/menu-style.js – getMenuStyle()/setMenuStyle() (aus Step B)
- frontend/src/shared/styles/ – Design-Tokens und Theme-Dateien (aus Step A)

## Schritt C2 – Tab-Komponenten-Aufteilung (seit 24.12.2026)

- AccountView.jsx → schlanker Rahmen mit SectionMenu und 4 Tabs
  • ProfileTab.jsx: Profil & Körperdaten (2 Geschwister-Karten im Grid)
  • AppSettingsTab.jsx: App-Einstellungen (SectionMenu, menu-style Toggle via getMenuStyle)
  • HealthSettingsTab.jsx: Health-Einstellungen (verschobene Logik aus Health Hub)
  • ActivitySettingsTab.jsx: Aktivitäten-Einstellungen (Schritt-Ziel, Tracking)
  • Relative Import-Pfade: ../../ (nicht ../../../frontend/src/)

- HealthView.jsx → schlanker Rahmen mit SectionMenu und 5 Tabs
  • TodayTab.jsx: Heute-Ansicht (TodayDash mit energy/metrics)
  • StayFitTab.jsx: Stay Fit Modus
  • BreathingTab.jsx: Atmen / Breathing Exercises (VitalDetail)
  • ReportsTab.jsx: Berichte (KalenderExport, ZielAnalysis, Statistik)
  • ActivitiesTab.jsx: Aktivitäten (DayflowPanel)
  • Relative Import-Pfade: ../../ (nicht ../../../frontend/src/)

- Alle bestehenden API-Logik und Sync-Funktionen 100 % unverändert
- SectionMenu und menu-style aus shared/ Ordner wiederverwendet
- Verifiziert: Build, Docker, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502

## Schritt D – Plan-Aufteilung (seit 24.12.2026)

- PlanView.jsx → schlanker Rahmen mit Header und SectionMenu
  • MenuStyle via getMenuStyle() ('standard' oder 'tiles', nie doppelt)
  • Relative Imports ../../ (kein ../..//lib/mobile.js)
  • Nutzt SeasonDeco, Button, Icon, aiProgramSheet, scheduleModeOf, isOn, coachAvailable, DEMO, MOBILE

- TrainingPlanTab.jsx → Trainingsplan-Komponente
  • Schedule/Routines View mit progChip
  • Woche, Routinen, Tagesfenster, Kalender, Programme

- NutritionTab.jsx → Ernährungsplan-Komponente
  • NutritionPlanView aus PlanNutrition.jsx

- ShoppingListTab.jsx → Einkaufsliste-Komponente
  • PlanShoppingView aus PlanNutrition.jsx

- Alle API-Logik und Funktionen 100 % unverändert
- Build, Docker und alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary verifiziert

## Schritt E – Berichts- & Tabellen-Bausteine + Start/Stats-Struktur (seit 24.12.2026)

- Gemeinsame Baustein-Bibliothek in `frontend/src/shared/`
  • reports.js: buildPeriodReport() für Zeitraum-Aggregation (day/week/month/year)
  • ReportChart.jsx: Diagramm-Baustein (bar/line/gauge, reines JSX, kein TypeScript-as)
  • DataTable.jsx: Tabellen-Komponente für Bericht-Darstellung

- frontend/src/features/start/: Start-Übersicht mit 3 Tabs
  • StartView.jsx: Rahmen mit SectionMenu und Tab-Wechsel
  • ActivityRingsOverview.jsx: Ringe-Übersicht (Schritte, kcal, Standing Hours)
  • QuickReportsCard.jsx: Zeitraum-Auswahl + Diagramm (reines JSX, "Durchschnittlich" statt "schnittchnittlich")
  • Einstellungen-Zahnrad erhalten bleiben

- frontend/src/features/stats/: Statistik-Übersicht mit 2 Haupt-Sektionen
  • StatsView.jsx: Rahmen mit SectionMenu (Health | Bewegung)
    • Korrigierter Import-Pfad: ../../shared/lib/menu-style.js (statt ../..//...)
  • health/: 5 kleine Dateien (HeartRateStats, TemperatureStats, SleepStats, WaterStats, VitalsStats)
  • movement/: 4 kleine Dateien (StepsStats, MovementStats, TrainingStats, StandStats)
  • WaterStats.jsx und VitalsStats.jsx gehören in features/stats/health/ (nicht features/health/)

- Alle API-Logik und Funktionen 100 % unverändert
- Verifiziert: Build, Docker, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary

## Schritt F – Module-Registry + isolierte Error-Boundaries (seit 24.12.2026)

- Zentraler Modul-Registry `frontend/src/app/module-registry.js`
  • MODULES-Objekt mit 6 Bereichen (start, plan, stats, exercises, health, account)
  • Jeder Eintrag: id, label, path, icon, component (lazy-loaded via React.lazy),
    showInNav, showInStats, showInSettings
  • Relative Import-Pfade: 1 Ebene hoch von frontend/src/app/ → ../features/... (nicht ../../features/...)

- Isolierte Error-Boundary `frontend/src/shared/ui/ModuleErrorBoundary.jsx`
  • Import React, class mit render()-Methode
  • Als benannt + default exportiert: `export class ModuleErrorBoundary` + `export default ModuleErrorBoundary`
  • Fängt Fehler nur innerhalb des Moduls ab – bricht App nicht herunter
  • Integration in routes.jsx via React.lazy + Suspense

- Routes in routes.jsx mit ModuleErrorBoundary + React.lazy + Suspense ummantelt
  • Start/Plan/Health/Konto/Security – alle ohne kompletten App-Crash
  • Bestehende Routen, Navigation und API-Logik 100 % erhalten

- Verifiziert: Build, Docker, alle 5 Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502

## Schritt F2 – Plan-Design-Umbau (seit 24.12.2026, 3 Kleinigkeiten-beachtet)

- frontend/src/features/plan/plan-redesign.css: Neues Design-CSS
  • Führende Slashes entfernt bei .hh-menu-glow .hh-menu-kachel und .hh-menu-kachel .hh-menu-icon
  • Tab-Ausblendung nur auf .plan .hh.tsx beschränkt (nicht global)
  • 3 Glow-Kacheln (Training, Rezepte, Rezeptliste), kompakt für Handy

- PlanView.jsx: Untertitel <div className="sub">...</div> ausgekommentiert

- NutritionTab.jsx: handleSelectAll & onToggle mit echten Zutaten-IDs und der Schreibweise
  prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]

- Bestehende Functions (Feste Woche|Rotation, .ics, Google Calendar, Routinen, Muskelvolumen) 100 % erhalten

- Verifiziert: Build, Docker, alle Routen (start/plan/health/konto/security) ohne Error-Boundary und ohne HTTP 502
