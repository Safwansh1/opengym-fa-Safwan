/* The overview the UI opens on: the day's materialised metrics, the calorie and macro target,
 * the recovery read and the strength sessions, in one fetch. Everything is computed from the
 * module's own tables plus the core document the caller is allowed to read, so there is no
 * server-side secret in the path and no write to the core. */
import { all, get, run, nowIso } from '../db.js'
import { CONFIG } from '../config.js'
import { dayIn, dayStartIso, addDays } from '../util/time.js'
import { latestWeight, profileOf } from '../core.js'
import { dailyRows } from './metrics.js'
import { strengthSessions, strengthByDay } from './strength.js'
import { energyModel, recommend, adaptiveTdee } from './energy.js'
import { recoverySeries, recoveryVerdict } from './recovery.js'
import { intakeByDay } from '../nutrition/store.js'
import { nutritionSummary } from '../nutrition/summary.js'

export const DEFAULT_GOALS = {
  focus: 'maintain', targetRateKgWeek: null, proteinPerKg: null, tdeeOverride: null, targetWeightKg: null
}

/** The wake-up time (HH:MM in the profile's timezone) per day, derived from the
 * sleep samples themselves: the end of the night's last sleep segment wins;
 * without segments, the main sleep sample's own end (its stored end when the
 * source gave one, otherwise start + slept minutes). A night crossing midnight
 * belongs to the day it ends on. Days without sleep stay absent. */
export function wakeTimesByDay(uid, from, to, tz = CONFIG.tz) {
  const fmt = ms => new Intl.DateTimeFormat('de-DE', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms))
  const out = new Map()
  const segs = all(`SELECT start_at, value2 FROM samples WHERE uid = ? AND metric = 'sleep_segment'
    AND day BETWEEN ? AND ? ORDER BY start_at`, uid, addDays(from, -1), to)
  for (const s of segs) {
    const start = Date.parse(s.start_at)
    if (!Number.isFinite(start)) continue
    const end = start + (Number(s.value2) > 0 ? Number(s.value2) * 60000 : 0)
    const day = dayIn(end, tz)
    if (day < from || day > to) continue
    if (!out.has(day) || end > out.get(day).end) out.set(day, { end, text: fmt(end) })
  }
  const sleeps = all(`SELECT start_at, end_at, value, day FROM samples WHERE uid = ? AND metric = 'sleep'
    AND day BETWEEN ? AND ?`, uid, from, to)
  for (const s of sleeps) {
    if (out.has(s.day)) continue
    const start = Date.parse(s.start_at)
    if (!Number.isFinite(start)) continue
    const explicit = Date.parse(s.end_at)
    const end = Number.isFinite(explicit) && explicit > start ? explicit
      : start + (Number(s.value) > 0 ? Number(s.value) * 60000 : 0)
    if (end > start) out.set(s.day, { end, text: fmt(end) })
  }
  return new Map([...out].map(([day, v]) => [day, v.text]))
}

export function ensureProfile(uid) {
  if (!get('SELECT uid FROM profiles WHERE uid = ?', uid)) {
    run(`INSERT INTO profiles (uid, focus, created_at, updated_at) VALUES (?, 'maintain', ?, ?)`,
      uid, nowIso(), nowIso())
  }
}

export function goalsOf(uid) {
  ensureProfile(uid)
  const r = get('SELECT * FROM profiles WHERE uid = ?', uid)
  return {
    focus: r.focus || 'maintain',
    targetRateKgWeek: r.target_rate_kg_week,
    proteinPerKg: r.protein_g_per_kg,
    tdeeOverride: r.tdee_override,
    targetWeightKg: r.target_weight_kg,
    breathDesign: r.breath_design || 'sphere',
    displayName: r.display_name || null,
    sex: r.sex || null,
    birthYear: r.birth_year || null,
    heightCm: r.height_cm || null,
    tz: r.tz || null
  }
}

/* The facts Mifflin-St Jeor needs can be set here when the core document has never carried
 * them (openGym only asks for a birth year in the strength-level tool and a height in the body
 * fat tool, so many accounts have neither). A value present in the core still wins in
 * syncProfileFromCore; this is the module's own fallback, not a second source of truth. */
const profileNumber = (value, min, max) => {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10) / 10 : null
}

export function saveGoals(uid, body = {}) {
  ensureProfile(uid)
  const row = get('SELECT * FROM profiles WHERE uid = ?', uid)
  const has = key => Object.prototype.hasOwnProperty.call(body, key)
  const optional = value => {
    if (value === null || value === undefined || value === '') return null
    const n = Number(value)
    return Number.isFinite(n) ? n : null
  }
  const focus = ['cut', 'maintain', 'bulk'].includes(body.focus) ? body.focus : 'maintain'
  const rate = optional(body.targetRateKgWeek)
  const protein = optional(body.proteinPerKg)
  const override = optional(body.tdeeOverride)
  const sex = has('sex') ? (['male', 'female', 'other'].includes(body.sex) ? body.sex : null) : (row.sex || null)
  const thisYear = new Date().getFullYear()
  const birthYear = has('birthYear') ? profileNumber(body.birthYear, 1900, thisYear - 10) : (row.birth_year || null)
  const heightCm = has('heightCm') ? profileNumber(body.heightCm, 100, 250) : (row.height_cm || null)
  const targetWeight = has('targetWeightKg') ? profileNumber(body.targetWeightKg, 30, 350) : (row.target_weight_kg || null)
  const displayName = has('displayName')
    ? (String(body.displayName || '').trim().slice(0, 60) || null) : (row.display_name || null)
  const breathDesign = has('breathDesign') && ['sphere', 'lotus', 'rings', 'aurora'].includes(body.breathDesign)
    ? body.breathDesign : (row.breath_design || 'sphere')
  run(`UPDATE profiles SET focus = ?, target_rate_kg_week = ?, protein_g_per_kg = ?,
       tdee_override = ?, target_weight_kg = ?, display_name = ?, breath_design = ?, sex = ?, birth_year = ?, height_cm = ?, updated_at = ? WHERE uid = ?`,
  focus, rate, protein != null && protein > 0 ? protein : null,
  override != null && override > 0 ? override : null, targetWeight, displayName, breathDesign, sex, birthYear, heightCm, nowIso(), uid)
  return goalsOf(uid)
}

function currentWeight(st, daily) {
  const raw = latestWeight(st)
  const core = raw ? { kg: raw.w, day: raw.d } : null
  let file = null
  for (const r of daily) {
    const kg = Number(r.weight_kg)
    if (kg > 0 && (!file || r.day > file.day)) file = { kg, day: r.day }
  }
  if (core && file) return core.day >= file.day ? { ...core, source: 'opengym' } : { ...file, source: 'health' }
  if (core) return { ...core, source: 'opengym' }
  if (file) return { ...file, source: 'health' }
  return null
}

export function syncProfileFromCore(uid, st) {
  const p = profileOf(st)
  const row = get('SELECT * FROM profiles WHERE uid = ?', uid)
  if (!row) return
  const sex = p.sex || row.sex
  const birthYear = p.birthYear || row.birth_year
  const heightCm = p.heightCm || row.height_cm
  const tz = p.tz || row.tz
  if (sex !== row.sex || birthYear !== row.birth_year || heightCm !== row.height_cm || tz !== row.tz) {
    run('UPDATE profiles SET sex = ?, birth_year = ?, height_cm = ?, tz = ?, updated_at = ? WHERE uid = ?',
      sex, birthYear, heightCm, tz, nowIso(), uid)
  }
}

export function overview({ uid, from, to, st, today = dayIn(Date.now(), CONFIG.tz) }) {
  ensureProfile(uid)
  syncProfileFromCore(uid, st)
  const stored = get('SELECT * FROM profiles WHERE uid = ?', uid)
  const profile = {
    sex: stored.sex, birthYear: stored.birth_year, heightCm: stored.height_cm,
    tz: stored.tz || CONFIG.tz
  }
  const goals = goalsOf(uid)
  const tz = profile.tz || CONFIG.tz
  const daily = dailyRows(uid, from, to)
  const wakeByDay = wakeTimesByDay(uid, from, to, tz)
  // One intake for every surface: the meals Stay Fit logged, else the imported kcal_in
  // total — never both summed. The four-leaf tile read kcal_in alone and showed "-"
  // on a day with 420 kcal of logged meals (2026-12-20).
  const intakeMap = new Map(intakeByDay(uid, from, to).map(r => [r.day, r.kcal]))
  for (const row of daily) {
    row.wakeTime = wakeByDay.get(row.day) || null
    const meals = intakeMap.get(row.day)
    row.intakeKcal = meals > 0 ? meals : (row.kcal_in ?? null)
  }
  const weight = currentWeight(st, daily)

  const fromIso = dayStartIso(from, tz)
  const toIso = dayStartIso(addDays(to, 1), tz)
  const imported = all(`SELECT * FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?
       ORDER BY start_at DESC`, uid, fromIso, toIso)
  const workoutsByDay = new Map()
  for (const w of imported) {
    const day = dayIn(Date.parse(w.start_at), tz)
    if (!workoutsByDay.has(day)) workoutsByDay.set(day, [])
    workoutsByDay.get(day).push(w)
  }

  const strength = strengthSessions(st, from, to)
  const byDay = strengthByDay(strength)
  const recovery = recoverySeries({ rows: daily, strengthByDay: byDay })

  const weightKg = weight?.kg ?? null
  const dailyByDay = new Map(daily.map(r => [r.day, r]))
  const targets = new Map()
  for (const row of daily) {
    const energy = energyModel({
      profile, weightKg, daily: row, importedWorkouts: workoutsByDay.get(row.day) || [],
      strengthSessions: strength.filter(s => s.day === row.day), tdeeOverride: goals.tdeeOverride
    })
    const rec = recommend({ energy, goals, weightKg, sex: profile.sex })
    targets.set(row.day, { energy, target: rec })
    run(`INSERT INTO targets (uid, day, bmr, activity_kcal, tdee, intake_kcal, protein_g, carbs_g,
         fat_g, deficit_kcal, weight_kg, model_json, computed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (uid, day) DO UPDATE SET bmr = excluded.bmr, activity_kcal = excluded.activity_kcal,
           tdee = excluded.tdee, intake_kcal = excluded.intake_kcal, protein_g = excluded.protein_g,
           carbs_g = excluded.carbs_g, fat_g = excluded.fat_g, deficit_kcal = excluded.deficit_kcal,
           weight_kg = excluded.weight_kg, model_json = excluded.model_json, computed_at = excluded.computed_at`,
    uid, row.day, energy.bmr, energy.activeKcal, energy.tdee, rec.kcal, rec.protein_g, rec.carbs_g,
    rec.fat_g, rec.deficit, weightKg, JSON.stringify({ model: energy.model, notes: energy.notes }), nowIso())
  }
  for (const r of recovery) {
    run(`INSERT INTO recovery (uid, day, score, sleep_score, rhr_score, temp_score, load_score,
         components_json, computed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (uid, day) DO UPDATE SET score = excluded.score, sleep_score = excluded.sleep_score,
           rhr_score = excluded.rhr_score, temp_score = excluded.temp_score, load_score = excluded.load_score,
           components_json = excluded.components_json, computed_at = excluded.computed_at`,
    uid, r.day, r.score, r.sleepScore, r.rhrScore, r.tempScore, r.loadScore,
    JSON.stringify(r.components), nowIso())
  }

  const todayRow = dailyByDay.get(today) || { day: today, wakeTime: wakeByDay.get(today) || null }
  // The Stay Fit budget target (custom kcalTarget or the nutrition model), so the
  // four-leaf tile shows the same goal as the Stay Fit card instead of the overview
  // energy model's (2207 vs 1803 on 2026-12-20). Best-effort like the widgets.
  let nutritionTargetKcal = null
  try {
    const ns = nutritionSummary({ uid, day: today, st, tz })
    nutritionTargetKcal = ns?.target?.kcal != null ? Math.round(Number(ns.target.kcal)) : null
  } catch { nutritionTargetKcal = null }
  const todayStrength = strength.filter(s => s.day === today)
  const todayEnergy = energyModel({
    profile, weightKg, daily: todayRow, importedWorkouts: imported.filter(w => dayIn(Date.parse(w.start_at), tz) === today),
    strengthSessions: todayStrength, tdeeOverride: goals.tdeeOverride
  })
  const todayTarget = recommend({ energy: todayEnergy, goals, weightKg, sex: profile.sex })
  const todayRecovery = recovery.find(r => r.day === today) || null

  const weightPoints = daily.filter(r => Number(r.weight_kg) > 0).map(r => ({ d: r.day, w: Number(r.weight_kg) }))
  const coreWeights = Array.isArray(st?.bodyweight) ? st.bodyweight : []
  const weights = [...weightPoints, ...coreWeights.map(b => ({ d: b.d, w: Number(b.w) }))].filter(w => w.d && Number(w.w) > 0)
  const adaptive = adaptiveTdee({ rows: daily, weights })

  return {
    from, to, today,
    goals, profile,
    weight,
    daily,
    recovery,
    strength,
    importedWorkouts: imported,
    energy: todayEnergy,
    target: todayTarget,
    nutritionTargetKcal,
    recoveryToday: todayRecovery,
    recoveryVerdict: recoveryVerdict(todayRecovery),
    adaptive,
    models: {
      used: todayEnergy.override ? 'override' : todayEnergy.model,
      adaptive,
      notes: todayEnergy.notes
    },
    generatedAt: nowIso()
  }
}
