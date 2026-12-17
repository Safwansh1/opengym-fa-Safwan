/* The Stay Fit day model. It is the single place where the calorie target, the training bonus
 * already earned today and the food log meet, so Start and Health Hub show the same buffer.
 * Training is read from the core document (openGym strength sessions) and the module's imported
 * workouts; Huawei's active-energy total already includes its own workouts, so only openGym
 * strength work is added on top. Nothing here writes to the core. */
import { all, get } from '../db.js'
import { CONFIG } from '../config.js'
import { addDays, dayIn, dayStartIso } from '../util/time.js'
import { latestWeight } from '../core.js'
import { dailyRows } from '../health/metrics.js'
import { strengthSessions } from '../health/strength.js'
import { energyModel, recommend } from '../health/energy.js'
import { syncProfileFromCore } from '../health/summary.js'
import { getSettings, listMeals, intakeByDay, getPhotoProof } from './store.js'
import { budgetModel, deficitGauge } from './calc.js'

/* MET values for the sports the core records (frontend/src/lib/activities.js SPORTS). Only
 * entries openGym itself logged count: one that came from Huawei's health store is already in
 * the active-energy total and adding it again would count the same run twice. */
const ACTIVITY_MET = {
  run: 9.8, ride: 8, swim: 6, hike: 6, row: 7, ski: 7, football: 7, racket: 7,
  ball: 6, climb: 8, fight: 10, yoga: 3, dance: 5, other: 6
}
const OWN_ACTIVITY_SRC = new Set(['manual', 'or'])
export function coreActivitiesKcal(st, day, weightKg) {
  const map = st?.activities && typeof st.activities === 'object' && !Array.isArray(st.activities) ? st.activities : {}
  const w = Number(weightKg) > 0 ? Number(weightKg) : 75
  let total = 0
  for (const a of Object.values(map)) {
    if (!a || a.d !== day || !OWN_ACTIVITY_SRC.has(a.src)) continue
    const min = Number(a.min)
    if (min > 0) total += (ACTIVITY_MET[a.sport] || 6) * 3.5 * w / 200 * Math.min(min, 24 * 60)
  }
  return Math.round(total)
}

function profileOfStored(uid) {
  const row = get('SELECT * FROM profiles WHERE uid = ?', uid) || {}
  return { sex: row.sex, birthYear: row.birth_year, heightCm: row.height_cm, tz: row.tz || CONFIG.tz }
}

function weightFor(daily, st, day) {
  const raw = latestWeight(st)
  const core = raw ? { kg: raw.w, day: raw.d } : null
  let file = null
  for (const r of daily) {
    const kg = Number(r.weight_kg)
    if (kg > 0 && r.day <= day && (!file || r.day > file.day)) file = { kg, day: r.day }
  }
  const candidates = []
  if (core && core.day <= day) candidates.push(core)
  if (file) candidates.push(file)
  candidates.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  return candidates.at(-1)?.kg ?? null
}

/** Adjust the macro split when the account overrides the calorie or protein target. */
function macroTargets({ base, settings }) {
  const kcal = settings.kcalTarget != null ? Math.round(settings.kcalTarget) : base.kcal
  let protein = settings.proteinTargetG != null ? Math.round(settings.proteinTargetG) : base.protein_g
  let fat = base.fat_g
  if (kcal == null) return { kcal: null, protein_g: null, carbs_g: null, fat_g: null }
  if (fat == null) fat = Math.round((kcal * 0.28) / 9)
  let carbs = Math.round((kcal - protein * 4 - fat * 9) / 4)
  if (carbs < 0) {
    fat = Math.max(0, Math.round((kcal - protein * 4) / 9))
    carbs = Math.max(0, Math.round((kcal - protein * 4 - fat * 9) / 4))
  }
  return { kcal, protein_g: Math.round(protein), carbs_g: carbs, fat_g: Math.round(fat) }
}

function dayModel({ uid, day, st, profile, goals, settings, dailyRow, imported, strength, intake }) {
  const weightKg = weightFor(dailyRow.all, st, day)
  const energy = energyModel({
    profile, weightKg, daily: dailyRow.row, importedWorkouts: imported,
    strengthSessions: strength, tdeeOverride: goals.tdeeOverride
  })
  // The target without today's strength bonus, so the bonus is visible as its own line rather
  // than silently baked into the goal. Huawei activity stays in the basis.
  const noLift = { ...energy, tdee: (energy.base || 0) + (energy.activeKcal || 0), strengthKcal: 0 }
  const basisRec = recommend({ energy: noLift, goals, weightKg, sex: profile.sex })
  const macros = macroTargets({ base: basisRec, settings })
  // openGym's own cardio (a GPS run, a manually logged sport) is invisible to Huawei, like
  // strength work, so it joins the training bonus instead of the active-energy total.
  const ownCardio = coreActivitiesKcal(st, day, weightKg)
  const trainingBonus = (energy.strengthKcal || 0) + ownCardio
  const budget = budgetModel({ basis: macros.kcal ?? 0, trainingBonus, intake: intake.kcal })
  const burn = (energy.tdee || 0) + ownCardio
  const consumed = { kcal: intake.kcal, protein_g: intake.protein_g, carbs_g: intake.carbs_g, fat_g: intake.fat_g }
  return {
    day,
    rest: energy.base ?? 0,
    activity: energy.activeKcal ?? 0,
    training: trainingBonus,
    ownCardio,
    consumption: burn,
    bmr: energy.bmr,
    model: energy.model,
    energy,
    basisTarget: macros.kcal,
    trainingBonus,
    budget: budget.budget,
    intake: budget.intake,
    free: budget.free,
    over: budget.over,
    target: macros,
    macros: {
      target: macros,
      consumed,
      pct: {
        kcal: macros.kcal ? Math.round((consumed.kcal / macros.kcal) * 100) : 0,
        protein: macros.protein_g ? Math.round((consumed.protein_g / macros.protein_g) * 100) : 0,
        carbs: macros.carbs_g ? Math.round((consumed.carbs_g / macros.carbs_g) * 100) : 0,
        fat: macros.fat_g ? Math.round((consumed.fat_g / macros.fat_g) * 100) : 0
      }
    },
    deficit: deficitGauge(consumed.kcal, burn),
    targetSource: settings.kcalTarget != null ? 'custom' : 'calculated'
  }
}

export function nutritionSummary({ uid, day, st, tz = CONFIG.tz, from: seriesFrom = null }) {
  const settings = getSettings(uid)
  syncProfileFromCore(uid, st)
  const profile = profileOfStored(uid)
  const goals = (() => {
    const r = get('SELECT * FROM profiles WHERE uid = ?', uid) || {}
    return {
      focus: r.focus || 'maintain',
      targetRateKgWeek: r.target_rate_kg_week,
      proteinPerKg: r.protein_g_per_kg,
      tdeeOverride: r.tdee_override
    }
  })()

  // A caller may ask for a longer window (the Stats tab's week/month/year), capped at 400 days.
  const from = /^\d{4}-\d{2}-\d{2}$/.test(String(seriesFrom || '')) && seriesFrom <= day && seriesFrom >= addDays(day, -400)
    ? seriesFrom : addDays(day, -6)
  const daily = dailyRows(uid, from, day)
  const dailyByDay = new Map(daily.map(r => [r.day, r]))
  const fromIso = dayStartIso(from, tz)
  const toIso = dayStartIso(addDays(day, 1), tz)
  const imported = all(`SELECT * FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?
       ORDER BY start_at`, uid, fromIso, toIso)
  const importedByDay = new Map()
  for (const w of imported) {
    const d = dayIn(Date.parse(w.start_at), tz)
    if (!importedByDay.has(d)) importedByDay.set(d, [])
    importedByDay.get(d).push(w)
  }
  const strength = strengthSessions(st, from, day)
  const strengthByDay = new Map()
  for (const s of strength) {
    if (!strengthByDay.has(s.day)) strengthByDay.set(s.day, [])
    strengthByDay.get(s.day).push(s)
  }
  const intakeMap = new Map(intakeByDay(uid, from, day).map(r => [r.day, r]))
  const zeroIntake = { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }
  const rowFor = d => dailyByDay.get(d) || { day: d }

  const series = []
  const span = Math.round((Date.parse(day + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000) + 1
  for (let i = span - 1; i >= 0; i--) {
    const d = addDays(day, -i)
    const m = dayModel({
      uid, day: d, st, profile, goals, settings,
      dailyRow: { row: rowFor(d), all: daily },
      imported: importedByDay.get(d) || [],
      strength: strengthByDay.get(d) || [],
      intake: intakeMap.get(d) || zeroIntake
    })
    const eaten = intakeMap.get(d) || zeroIntake
    series.push({
      day: d, intake: m.intake, rest: m.rest, activity: m.activity, training: m.training,
      budget: m.budget, deficit: m.deficit.value, free: m.free,
      protein_g: eaten.protein_g, carbs_g: eaten.carbs_g, fat_g: eaten.fat_g, fiber_g: eaten.fiber_g || 0
    })
  }

  const todayModel = series.find(s => s.day === day)
  const full = dayModel({
    uid, day, st, profile, goals, settings,
    dailyRow: { row: rowFor(day), all: daily },
    imported: importedByDay.get(day) || [],
    strength: strengthByDay.get(day) || [],
    intake: intakeMap.get(day) || zeroIntake
  })
  const meals = listMeals(uid, day)
  const proof = getPhotoProof(uid, day)

  return {
    day,
    settings,
    profile,
    meals: meals.meals,
    totals: meals.totals,
    photoProof: proof,
    proofMissing: !!settings.photoProof && !proof,
    ...full,
    series,
    today: todayModel,
    generatedAt: new Date().toISOString()
  }
}

/** The small payload Start needs: no meal list, no week series. */
export function nutritionBuffer({ uid, day, st, tz = CONFIG.tz }) {
  const summary = nutritionSummary({ uid, day, st, tz })
  return {
    day: summary.day,
    basisTarget: summary.basisTarget,
    trainingBonus: summary.trainingBonus,
    budget: summary.budget,
    intake: summary.intake,
    free: summary.free,
    over: summary.over,
    target: summary.target,
    deficit: summary.deficit,
    strictMode: summary.settings.strictMode,
    photoProof: summary.settings.photoProof,
    proofMissing: summary.proofMissing,
    generatedAt: summary.generatedAt
  }
}
