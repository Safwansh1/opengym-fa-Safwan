# PROGRESS — aktueller Stand von openGym

> Diese Datei ist der Übergabepunkt zwischen Sessions. Lies sie zuerst.
> Details: [STATUS.md](docs/STATUS.md) (was drin ist), [BUGFIXES.md](docs/BUGFIXES.md) (Bug-Verlauf).

## Stand heute

- Datum: 20.12.2026. Branch `main`, letzter Commit `9d323b832` (Health-Connect-Ingest-MVP, lokal, Push auf `fork main` steht aus — nur auf ausdrückliche Anweisung); davor `5d2517a7e`, gepusht. Der Ingest ist per Sideload-APK live getestet (lokaler Read erfolgreich; serverseitig noch keine `health_connect`-Zeilen, siehe Dry-Run-Befund unten).
- Push-Ziel ist `fork` (`Safwansh1/opengym-fa-Safwan`); `origin` ist der Upstream (`DuarteSantos8/openGym`) und wird nicht beschrieben.
- Laufende Container: `api`, `web`, `health-hub` (alle healthy). Web auf Port 8080.
- `HEALTH_SYNC_MINUTES=30` steht in der lokalen `.env` (gitignored; im Repo ist der Default inzwischen ebenfalls 30: `docker-compose.yml`, `.env.example`).
- Arbeitsbaum nach dem Ingest-Commit: nur `frontend/android/app/capacitor.build.gradle` und `frontend/android/capacitor.settings.gradle` sind modifiziert. Das sind generierte Dateien aus `cap sync`; sie werden bewusst nicht committet, weil sie Listen aus dem hiesigen `node_modules` enthalten und auf der Release-Maschine neu erzeugt werden.
- Die Sideload-APK liegt unter `frontend/android/app/build/outputs/apk/sideload/debug/app-sideload-debug.apk` und lädt beim Öffnen direkt den Server (`server.url` in `frontend/capacitor.config.json`).

## Zuletzt erledigt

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
- Lokal, nicht committet — Backup-&-Restore-Dry-Run: [docs/BACKUP.md](docs/BACKUP.md) (Runbook Server + App-Export/Import), isolierte Kopie geprüft (Integrität ok, Probe-Ingest idempotent, keine Duplikate nach Restore). Befund: Produktiv-DB hat noch keine `health_connect`-Zeilen — Handy-Puffer/Paarung prüfen.
- `9d323b832` — Health-Connect-Ingest-MVP: `POST /health-hub/api/ingest` (Schritte/Herzfrequenz/Schlaf, idempotent über `idempotency_key`, `429` + `Retry-After`), Android-`readIngest`, JS-Buffer in `opengym-health.json` mit Flush bei App-Start/Vordergrund und „Sync now“. Drive/lokaler Ordner/Upload unverändert. Live-Test der Sideload-APK mit Health Connect war erfolgreich. Plan: `docs/superpowers/plans/2026-12-20-health-connect-ingest-mvp.md` (lokal, gitignored).

## Offene Punkte

- Die vollständige Frontend-Suite hat vorbestehende, unrelated Fehler (Stand zuletzt 14: `color-mix`, `Glyph`, `StartSheets`, `rest-alert.native`, `History.grow`, `settings-pages` Advent-Suche, plus datumsabhängige `StreakCalendar`-Fälle). Sie betreffen keine der oben genannten Commits.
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
