# Backup & Restore — Self-Hosted-Server und App-Export

Kurzanleitung für einen vollständigen Server-Backup/Restore plus den App-seitigen
Export/Import. Verifiziert per Dry-Run am 20.12.2026 (siehe unten). Server-Doku im
Detail: [SELF_HOSTING.md](SELF_HOSTING.md) §6.

## Was wohin gehört

Alles Server-seitige liegt in `./data` (Bind-Mounts in `docker-compose.yml`):

| Pfad | Inhalt |
|---|---|
| `data/db.json` (+ `.bak`) | Konten, Passkeys, gepaarte Geräte, API-Token, versiegelte Integrations-Secrets |
| `data/state-<uid>.json` | Profil-Dokument pro Konto (Trainingslog, Pläne, Gewicht, …), mit `_rev` für den Sync |
| `data/secret` | Signiert Session-Cookies; leitet zugleich den Schlüssel für versiegelte Integrations-Werte ab |
| `data/uploads/` | Fotos/Videos eigener Übungen |
| `data/health-hub/health.sqlite` | Health-Hub-Datenbank (Samples inkl. `external_id`, Tageswerte, Quellen) |
| `data/health-hub/secrets/` | Drive-Service-Account (falls Drive-Sync genutzt wird) |
| `data/integrations/` (falls vorhanden) | Webhook-Ausgangsbox u. ä. |
| `data/vapid.json`, `data/audit.log` | Push-Keys bzw. Aktivitätslog (letzteres ist sensibel: enthält Anmeldezeiten) |
| `.env` (außerhalb von `data/`) | `HEALTH_HUB_UID`, `ORIGIN`, `GDRIVE_*`, Ports — separat sichern |
| `./coach-auth` | Bewusst **nicht** Teil des Backups (lebende Provider-Credentials, s. SELF_HOSTING §6) |

Wichtig: `db.json` und `secret` gehören zusammen. Andere `secret` wiederhergestellt →
alle Sessions ungültig und versiegelte Integrations-Werte unlesbar („Needs attention“,
dann neu einrichten). Umgekehrt bleibt mit beiden Dateien alles beim Alten.

## Server-Backup (konsistent)

```bash
docker compose stop api health-hub          # SQLite-WAL wird checkpointet, JSON-Schreiben ruhen
tar czf opengym-backup-$(date +%F).tar.gz data/
cp .env opengym-backup-$(date +%F).env        # separat und verschlüsselt ablegen
sha256sum opengym-backup-$(date +%F).tar.gz > opengym-backup-$(date +%F).tar.gz.sha256
docker compose start api health-hub
```

Ohne Stopps ist das JSON-Layout wegen Temp-Datei-plus-Rename weitgehend sicher, die
SQLite-Datei aber nur mit `health.sqlite` **plus** `-wal`/`-shm` zusammen — der Stopp
ist der verlässliche Weg. Ohne `uploads/` geht es auch
(`--exclude=data/uploads`); betroffene Übungen zeigen dann Platzhalter, bis ein Gerät
die Medien erneut hochlädt.

## Server-Restore

```bash
docker compose stop api health-hub
mv data data.alt-$(date +%F)                  # alten Stand nicht löschen, nur beiseitelegen
tar xzf opengym-backup-DATUM.tar.gz           # stellt ./data wieder her
docker compose up -d                          # .env unverändert daneben lassen
curl -s localhost:8080/api/health             # Core antwortet
curl -s localhost:8080/health-hub/api/health  # Health Hub antwortet
```

Danach kurz prüfen: Login, Health-Hub-Status (Sample-Zähler), ein Sync-Lauf.
Erst wenn das sitzt, `data.alt-*` löschen.

## App-Export / -Import (Einstellungen → Daten & Backup)

- **JSON-Export:** das Profil-Dokument allein. **ZIP-Export („mit Fotos & Videos“):**
  Dokument plus Medien (`frontend/src/lib/backup-media.js`).
- **Import:** Fragt bei Konflikt erst den Server (`importConflict`): Ersetzen löscht
  seither dazugekommene Workouts, „Merge them in“ behält sie. ZIP-Medien werden als
  ausstehend übernommen und hochgeladen.
- Der App-Export enthält **keine Health-Hub-Samples** (eigene SQLite-DB des Moduls,
  nur im Server-Backup) und nicht die Handy-Datei `opengym-health.json` (lokale
  Vitalwerte und der Ingest-Wartepuffer; sie bleibt auf dem Handy und liest nach
  Bedarf neu aus Health Connect).

## Dry-Run-Ergebnis (20.12.2026, isoliert, Produktivstand unberührt)

Ablauf: `health-hub` kurz gestoppt, `data/health-hub` nach `/tmp/opencode/backup-restore-dryrun/`
kopiert, Container wieder gestartet (healthy, `/health-hub/api/health` ok), danach nur
die Kopie geöffnet und beschrieben. Befunde der Kopie:

- SQLite `PRAGMA integrity_check` = `ok`; 11.850 Samples, 43 Tageszeilen.
- `db.json` und `state-<uid>.json` parsen fehlerfrei (1 Konto, `_rev` vorhanden).
- Probe mit frischem `idempotency_key` gegen die Kopie: 1× `inserted`, Wiederholung
  1× `duplicates`, Gesamtzahl +1. Die `external_id`-Spalte reist in der SQLite-Datei
  mit — ein Re-Sync des Handys nach einem Restore erzeugt also **keine Duplikate**,
  solange dieselbe DB zurückgespielt wird (Unique-Index
  `(uid, source, external_id)` auf `samples`).

Offener Punkt aus dem Dry-Run: Die Produktiv-DB enthält aktuell **keine** Zeilen mit
Quelle `health_connect` und keine `external_id` (schreibgeschützt geprüft). Der
erfolgreiche Live-Test war also der lokale Health-Connect-Read in der App; serverseitig
ist noch kein Ingest-Batch gelandet. Wahrscheinlichste Ursachen: Die App war zu dem
Zeitpunkt nicht mit dem Server gepaart/angemeldet (Ingest bleibt dann im Handy-Puffer,
in der Health-Connect-Karte als „Not on your server yet: N“ sichtbar), sonst hilft ein
Blick auf die Fehlermeldung dort (`auth` = Paarung/Session erneuern).
