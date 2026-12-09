/* The module's JSON API. Every route except the health probe is behind the core session check
 * (auth.js); data is always scoped to the one configured account. The browser never sees a Drive
 * credential and cannot write to the core. */
import { CONFIG, driveConfigured, localConfigured, schedulerConfigured } from './config.js'
import { user, dataUid, csrfOk } from './auth.js'
import { state } from './core.js'
import { all, get, run, nowIso } from './db.js'
import { dayIn, addDays, dayStartIso } from './util/time.js'
import { extensionOf, parseFile, HEALTH_EXTENSIONS } from './parsers/index.js'
import { sha256 } from './util/hash.js'
import { ensureSources, sourceId, registerFile, importParsed, finishFile } from './sync/importer.js'
import { runSync, lastRun } from './sync/scheduler.js'
import { overview, goalsOf, saveGoals } from './health/summary.js'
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
