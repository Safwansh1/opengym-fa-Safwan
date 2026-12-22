/* Turning a parsed file into rows, once. Three levels of dedupe work together:
 *
 *   file      source_files.sha256 (and, for Drive, the remote id + modified time + md5) - a file
 *             whose content has not changed is not downloaded or parsed again; when the remote
 *             file changes, its existing source_files row is reused and its samples are
 *             replaced (samples.file_id), so the new readings update the day instead of
 *             sitting next to the old ones;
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
  ['upload', 'Manual upload'],
  ['health_connect', 'Health Connect (phone)']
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
export function registerFile({ sourceId, name, remoteId = null, path = null, ext = null, size = null, hash, modifiedAt = null, md5Checksum = null }) {
  const dup = get('SELECT id FROM source_files WHERE source_id = ? AND sha256 = ?', sourceId, hash)
  if (dup) return { id: dup.id, duplicate: true }
  const res = run(`INSERT INTO source_files
      (source_id, remote_id, name, path, ext, size, sha256, md5_checksum, modified_at, status, first_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  sourceId, remoteId, name, path, ext, size, hash, md5Checksum, modifiedAt, nowIso())
  return { id: Number(res.lastInsertRowid), duplicate: false }
}

/** The tracked row for one Drive file id, if this remote file has been seen before. */
export function findRemoteFile(sourceId, remoteId) {
  if (!remoteId) return null
  return get('SELECT * FROM source_files WHERE source_id = ? AND remote_id = ? ORDER BY id DESC LIMIT 1',
    sourceId, remoteId) || null
}

/**
 * Has this Drive file already been imported in exactly this version? Both stamps must
 * match: a changed modifiedTime or a changed md5Checksum means the content changed and
 * the file is downloaded and parsed again. Only a successfully imported row settles a
 * version; unknown/error rows are retried so a parser fix or a transient download
 * failure heals itself on the next sync.
 */
export function remoteUnchanged(row, modifiedAt, md5Checksum) {
  if (!row || row.status !== 'imported') return false
  if ((row.modified_at || null) !== (modifiedAt || null)) return false
  if (md5Checksum && row.md5_checksum !== md5Checksum) return false
  return true
}

/** Already seen a Drive item with the same bytes (same modified time)? Saves a download. */
export const knownRemote = (sourceId, remoteId, modifiedAt, md5Checksum = null) =>
  remoteUnchanged(findRemoteFile(sourceId, remoteId), modifiedAt, md5Checksum)

/** Refresh a tracked Drive file's metadata without touching its content hash or status. */
export function touchRemoteFile(id, { name, ext = null, size = null, md5Checksum = null, modifiedAt = null } = {}) {
  if (!id) return
  run('UPDATE source_files SET name = ?, ext = ?, size = ?, md5_checksum = ?, modified_at = ? WHERE id = ?',
    name, ext, size, md5Checksum, modifiedAt, id)
}

/**
 * Track one Drive file by its remote id. A changed file reuses its existing row (new
 * hash, status back to pending) so importParsed can replace its samples by file id.
 * Bytes that another tracked file already imported are reported duplicate; the row
 * still records this remote id (with a synthetic dup: hash, since sha256 is unique)
 * so the next sync can skip the download by modifiedTime + md5.
 */
export function registerRemoteFile({ sourceId, name, remoteId, ext = null, size = null, hash, md5Checksum = null, modifiedAt = null }) {
  const existing = findRemoteFile(sourceId, remoteId)
  const shaDup = get('SELECT id, status, sha256 FROM source_files WHERE source_id = ? AND sha256 = ? AND id != ?',
    sourceId, hash, existing?.id ?? -1)
  // Same bytes under another remote id only count as "already imported" when that
  // row really imported them. Health Sync replaces uploads under a new remote id,
  // so the surviving row for these bytes may still be unknown/error from before a
  // parser fix; skipping the parse then would keep the day empty forever.
  const dupImported = !!shaDup && shaDup.status === 'imported' && !String(shaDup.sha256).startsWith('dup:')
  const adopt = () => {
    run(`UPDATE source_files SET remote_id = ?, name = ?, ext = ?, size = ?, md5_checksum = ?,
        modified_at = ?, status = 'pending', error = NULL, preview = NULL, imported_at = NULL WHERE id = ?`,
    remoteId, name, ext, size, md5Checksum, modifiedAt, shaDup.id)
    return { id: shaDup.id, duplicate: false, changed: true }
  }
  if (existing) {
    if (dupImported) {
      touchRemoteFile(existing.id, { name, ext, size, md5Checksum, modifiedAt })
      return { id: existing.id, duplicate: true }
    }
    if (shaDup) {
      // The remote identity moves to the row that owns these bytes; the superseded
      // row for the old content goes away (its samples keep keys and upsert over).
      run('DELETE FROM source_files WHERE id = ?', existing.id)
      return adopt()
    }
    run(`UPDATE source_files SET name = ?, ext = ?, size = ?, sha256 = ?, md5_checksum = ?,
        modified_at = ?, status = 'pending', error = NULL, preview = NULL, imported_at = NULL WHERE id = ?`,
    name, ext, size, hash, md5Checksum, modifiedAt, existing.id)
    return { id: existing.id, duplicate: false, changed: true }
  }
  if (dupImported) {
    const res = run(`INSERT INTO source_files
        (source_id, remote_id, name, ext, size, sha256, md5_checksum, modified_at, status, first_seen_at, imported_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'imported', ?, ?)`,
    sourceId, remoteId, name, ext, size, `dup:${remoteId}:${hash}`, md5Checksum, modifiedAt, nowIso(), nowIso())
    return { id: Number(res.lastInsertRowid), duplicate: true }
  }
  if (shaDup) return adopt()
  const res = run(`INSERT INTO source_files
      (source_id, remote_id, name, ext, size, sha256, md5_checksum, modified_at, status, first_seen_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
  sourceId, remoteId, name, ext, size, hash, md5Checksum, modifiedAt, nowIso())
  return { id: Number(res.lastInsertRowid), duplicate: false }
}

export function finishFile(id, status, { error = null, preview = null, importedAt = null } = {}) {
  if (!id) return
  run('UPDATE source_files SET status = ?, error = ?, preview = ?, imported_at = ? WHERE id = ?',
    status, error, preview, importedAt, id)
}

const SUM = new Set(['steps', 'distance', 'active_kcal', 'sleep', 'sleep_deep', 'sleep_rem',
  'sleep_light', 'sleep_awake', 'water', 'kcal_in', 'protein', 'carbs', 'fat'])
const STAGE_TOTALS = new Set(['sleep_deep', 'sleep_rem', 'sleep_light', 'sleep_awake'])
const AVG = new Set(['heart_rate', 'spo2', 'skin_temp'])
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

function upsertSample(uid, source, s, fileId = null) {
  if (s.value == null || !Number.isFinite(s.startAt) || !Number.isFinite(s.endAt)) return 0
  run(`INSERT INTO samples
      (uid, metric, start_at, end_at, day, value, value2, value3, unit, source, external_id, file_id, raw_json, value_kind, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (uid, metric, start_at, end_at) DO UPDATE SET
        day = excluded.day,
        value = excluded.value, value2 = excluded.value2, value3 = excluded.value3,
        unit = excluded.unit, source = excluded.source, file_id = excluded.file_id,
        external_id = COALESCE(excluded.external_id, samples.external_id),
        raw_json = excluded.raw_json, value_kind = COALESCE(excluded.value_kind, samples.value_kind),
        updated_at = excluded.updated_at`,
  uid, s.metric, new Date(s.startAt).toISOString(), new Date(s.endAt).toISOString(), s.day,
  s.value, s.value2 ?? null, s.value3 ?? null, s.unit || null, source,
  s.externalId ?? null, fileId, s.raw ? JSON.stringify(s.raw).slice(0, 20000) : null,
  s.kind === 'total' || s.kind === 'delta' ? s.kind : null,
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

/* Metrics whose samples can arrive twice for the same day in two shapes: a whole-day
 * total (Huawei's daily summary row) and per-hour interval blocks. Adding both counts
 * the day twice (the reported 9,000 steps for a real 5,000-step day). For these the
 * day value is the higher of the highest daily total and the summed intervals, once.
 * Sleep keeps plain summing: a nap is a second total for the same day. */
const DEDUPE_SUM = new Set(['steps', 'distance', 'active_kcal', 'kcal_in', 'water', 'protein', 'carbs', 'fat'])

const approxEqual = (a, b) => Math.abs(a - b) <= Math.max(2, Math.min(Math.abs(a), Math.abs(b)) * 0.01)

/** One day of a deduped metric, from rows ({ value, value_kind }) in start order.
 * A whole-day total (value_kind 'total') already contains its intervals; rows with
 * 'delta' are the intervals. The day value is the highest total when one exists,
 * otherwise the sum of the intervals; rows without a kind (imported before
 * value_kind existed) fall back to: a row that matches the sum of the others is a
 * total of the same intervals, and a monotone run of snapshots is cumulative. */
/** The primary stream inside one file's interval readings, when there is one.
 * A Health Sync steps export can carry two recordings of the same walk: the
 * watch's minute-aggregated readings (every timestamp on a whole minute) and
 * the phone's own step events at arbitrary seconds. Summing both counted the
 * day almost twice (19,425 for a real 10,493). When the minute-aligned
 * readings are many and span the file's whole activity, they are the primary
 * stream Huawei Health itself counts, so they alone are the file's day;
 * otherwise (a phone-only file has no aligned stream to speak of) every
 * reading belongs to the day. */
function primaryStreamSum(rows) {
  const aligned = rows.filter(r => new Date(r.start_at).getUTCSeconds() === 0)
  // Null when there is no dominant minute-aligned stream to prefer.
  if (aligned.length < 10 || aligned.length === rows.length) return null
  // Two minute-aligned streams in one file (2026-12-20, live): sparse chunk rows of
  // 250+ steps stamped on a minute — a per-minute count no tracker writes (the normal
  // watch stream never exceeds ~200/min; 0 of 412 aligned rows on 18./19.12. did) —
  // beside a plausible per-minute stream. The chunks are the same steps a second time
  // (10,119 materialised for a ~6,000 day), so the plausible stream alone is the day.
  const chunks = aligned.filter(r => Number(r.value) > 200)
  const plausible = aligned.filter(r => Number(r.value) <= 200)
  if (chunks.length && plausible.length >= 10) {
    return plausible.reduce((a, r) => a + Number(r.value), 0)
  }
  const span = list => {
    const times = list.map(r => new Date(r.start_at).getTime()).filter(Number.isFinite)
    return times.length > 1 ? Math.max(...times) - Math.min(...times) : 0
  }
  const allSpan = span(rows)
  if (!allSpan || span(aligned) < allSpan * 0.75) return null
  return aligned.reduce((a, r) => a + Number(r.value), 0)
}

function dedupeOneSource(rows = []) {
  const totals = []
  const deltas = []
  const legacy = []
  for (const r of rows) {
    const v = Number(r.value)
    if (!Number.isFinite(v)) continue
    if (r.value_kind === 'total') totals.push(v)
    else if (r.value_kind === 'delta') deltas.push(r)
    else legacy.push(r)
  }
  if (totals.length) {
    const maxTotal = Math.max(...totals)
    // A 'total' row must be in the day's magnitude. The parser marks a 00:00 row total
    // (midnight-only heuristic), and its few steps (21 on 2026-12-19) once erased a
    // whole day of intervals. A real day total is in the intervals' own magnitude.
    const intervalSum = [...deltas, ...legacy].reduce((a, r) => a + Number(r.value), 0)
    if (!intervalSum || maxTotal >= intervalSum * 0.5) return maxTotal
  }
  if (legacy.length) {
    const vals = legacy.map(r => Number(r.value))
    const sum = vals.reduce((a, b) => a + b, 0)
    const max = Math.max(...vals)
    // A row that already holds the sum of the others is a total of the same
    // intervals; otherwise the rows are intervals and sum them.
    if (approxEqual(max, sum - max)) return max
    // Rows imported before value_kind existed carry no kind: the two-stream
    // shape (watch minutes + phone events in one file) is read the same way.
    const streamed = primaryStreamSum(legacy)
    if (streamed != null) return streamed
    // Cumulative snapshots (the phone re-sends today's running total at every
    // sync): monotone readings whose sum far exceeds the last one are one
    // day counted again and again, so the last reading is the day.
    const monotone = vals.every((v, i) => i === 0 || v >= vals[i - 1])
    if (vals.length >= 3 && monotone && sum > max * 1.4) return max
    return sum
  }
  const streamed = primaryStreamSum(deltas)
  return streamed != null ? streamed : deltas.reduce((a, r) => a + Number(r.value), 0)
}

/** Per-source day values, keyed by the sample's source ('' when a caller gives none).
 * Sources never add up: Huawei Health (Drive/local export) and the phone's own
 * sensor (Health Connect, manual readings) describe the same body on the same
 * day, so summing them counted the day twice (10,493 real steps shown as
 * 19,425). Within one source the total/interval rules above still apply. */
export function dedupeBySource(rows = []) {
  // Group by source and file first: one export file is one recording stream
  // (a daily-summary file beside an hourly file of the same source must not
  // add up either), then a source counts its fullest file, and the day counts
  // its fullest source.
  const bySource = new Map()
  for (const r of rows) {
    const source = String(r.source || '')
    const file = r.file_id == null ? '' : String(r.file_id)
    if (!bySource.has(source)) bySource.set(source, new Map())
    const files = bySource.get(source)
    if (!files.has(file)) files.set(file, [])
    files.get(file).push(r)
  }
  const out = new Map()
  for (const [source, files] of bySource) {
    out.set(source, Math.max(...[...files.values()].map(dedupeOneSource)))
  }
  return out
}

export function dedupeSumSamples(rows = []) {
  const bySource = dedupeBySource(rows)
  if (!bySource.size) return 0
  // One day, counted once: the fullest single source wins (the primary Huawei
  // total beats a partial phone-sensor day), never the sum across sources.
  return Math.max(...bySource.values())
}

/** Where the newest steps day came from, for the sync diagnosis line: the exact day
 * value, its source and when that reading last arrived. No sample data, no guesses. */
const SOURCE_LABEL = { drive: 'Google Drive (Health Sync)', local: 'Lokaler Ordner (Health Sync)', upload: 'Upload', manual: 'Manuell eingetragen', health_connect: 'Health Connect (Handy)' }
export function stepsDiagnosis(uid) {
  const dayRow = get('SELECT day, steps FROM daily_metrics WHERE uid = ? AND steps IS NOT NULL ORDER BY day DESC LIMIT 1', uid)
  if (!dayRow) return null
  const rows = all(`SELECT source, value, value_kind, start_at, updated_at, file_id FROM samples
    WHERE uid = ? AND metric = 'steps' AND day = ? ORDER BY start_at`, uid, dayRow.day)
  // The source whose own day value won (see dedupeBySource); its newest sample
  // stamps the line. Ties go to the most recently updated source.
  const bySource = dedupeBySource(rows)
  const winner = [...bySource.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]
  const own = winner ? rows.filter(r => String(r.source || '') === winner) : rows
  const sample = own.slice().sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)))[0]
  return {
    day: dayRow.day,
    steps: Number(dayRow.steps),
    source: SOURCE_LABEL[sample?.source] || sample?.source || 'Import',
    sampleAt: sample?.start_at || null,
    updatedAt: sample?.updated_at || null
  }
}

/** One day of sleep, counted once: within a source the sessions (night plus a nap) add up,
 * across sources the fullest source wins. Drive and the phone both describing the same night
 * must not add up to two nights, the same rule the steps dedupe above follows. */
export function sleepDayValue(rows = []) {
  const bySource = new Map()
  for (const r of rows) {
    const v = Number(r.value)
    if (!Number.isFinite(v)) continue
    const source = String(r.source || '')
    bySource.set(source, (bySource.get(source) || 0) + v)
  }
  if (!bySource.size) return null
  return Math.max(...bySource.values())
}

/** Recompute the materialised daily row for one day from its samples. */
export function rebuildDay(uid, day) {
  const rows = all('SELECT metric, value, start_at, value_kind, source, file_id FROM samples WHERE uid = ? AND day = ? ORDER BY start_at', uid, day)
  const acc = {}
  const avg = {}
  const byMetric = new Map()
  for (const row of rows) {
    if (!byMetric.has(row.metric)) byMetric.set(row.metric, [])
    byMetric.get(row.metric).push(row)
  }
  for (const row of rows) {
    const col = COLUMN[row.metric]
    if (!col || row.value == null) continue
    if (DEDUPE_SUM.has(row.metric)) {
      if (acc[col] === undefined) acc[col] = dedupeSumSamples(byMetric.get(row.metric))
    }
    else if (row.metric === 'sleep' || STAGE_TOTALS.has(row.metric)) {
      // Stage totals count once per night like sleep itself: sessions add within a
      // source, the fullest source wins across sources (a Drive export and the phone
      // describing the same night must not sum to two nights of deep sleep).
      if (acc[col] === undefined) acc[col] = sleepDayValue(byMetric.get(row.metric))
    }
    else if (SUM.has(row.metric)) acc[col] = (acc[col] || 0) + Number(row.value)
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

/**
 * Insert a parsed file. Returns { samples, workouts, points, days }.
 *
 * With a fileId the file's previous samples are deleted first: a changed Drive file
 * keeps its source_files row, so re-importing it replaces its readings (samples that
 * were corrected or removed upstream disappear from the day) instead of merging with
 * them. The days the old version touched are rebuilt too, even if the new version no
 * longer writes to them.
 */
export function importParsed({ uid, parsed, source, fileId = null, fileName = '' }) {
  const days = new Set()
  if (fileId != null) {
    for (const r of all('SELECT DISTINCT day FROM samples WHERE uid = ? AND source = ? AND file_id = ?',
      uid, source, fileId)) days.add(r.day)
    run('DELETE FROM samples WHERE uid = ? AND source = ? AND file_id = ?', uid, source, fileId)
  }
  let samples = 0, workouts = 0, points = 0
  tx(() => {
    for (const s of parsed.samples || []) {
      if (upsertSample(uid, source, s, fileId)) { samples++; days.add(s.day) }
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

/**
 * One reading typed in by hand (source 'manual', no file). It is stored exactly like
 * an imported sample, minus the file tie: importParsed's replace-by-file deletes by
 * (source, file_id), so a later Drive re-import of a neighbouring file can never
 * delete it, and the upsert key keeps it a single row if the same reading comes
 * back through a file at the same timestamp. The day is rebuilt immediately.
 */
export function insertManualSample(uid, sample) {
  const written = upsertSample(uid, 'manual', sample, null)
  if (written && sample.day) rebuildDay(uid, sample.day)
  return written
}

/**
 * One reading pushed by the phone (source 'health_connect', no file). Its idempotency key is
 * the sample's external id: a key the server already holds for this account is a duplicate,
 * however the timestamps in the retry look, so a batch re-sent after a crash between the
 * server's answer and the phone's buffer save lands exactly once. Returns 1 when a row was
 * written (a same-timestamp row from another source updated in place counts as written),
 * 0 for a duplicate. The caller rebuilds the touched days.
 */
export function insertIngestedSample(uid, sample) {
  const source = sample.source || 'health_connect'
  if (sample.externalId) {
    const dup = get('SELECT id FROM samples WHERE uid = ? AND source = ? AND external_id = ?',
      uid, source, sample.externalId)
    if (dup) return 0
  }
  try {
    return upsertSample(uid, source, sample, null)
  } catch (e) {
    // A concurrent insert of the same key won the (uid, source, external_id) index.
    if (String(e.message).includes('samples_external')) return 0
    throw e
  }
}
