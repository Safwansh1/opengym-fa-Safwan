/* The module's JSON API. Every route except the health probe is behind the core session check
 * (auth.js); data is always scoped to the one configured account. The browser never sees a Drive
 * credential and cannot write to the core. */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { CONFIG, driveConfigured, localConfigured, schedulerConfigured } from './config.js'
import { user, dataUid, csrfOk } from './auth.js'
import { state } from './core.js'
import { all, get, run, nowIso } from './db.js'
import { dayIn, addDays, dayStartIso, parseDate } from './util/time.js'
import { extensionOf, parseFile, HEALTH_EXTENSIONS } from './parsers/index.js'
import { sha256 } from './util/hash.js'
import { ensureSources, sourceId, registerFile, importParsed, finishFile, insertManualSample } from './sync/importer.js'
import { INGEST_MAX_BATCH, ingestLimiter, ingestSamples } from './sync/ingest.js'
import { applyLocalSync, SYNC_MAX_PER_KIND } from './sync/local-sync.js'
import { runSync, lastRun } from './sync/scheduler.js'
import { overview, goalsOf, saveGoals } from './health/summary.js'
import { widgetSummary, activityHeatmap, phoneWidgetSummary } from './health/widgets.js'
import { renderWidgetPage } from './widget-page.js'
import {
  listExercises, createExercise, updateExercise, deleteExercise, listSessions, saveSession,
  listTracks, createTrack, getTrack, deleteTrack, createPack, updatePack, listPacks, getPack,
  deletePack, upsertClip, getClip, deleteClip, VOICE_PHASES, setBreathDesign
} from './health/breathing.js'
import { dailyRows, metricRows, workoutById, workoutPoints } from './health/metrics.js'
import {
  listTasks, createTask, updateTask, deleteTask, setTaskCheck,
  getHealthGoals, saveHealthGoals, listIllnessDays, upsertIllnessDay, deleteIllnessDay,
  listDoctorReports, createDoctorReport, deleteDoctorReport, monthSummary, taskStats,
  listMedications, createMedication, updateMedication, deleteMedication, doctorSummary
} from './health/planning.js'
import {
  getSettings as getNutritionSettings, saveSettings as saveNutritionSettings,
  getAiSettings, saveAiSettings, searchFoods, createFood, deleteFood,
  listMeals, createMeal, deleteMeal, listRecipes, getRecipe, createRecipe, logRecipe,
  listShopping, addShoppingItem, updateShoppingItem, deleteShoppingItem, clearCheckedShopping,
  addRecipeToShopping, addPlanToShopping, getPhotoProof, savePhotoProof, deletePhotoProof,
  saveCoachRun, latestCoachRun, importFoods, importRecipes
} from './nutrition/store.js'
import { searchOpenFoodFacts, fetchOpenFoodFactsBarcode, exclusionWarnings } from './nutrition/openfoodfacts.js'
import { nutritionSummary, nutritionBuffer } from './nutrition/summary.js'
import { analyzeMealPhoto, generateCoachPlan } from './nutrition/ai.js'
import { getOnboarding, saveOnboarding, prognosis, completeOnboarding } from './nutrition/onboarding.js'
import { generateHealthAnalysis, saveHealthReport, latestHealthReport, listHealthReports, applyHealthPlan } from './nutrition/health-ai.js'
import { buildAiContext, normaliseProgramChoices } from './nutrition/context.js'
import { generateProgram, applyProgram, rerollMealPlan, ensureCurrentMealPlan } from './nutrition/program.js'
import { weekStartOf } from './nutrition/calc.js'
import { stepsDiagnosis } from './sync/importer.js'
import { planFeedIcs } from './calendar-feed.js'
import { saveFeed, feedFor, feedByToken, deleteFeed, feedTokenFor, feedUidByToken } from './calendar-feed-store.js'
import { getWidgetSettings, saveWidgetSettings } from './widget-store.js'

const PREFIX = '/health-hub/api'

function json(res, code, body, extraHeaders = {}) {
  const text = JSON.stringify(body)
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text),
    ...extraHeaders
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

/** JSON body for base64 uploads (audio, avatar): the module carries no multipart parser. */
async function readJsonLarge(req, max = 32 * 1024 * 1024) {
  const buf = await readBody(req, max)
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
  kcal_in: { unit: 'kcal', min: 1, max: 10000 },
  respiration: { unit: '/min', min: 2, max: 60 },
  water: { unit: 'ml', min: -10000, max: 10000 }, // negative entries undo a mis-tapped glass
  resting_hr: { unit: 'bpm', min: 20, max: 220 },
  heart_rate: { unit: 'bpm', min: 20, max: 240 }
}
const manualNumber = (value, min, max) => {
  const n = Number(String(value ?? '').trim().replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}

const AUDIO_EXT = {
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a',
  'audio/aac': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'audio/wave': 'wav', 'audio/vnd.wave': 'wav'
}
const IMAGE_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' }
const mediaDir = (...parts) => path.join(CONFIG.dataDir, 'media', 'breathing', ...parts)
const avatarDir = () => path.join(CONFIG.dataDir, 'avatars')
const nutritionDir = (...parts) => path.join(CONFIG.dataDir, 'nutrition', ...parts)
const safeUid = uid => String(uid).replace(/[^A-Za-z0-9_-]/g, '_')
const unlinkQuiet = file => { try { fs.unlinkSync(file) } catch {} }

function decodeUpload(body, extMap, maxBytes) {
  const mime = String(body.mime || '').toLowerCase()
  const ext = extMap[mime]
  if (!ext) { const err = new Error('unsupported file type'); err.status = 400; throw err }
  const buf = Buffer.from(String(body.dataBase64 || ''), 'base64')
  if (!buf.length || buf.length > maxBytes) { const err = new Error('file is empty or too large'); err.status = 400; throw err }
  return { buf, ext, mime }
}

/** Meal and proof photos live under DATA_DIR/nutrition. The account id prefix lets the serving
 * route check ownership without a second table lookup. */
function saveNutritionPhoto(uid, body, tag, maxBytes = 10 * 1024 * 1024) {
  const { buf, ext, mime } = decodeUpload(body, IMAGE_EXT, maxBytes)
  const filename = `${safeUid(uid)}-${tag}-${randomUUID()}.${ext}`
  fs.mkdirSync(nutritionDir(), { recursive: true })
  fs.writeFileSync(nutritionDir(filename), buf)
  return { filename, mime, ext, size: buf.length }
}
const nutritionPhotoUrl = filename => filename ? `${PREFIX}/nutrition/photos/${encodeURIComponent(filename)}` : null

function avatarFile(uid) {
  let names = []
  try { names = fs.readdirSync(avatarDir()) } catch { return null }
  const hit = names.filter(n => n.startsWith(safeUid(uid) + '.')).sort()[0]
  return hit ? path.join(avatarDir(), hit) : null
}

/** Serve a stored media file, with single-range support for <audio> seeking/looping. */
function serveFile(req, res, file, mime) {
  let stat
  try { stat = fs.statSync(file) } catch { return fail(res, 404, 'not found') }
  const data = fs.readFileSync(file)
  const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '')
  if (range) {
    const start = Number(range[1])
    const end = range[2] ? Number(range[2]) : stat.size - 1
    if (start >= stat.size) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` })
      return res.end()
    }
    const chunk = data.subarray(start, end + 1)
    res.writeHead(206, {
      'Content-Type': mime, 'Content-Length': chunk.length,
      'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes'
    })
    return res.end(chunk)
  }
  res.writeHead(200, { 'Content-Type': mime, 'Content-Length': data.length, 'Accept-Ranges': 'bytes' })
  return res.end(data)
}

function sourceStatus() {
  const rows = all('SELECT * FROM sources ORDER BY id')
  return rows.map(r => ({
    id: r.id, kind: r.kind, name: r.name, enabled: !!r.enabled, lastSyncAt: r.last_sync_at,
    configured: r.kind === 'local' ? localConfigured() : r.kind === 'drive' ? driveConfigured() : true
  }))
}

// The paired phone app calls from its bundled-assets origin (Capacitor). Like the core
// (api/server.js), only those app origins get CORS answers, and never with credentials:
// paired auth is the Authorization header, so reflecting the origin exposes no cookie.
const APP_ORIGINS = new Set(['https://localhost', 'capacitor://localhost', 'http://localhost'])
const corsHeaders = req => {
  const origin = req.headers.origin || ''
  return APP_ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}
}

export async function handle(req, res, url) {
  const pathname = url.pathname
  for (const [k, v] of Object.entries(corsHeaders(req))) {
    if (typeof res.setHeader === 'function') res.setHeader(k, v)
  }
  if (req.method === 'OPTIONS' && (pathname.startsWith(PREFIX + '/') || pathname.startsWith('/health-hub/'))) {
    const origin = req.headers.origin || ''
    const hdrs = { ...corsHeaders(req) }
    if (APP_ORIGINS.has(origin)) {
      hdrs['Access-Control-Allow-Methods'] = 'GET,POST,PUT,PATCH,DELETE,OPTIONS'
      hdrs['Access-Control-Allow-Headers'] = 'Content-Type, Authorization, CF-Access-Client-Id, CF-Access-Client-Secret'
      hdrs['Access-Control-Max-Age'] = '86400'
      if (String(req.headers['access-control-request-private-network'] || '').toLowerCase() === 'true') {
        hdrs['Access-Control-Allow-Private-Network'] = 'true'
      }
    }
    res.writeHead(204, hdrs)
    return res.end()
  }
  if (pathname === `${PREFIX}/health`) return json(res, 200, { ok: true, service: 'health-hub' })
  const today = dayIn(Date.now(), CONFIG.tz)

  // The finished HTML widget page (/health-hub/widgets, proxied by the web
  // container): the three dark widgets rendered for a phone browser or
  // WebView, instead of the raw summary JSON. Token-secured like the feed
  // (a signed-in browser without a token may open it too).
  if (pathname === '/health-hub/widgets') {
    if (req.method !== 'GET') return fail(res, 404, 'not found')
    const params = url.searchParams
    const token = params.get('token') || ''
    let huid = token ? feedUidByToken(token) : null
    if (token && !huid) return fail(res, 401, 'invalid widget token')
    if (!huid) {
      const u = await user(req).catch(() => null)
      if (u) huid = dataUid(u)
    }
    if (!huid) return fail(res, 401, 'invalid widget token')
    const settings = getWidgetSettings(huid)
    const range = ['week', 'month'].includes(params.get('range')) ? params.get('range') : settings.range
    let st = null
    try { st = await state(req) } catch { st = null }
    const summary = phoneWidgetSummary({ uid: huid, day: today, st, tz: CONFIG.tz, range, settings })
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' })
    res.end(renderWidgetPage({ summary, settings, range, token }))
    return
  }

  if (!pathname.startsWith(PREFIX + '/')) return fail(res, 404, 'not found')

  const route = pathname.slice(PREFIX.length) || '/'
  const method = req.method
  const params = url.searchParams

  // A calendar app subscribes with a URL of its own and sends no cookie: the token replaces the
  // session for this one feed, and it can read nothing else.
  if (method === 'GET' && route === '/calendar/feed.ics' && params.get('token')) {
    const feed = feedByToken(params.get('token'))
    if (!feed) return fail(res, 404, 'feed not found')
    const text = planFeedIcs(feed.state, { from: today, days: 120 })
    res.writeHead(200, {
      'Content-Type': 'text/calendar; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'inline; filename="opengym-calendar.ics"'
    })
    res.end(text)
    return
  }

  // A home-screen widget (KWGT, Scriptable, a shortcut) fetches with the feed
  // token and no cookie, like the calendar feed: the token reads only this one
  // summary, nothing else.
  if (method === 'GET' && route === '/widgets/summary' && params.get('token')) {
    const wuid = feedUidByToken(params.get('token'))
    if (!wuid) return fail(res, 401, 'invalid widget token')
    const settings = getWidgetSettings(wuid)
    const range = ['week', 'month'].includes(params.get('range')) ? params.get('range') : settings.range
    let st = null
    try { st = await state(req) } catch { st = null }
    return json(res, 200, phoneWidgetSummary({ uid: wuid, day: today, st, tz: CONFIG.tz, range, settings }))
  }

  // Phone ingest (sync/ingest.js): the Android app pushes Health Connect steps, heart rate and
  // sleep beside the file paths below, which stay as they are. Auth is the same session check as
  // every module route (cookie, or the paired phone's bearer forwarded to the core); the
  // read-only widget/calendar feed token and ogt_ API tokens are not sessions and are refused
  // here with a reason instead of falling through to a bare "not signed in".
  if (route === '/ingest') {
    if (method !== 'POST') return fail(res, 405, 'ingest is POST only')
    const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '')?.[1]?.trim() || ''
    const feedToken = req.headers['x-feed-token'] || params.get('token') || ''
    if ((bearer && feedUidByToken(bearer)) || (feedToken && feedUidByToken(String(feedToken)))) {
      return fail(res, 403, 'the widget feed token only reads summaries; ingest needs a signed-in session or a paired phone')
    }
    if (bearer.startsWith('ogt_')) {
      return fail(res, 403, 'ogt_ API tokens cannot ingest health data; sign in or pair this phone instead')
    }
    if (!csrfOk(req)) return fail(res, 403, 'origin not allowed')
    const iu = await user(req)
    if (!iu) return fail(res, 401, 'not signed in: ingest needs a session cookie or a paired phone')
    const iuid = dataUid(iu)
    ensureSources()
    const gate = ingestLimiter.check(iuid)
    if (!gate.ok) {
      return json(res, 429, { error: 'too many ingest requests; retry later, nothing was stored from this batch', retryAfter: gate.retryAfterSec },
        { 'Retry-After': String(gate.retryAfterSec) })
    }
    try {
      const body = await readJson(req)
      const list = Array.isArray(body) ? body : Array.isArray(body?.samples) ? body.samples
        : body && typeof body === 'object' && body.metric ? [body] : null
      if (!list) return fail(res, 400, 'a samples array is required')
      if (list.length > INGEST_MAX_BATCH) return fail(res, 400, `at most ${INGEST_MAX_BATCH} samples per request`)
      return json(res, 200, { ok: true, ...ingestSamples(iuid, list, { tz: CONFIG.tz }) })
    } catch (err) {
      if (String(err.message).includes('too large')) return fail(res, 413, 'ingest batch is too large')
      if (String(err.message) === 'invalid JSON') return fail(res, 400, 'invalid JSON')
      throw err
    }
  }

  if (!csrfOk(req)) return fail(res, 403, 'origin not allowed')
  const u = await user(req)
  if (!u) return fail(res, 401, 'not signed in')
  const uid = dataUid(u)
  ensureSources()

  try {
    if (method === 'GET' && route === '/status') {
      const counts = {
        samples: get('SELECT COUNT(*) AS n FROM samples WHERE uid = ?', uid)?.n || 0,
        manualSamples: get("SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND source = 'manual'", uid)?.n || 0,
        workouts: get('SELECT COUNT(*) AS n FROM workouts WHERE uid = ?', uid)?.n || 0,
        files: get('SELECT COUNT(*) AS n FROM source_files')?.n || 0,
        days: get('SELECT COUNT(*) AS n FROM daily_metrics WHERE uid = ?', uid)?.n || 0,
        breathingSessions: get('SELECT COUNT(*) AS n FROM breathing_sessions WHERE uid = ?', uid)?.n || 0,
        breathingTracks: get('SELECT COUNT(*) AS n FROM breathing_tracks WHERE uid = ?', uid)?.n || 0,
        breathingPacks: get('SELECT COUNT(*) AS n FROM breathing_voice_packs WHERE uid = ?', uid)?.n || 0
      }
      const avFile = avatarFile(uid)
      const avatar = avFile ? { version: Math.round(fs.statSync(avFile).mtimeMs) } : null
      return json(res, 200, {
        account: uid, tz: CONFIG.tz, avatar,
        scheduler: { minutes: CONFIG.syncMinutes, on: schedulerConfigured() && CONFIG.syncMinutes > 0 },
        sources: sourceStatus(), counts, lastRun: lastRun(),
        canSync: !!CONFIG.uid && (localConfigured() || driveConfigured()),
        // The newest imported steps day: its exact value, the source and the
        // reading's own timestamp, so the step tile can say where the number came from.
        steps: stepsDiagnosis(uid)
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
      const col = params.get('samples') ? null : DAILY_COLUMNS[metric]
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
      if (method === 'POST' && route === '/breathing-design') {
        return json(res, 200, { design: setBreathDesign(uid, (await readJson(req)).design) })
      }
      if (method === 'POST' && route === '/breathing-sessions') {
        return json(res, 200, { session: saveSession(uid, await readJson(req), CONFIG.tz) })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (code >= 500) throw err
      return fail(res, code, err.message)
    }

    // Uploaded breathing audio (background tracks, voice-pack phase clips) and the
    // profile avatar. Bytes arrive as base64 JSON and live under DATA_DIR; rows in
    // the breathing tables are scoped to this account, files are served back
    // through /breathing-media and /avatar behind the same session check.
    try {
      if (method === 'GET' && route === '/breathing-tracks') {
        return json(res, 200, { tracks: listTracks(uid) })
      }
      if (method === 'POST' && route === '/breathing-tracks') {
        const body = await readJsonLarge(req)
        const { buf, ext, mime } = decodeUpload(body, AUDIO_EXT, 25 * 1024 * 1024)
        const title = String(body.title || '').trim().slice(0, 80) || 'Eigener Track'
        const filename = `${randomUUID()}.${ext}`
        fs.mkdirSync(mediaDir('tracks'), { recursive: true })
        fs.writeFileSync(path.join(mediaDir('tracks'), filename), buf)
        return json(res, 200, { track: createTrack(uid, { title, filename, mime, size: buf.length }) })
      }
      if (method === 'DELETE' && route.startsWith('/breathing-tracks/')) {
        const row = deleteTrack(uid, Number(route.slice('/breathing-tracks/'.length)))
        if (!row) return fail(res, 404, 'track not found')
        unlinkQuiet(path.join(mediaDir('tracks'), row.filename))
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/breathing-voice-packs') {
        return json(res, 200, { packs: listPacks(uid) })
      }
      if (method === 'POST' && route === '/breathing-voice-packs') {
        const body = await readJson(req)
        return json(res, 200, { pack: createPack(uid, body.name) })
      }
      if (method === 'PUT' && route.startsWith('/breathing-voice-packs/') && !route.includes('/clips')) {
        const pack = updatePack(uid, Number(route.slice('/breathing-voice-packs/'.length)), (await readJson(req)).name)
        if (!pack) return fail(res, 404, 'voice pack not found')
        return json(res, 200, { pack })
      }
      if (method === 'DELETE' && route.startsWith('/breathing-voice-packs/')) {
        const pack = deletePack(uid, Number(route.slice('/breathing-voice-packs/'.length)))
        if (!pack) return fail(res, 404, 'voice pack not found')
        for (const clip of pack.clips) unlinkQuiet(path.join(mediaDir('voice'), clip.filename))
        return json(res, 200, { ok: true })
      }
      if (method === 'POST' && route.startsWith('/breathing-voice-packs/') && route.endsWith('/clips')) {
        const packId = Number(route.slice('/breathing-voice-packs/'.length, -'/clips'.length))
        const body = await readJsonLarge(req)
        if (!VOICE_PHASES.includes(body.phase)) return fail(res, 400, 'unknown phase')
        const { buf, ext, mime } = decodeUpload(body, AUDIO_EXT, 6 * 1024 * 1024)
        const filename = `${randomUUID()}.${ext}`
        fs.mkdirSync(mediaDir('voice'), { recursive: true })
        fs.writeFileSync(path.join(mediaDir('voice'), filename), buf)
        const out = upsertClip(uid, packId, body.phase, { filename, mime, size: buf.length })
        if (!out) {
          unlinkQuiet(path.join(mediaDir('voice'), filename))
          return fail(res, 404, 'voice pack not found')
        }
        if (out.replacedFilename) unlinkQuiet(path.join(mediaDir('voice'), out.replacedFilename))
        return json(res, 200, { clip: out.clip })
      }
      if (method === 'DELETE' && route.startsWith('/breathing-voice-clips/')) {
        const clip = deleteClip(uid, Number(route.slice('/breathing-voice-clips/'.length)))
        if (!clip) return fail(res, 404, 'clip not found')
        unlinkQuiet(path.join(mediaDir('voice'), clip.filename))
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route.startsWith('/breathing-media/')) {
        const parts = route.split('/').filter(Boolean)
        const id = Number(parts[2])
        if (parts[1] === 'tracks') {
          const track = getTrack(uid, id)
          if (!track) return fail(res, 404, 'not found')
          return serveFile(req, res, path.join(mediaDir('tracks'), track.filename), track.mime)
        }
        if (parts[1] === 'voice') {
          const clip = getClip(uid, id)
          if (!clip) return fail(res, 404, 'not found')
          return serveFile(req, res, path.join(mediaDir('voice'), clip.filename), clip.mime)
        }
        return fail(res, 404, 'not found')
      }
      if (method === 'GET' && route === '/avatar') {
        const file = avatarFile(uid)
        if (!file) return fail(res, 404, 'no avatar')
        const ext = path.extname(file).slice(1)
        const mime = Object.keys(IMAGE_EXT).find(k => IMAGE_EXT[k] === ext) || 'image/png'
        return serveFile(req, res, file, mime)
      }
      if (method === 'POST' && route === '/avatar') {
        const body = await readJsonLarge(req, 4 * 1024 * 1024)
        const { buf, ext } = decodeUpload(body, IMAGE_EXT, 3 * 1024 * 1024)
        fs.mkdirSync(avatarDir(), { recursive: true })
        const prefix = safeUid(uid) + '.'
        for (const name of fs.readdirSync(avatarDir())) {
          if (name.startsWith(prefix)) unlinkQuiet(path.join(avatarDir(), name))
        }
        fs.writeFileSync(path.join(avatarDir(), prefix + ext), buf)
        return json(res, 200, { ok: true, ext })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (String(err.message).includes('too large')) return fail(res, 413, 'file is too large')
      if (code >= 500) throw err
      return fail(res, code, err.message)
    }

    // Calendar: the plan as an .ics feed, and a server-side fetch of a subscribe URL. A browser
    // cannot read another origin's calendar (CORS), this container can; the URL is only used
    // when the person asks for it and nothing is stored. The feed reads the same pure plan the
    // app does, so work hours and calendar shifts are in both.
    try {
      if (method === 'GET' && route === '/calendar/feed.ics') {
        const st = await state(req)
        if (!st) return fail(res, 404, 'no plan yet')
        const text = planFeedIcs(st, { from: today, days: 120 })
        res.writeHead(200, {
          'Content-Type': 'text/calendar; charset=utf-8',
          'Cache-Control': 'no-store',
          'Content-Disposition': 'inline; filename="opengym-calendar.ics"'
        })
        res.end(text)
        return
      }
      if (method === 'GET' && route === '/calendar/feed') {
        const feed = feedFor(uid)
        return json(res, 200, { active: !!feed, updatedAt: feed?.updatedAt || null })
      }
      if (method === 'PUT' && route === '/calendar/feed') {
        const body = await readJson(req)
        const row = saveFeed(uid, body.state || {})
        return json(res, 200, { active: true, token: row.token, updatedAt: row.updated_at })
      }
      if (method === 'DELETE' && route === '/calendar/feed') {
        deleteFeed(uid)
        return json(res, 200, { active: false })
      }
      if (method === 'POST' && route === '/calendar/fetch') {
        const body = await readJson(req)
        const url = String(body.url || '').trim().replace(/^webcal:\/\//i, 'https://')
        if (!/^https?:\/\//i.test(url)) return fail(res, 400, 'only http(s) calendar URLs')
        const answer = await fetch(url, {
          redirect: 'follow', signal: AbortSignal.timeout(15000),
          headers: { accept: 'text/calendar, text/plain, */*' }
        })
        if (!answer.ok) return fail(res, 400, `calendar answered ${answer.status}`)
        const text = await answer.text()
        if (text.length > 2 * 1024 * 1024) return fail(res, 413, 'calendar file is too large')
        return json(res, 200, { text })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (code >= 500) throw err
      return fail(res, code, err.message)
    }

    // Health planning: personal tasks with tickable slots, daily goals, the
    // illness diary, doctor reports, the calendar month summary and raw
    // per-day samples for the detail charts.
    try {
      const taskId = route.startsWith('/health-tasks/') ? Number(route.split('/')[2]) : null
      if (method === 'GET' && route === '/health-tasks') {
        return json(res, 200, { tasks: listTasks(uid, params.get('day')) })
      }
      if (method === 'POST' && route === '/health-tasks') {
        return json(res, 200, { task: createTask(uid, await readJson(req)) })
      }
      if (method === 'PUT' && taskId != null && !route.endsWith('/check')) {
        const task = updateTask(uid, taskId, await readJson(req))
        if (!task) return fail(res, 404, 'task not found')
        return json(res, 200, { task })
      }
      if (method === 'DELETE' && taskId != null && !route.endsWith('/check')) {
        if (!deleteTask(uid, taskId)) return fail(res, 404, 'task not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'POST' && taskId != null && route.endsWith('/check')) {
        const body = await readJson(req)
        const out = setTaskCheck(uid, taskId, body.day, body.slot, !!body.done)
        if (!out) return fail(res, 404, 'task not found')
        return json(res, 200, out)
      }
      if (method === 'GET' && route === '/health-goals') return json(res, 200, { goals: getHealthGoals(uid) })
      if (method === 'PUT' && route === '/health-goals') {
        return json(res, 200, { goals: saveHealthGoals(uid, await readJson(req)) })
      }
      if (method === 'GET' && route === '/illness-days') return json(res, 200, { days: listIllnessDays(uid) })
      if (method === 'POST' && route === '/illness-days') {
        return json(res, 200, { day: upsertIllnessDay(uid, await readJson(req)) })
      }
      if (method === 'DELETE' && route.startsWith('/illness-days/')) {
        if (!deleteIllnessDay(uid, Number(route.slice('/illness-days/'.length)))) return fail(res, 404, 'not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/medications') return json(res, 200, { medications: listMedications(uid) })
      if (method === 'POST' && route === '/medications') {
        return json(res, 200, { medication: createMedication(uid, await readJson(req)) })
      }
      if ((method === 'PUT' || method === 'DELETE') && route.startsWith('/medications/')) {
        const id = Number(route.slice('/medications/'.length))
        if (!Number.isInteger(id)) return fail(res, 400, 'bad id')
        if (method === 'DELETE') {
          return deleteMedication(uid, id) ? json(res, 200, { ok: true }) : fail(res, 404, 'medication not found')
        }
        const medication = updateMedication(uid, id, await readJson(req))
        return medication ? json(res, 200, { medication }) : fail(res, 404, 'medication not found')
      }
      if (method === 'GET' && route === '/doctor-summary') {
        return json(res, 200, doctorSummary(uid, params.get('days') || '30', today))
      }
      // The phone's local Stay Fit/chronicle entries, pushed up idempotently
      // (sync/local-sync.js): clientId identity + updatedAt last-write-wins.
      if (method === 'POST' && route === '/sync-local') {
        const gate = ingestLimiter.check(uid)
        if (!gate.ok) {
          return json(res, 429, { error: 'too many sync requests; retry later, nothing was stored from this batch', retryAfter: gate.retryAfterSec },
            { 'Retry-After': String(gate.retryAfterSec) })
        }
        const body = await readJson(req)
        for (const kind of ['meals', 'medications', 'illnessDays']) {
          if (Array.isArray(body?.[kind]) && body[kind].length > SYNC_MAX_PER_KIND) {
            return fail(res, 400, `at most ${SYNC_MAX_PER_KIND} ${kind} per sync`)
          }
        }
        return json(res, 200, { ok: true, ...applyLocalSync(uid, body || {}) })
      }
      if (method === 'GET' && route === '/doctor-reports') return json(res, 200, { reports: listDoctorReports(uid) })
      if (method === 'POST' && route === '/doctor-reports') {
        return json(res, 200, { report: createDoctorReport(uid, await readJson(req)) })
      }
      if (method === 'DELETE' && route.startsWith('/doctor-reports/')) {
        if (!deleteDoctorReport(uid, Number(route.slice('/doctor-reports/'.length)))) return fail(res, 404, 'not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/month-summary') {
        const st = await state(req)
        return json(res, 200, monthSummary(uid, params.get('month'), st, CONFIG.tz))
      }
      if (method === 'GET' && route === '/task-stats') {
        const to = dayParam(params.get('to'), today)
        const from = dayParam(params.get('from'), addDays(to, -29))
        return json(res, 200, taskStats(uid, from, to))
      }
      if (method === 'GET' && route === '/stats-health') {
        const to = dayParam(params.get('to'), today)
        const from = dayParam(params.get('from'), addDays(to, -29))
        const fromIso = dayStartIso(from, CONFIG.tz)
        const toIso = dayStartIso(addDays(to, 1), CONFIG.tz)
        const breathing = all(`SELECT started_at, duration_s, exercise_name FROM breathing_sessions
             WHERE uid = ? AND started_at >= ? AND started_at < ? ORDER BY started_at`, uid, fromIso, toIso)
        const hrv = all(`SELECT day, AVG(value) AS value FROM samples
             WHERE uid = ? AND metric = 'hrv' AND day BETWEEN ? AND ? GROUP BY day ORDER BY day`, uid, from, to)
        return json(res, 200, {
          from, to,
          daily: dailyRows(uid, from, to),
          hrv: hrv.map(r => ({ day: r.day, value: Math.round(Number(r.value) * 10) / 10 })),
          breathing: breathing.map(r => ({
            at: r.started_at, minutes: Math.round((Number(r.duration_s) || 0) / 6) / 10, name: r.exercise_name
          })),
          tasks: taskStats(uid, from, to),
          illness: listIllnessDays(uid).filter(d => d.day >= from && d.day <= to),
          sleepGoalMin: get('SELECT sleep_goal_min FROM profiles WHERE uid = ?', uid)?.sleep_goal_min ?? null
        })
      }
      if (method === 'GET' && route === '/widget-summary') {
        const day = dayParam(params.get('day'), today)
        const st = await state(req)
        return json(res, 200, widgetSummary({ uid, day, st, tz: CONFIG.tz }))
      }
      if (method === 'GET' && route === '/widgets/settings') {
        return json(res, 200, { settings: getWidgetSettings(uid) })
      }
      if (method === 'PUT' && route === '/widgets/settings') {
        return json(res, 200, { settings: saveWidgetSettings(uid, await readJson(req)) })
      }
      if (method === 'GET' && route === '/widgets/feed-link') {
        return json(res, 200, { token: feedTokenFor(uid), path: '/health-hub/api/widgets/summary' })
      }
      if (method === 'GET' && route === '/widgets/summary') {
        const settings = getWidgetSettings(uid)
        const range = ['week', 'month'].includes(params.get('range')) ? params.get('range') : settings.range
        const st = await state(req)
        return json(res, 200, phoneWidgetSummary({ uid, day: today, st, tz: CONFIG.tz, range, settings }))
      }
      if (method === 'GET' && route === '/activity-heatmap') {
        const y = Number(params.get('year'))
        const year = Number.isInteger(y) && y >= 2000 && y <= 2100 ? y : Number(today.slice(0, 4))
        const st = await state(req)
        return json(res, 200, activityHeatmap({ uid, year, st, tz: CONFIG.tz }))
      }
      if (method === 'GET' && route === '/day-samples') {
        const day = dayParam(params.get('day'), today)
        const metric = String(params.get('metric') || '')
        // A night's segments belong to the day the night ends on, but a segment starts on
        // its own day — an evening start would fall out of a plain day match (23:00 start,
        // 07:00 wake). The night window runs noon to noon in the profile's timezone.
        const rows = metric === 'sleep_segment'
          ? all(`SELECT start_at, end_at, value, value2, value3, unit FROM samples WHERE uid = ? AND metric = ?
              AND start_at >= ? AND start_at < ? ORDER BY start_at`, uid, metric,
            new Date(Date.parse(dayStartIso(addDays(day, -1), CONFIG.tz)) + 12 * 3600e3).toISOString(),
            new Date(Date.parse(dayStartIso(day, CONFIG.tz)) + 12 * 3600e3).toISOString())
          : all('SELECT start_at, end_at, value, value2, value3, unit FROM samples WHERE uid = ? AND metric = ? AND day = ? ORDER BY start_at',
            uid, metric, day)
        const samples = rows
          .map(s => ({ at: s.start_at, endAt: s.end_at, value: s.value, value2: s.value2, value3: s.value3, unit: s.unit }))
        return json(res, 200, { metric, day, samples })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (code >= 500) throw err
      return fail(res, code, err.message)
    }

    // Stay Fit: the live calorie buffer, the meal log and ingredient builder, the recipe
    // library with its portion calculator, the shopping list, meal-photo estimates and the
    // optional AI coach. Photos are base64 JSON, stored under DATA_DIR/nutrition.
    try {
      if (method === 'GET' && route === '/nutrition/summary') {
        const day = dayParam(params.get('day'), today)
        // `from` widens the daily series (charts in Stats); the day itself stays the anchor.
        const from = dayParam(params.get('from'), null)
        const st = await state(req)
        return json(res, 200, nutritionSummary({ uid, day, st, tz: CONFIG.tz, from }))
      }
      if (method === 'GET' && route === '/nutrition/buffer') {
        const day = dayParam(params.get('day'), today)
        const st = await state(req)
        return json(res, 200, nutritionBuffer({ uid, day, st, tz: CONFIG.tz }))
      }
      if (method === 'GET' && route === '/nutrition/settings') {
        return json(res, 200, { settings: getNutritionSettings(uid) })
      }
      if (method === 'PUT' && route === '/nutrition/settings') {
        return json(res, 200, { settings: saveNutritionSettings(uid, await readJson(req)) })
      }
      if (method === 'GET' && route === '/nutrition/onboarding') {
        return json(res, 200, getOnboarding(uid))
      }
      if (method === 'PUT' && route === '/nutrition/onboarding') {
        return json(res, 200, saveOnboarding(uid, await readJson(req)))
      }
      if (method === 'POST' && route === '/nutrition/onboarding/preview') {
        return json(res, 200, { report: prognosis(await readJson(req), { startDay: today }) })
      }
      if (method === 'POST' && route === '/nutrition/onboarding/complete') {
        return json(res, 200, completeOnboarding(uid, await readJson(req), { st: await state(req), today }))
      }
      if (method === 'GET' && route === '/ai/context') {
        const day = dayParam(params.get('day'), today)
        const st = await state(req)
        return json(res, 200, buildAiContext({ uid, st, today: day, tz: CONFIG.tz }))
      }
      if (method === 'POST' && route === '/ai/program') {
        const body = await readJson(req)
        const day = dayParam(body.day, today)
        const st = await state(req)
        const ctx = buildAiContext({ uid, st, today: day, tz: CONFIG.tz })
        const choices = normaliseProgramChoices(body.choices || {})
        const program = await generateProgram({ ai: getAiSettings(uid, { includeKey: true }), ctx, choices })
        return json(res, 200, { program, context: ctx, choices })
      }
      if (method === 'POST' && route === '/ai/program/apply') {
        const body = await readJson(req)
        return json(res, 200, applyProgram(uid, body.program || {}, body.choices || null))
      }
      if (method === 'GET' && route === '/nutrition/meal-plan') {
        const day = dayParam(params.get('day'), today)
        return json(res, 200, ensureCurrentMealPlan(uid, { day }))
      }
      if (method === 'POST' && route === '/nutrition/meal-plan/reroll') {
        const body = await readJson(req)
        const day = dayParam(body.day, today)
        const out = rerollMealPlan(uid, {
          day, week: body.week, seed: body.seed ?? Date.now(),
          kcal: body.kcal, protein: body.protein
        })
        return json(res, 200, out)
      }
      if (method === 'GET' && route === '/ai-health-reports') {
        return json(res, 200, { reports: listHealthReports(uid), latest: latestHealthReport(uid) })
      }
      if (method === 'POST' && route === '/ai-health-analysis') {
        const body = await readJson(req)
        const out = await generateHealthAnalysis({ ai: getAiSettings(uid, { includeKey: true }), payload: body.payload || body.stats || {} })
        return json(res, 200, { report: saveHealthReport(uid, out), text: out.text })
      }
      if (method === 'POST' && route === '/ai-health-plan') {
        const body = await readJson(req)
        return json(res, 200, applyHealthPlan(uid, body.reportId))
      }
      if (method === 'GET' && route === '/nutrition/foods') {
        return json(res, 200, { foods: searchFoods(uid, params.get('q'), params.get('limit')) })
      }
      if (method === 'POST' && route === '/nutrition/foods') {
        return json(res, 200, { food: createFood(uid, await readJson(req)) })
      }
      if (method === 'POST' && route === '/nutrition/foods/import') {
        const body = await readJson(req)
        const text = String(body.csv || body.text || '')
        if (text.length > 2 * 1024 * 1024) return fail(res, 413, 'CSV ist zu groß (max. 2 MB)')
        return json(res, 200, importFoods(uid, text))
      }
      if (method === 'GET' && route === '/nutrition/search') {
        const q = String(params.get('q') || '').trim()
        if (q.length < 2) return json(res, 200, { products: [] })
        try {
          const products = await searchOpenFoodFacts(q)
          const settings = getNutritionSettings(uid)
          return json(res, 200, {
            products: products.map(p => ({ ...p, warnings: exclusionWarnings(p, settings) }))
          })
        } catch {
          return fail(res, 502, 'Supermarkt-Suche ist gerade nicht erreichbar')
        }
      }
      const barcodeRoute = /^\/nutrition\/barcode\/(\d{6,14})$/.exec(route)
      if (method === 'GET' && barcodeRoute) {
        try {
          const product = await fetchOpenFoodFactsBarcode(barcodeRoute[1])
          if (!product) return fail(res, 404, 'Produkt nicht gefunden')
          return json(res, 200, {
            product: { ...product, warnings: exclusionWarnings(product, getNutritionSettings(uid)) }
          })
        } catch {
          return fail(res, 502, 'Barcode-Dienst ist gerade nicht erreichbar')
        }
      }
      if (method === 'DELETE' && route.startsWith('/nutrition/foods/')) {
        if (!deleteFood(uid, Number(route.slice('/nutrition/foods/'.length)))) return fail(res, 404, 'food not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/nutrition/meals') {
        const day = dayParam(params.get('day'), today)
        return json(res, 200, listMeals(uid, day))
      }
      if (method === 'POST' && route === '/nutrition/meals') {
        return json(res, 200, { meal: createMeal(uid, await readJson(req)) })
      }
      if (method === 'DELETE' && route.startsWith('/nutrition/meals/')) {
        const out = deleteMeal(uid, Number(route.slice('/nutrition/meals/'.length)))
        if (!out) return fail(res, 404, 'meal not found')
        return json(res, 200, out)
      }
      if (method === 'GET' && route === '/nutrition/recipes') {
        return json(res, 200, { recipes: listRecipes(uid, { q: params.get('q') || '', goal: params.get('goal') || '' }) })
      }
      if (method === 'POST' && route === '/nutrition/recipes') {
        return json(res, 200, { recipe: createRecipe(uid, await readJson(req)) })
      }
      if (method === 'POST' && route === '/nutrition/recipes/import') {
        const body = await readJson(req)
        const list = Array.isArray(body?.recipes) ? body.recipes : []
        if (!list.length) return fail(res, 400, 'no recipes')
        return json(res, 200, { recipes: importRecipes(uid, list) })
      }
      const recipeLog = /^\/nutrition\/recipes\/([^/]+)\/log$/.exec(route)
      if (method === 'POST' && recipeLog) {
        const meal = logRecipe(uid, decodeURIComponent(recipeLog[1]), await readJson(req))
        if (!meal) return fail(res, 404, 'recipe not found')
        return json(res, 200, { meal })
      }
      const recipeShop = /^\/nutrition\/recipes\/([^/]+)\/shopping$/.exec(route)
      if (method === 'POST' && recipeShop) {
        const list = addRecipeToShopping(uid, decodeURIComponent(recipeShop[1]), await readJson(req))
        if (!list) return fail(res, 404, 'recipe not found')
        return json(res, 200, list)
      }
      if (method === 'GET' && route.startsWith('/nutrition/recipes/')) {
        const recipe = getRecipe(uid, decodeURIComponent(route.slice('/nutrition/recipes/'.length)))
        if (!recipe) return fail(res, 404, 'recipe not found')
        return json(res, 200, { recipe })
      }
      if (method === 'GET' && route === '/nutrition/ai-settings') {
        return json(res, 200, { ai: getAiSettings(uid) })
      }
      if (method === 'PUT' && route === '/nutrition/ai-settings') {
        return json(res, 200, { ai: saveAiSettings(uid, await readJson(req)) })
      }
      if (method === 'GET' && route === '/nutrition/coach-runs') {
        return json(res, 200, { run: latestCoachRun(uid) })
      }
      if (method === 'POST' && route === '/nutrition/coach') {
        const body = await readJson(req)
        const settings = getNutritionSettings(uid)
        const summary = nutritionSummary({ uid, day: dayParam(body.day, today), st: await state(req), tz: CONFIG.tz })
        const ai = getAiSettings(uid, { includeKey: true })
        try {
          const out = await generateCoachPlan({
            ai, settings, profile: summary.profile, summary, prompt: body.prompt, days: body.days
          })
          const run = saveCoachRun(uid, {
            provider: ai.provider, model: ai.model, request: out.request,
            plan: JSON.stringify(out.plan || { text: out.text }), status: 'ok'
          })
          return json(res, 200, { run, plan: out.plan, text: out.text })
        } catch (err) {
          saveCoachRun(uid, { provider: ai.provider, model: ai.model, request: String(body.prompt || ''), status: 'error', error: err.message })
          throw err
        }
      }
      if (method === 'POST' && route === '/nutrition/photo-scan') {
        const body = await readJsonLarge(req, 14 * 1024 * 1024)
        const ai = getAiSettings(uid, { includeKey: true })
        const day = dayParam(body.day, today)
        const photo = saveNutritionPhoto(uid, body, 'meal')
        try {
          const out = await analyzeMealPhoto({
            ai, image: { base64: body.dataBase64, mime: body.mime }, slot: body.slot, note: body.note
          })
          let meal = null
          if (body.log) {
            meal = createMeal(uid, {
              day, slot: body.slot, name: out.estimate.dish, source: 'photo',
              photoFile: photo.filename, notes: out.estimate.notes,
              kcal: out.estimate.kcal, protein_g: out.estimate.protein_g,
              carbs_g: out.estimate.carbs_g, fat_g: out.estimate.fat_g
            })
          }
          // A scanned meal photo is also the day's photo proof: one file, no second upload.
          if (!getPhotoProof(uid, day)) savePhotoProof(uid, day, photo.filename, 'Foto-Scan')
          return json(res, 200, { estimate: out.estimate, meal, photoUrl: nutritionPhotoUrl(photo.filename) })
        } catch (err) {
          try { fs.unlinkSync(nutritionDir(photo.filename)) } catch {}
          throw err
        }
      }
      if (method === 'GET' && route === '/nutrition/photo-proof') {
        const day = dayParam(params.get('day'), today)
        const proof = getPhotoProof(uid, day)
        return json(res, 200, { day, proof: proof ? { ...proof, url: nutritionPhotoUrl(proof.filename) } : null })
      }
      if (method === 'POST' && route === '/nutrition/photo-proof') {
        const body = await readJsonLarge(req, 14 * 1024 * 1024)
        const day = dayParam(body.day, today)
        const photo = saveNutritionPhoto(uid, body, 'proof')
        const proof = savePhotoProof(uid, day, photo.filename, body.note)
        return json(res, 200, { proof: { ...proof, url: nutritionPhotoUrl(proof.filename) } })
      }
      if (method === 'DELETE' && route === '/nutrition/photo-proof') {
        const day = dayParam(params.get('day'), today)
        const old = deletePhotoProof(uid, day)
        if (old) { try { fs.unlinkSync(nutritionDir(old.filename)) } catch {} }
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route.startsWith('/nutrition/photos/')) {
        const name = decodeURIComponent(route.slice('/nutrition/photos/'.length))
        if (!/^[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/i.test(name) || !name.startsWith(safeUid(uid) + '-')) {
          return fail(res, 404, 'not found')
        }
        const ext = path.extname(name).slice(1).toLowerCase()
        const mime = Object.keys(IMAGE_EXT).find(k => IMAGE_EXT[k] === ext) || 'image/png'
        return serveFile(req, res, nutritionDir(name), mime)
      }
      if (method === 'GET' && route === '/nutrition/shopping') {
        const week = dayParam(params.get('week'), weekStartOf(today))
        const day = dayParam(params.get('day'), null)
        return json(res, 200, listShopping(uid, { week, day }))
      }
      if (method === 'POST' && route === '/nutrition/shopping') {
        return json(res, 200, { item: addShoppingItem(uid, await readJson(req)) })
      }
      if (method === 'POST' && route === '/nutrition/shopping/from-plan') {
        return json(res, 200, addPlanToShopping(uid, await readJson(req)))
      }
      if (method === 'DELETE' && route === '/nutrition/shopping/checked') {
        return json(res, 200, { removed: clearCheckedShopping(uid, params.get('week')) })
      }
      if (method === 'PUT' && route.startsWith('/nutrition/shopping/')) {
        const item = updateShoppingItem(uid, Number(route.slice('/nutrition/shopping/'.length)), await readJson(req))
        if (!item) return fail(res, 404, 'item not found')
        return json(res, 200, { item })
      }
      if (method === 'DELETE' && route.startsWith('/nutrition/shopping/')) {
        if (!deleteShoppingItem(uid, Number(route.slice('/nutrition/shopping/'.length)))) return fail(res, 404, 'item not found')
        return json(res, 200, { ok: true })
      }
      if (method === 'GET' && route === '/nutrition/shopping/export') {
        const week = dayParam(params.get('week'), weekStartOf(today))
        const list = listShopping(uid, { week })
        const text = ['Einkaufsliste · Woche ab ' + week, '',
          ...list.items.map(i => `${i.checked ? '✓' : '☐'} ${i.amount == null ? '' : `${i.amount} ${i.unit} `}${i.name}`.trim())].join('\n')
        return json(res, 200, { ...list, text })
      }
    } catch (err) {
      const code = Number(err.status || 500)
      if (String(err.message).includes('too large')) return fail(res, 413, 'file is too large')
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
