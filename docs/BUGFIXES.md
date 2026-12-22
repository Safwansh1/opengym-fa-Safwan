# BUGFIXES — behobene Bugs mit Ursache und Fix-Commit

Jeder Eintrag: Symptom → Ursache → Fix (mit Commit). Neueste zuerst.

## Schlafphasen leer, falscher Score 96 bei 4h 54m — dieser Commit (Branch `offline-first`)

- **Symptom:** Am 22.12. zeigte die Schlaf-Detailseite zwar 4h 54m ab 01:48, aber alle Phasen `-`, nur einen blauen Balken „Leichter Schlaf · 294 Min.“ und „Schlaf-Score: 96 Punkte“ (Huawei: 66 bei 1h 23m Tief · 2h 18m Leicht · 1h 13m REM · 2× Aufwachen).
- **Ursache:** Der native Reader behielt von `SleepSessionRecord.stages` nur die Awake-Stretchs und warf DEEP/LIGHT/REM weg; lokal wurde die Session als ein einziger Light-Block synthetisiert. Der angezeigte „Schlaf-Score“ war zudem der gesamte Recovery-Score samt Stale-Fallback auf `recoveryToday` (die 96 der Nacht davor), nicht die Dauer des gezeigten Tages.
- **Fix:** Phasen werden nativ als Codes (0 wach, 1 leicht, 2 REM, 3 tief) gelesen und als `sleep_segment`-Samples plus `sleep_deep/_light/_rem/_awake`-Summen lokal gespeichert und per Ingest (JS-Builder und Worker mit denselben Keys) an den Server geschickt; Server-Ingest validiert sie, die Tages-Rebuild zählt Stage-Summen wie Sleep (vollste Quelle gewinnt), und `/day-samples` liefert die Segmente der Nacht (Fenster Mittag→Mittag, damit Abendstarts nicht herausfallen). Aufstehen/Einschlafen kommen aus den echten Segmenten (letzte Phase endet 06:44, erste beginnt 01:48). Der Schlaf-Score ist jetzt die Dauer des angezeigten Tages, gewichtet gegen 7–9 h (294 Min. → 61 Punkte; Spiegelung in `health/recovery.js` und `sleepDurationScore` in `health-local.js`). Tests: `health-ingest.test.js`, `health-local.test.js`, `ingest.test.js`, `recovery.test.js`, `HealthReadTest`, `HealthSyncSamplesTest`.

## Health Hub hängt nach Mitternacht auf gestern fest — dieser Commit (Branch `offline-first`)

- **Symptom:** Am 22.12.2026 um 18:10 Uhr zeigte Health Hub → Heute weiterhin „Mo., 21. Dez. · Heute“ mit den Werten von gestern (7.003 Schritte), obwohl das Handy heute längst 10.970 Schritte gelesen hatte und die Diagnose-Zeile „Letzter Read: 18:09“ meldete. Zusätzlich zeigte der Health-Connect-Bereich nur „Zuletzt synchronisiert: vor 21 Stunden“ (letzter Server-Sync) und nicht den gerade gelesenen Stand des Handys.
- **Ursache:** Die Heute-Komponente nahm ihr Datum aus `overview.today` — dem Tag, an dem das Server-/Cache-Snapshot erzeugt wurde. Ein über Nacht gecachter Stand (oder ein Snapshot von gestern) fror die Ansicht damit auf gestern ein, egal wie frisch die lokalen Samples waren; ein offenes Tab über Mitternacht/hinweg wechselte den Tag nie. Im Health-Connect-Bereich der Einstellungen wurde `lastReadAt` (letzter lokaler Read) gar nicht angezeigt.
- **Fix:** „Heute“ ist jetzt ausschließlich das echte Gerätedatum (`isoOf(new Date())`, lokale Zeit), das alle 60 s sowie bei jedem Foreground-Wechsel (`visibilitychange`/`focus`) gegengeprüft wird; hat der Tag gewechselt und die Person schaute auf das alte Heute, springt die Ansicht automatisch auf das neue Heute (ein bewusst gewählter anderer Tag bleibt stehen). In `frontend/src/views/Settings.jsx` zeigt der Health-Connect-Bereich zusätzlich eine eigene „Zuletzt gelesen“-Zeile (`lastReadAt`, per `onHealthChange` live), getrennt vom Server-Sync. Regressionstests in `health-hub-render.test.jsx` (stale Snapshot-Tag; Rollover 21.12. 23:59 → 22.12. 00:01 bei gemountetem Tab) und `Settings.health.test.jsx`.

## Health Hub „Heute“ stürzte in die Error Boundary ab — dieser Commit (Branch `offline-first`)

- **Symptom:** Health Hub → Heute zeigte nur „Etwas ist schiefgelaufen — Dieser Bildschirm konnte nicht dargestellt werden“; Einstellungen → Integrationen → Health Connect lief normal weiter.
- **Ursache:** `f4d7e24f0` (60-s-Foreground-Refresh + Live-Diagnose-Zeile) nutzte in `SyncInfoLine` die Funktion `onHealthChange`, hatte sie aber nicht importiert. Der Effect warf daher einen `ReferenceError`, den die bereichsbezogene Error Boundary im Health Hub abfing und die ganze Ansicht ersetzte.
- **Fix:** `onHealthChange` in `modules/health_hub/ui/HealthHub.jsx` importiert; zusätzlich werden ungültige `start_at`-Zeitstempel in der Schritt-Herkunfts-Auswertung der Diagnose-Zeile explizit übersprungen statt als `NaN`-Datums-String verglichen. Regressionstest in `health-hub-render.test.jsx` („Heute renders with hostile local samples and a firing health-change tick“): ohne den Import fallen die Render-Tests mit der Boundary-Meldung durch, mit dem Fix laufen sie grün (lokal mit kaputten Zeitstempeln im lokalen Store plus einem Health-File-Save während des Renderns nachgestellt).

## Schritte am 20.12. doppelt gezählt (10.119 statt ~6.000) — `b8d93757f`

- **Symptom:** Health Hub zeigte für So., 20.12.2026 10.119 Schritte, Huawei Health nur ca. 6.000. Kein `health_connect`-Anteil — alle 84 Zeilen aus einer Drive-Datei (`Schritte 2026.12.20 Health Connect.csv`).
- **Ursache:** Die Datei enthält zwei minutenalignte Streams: sparse Chunk-Zeilen mit 250–340 „Schritten pro Minute“ (19 Zeilen, Summe 5.178; am 18./19.12. kommt kein einziger Wert über 200/min vor — als Minutenkadenz physiologisch unmöglich, also Chunk-Aggregate eines zweiten Writers) plus einen plausiblen per-Minute-Stream (Abendspaziergang, Summe 4.941). `primaryStreamSum` summierte alle alignten Zeilen. Daneben löschte am 19.12. eine als `total` klassifizierte 00:00-Zeile mit 21 Schritten die 4.660 Intervalle des Tages (`daily=21`).
- **Fix:** Gibt es alignte >200/min-Zeilen neben einem plausiblen per-Minute-Stream (≥10 Zeilen), zählt nur der plausible Stream; ein `total` gewinnt nur noch, wenn er in der Größenordnung der Intervalle liegt. Boot-Rebuild danach live verifiziert: 20.12. 10.119 → 4.941, 19.12. 21 → 4.660, 18.12. unverändert 14.054. Regressionstests mit den Tagesformen in `importer.test.js`.
- **Kalorien-Nebenbefund (derselbe Commit):** Das Vierblatt las `daily_metrics.kcal_in` (null → „- kcal“, Ziel 2.207), Stay Fit die Meals-Tabelle (420 kcal, Ziel 1.803). Die Overview liefert jetzt `intakeKcal` (Meals vor importiertem `kcal_in`, nie beides) und `nutritionTargetKcal` aus derselben Nutrition-Summary wie Stay Fit; das Vierblatt liest beides.

## Live-Ingest leer trotz erfolgreichem Health-Connect-Read — `6e6610ac7`

- **Symptom:** Die Sideload-APK zeigte Schritte/Herzfrequenz/Schlaf aus Health Connect in der App, aber in der Produktiv-DB kamen 0 `health_connect`-Zeilen an (48-h-Web-Log ohne einen einzigen Handy-POST an `/ingest`; nur eigene curl-Tests mit 401/403).
- **Ursache:** Zwei Trigger-Lücken im JS-Ingest-Pfad: Der Launch-Pass lief 3 s nach App-Start mit noch ausgeschalteten Read-Schaltern ins Leere, und `enableRead` startete nach dem Einschalten von Vitalwerten/Herzfrequenz nur den lokalen Read, nie den Server-Ingest. Es gab schlicht keinen Post-Launch-Trigger.
- **Fix:** `enableRead('vitals'|'hr'|'weight')` startet jetzt einen Ingest-Pass. Serverseitig war nichts falsch (401/403-Verhalten korrekt verifiziert). Danach (Commit `130024ea2`) kam der 15-Minuten-WorkManager-Worker als zweiter, unabhängiger Pfad hinzu.

## Widget-Verbrauch/Defizit immer 0 — `27e960095` + `64c91c8a2`

- **Symptom:** Stay-Fit-Widget (und HTML-Seite) zeigten `Verbrauch 0` / `Defizit 0`, während die In-App-Ansicht den echten Verbrauch (Ruhe + Aktivität, z. B. 2.713 kcal) anzeigte.
- **Ursache:** Zwei Stellen. Erstens las `phoneWidgetSummary` `Number(s.deficit)` — das Tagesmodell liefert aber das Gauge-Objekt `{value, clamped, pct, tone}`, also `NaN` → 0. Zweitens läuft der Token-Fetch ohne Session: Der Core-State ist leer, und `weightFor` fand dann nur Gewichte bis zum gewählten Tag; an einem Tag ohne Wiegen war der BMR (und damit der ganze Verbrauch) null.
- **Fix:** `deficit.value` lesen (mit Fallback auf eine Zahl); im Token-Pfad die Gewichtshistorie aus den eigenen `daily_metrics` seeden, wenn kein Core-Gewicht vorliegt (ein echtes Core-Dokument gewinnt weiterhin per Aktualität). Live verifiziert: heute `burnKcal`/`deficitKcal` 2.795 statt 0.

## Doppelte Schritte: 19.425 statt 10.493 (Huawei) — `250c08432` (Basis `ad0ce786f`)

- **Symptom:** Heute 19.425 Schritte im Health Hub, Huawei Health zeigte 10.493. Schlaf stimmte, nur Schritte/Laufdaten waren fast verdoppelt.
- **Ursache:** Zwei Ebenen. Erstens summierte der Tages-Rebuild Quellen (Huawei-Export + Handy-Sensor), die denselben Tag beschreiben. Zweitens enthielt eine einzige Health-Sync-Datei zwei Aufzeichnungen desselben Tages: die minutengenauen Lesungen der Uhr (Sekunden `:00`, Summe 10.528) und die Handy-Schritt-Events (krumme Sekunden, Summe 8.967). Huawei zählt davon nur einen Stream.
- **Fix:** Gruppierung pro Quelle und Datei; die Tages-Summe schlägt Intervalle innerhalb einer Datei; dominiert ein Minuten-Stream die Datei, zählt nur er; über Quellen wird nie summiert (vollste Quelle gewinnt). Der Scheduler rechnet beim Boot die letzten 7 Tage neu, sodass gespeicherte Werte per Deploy repariert werden. Basis-Fix `ad0ce786f` führte `value_kind` (total/delta) ein und verhinderte die Summierung von Tages-Summe + Stundenblöcken (5.000 blieb 5.000); `250c08432` ergänzte die Stream- und Quellen-Regel.

## `wakeTime` stand auf „-“ trotz voller Schlafaufzeichnung — `1eef7a9ec`

- **Symptom:** Im 4-Blatt-Kleeblatt zeigte „Aufstehen“ ein „-“ (Ziel 06:00), obwohl unter Sleep heute 6h 16m mit Phasen vorhanden waren.
- **Ursache:** Die Kachel holte die Aufstehzeit nur über einen zweiten Fetch der Schlafsegmente (`day-samples?metric=sleep_segment`) und blieb leer, wenn dieser Weg nichts lieferte, obwohl aggregierte Schlaf-Samples vorlagen.
- **Fix:** Die Overview leitet `wakeTime` serverseitig ab: Ende des letzten Schlafsegments der Nacht zuerst, sonst das Session-Ende bzw. Start + Schlafdauer des Hauptschlaf-Samples, in der Profil-Zeitzone. Die Kachel liest den Overview-Wert; der Segment-Fetch bleibt Fallback.

## Android-WebView konnte sich nicht einloggen („keine Passkeys“) — `29b827f7a`, `9b894ac8c`

- **Symptom:** Die APK lädt den Server korrekt, aber die Login-Seite sagt „Dieser Browser kann keine Passkeys“, weil die Android-WebView kein WebAuthn unterstützt. Der bestehende Device-Link legte beim Einlösen einen neuen Passkey an, was in der WebView ebenfalls scheitert.
- **Ursache:** WebAuthn steht in der eingebetteten WebView schlicht nicht zur Verfügung; es fehlte ein Weg, der ohne Passkey-Zeremonie eine Session ausstellt.
- **Fix:** Neuer Endpunkt `POST /api/device-link/session`: Der Einmal-Code (gleiche Erzeugung mit Owner-Beweis wie beim Passkey-Link) wird verbrannt und gegen das normale Session-Cookie getauscht, ohne einen Passkey anzulegen. Die Login-Seite zeigt „Mit Feed-Token / Code anmelden“; das Sheet akzeptiert Code oder ganzen Link. Dazu lädt die APK per `server.url` direkt den Server (`9b894ac8c`), statt gebündelt zu starten.

## Ganzer Feed-Link als Token eingefügt — `9b894ac8c`

- **Symptom:** Wer den kompletten Widget-Link (`https://…/summary?range=week&token=…`) in das Feld „Feed-Token“ einfügte, speicherte die URL als Token; die Widgets blieben leer.
- **Ursache:** Das Feld nahm die Eingabe ungeprüft als Token.
- **Fix:** `extractWidgetToken` (`lib/widget-links.js`) zieht beim Speichern den `token=`-Parameter aus einer URL heraus (auch mit Anführungszeichen/Leerzeichen drumherum); ein nackter Token bleibt unverändert. Der bereinigte Wert wird lokal gespeichert, an die nativen Widgets übergeben und im Feld angezeigt.

## Gradle: `ListenableFuture` fehlend bzw. Duplicate Class — `cbe54baba`

- **Symptom:** `PhoneWidgetWorker extends Worker` kompilierte nicht (`ListenableFuture` nicht gefunden); ein `force` auf `listenablefuture:1.0` kollidierte später mit der Duplicate-Class-Prüfung.
- **Ursache:** Die transitiven `listenablefuture`-Artefakte lösen sich überall auf den leeren 9999.0-Stub auf („empty to avoid conflict with guava“), der die Klasse nicht enthält. Ein globales `exclude` im `configurations.all`-Block entfernte sie dann vollständig.
- **Fix:** `configurations.all`-Block entfernt; `guava:31.1-android` als direkte `implementation`-Abhängigkeit (trägt die Klasse zur Laufzeit exakt einmal, war bereits transitiv über Plugins da) und `listenablefuture:1.0` nur `compileOnly`, damit javac die Klasse sieht, die APK sie aber nicht doppelt enthält. `assembleSideloadDebug` und `checkSideloadDebugDuplicateClasses` laufen grün.

## Handy-Widgets-Panel hing auf „Laden…“ (Gastmodus) — `327223a5c`

- **Symptom:** `Konto → Handy-Widgets` blieb auf „Laden…“ stehen, wenn keine Health-Hub-Session geladen war (Gastmodus).
- **Ursache:** Der Konto-Bereich gate-te den gesamten Inhalt hinter `!overview || !goalForm`; ohne Overview wurde der Widgets-Tab nie gerendert, obwohl er keine Overview-Daten braucht.
- **Fix:** Der `widgets`-Unterbereich rendert unabhängig von Overview/Removal-Form sofort; die Server-URL/Token-Eingabe funktioniert mit lokal gespeicherten Werten auch ohne Session.

## Nachmittag: Schritte verdoppelt durch Tages-Summe + Stundenblöcke — `ad0ce786f`

- **Symptom:** Etwa 9.000 Schritte angezeigt statt echter 5.000.
- **Ursache:** Sync-Dateien enthalten Huawei-Tages-Summen **und** stündliche Intervalle; beides wurde addiert.
- **Fix:** `value_kind` (`total`/`delta`) in Migration `018_sample_value_kind.sql`; der Rebuild nimmt pro Tag den höchsten Tageswert oder die summierten Intervalle, nie beides. Für Alt-Daten ohne Kind: Eine Zeile, die der Summe der anderen entspricht, gilt als Total.

## Widget-WebView: natives Widget blieb leer ohne Token — `cbe0b4d23`

- **Symptom:** Die Konto-Vorschau lief, aber ein WebView-/Scriptable-Widget ohne Session-Cookie bekam 401.
- **Ursache:** Der Widget-Feed lag nur session-geschützt unter `/widgets/settings`-Route; ein Widget-App hat kein Cookie.
- **Fix:** Token-geschützter Endpunkt `GET /health-hub/api/widgets/summary?range=week|month&token=...` (gleicher Feed-Token wie der Kalender-Feed, nur lesend) plus fertige HTML-Seite unter `/health-hub/widgets`; der Web-Container proxyt den exakten Pfad, damit der SPA-Fallback ihn nicht schluckt.
