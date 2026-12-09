/* Turning a parsed file into rows, once. Three levels of dedupe work together:
 *
 *   file      source_files.sha256 (and, for Drive, the remote id + modified time) - a file that
 *             has been read is never parsed again;
 *   workout   workouts.external_id, derived from the exercise type and start minute, so the same
 *             run exported as CSV, FIT and GPX is one workout, not three;
 *   sample    samples(uid, metric, start_at, end_at) - a repeated reading updates a row instead
 *             of adding a second one, from this source or another, so the same day imported on
 *             the laptop and through Drive is still one day.
 *
 * The module's own workouts carry a stable external id too, so the laptop and the phone (which
 * talk to the same server) can never produce two copies of the same run. */
import { all, get, run, tx, nowIso } from '../db.js'

export const SOURCE_KINDS = [
  ['local', 'Local folder'],
  ['drive', 'Google Drive'],
  ['upload', 'Manual upload']
]

export function ensureSources() {
  for (const [kind, name] of SOURCE_KINDS) {
    if (!get('SELECT id FROM sources WHERE kind = ?', kind)) {
      run('INSERT INTO sources (kind, name, enabled, created_at) VALUES (?, ?, 1, ?)', kind, name, nowIso())
    }
  }
}

export const sourceId = kind => get('SELECT id FROM sources WHERE kind = ?', kind)?.id ?? null

/** Register a file, or report that its bytes were already imported. */
export function registerFile({ sourceId, name, remoteId = null, path = null, ext = null, size = null, hash, modifiedAt = null }) {
  const dup = get('SELECT id FROM source_files WHERE source_id = ? AND sha256 = ?', sourceId, hash)
  if (dup) return { id: dup.id, duplicate: true }
  const res = run(`INSERT INTO source_files
      (source_id, remote_id, name, path, ext, size, sha256, modified_at, status, first_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  sourceId, remoteId, name, path, ext, size, hash, modifiedAt, nowIso())
  return { id: Number(res.lastInsertRowid), duplicate: false }
}

/** Already seen a Drive item with the same bytes (same modified time)? Saves a download. */
export const knownRemote = (sourceId, remoteId, modifiedAt) =>
  !!get('SELECT id FROM source_files WHERE source_id = ? AND remote_id = ? AND modified_at = ?',
    sourceId, remoteId, modifiedAt)

export function finishFile(id, status, { error = null, preview = null, importedAt = null } = {}) {
  if (!id) return
  run('UPDATE source_files SET status = ?, error = ?, preview = ?, imported_at = ? WHERE id = ?',
    status, error, preview, importedAt, id)
}

const SUM = new Set(['steps', 'distance', 'active_kcal', 'sleep', 'sleep_deep', 'sleep_rem',
  'sleep_light', 'sleep_awake', 'water', 'kcal_in', 'protein', 'carbs', 'fat'])
const AVG = new Set(['heart_rate'])
const COLUMN = {
  steps: 'steps', distance: 'distance_m', active_kcal: 'active_kcal',
  sleep: 'sleep_min', sleep_deep: 'sleep_deep', sleep_rem: 'sleep_rem',
  sleep_light: 'sleep_light', sleep_awake: 'sleep_awake',
  resting_hr: 'resting_hr', heart_rate: 'hr_avg', spo2: 'spo2_avg', respiration: 'respiration',
  skin_temp: 'skin_temp_c', weight: 'weight_kg', bp_sys: 'bp_sys', bp_dia: 'bp_dia',
  glucose: 'glucose', stress: 'stress_avg', water: 'water_ml', kcal_in: 'kcal_in',
  protein: 'protein_g', carbs: 'carbs_g', fat: 'fat_g'
}
const COLUMNS = ['steps', 'distance_m', 'active_kcal', 'sleep_min', 'sleep_deep', 'sleep_rem',
  'sleep_light', 'sleep_awake', 'resting_hr', 'hr_avg', 'spo2_avg', 'respiration', 'skin_temp_c',
  'weight_kg', 'bp_sys', 'bp_dia', 'glucose', 'stress_avg', 'water_ml', 'kcal_in', 'protein_g',
  'carbs_g', 'fat_g']

function upsertSample(uid, source, s) {
  if (s.value == null || !Number.isFinite(s.startAt) || !Number.isFinite(s.endAt)) return 0
  run(`INSERT INTO samples
      (uid, metric, start_at, end_at, day, value, value2, value3, unit, source, external_id, raw_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (uid, metric, start_at, end_at) DO UPDATE SET
        value = excluded.value, value2 = excluded.value2, value3 = excluded.value3,
        unit = excluded.unit, source = excluded.source, raw_json = excluded.raw_json,
        updated_at = excluded.updated_at`,
  uid, s.metric, new Date(s.startAt).toISOString(), new Date(s.endAt).toISOString(), s.day,
  s.value, s.value2 ?? null, s.value3 ?? null, s.unit || null, source,
  s.externalId ?? null, s.raw ? JSON.stringify(s.raw).slice(0, 20000) : null,
  nowIso(), nowIso())
  return 1
}

function upsertWorkout(uid, source, w) {
  if (!Number.isFinite(w.startAt)) return 0
  const existing = get('SELECT id FROM workouts WHERE uid = ? AND external_id = ?', uid, w.externalId)
  if (existing) {
    run(`UPDATE workouts SET activity = ?, start_at = ?, end_at = ?, duration_s = ?, distance_m = ?,
        calories = ?, avg_hr = ?, max_hr = ?, pace_s_per_km = ?, cadence = ?, elevation_gain_m = ?,
        file_format = ?, source = ?, raw_json = ?, updated_at = ? WHERE id = ?`,
    w.activity || null, new Date(w.startAt).toISOString(),
    w.endAt ? new Date(w.endAt).toISOString() : null, w.durationS ?? null, w.distanceM ?? null,
    w.calories ?? null, w.avgHr ?? null, w.maxHr ?? null, w.paceSPerKm ?? null, w.cadence ?? null,
    w.elevationGainM ?? null, w.fileFormat || null, source,
    w.raw ? JSON.stringify(w.raw).slice(0, 20000) : null, nowIso(), existing.id)
    run('DELETE FROM workout_samples WHERE workout_id = ?', existing.id)
    return { id: existing.id, changed: 1, points: writePoints(existing.id, w.points) }
  }
  const res = run(`INSERT INTO workouts
      (uid, external_id, activity, start_at, end_at, duration_s, distance_m, calories, avg_hr, max_hr,
       pace_s_per_km, cadence, elevation_gain_m, file_format, source, raw_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, w.externalId, w.activity || null, new Date(w.startAt).toISOString(),
  w.endAt ? new Date(w.endAt).toISOString() : null, w.durationS ?? null, w.distanceM ?? null,
  w.calories ?? null, w.avgHr ?? null, w.maxHr ?? null, w.paceSPerKm ?? null, w.cadence ?? null,
  w.elevationGainM ?? null, w.fileFormat || null, source,
  w.raw ? JSON.stringify(w.raw).slice(0, 20000) : null, nowIso(), nowIso())
  const id = Number(res.lastInsertRowid)
  return { id, changed: 1, points: writePoints(id, w.points) }
}

function writePoints(workoutId, points) {
  if (!Array.isArray(points) || !points.length) return 0
  let n = 0
  for (const p of points) {
    run(`INSERT INTO workout_samples (workout_id, t, hr, pace, elevation, lat, lon, cadence)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    workoutId, p.t != null ? new Date(p.t).toISOString() : null,
    p.hr ?? null, p.speed ?? p.pace ?? null, p.ele ?? null,
    p.lat ?? null, p.lon ?? null, p.cadence ?? null)
    n++
  }
  return n
}

/** Recompute the materialised daily row for one day from its samples. */
export function rebuildDay(uid, day) {
  const rows = all('SELECT metric, value, start_at FROM samples WHERE uid = ? AND day = ? ORDER BY start_at', uid, day)
  const acc = {}
  const avg = {}
  for (const row of rows) {
    const col = COLUMN[row.metric]
    if (!col || row.value == null) continue
    if (SUM.has(row.metric)) acc[col] = (acc[col] || 0) + Number(row.value)
    else if (AVG.has(row.metric)) {
      const a = avg[col] || (avg[col] = { sum: 0, n: 0 })
      a.sum += Number(row.value); a.n++
    } else acc[col] = Number(row.value)
  }
  for (const [col, a] of Object.entries(avg)) acc[col] = a.n ? Math.round((a.sum / a.n) * 10) / 10 : null
  const values = COLUMNS.map(c => (acc[c] ?? null))
  const placeholders = COLUMNS.map(() => '?').join(', ')
  const updates = COLUMNS.map(c => `${c} = excluded.${c}`).join(', ')
  run(`INSERT INTO daily_metrics (uid, day, ${COLUMNS.join(', ')}, updated_at)
       VALUES (?, ?, ${placeholders}, ?)
       ON CONFLICT (uid, day) DO UPDATE SET ${updates}, updated_at = excluded.updated_at`,
  uid, day, ...values, nowIso())
}

export function rebuildDays(uid, days) {
  for (const day of days) if (day) rebuildDay(uid, day)
}

/** Insert a parsed file. Returns { samples, workouts, points, days }. */
export function importParsed({ uid, parsed, source, fileId = null, fileName = '' }) {
  const days = new Set()
  let samples = 0, workouts = 0, points = 0
  tx(() => {
    for (const s of parsed.samples || []) {
      if (upsertSample(uid, source, s)) { samples++; days.add(s.day) }
    }
    for (const w of parsed.workouts || []) {
      const out = upsertWorkout(uid, source, w)
      if (out) {
        workouts++; points += out.points
        const d = new Date(w.startAt).toISOString().slice(0, 10)
        days.add(d)
      }
    }
  })
  rebuildDays(uid, days)
  return { samples, workouts, points, days: days.size }
}
