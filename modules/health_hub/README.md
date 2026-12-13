# Health Hub

An optional, self-contained module for this openGym fork. It brings Huawei Health data
(steps, sleep, pulse, weight, blood pressure, blood glucose, SpO2, respiration, skin
temperature, nutrition, water, stress and workouts) into openGym, reads your openGym
strength sessions beside it, and turns the two into a recovery read and a calorie and
macro target.

It is deliberately separate from the core:

```
modules/health_hub/
  src/            its own HTTP server, SQLite database, parsers and sync
  ui/             the screen, imported by the SPA as a lazy route
  test/           node --test
  Dockerfile      node:26-alpine, one runtime dependency
```

The core carries only four additions: one lazy route in `frontend/src/App.jsx`, one
Settings row in `frontend/src/views/Settings.jsx`, one tab in
`frontend/src/components/TabBar.jsx` (left out of the demo and offline builds), and the
compose/nginx wiring. The module never mounts or writes the api's `data/` folder. It asks
the api who is signed in (`GET /api/me`) with the browser's own cookie or a paired phone's
bearer, and reads `GET /api/data` only to show strength workouts and body weight.

The **Health** tab opens the module in one tap. With no data imported yet, the Today screen
still shows every tile (dashes until a file covers the day) and a first-run card that links
to Sync now, manual upload and the Google Drive setup steps.

## Quick start

1. Copy the Health Hub lines from the repository's `.env.example` into `.env` and set at
   least:

   ```dotenv
   HEALTH_HUB_UID=<your account id>     # Settings -> Account -> Account ID
   HEALTH_TZ=Europe/Berlin
   ```

2. Rebuild from source, because this fork's images are not on a registry:

   ```bash
   docker compose up -d --build
   ```

3. Open the app, tap **Health** in the tab bar (or **Settings -> Health Hub**), and press
   **Sync now**.

The module listens on port 3101 inside the compose network only. The `web` container
proxies `/health-hub/api` to it, so there is one origin, the same one passkeys already
need.

## Sources

Files can arrive from either source, or both at once. They share the same parser and
dedupe, so the same file read twice is one import.

### Google Drive (the phone writes, the server reads)

Health Sync (or any other exporter) uploads its CSV or workout files to a Google Drive
folder. The module reads that folder with a service account, read only.

1. In Google Cloud, create a project and a service account, then create a JSON key for it.
2. Enable the Google Drive API for the project.
3. Put the JSON on the server at `data/health-hub/secrets/gdrive.json`. Compose mounts
   that folder at `/secrets`.
4. In Google Drive, share the folder with the service account's `client_email` address
   (Viewer is enough). Copy the folder id from the folder's URL.
5. In `.env`:

   ```dotenv
   GDRIVE_FOLDER_ID=<folder id>
   GDRIVE_SERVICE_ACCOUNT_FILE=/secrets/gdrive.json
   # GDRIVE_SERVICE_ACCOUNT_JSON={"type":"service_account", ...}   # instead of the file
   # GDRIVE_SHARED_DRIVE_ID=<id>                                   # only for a shared drive
   ```

The service account does not need access to the rest of the Drive, only that folder.
Subfolders are read too.

### Local folder

Useful on a laptop, or with the Google Drive desktop app syncing the same folder.

```dotenv
HEALTH_LOCAL_DIR=/inbox
```

Compose mounts `./data/health-inbox` at `/inbox`. Drop files there, or point the Drive
desktop app at the host folder. With `HEALTH_LOCAL_DIR` empty the source is off.

### Manual upload

**Settings -> Health Hub -> Data -> Upload a file** accepts `.csv`, `.fit`, `.gpx`,
`.tcx` and `.kml`. This works even before a background source is configured.

## What it reads

Daily and periodic CSV exports (one row per day, or one row per reading) are recognised
by column name, in English and German, with `,` or `;` delimiters, quoted fields and
either decimal convention. Metrics: steps, distance, active energy, sleep (total and
stages), resting and average heart rate, weight, blood pressure, blood glucose, SpO2,
respiration, skin temperature, nutrition, water and stress.

Workout files: CSV summaries, FIT, TCX, GPX and KML. A track file becomes one activity
with duration, distance, heart rate, pace, ascent and a route you can see in the screen.
A summary CSV becomes the same kind of activity.

A file the parser does not recognise is not half imported. It is stored with an
`unknown` status and a short preview of its header, shown under **Data -> Files**, so
you can send that preview when a column mapping needs adding.

## How the numbers are made

- **BMR**: Mifflin-St Jeor, from the profile's sex, birth year, height and current
  weight. With no sex on the profile it uses the average of the two constants.
- **Activity**: if a Huawei active-energy total is present for the day, it is used as is
  and only openGym strength work is added, so the total is never counted twice. Without
  that total, steps and imported workouts are estimated.
- **Strength energy**: openGym workouts in the core document, estimated from duration
  and body weight. They are shown read only.
- **TDEE**: BMR with a thermic/NEAT base, plus activity, plus strength work. An override
  in **Goal** replaces the calculated number for the day.
- **Target intake**: the goal focus (fat loss, maintain, muscle gain) moves the target
  around TDEE. A fat-loss rate is capped at 15 percent of TDEE and there is a safety
  floor, so a too-large deficit is refused rather than printed.
- **Macros**: protein by grams per kg (with a default per focus), fat by a share of
  intake, carbohydrate fills the rest.
- **Adaptive TDEE**: once there are at least 10 days of logged intake and 3 weigh-ins
  across two weeks, the screen also shows the TDEE implied by intake and weight change.
- **Recovery**: sleep, resting heart rate, skin temperature and recent training load are
  each scored against your own recent baseline, then combined. Missing signals lower the
  confidence, never invent a number.

These rules live in `src/health/` and are covered by `test/energy.test.js` and
`test/recovery.test.js`.

## Food data

The ingredient builder in **Stay Fit** uses the BLS 4.0 basics table
(`src/nutrition/bls.js`): kcal, protein, carbohydrate, fat, saturated fat, sugar, fibre and
salt per 100 g or 100 ml, plus the standard portion a person pictures ("1 mittelgroßer
Apfel" = 150 g). The portion is the one-tap chip, and every line keeps a free gram or
millilitre field, so any amount is one keystroke away. The meal table lists every ingredient
with energy, protein, fat, carbohydrate and fibre, and its bold GESAMT row is what the
diary, the Stay Fit gauge and the macro bars receive. Recipe and meal totals carry the
complete values too.

**CSV-Kalorientabelle importieren** reads

```
Lebensmittel;Kategorie;kcal;Eiweiß;Fett;Kohlenhydrate;Ballaststoffe;Beispielportion
```

and stores the rows in the account's own `foods` table. Importing the same table again
refreshes a row by name instead of duplicating it; a row without a name or kcal is
counted as skipped.

The **Supermarkt & Barcode** tab searches Open Food Facts (products from REWE, Aldi,
Lidl, Kaufland and others) and reads a scanned or typed EAN. The module proxies both
lookups, because the browser cannot call openfoodfacts.org directly. A product shows all
eight package values per 100 g; the package calculator turns 25, 50, 75 or 100 percent (or
any step from 5 to 100) into the exact grams and the matching values, and one click adds
that share to the meal. The product's ingredients and allergens are checked against the
saved exclusions (pork, nuts, lactose, gluten, custom terms) and a hit is shown as a warning
before it enters the diary. The lookup is read only, sends no account data and caches a
repeated search for ten minutes; the host needs outbound HTTPS for it. The package
arithmetic is covered by `frontend/src/lib/package-portion.test.js`.

The **WHO BMI** calculator and reference matrix (`frontend/src/lib/bmi.js`,
`components/WhoBmi.jsx`) appear in the first onboarding step and in **Gewicht & Waage**.
They show the live BMI, the WHO stage, the personal healthy range (BMI 18.5 to 24.9) and
a collapsible 1.50 to 2.00 m by 45 to 130 kg matrix with the own cell highlighted. The
arithmetic is covered by `frontend/src/lib/bmi.test.js`.

## Dedupe and two devices

There are three layers, so a laptop and a phone can both import the same data:

1. File content: a SHA-256 of the bytes in `source_files`. The same file is a no-op.
2. Workout: `(uid, external_id)`, where the external id is the activity kind plus the
   start minute. The same run exported by two sources is one workout.
3. Sample: `(uid, metric, start_at, end_at, source)`. A repeated reading is one row.

Day totals are then rebuilt from samples, with steps summed and point readings (weight,
pulse) taking the newest value.

Everything is scoped by the configured account id. A second signed-in profile on the
same server is refused even if it knows the module's address.

## Backup and restore

The module's data is one SQLite database plus the secret you put in `secrets/`:

```
data/health-hub/health.sqlite
data/health-hub/health.sqlite-wal
data/health-hub/health.sqlite-shm
data/health-hub/secrets/gdrive.json        # only if you use Drive
```

The documented `tar czf backup.tgz data/` already includes `data/health-hub`, so
backing up `data/` covers the core and this module together. Stop the `health-hub`
container before a file-level copy if you want no WAL to reconcile, or use SQLite's
backup while it runs.

To restore, put the folder back and start the stack. Migrations are numbered
(`src/migrations/`) and run forward on boot; a database from an older build upgrades
itself.

## Updating and removing

- Update this fork: `git pull` then `docker compose up -d --build`.
- Rebuild only the module after changing its code:
  `docker compose up -d --build health-hub`. The UI is compiled into the web image, so
  a UI change needs `docker compose up -d --build web` too.
- Remove it: delete the `health-hub` service and the `web` proxy lines, remove the lazy
  route and Settings row, and delete `data/health-hub`. The core data was never touched.

## Troubleshooting

- **The screen says not signed in**: use the same origin you sign in to. A phone paired
  to the server sends a bearer token, a browser sends the session cookie.
- **Sync says it needs HEALTH_HUB_UID**: the background job imports for one account, so
  set the account id. Manual upload still works without it.
- **Drive files are never seen**: check the folder is shared with the service account's
  email, that `GDRIVE_FOLDER_ID` is the folder id (not the whole URL), and that the key
  file is readable inside the container at `/secrets/...`.
- **A file shows `unknown`**: open **Data -> Files** and copy the preview. That is the
  parser's view of the header, which is what a new mapping is built from.
- **Port already in use**: change `HEALTH_HUB_PORT` and rebuild both `health-hub` and
  `web`, since the proxy reads the same value.
- **A host folder is not writable**: the container runs as uid 1000. `chown -R 1000:1000
  data/health-hub data/health-inbox` on the host.

## Development

```bash
cd modules/health_hub
npm install
npm test                       # node --test test/*.test.js

# Run it alone against a scratch database, then browse the app with vite proxying here
DATA_DIR=/tmp/health-hub HEALTH_HUB_UID=dev node src/server.js
```

The SPA's dev server proxies `/health-hub/api` to `http://127.0.0.1:3101` by default;
set `HEALTH_HUB_TARGET` to point elsewhere. The screen is the route `/#/health-hub`.
