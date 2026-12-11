/* The module's JSON API. Every route except the health probe is behind the core session check
 * (auth.js); data is always scoped to the one configured account. The browser never sees a Drive
 * credential and cannot write to the core. */
import { CONFIG, driveConfigured, localConfigured, schedulerConfigured } from './config.js'
import { user, dataUid, csrfOk } from './auth.js'
import { state } from './core.js'
import { all, get, run, nowIso } from './db.js'
import { dayIn, addDays, dayStartIso, parseDate } from './util/time.js'
import { extensionOf, parseFile, HEALTH_EXTENSIONS } from './parsers/index.js'
import { sha256 } from './util/hash.js'
import { ensureSources, sourceId, registerFile, importParsed, finishFile, insertManualSample } from './sync/importer.js'
import { runSync, lastRun } from './sync/scheduler.js'
import { overview, goalsOf, saveGoals } from './health/summary.js'
import { listExercises, createExercise, updateExercise, deleteExercise, listSessions, saveSession } from './health/breathing.js'
import { dailyRows, metricRows, workoutById, workoutPoints } from './health/metrics.js'

const PREFIX = '/health-hub/api'

function json(res, code, body) {
  const text = JSON.stringify(body)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text)
  })
  res.end(text)
}

function fail(res, code, message) {
  json(res, code, { error: message })
}

async function readBody(req, max = 1024 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) throw new Error('request too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

async function readJson(req) {
  const buf = await readBody(req, 256 * 1024)
  if (!buf.length) return {}
  try { return JSON.parse(buf.toString('utf8')) } catch { throw new Error('invalid JSON') }
}

const dayParam = (value, fallback) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : fallback)

const DAILY_COLUMNS = {
  steps: 'steps', distance: 'distance_m', active_kcal: 'active_kcal',
  sleep: 'sleep_min', sleep_min: 'sleep_min', resting_hr: 'resting_hr', rhr: 'resting_hr',
  heart_rate: 'hr_avg', hr: 'hr_avg', spo2: 'spo2_avg', respiration: 'respiration',
  skin_temp: 'skin_temp_c', weight: 'weight_kg', bp_sys: 'bp_sys', bp_dia: 'bp_dia',
  glucose: 'glucose', stress: 'stress_avg', water: 'water_ml',
  kcal_in: 'kcal_in', protein: 'protein_g', carbs: 'carbs_g', fat: 'fat_g'
}

/* Readings the sync does not deliver, entered by hand in the UI. Ranges are the
 * plausibility window the value must fall into; anything outside is refused rather
 * than stored. Blood pressure arrives as metric 'bp' with value + value2. */
const MANUAL_METRICS = {
  weight: { unit: 'kg', min: 20, max: 400 },
  skin_temp: { unit: 'C', min: 20, max: 45 },
  stress: { unit: 'score', min: 0, max: 100 },
  glucose: { unit: 'mmol/L', min: 1, max: 40 },
  respiration: { unit: '/min', min: 2, max: 60 },
  water: { unit: 'ml', min: 1, max: 10000 },
  resting_hr: { unit: 'bpm', min: 20, max: 220 },
  heart_rate: { unit: 'bpm', min: 20, max: 240 }
}
const manualNumber = (value, min, max) => {
  const n = Number(String(value ?? '').trim().replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}

function sourceStatus() {
  const rows = all('SELECT * FROM sources ORDER BY id')
  return rows.map(r => ({
    id: r.id, kind: r.kind, name: r.name, enabled: !!r.enabled, lastSyncAt: r.last_sync_at,
    configured: r.kind === 'local' ? localConfigured() : r.kind === 'drive' ? driveConfigured() : true
  }))
}

export async function handle(req, res, url) {
  const path = url.pathname
  if (path === `${PREFIX}/health`) return json(res, 200, { ok: true, service: 'health-hub' })
  if (!path.startsWith(PREFIX + '/')) return fail(res, 404, 'not found')

  if (!csrfOk(req)) return fail(res, 403, 'origin not allowed')
  const u = await user(req)
  if (!u) return fail(res, 401, 'not signed in')
  const uid = dataUid(u)
  ensureSources()

  const route = path.slice(PREFIX.length) || '/'
  const method = req.method
  const params = url.searchParams
  const today = dayIn(Date.now(), CONFIG.tz)

  try {
    if (method === 'GET' && route === '/status') {
      const counts = {
        samples: get('SELECT COUNT(*) AS n FROM samples WHERE uid = ?', uid)?.n || 0,
        workouts: get('SELECT COUNT(*) AS n FROM workouts WHERE uid = ?', uid)?.n || 0,
        files: get('SELECT COUNT(*) AS n FROM source_files')?.n || 0,
        days: get('SELECT COUNT(*) AS n FROM daily_metrics WHERE uid = ?', uid)?.n || 0
      }
      return json(res, 200, {
        account: uid, tz: CONFIG.tz,
        scheduler: { minutes: CONFIG.syncMinutes, on: schedulerConfigured() && CONFIG.syncMinutes > 0 },
        sources: sourceStatus(), counts, lastRun: lastRun(),
        canSync: !!CONFIG.uid && (localConfigured() || driveConfigured())
      })
    }

    if (method === 'POST' && route === '/sync') {
      if (!CONFIG.uid) return fail(res, 400, 'set HEALTH_HUB_UID before a background sync can run')
      const result = await runSync(CONFIG.uid, 'manual')
      return json(res, 200, { run: result, lastRun: lastRun() })
    }

    if (method === 'GET' && route === '/overview') {
      const to = dayParam(params.get('to'), today)
      const from = dayParam(params.get('from'), addDays(to, -29))
      const st = await state(req)
      return json(res, 200, overview({ uid, from, to, st, today }))
    }

    if (method === 'GET' && route.startsWith('/metrics/')) {
      const metric = decodeURIComponent(route.slice('/metrics/'.length))
      const to = dayParam(params.get('to'), today)
      const from = dayParam(params.get('from'), addDays(to, -29))
      const col = DAILY_COLUMNS[metric]
      if (col) {
        const points = dailyRows(uid, from, to)
          .map(r => ({ day: r.day, value: r[col] }))
          .filter(p => p.value != null)
        return json(res, 200, { metric, column: col, points })
      }
      const points = metricRows(uid, metric, from, to).map(r => ({
        day: r.day, at: r.start_at, value: r.value, value2: r.value2, value3: r.value3, unit: r.unit
      }))
      return json(res, 200, { metric, points })
    }

    if (method === 'GET' && route === '/activities') {
      const to = dayParam(params.get('to'), today)
      const from = dayParam(params.get('from'), addDays(to, -89))
      const fromIso = dayStartIso(from, CONFIG.tz)
      const toIso = dayStartIso(addDays(to, 1), CONFIG.tz)
      const rows = all(`SELECT id, external_id, activity, start_at, end_at, duration_s, distance_m,
          calories, avg_hr, max_hr, pace_s_per_km, cadence, elevation_gain_m, file_format, source
          FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ? ORDER BY start_at DESC`,
      uid, fromIso, toIso)
      return json(res, 200, { activities: rows })
    }

    if (method === 'GET' && route.startsWith('/activities/')) {
      const id = Number(route.slice('/activities/'.length))
      if (!Number.isInteger(id)) return fail(res, 400, 'bad id')
      const w = workoutById(uid, id)
      if (!w) return fail(res, 404, 'not found')
      const { raw_json, ...clean } = w
      return json(res, 200, { activity: clean, points: workoutPoints(id) })
    }

    if (method === 'GET' && route === '/goals') return json(res, 200, { goals: goalsOf(uid) })

    if (method === 'PUT' && route === '/goals') {
      const body = await readJson(req)
      return json(res, 200, { goals: saveGoals(uid, body) })
    }

    if (method === 'GET' && route === '/sync-runs') {
      return json(res, 200, { runs: all('SELECT * FROM sync_runs ORDER BY id DESC LIMIT 40') })
    }

    if (method === 'GET' && route === '/files') {
      const files = all(`SELECT id, source_id, remote_id, name, path, ext, size, modified_at, status,
          error, preview, first_seen_at, imported_at FROM source_files ORDER BY id DESC LIMIT 120`)
      return json(res, 200, { files })
    }

    if (method === 'GET' && route === '/sources') return json(res, 200, { sources: sourceStatus() })

    if (method === 'PUT' && route.startsWith('/sources/')) {
      const id = Number(route.slice('/sources/'.length))
      if (!Number.isInteger(id)) return fail(res, 400, 'bad id')
      const body = await readJson(req)
      if (!get('SELECT id FROM sources WHERE id = ?', id)) return fail(res, 404, 'not found')
      run('UPDATE sources SET enabled = ? WHERE id = ?', body.enabled === false ? 0 : 1, id)
      return json(res, 200, { sources: sourceStatus() })
    }

    // Guided breathing: custom exercises (CRUD, scoped to this account) and the
    // sessions practised with them — including the preset ones the UI carries.
    // Validation errors from the store carry err.status; anything else is a 500.
    const breathingId = route.startsWith('/breathing-exercises/')
      ? Number(route.slice('/breathing-exercises/'.length)) : null
    try {
      if (method === 'GET' && route === '/breathing-exercises') {
        return json(res, 200, { exercises: listExercises(uid) })
      }
      if (method === 'POST' && route === '/breathing-exercises') {
        return json(res, 200, { exercise: createExercise(uid, await readJson(req)) })
      }
      if (method === 'PUT' && breathingId != null) {
        const exercise = updateExercise(uid, breathingId, await readJson(req))
        if (!exercise) return fail(res, 404, 'exercise not found')
        return json(res, 200, { exercise })
      }
      if (method === 'DELETE' && breathingId != null) {
        if (!deleteExercise(uid, breathingId)) return fail(res, 404, 'exercise not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/breathing-sessions') {
        return json(res, 200, { sessions: listSessions(uid, params.get('limit')) })
      }
      if (method === 'POST' && route === '/breathing-sessions') {
        return json(res, 200, { session: saveSession(uid, await readJson(req), CONFIG.tz) })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (code >= 500) throw err
      return fail(res, code, err.message)
    }

    if (method === 'POST' && route === '/manual') {
      const body = await readJson(req)
      let startAt = null
      if (body.at) startAt = parseDate(body.at, CONFIG.tz)
      else if (body.day) startAt = parseDate(`${body.day} ${body.time || ''}`.trim(), CONFIG.tz)
      if (startAt == null) startAt = Date.now()
      if (startAt > Date.now() + 24 * 3600 * 1000) return fail(res, 400, 'timestamp is too far in the future')
      const day = dayIn(startAt, CONFIG.tz)
      const saved = []
      if (body.metric === 'bp') {
        const sys = manualNumber(body.value, 40, 300)
        const dia = manualNumber(body.value2, 20, 200)
        if (sys == null || dia == null || sys <= dia) {
          return fail(res, 400, 'blood pressure needs systolic and diastolic values in mmHg')
        }
        for (const [metric, value] of [['bp_sys', sys], ['bp_dia', dia]]) {
          insertManualSample(uid, { metric, startAt, endAt: startAt, day, value, unit: 'mmHg' })
          saved.push(metric)
        }
      } else {
        const spec = MANUAL_METRICS[body.metric]
        if (!spec) return fail(res, 400, 'unknown metric')
        const value = manualNumber(body.value, spec.min, spec.max)
        if (value == null) return fail(res, 400, 'value is outside the plausible range')
        insertManualSample(uid, { metric: body.metric, startAt, endAt: startAt, day, value, unit: spec.unit })
        saved.push(body.metric)
      }
      return json(res, 200, { ok: true, day, saved })
    }

    if (method === 'POST' && route === '/upload') {
      const name = String(params.get('name') || '').slice(0, 200)
      const ext = extensionOf(name)
      if (!name || !HEALTH_EXTENSIONS.has(ext)) return fail(res, 400, 'a .csv, .fit, .gpx, .tcx or .kml file is required')
      const buffer = await readBody(req, CONFIG.uploadMaxBytes)
      if (!buffer.length) return fail(res, 400, 'empty file')
      const sid = sourceId('upload')
      const hash = sha256(buffer)
      const reg = registerFile({ sourceId: sid, name, ext, size: buffer.length, hash, modifiedAt: nowIso() })
      if (reg.duplicate) return json(res, 200, { duplicate: true, fileId: reg.id })
      const parsed = await parseFile({ name, buffer, tz: CONFIG.tz, modifiedAt: Date.now() })
      if (parsed.kind === 'unknown' || (!parsed.samples?.length && !parsed.workouts?.length)) {
        finishFile(reg.id, 'unknown', { preview: parsed.preview || null })
        return json(res, 200, { imported: false, fileId: reg.id, preview: parsed.preview || null })
      }
      const out = importParsed({ uid, parsed, source: 'upload', fileId: reg.id, fileName: name })
      finishFile(reg.id, 'imported', { importedAt: nowIso() })
      return json(res, 200, { imported: true, fileId: reg.id, ...out })
    }

    return fail(res, 404, 'not found')
  } catch (err) {
    CONFIG.warn(`api error ${method} ${route}: ${err.stack || err.message}`)
    if (String(err.message).includes('too large')) return fail(res, 413, 'file is too large')
    return fail(res, 500, 'internal error')
  }
}
