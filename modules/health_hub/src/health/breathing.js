/* Guided breathing storage: the user's own exercises and finished sessions.
 *
 * A completed session also lands as a respiration sample (source 'manual', via
 * insertManualSample), so the Respiration tile and the daily row reflect the
 * practised rhythm right away — breaths per minute over the time actually spent.
 * The session row keeps the exercise name as a snapshot, independent of the
 * exercise table. */
import { all, get, run, nowIso } from '../db.js'
import { CONFIG } from '../config.js'
import { dayIn } from '../util/time.js'
import { insertManualSample } from '../sync/importer.js'

const bad = msg => {
  const err = new Error(msg)
  err.status = 400
  return err
}

const secondsIn = (value, min, max, label) => {
  const n = Number(String(value ?? '').trim().replace(',', '.'))
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label} must be between ${min} and ${max} seconds`)
  return n
}

/** Validate and normalise an exercise payload (camelCase or snake_case keys). */
export function parseExerciseInput(body = {}) {
  const name = String(body.name || '').trim().slice(0, 60)
  if (!name) throw bad('name is required')
  const description = String(body.description || body.technique || '').trim().slice(0, 1000)
  const inS = secondsIn(body.inS ?? body.in_s ?? body.inSeconds, 1, 30, 'Einatmen')
  const holdS = secondsIn(body.holdS ?? body.hold_s ?? 0, 0, 30, 'Halten')
  const outS = secondsIn(body.outS ?? body.out_s ?? body.outSeconds, 1, 30, 'Ausatmen')
  const pauseS = secondsIn(body.pauseS ?? body.pause_s ?? 0, 0, 30, 'Pause')
  const minutes = Number(body.defaultMinutes ?? body.default_minutes ?? 3)
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 30) throw bad('default duration must be between 1 and 30 minutes')
  return { name, description, inS, holdS, outS, pauseS, defaultMinutes: Math.round(minutes) }
}

export function listExercises(uid) {
  return all('SELECT * FROM breathing_exercises WHERE uid = ? ORDER BY id', uid)
}

export function createExercise(uid, body) {
  const v = parseExerciseInput(body)
  const res = run(`INSERT INTO breathing_exercises
      (uid, name, description, in_s, hold_s, out_s, pause_s, default_minutes, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, v.name, v.description, v.inS, v.holdS, v.outS, v.pauseS, v.defaultMinutes, nowIso(), nowIso())
  return get('SELECT * FROM breathing_exercises WHERE id = ?', Number(res.lastInsertRowid))
}

export function updateExercise(uid, id, body) {
  const existing = get('SELECT id FROM breathing_exercises WHERE id = ? AND uid = ?', id, uid)
  if (!existing) return null
  const v = parseExerciseInput(body)
  run(`UPDATE breathing_exercises SET name = ?, description = ?, in_s = ?, hold_s = ?,
      out_s = ?, pause_s = ?, default_minutes = ?, updated_at = ? WHERE id = ? AND uid = ?`,
  v.name, v.description, v.inS, v.holdS, v.outS, v.pauseS, v.defaultMinutes, nowIso(), id, uid)
  return get('SELECT * FROM breathing_exercises WHERE id = ?', id)
}

export function deleteExercise(uid, id) {
  const res = run('DELETE FROM breathing_exercises WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

/* ---- Uploaded media: background tracks and voice packs ---------------------
 * The audio bytes themselves are files under DATA_DIR/media/breathing (written by
 * the routes); these helpers own only the metadata rows. Built-in music worlds
 * and the browser voice are UI constants, never rows. */

export const VOICE_PHASES = ['inhale', 'hold', 'exhale', 'rest', 'done']

export function createTrack(uid, { title, filename, mime, size }) {
  const res = run('INSERT INTO breathing_tracks (uid, title, filename, mime, size, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    uid, title, filename, mime, size, nowIso())
  return get('SELECT * FROM breathing_tracks WHERE id = ?', Number(res.lastInsertRowid))
}

export function listTracks(uid) {
  return all('SELECT * FROM breathing_tracks WHERE uid = ? ORDER BY id', uid)
}

export function getTrack(uid, id) {
  return get('SELECT * FROM breathing_tracks WHERE id = ? AND uid = ?', id, uid) || null
}

export function deleteTrack(uid, id) {
  const row = getTrack(uid, id)
  if (!row) return null
  run('DELETE FROM breathing_tracks WHERE id = ? AND uid = ?', id, uid)
  return row
}

export function createPack(uid, name) {
  const clean = String(name || '').trim().slice(0, 60)
  if (!clean) throw bad('name is required')
  const res = run('INSERT INTO breathing_voice_packs (uid, name, created_at, updated_at) VALUES (?, ?, ?, ?)',
    uid, clean, nowIso(), nowIso())
  return get('SELECT * FROM breathing_voice_packs WHERE id = ?', Number(res.lastInsertRowid))
}

export function updatePack(uid, id, name) {
  const clean = String(name || '').trim().slice(0, 60)
  if (!clean) throw bad('name is required')
  const existing = get('SELECT id FROM breathing_voice_packs WHERE id = ? AND uid = ?', id, uid)
  if (!existing) return null
  run('UPDATE breathing_voice_packs SET name = ?, updated_at = ? WHERE id = ? AND uid = ?', clean, nowIso(), id, uid)
  return get('SELECT * FROM breathing_voice_packs WHERE id = ?', id)
}

/** Packs with their clips attached as { phase: clipRow }, ready for the player. */
export function listPacks(uid) {
  return all('SELECT * FROM breathing_voice_packs WHERE uid = ? ORDER BY id', uid).map(pack => {
    const clips = {}
    for (const clip of all('SELECT * FROM breathing_voice_clips WHERE pack_id = ? AND uid = ? ORDER BY id', pack.id, uid)) {
      clips[clip.phase] = clip
    }
    return { ...pack, clips }
  })
}

export function getPack(uid, id) {
  const pack = get('SELECT * FROM breathing_voice_packs WHERE id = ? AND uid = ?', id, uid)
  if (!pack) return null
  const clips = all('SELECT * FROM breathing_voice_clips WHERE pack_id = ? ORDER BY id', id)
  return { ...pack, clips }
}

/** Delete a pack and its clip rows; returns the clip filenames so the caller can unlink them. */
export function deletePack(uid, id) {
  const pack = getPack(uid, id)
  if (!pack) return null
  run('DELETE FROM breathing_voice_clips WHERE pack_id = ? AND uid = ?', id, uid)
  run('DELETE FROM breathing_voice_packs WHERE id = ? AND uid = ?', id, uid)
  return pack
}

/** Store (or replace) the clip for one phase of one pack; returns the replaced filename, if any. */
export function upsertClip(uid, packId, phase, { filename, mime, size }) {
  if (!VOICE_PHASES.includes(phase)) throw bad('unknown phase')
  const pack = get('SELECT id FROM breathing_voice_packs WHERE id = ? AND uid = ?', packId, uid)
  if (!pack) return null
  const replaced = get('SELECT filename FROM breathing_voice_clips WHERE pack_id = ? AND phase = ?', packId, phase)
  run(`INSERT INTO breathing_voice_clips (uid, pack_id, phase, filename, mime, size, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (pack_id, phase) DO UPDATE SET uid = excluded.uid, filename = excluded.filename,
        mime = excluded.mime, size = excluded.size, created_at = excluded.created_at`,
  uid, packId, phase, filename, mime, size, nowIso())
  const clip = get('SELECT * FROM breathing_voice_clips WHERE pack_id = ? AND phase = ?', packId, phase)
  return { clip, replacedFilename: replaced && replaced.filename !== filename ? replaced.filename : null }
}

export function getClip(uid, id) {
  return get('SELECT * FROM breathing_voice_clips WHERE id = ? AND uid = ?', id, uid) || null
}

export function deleteClip(uid, id) {
  const clip = getClip(uid, id)
  if (!clip) return null
  run('DELETE FROM breathing_voice_clips WHERE id = ? AND uid = ?', id, uid)
  return clip
}

export const BREATH_DESIGNS = ['sphere', 'lotus', 'rings', 'aurora']

/** The animation design the player draws; stored on the profile so it survives devices. */
export function setBreathDesign(uid, design) {
  if (!BREATH_DESIGNS.includes(design)) throw bad('unknown breath design')
  if (!get('SELECT uid FROM profiles WHERE uid = ?', uid)) {
    run('INSERT INTO profiles (uid, focus, created_at, updated_at) VALUES (?, ?, ?, ?)',
      uid, 'maintain', nowIso(), nowIso())
  }
  run('UPDATE profiles SET breath_design = ?, updated_at = ? WHERE uid = ?', design, nowIso(), uid)
  return design
}

export function listSessions(uid, limit = 20) {
  const lim = Math.min(100, Math.max(1, Number.parseInt(String(limit), 10) || 20))
  return all('SELECT * FROM breathing_sessions WHERE uid = ? ORDER BY id DESC LIMIT ?', uid, lim)
}

/**
 * Store one finished (or ended early) session. The practised rate — breaths over
 * the elapsed time — also becomes today's respiration reading when it is a
 * plausible resting rate, so the Today tile updates without a sync.
 */
export function saveSession(uid, body = {}, tz = CONFIG.tz) {
  const exerciseName = String(body.exerciseName || body.exercise_name || '').trim().slice(0, 100)
  if (!exerciseName) throw bad('exerciseName is required')
  const durationS = Math.round(Number(body.durationS ?? body.duration_s))
  if (!Number.isFinite(durationS) || durationS < 0 || durationS > 86400) throw bad('durationS is out of range')
  const breaths = Math.round(Number(body.breaths))
  if (!Number.isFinite(breaths) || breaths < 0 || breaths > 10000) throw bad('breaths is out of range')
  const completed = body.completed ? 1 : 0
  let startedMs = body.startedAt ? Date.parse(body.startedAt) : NaN
  if (!Number.isFinite(startedMs)) startedMs = Date.now() - durationS * 1000
  const rate = durationS >= 10 && breaths > 0 ? Math.round((breaths / (durationS / 60)) * 10) / 10 : null
  const startedAt = new Date(startedMs).toISOString()
  const res = run(`INSERT INTO breathing_sessions
      (uid, exercise_name, duration_s, breaths, rate_per_min, completed, started_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, exerciseName, durationS, breaths, rate, completed, startedAt, nowIso())
  if (rate != null && rate >= 2 && rate <= 60) {
    const endMs = startedMs + durationS * 1000
    insertManualSample(uid, {
      metric: 'respiration', startAt: endMs, endAt: endMs,
      day: dayIn(endMs, tz), value: rate, unit: '/min'
    })
  }
  return {
    id: Number(res.lastInsertRowid), exerciseName, durationS, breaths,
    rate, completed: !!completed, startedAt
  }
}
