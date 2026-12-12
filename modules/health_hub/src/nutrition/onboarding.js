/* The 5-step AI onboarding: body data, figure type, job & mobility, nutrition and period,
 * then the prognosis. The arithmetic is pure and exported so it can be tested without a
 * database: a figure type is picked from BMI and waist, expected energy need from Mifflin and
 * the job's PAL, and the expected weight range from the chosen weekly rate and period. The
 * saved report is what Statistik shows; applying it writes the normal nutrition settings.
 *
 * The prognosis is deliberately conservative: the maximum assumes the chosen rate holds for
 * every week, the minimum assumes about two thirds of it (adherence, water, plateaus). It never
 * projects losing more than 30 % of the starting weight, which a long period at 2 kg/week
 * otherwise would.
 */
import { get, run, nowIso } from '../db.js'
import { profileOf } from '../core.js'
import { saveSettings, saveAiSettings, getAiSettings } from './store.js'
import { saveGoals, goalsOf } from '../health/summary.js'
import { EXCLUSIONS } from './data.js'

const bad = msg => {
  const err = new Error(msg)
  err.status = 400
  return err
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const num = v => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
const clamp = (v, min, max) => Math.max(min, Math.min(max, v))
const round = (v, d = 0) => Math.round(Number(v) * 10 ** d) / 10 ** d
const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const todayIn = () => new Date().toISOString().slice(0, 10)

/* ---------------------------------------------------------------- choices */

export const PROFESSIONS = [
  { id: 'desk', label: 'Sitzend', pal: 1.35, note: 'Büro, Studium, viel Sitzen' },
  { id: 'mixed', label: 'Gemischt', pal: 1.5, note: 'Stehen und Gehen wechseln sich ab' },
  { id: 'active', label: 'Aktiver Job', pal: 1.65, note: 'Viel auf den Beinen' },
  { id: 'site', label: 'Baustelle', pal: 1.85, note: 'Körperlich schwere Arbeit' }
]

export const MOBILITY = [
  { id: 'beginner', label: 'Einsteiger / wenig beweglich', note: 'Sanfter Einstieg, Schritte und Gewichte steigen automatisch alle 2 bis 4 Wochen.' },
  { id: 'athletic', label: 'Sportlich aktiv', note: 'Konstantes Training ohne automatische Steigerung.' }
]

export const GOALS = [
  { id: 'cut', label: 'Abnehmen' },
  { id: 'recomp', label: 'Muskelaufbau + Fettabbau' },
  { id: 'bulk', label: 'Muskelaufbau' },
  { id: 'wellbeing', label: 'Gesundheit & Stimmung' }
]

export const PERIODS = [
  { weeks: 4, label: '4 Wochen' },
  { weeks: 6, label: '6 Wochen' },
  { weeks: 12, label: '3 Monate' },
  { weeks: 32, label: '8 Monate' }
]

export const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2]
export const MAX_RATE = 2

/* 19 figure types per sex, ordered from the leanest build to the heaviest. The anchors are a
 * BMI and a waist in cm the type typically shows; a picker compares the person's own BMI and
 * waist circumference to them. They are descriptive, not a diagnosis. */
const figure = (id, label, bmi, belly) => ({ id, label, bmi, belly })

export const FIGURE_TYPES = {
  male: [
    figure('m1', 'Sehr schlank', 17, 64), figure('m2', 'Schlank', 18.5, 69),
    figure('m3', 'Leicht gebaut', 19.5, 73), figure('m4', 'Sportlich', 21, 76),
    figure('m5', 'Athletisch', 22.5, 79), figure('m6', 'Muskulös', 24, 81),
    figure('m7', 'Kräftig', 25, 84), figure('m8', 'Normal', 23.5, 87),
    figure('m9', 'Robust', 26.5, 90), figure('m10', 'Breit', 28, 93),
    figure('m11', 'Stämmig', 27.5, 96), figure('m12', 'Wohlgenährt', 29, 100),
    figure('m13', 'Rundlich', 30.5, 104), figure('m14', 'Kräftig rund', 32, 108),
    figure('m15', 'Voll', 33.5, 112), figure('m16', 'Sehr voll', 35, 116),
    figure('m17', 'Massiv', 37, 121), figure('m18', 'Schwer', 39.5, 128),
    figure('m19', 'Sehr schwer', 42, 136)
  ],
  female: [
    figure('w1', 'Sehr schlank', 16.5, 56), figure('w2', 'Schlank', 18, 60),
    figure('w3', 'Zierlich', 19, 64), figure('w4', 'Sportlich', 20.5, 67),
    figure('w5', 'Athletisch', 22, 70), figure('w6', 'Muskulös', 23.5, 72),
    figure('w7', 'Kurvig', 24, 75), figure('w8', 'Normal', 22.5, 78),
    figure('w9', 'Kräftig', 25.5, 81), figure('w10', 'Breit', 27, 84),
    figure('w11', 'Stämmig', 26.5, 87), figure('w12', 'Wohlgenährt', 28.5, 91),
    figure('w13', 'Rundlich', 30, 95), figure('w14', 'Kräftig rund', 31.5, 99),
    figure('w15', 'Voll', 33, 103), figure('w16', 'Sehr voll', 34.5, 107),
    figure('w17', 'Massiv', 36.5, 112), figure('w18', 'Schwer', 39, 118),
    figure('w19', 'Sehr schwer', 42, 125)
  ]
}

export const figureById = id => {
  for (const sex of ['male', 'female']) {
    const hit = FIGURE_TYPES[sex].find(f => f.id === id)
    if (hit) return { ...hit, sex }
  }
  return null
}

export function bmiOf(weightKg, heightCm) {
  const w = Number(weightKg), h = Number(heightCm)
  if (!(w > 0) || !(h > 0)) return null
  return round(w / ((h / 100) ** 2), 1)
}

/** Nearest figure type by BMI (weight 6) and waist (weight 12 cm), so the waist dominates
 * when both could pick different types. */
export function pickFigureType({ sex = 'male', bmi = null, bellyCm = null } = {}) {
  const list = FIGURE_TYPES[sex === 'female' ? 'female' : 'male']
  const b = num(bmi), belly = num(bellyCm)
  if (b == null && belly == null) return list[Math.floor(list.length / 2)]
  let best = list[0], bestScore = Infinity
  for (const f of list) {
    const db = b == null ? 0 : (b - f.bmi) / 6
    const dw = belly == null ? 0 : (belly - f.belly) / 12
    const score = db * db + dw * dw
    if (score < bestScore) { bestScore = score; best = f }
  }
  return best
}

/* ------------------------------------------------------------- prognosis */

/** Mifflin-St Jeor with the job's PAL. Unknown sex uses the midpoint. */
export function estimateTdee({ sex, age, heightCm, weightKg, profession = 'mixed' } = {}) {
  const w = num(weightKg), h = num(heightCm), a = num(age)
  if (!(w > 0) || !(h > 0) || !(a > 0)) return null
  const base = 10 * w + 6.25 * h - 5 * a
  const bmr = sex === 'female' ? base - 161 : sex === 'male' ? base + 5 : base - 78
  const pal = PROFESSIONS.find(p => p.id === profession)?.pal || 1.5
  return { bmr: Math.round(bmr), tdee: Math.round(bmr * pal), pal }
}

const girthDelta = (goal, kg, sex, weeks) => {
  const bellyPerKg = sex === 'female' ? 0.65 : 0.75
  if (goal === 'bulk') return { belly: 0.25 * kg, chest: 0.2 * kg, arm: 0.35 * kg, leg: 0.25 * kg }
  if (goal === 'recomp') return { belly: -0.18 * weeks, chest: 0.06 * weeks, arm: 0.1 * weeks, leg: 0.05 * weeks }
  if (goal === 'wellbeing') return { belly: -0.05 * weeks, chest: 0, arm: 0, leg: 0 }
  return { belly: -bellyPerKg * kg, chest: -0.22 * kg, arm: -0.04 * kg, leg: -0.18 * kg }
}

/** The automatic progression for a beginner: steps +10 % every 2 weeks, working weights
 * +2.5 % every 4 weeks, grouped into rows for the report. */
export function progressionPlan({ mobility = 'beginner', weeks = 12 } = {}) {
  const total = clamp(Math.round(Number(weeks) || 12), 1, 52)
  if (mobility !== 'beginner') {
    return [{ fromWeek: 1, toWeek: total, stepsFactor: 1, weightFactor: 1, note: 'Konstantes Programm, du steuerst die Steigerung selbst.' }]
  }
  const rows = []
  for (let w = 1; w <= total; w += 2) {
    const stepsFactor = round(1 + 0.1 * Math.floor((w - 1) / 2), 2)
    const weightFactor = round(1 + 0.025 * Math.floor((w - 1) / 4), 3)
    rows.push({
      fromWeek: w, toWeek: Math.min(total, w + 1), stepsFactor, weightFactor,
      note: `Schritte ×${stepsFactor}, Arbeitsgewichte ×${weightFactor}`
    })
  }
  return rows
}

/** Substitute a usable default for every field so the preview and the saved report agree. */
export function normaliseOnboarding(raw = {}) {
  const sex = raw.sex === 'female' ? 'female' : 'male'
  const weightKg = clamp(num(raw.weightKg) || 80, 30, 350)
  const heightCm = clamp(num(raw.heightCm) || 175, 120, 230)
  const age = clamp(Math.round(num(raw.age) || 30), 14, 100)
  const targetWeightKg = num(raw.targetWeightKg)
  const goal = GOALS.some(g => g.id === raw.goal) ? raw.goal : 'cut'
  const periodWeeks = PERIODS.some(p => p.weeks === Number(raw.periodWeeks)) ? Number(raw.periodWeeks) : 12
  const rateKgWeek = clamp(num(raw.rateKgWeek) || 0.5, 0.5, MAX_RATE)
  const profession = PROFESSIONS.some(p => p.id === raw.profession) ? raw.profession : 'mixed'
  const mobility = MOBILITY.some(m => m.id === raw.mobility) ? raw.mobility : 'beginner'
  const bmi = bmiOf(weightKg, heightCm)
  const bellyCm = num(raw.bellyCm)
  const picked = pickFigureType({ sex, bmi, bellyCm })
  const figureType = FIGURE_TYPES[sex].some(f => f.id === raw.figureType) ? raw.figureType : picked.id
  const exclusions = Array.isArray(raw.exclusions) ? [...new Set(raw.exclusions.map(String))].filter(id => EXCLUSIONS.some(e => e.id === id)) : []
  return {
    sex, age, heightCm, weightKg, targetWeightKg, goal, periodWeeks, rateKgWeek,
    profession, mobility, figureType, exclusions,
    bellyCm: bellyCm ?? null, chestCm: num(raw.chestCm), armCm: num(raw.armCm), legCm: num(raw.legCm)
  }
}

export function prognosis(raw = {}, { startDay = todayIn() } = {}) {
  const d = normaliseOnboarding(raw)
  const figure = figureById(d.figureType)
  const energy = estimateTdee(d)
  const weeks = d.periodWeeks
  const bmi = bmiOf(d.weightKg, d.heightCm)
  const direction = d.goal === 'bulk' ? 1 : d.goal === 'wellbeing' ? 0 : -1
  const rate = d.rateKgWeek

  let maxKg, minKg, targetKcal = energy?.tdee ?? null
  if (direction < 0) {
    maxKg = Math.min(rate * weeks, d.weightKg * 0.3)
    minKg = maxKg * 0.6
    if (energy?.tdee) {
      const deficit = rate * 7700 / 7
      const floor = Math.max(0.8 * energy.bmr, d.sex === 'female' ? 1200 : 1500)
      targetKcal = Math.max(floor, Math.round(energy.tdee - deficit))
    }
  } else if (direction > 0) {
    maxKg = Math.min(rate * weeks, d.weightKg * 0.12)
    minKg = maxKg * 0.5
    if (energy?.tdee) targetKcal = Math.round(energy.tdee + Math.min(rate * 7700 / 7, energy.tdee * 0.15))
  } else {
    maxKg = 0; minKg = 0
  }
  const maxWeight = round(d.weightKg + direction * maxKg, 1)
  const minWeight = round(d.weightKg + direction * minKg, 1)
  const delta = girthDelta(d.goal, maxKg, d.sex, weeks)
  const start = {
    belly: d.bellyCm ?? figure?.belly ?? null,
    chest: d.chestCm ?? null, arm: d.armCm ?? null, leg: d.legCm ?? null
  }
  const projectedEnd = {
    belly: start.belly == null ? null : round(start.belly + delta.belly, 1),
    chest: start.chest == null ? null : round(start.chest + delta.chest, 1),
    arm: start.arm == null ? null : round(start.arm + delta.arm, 1),
    leg: start.leg == null ? null : round(start.leg + delta.leg, 1)
  }

  const table = []
  for (let w = 0; w <= weeks; w += 2) {
    const share = weeks ? w / weeks : 0
    table.push({
      week: w,
      day: addDays(startDay, w * 7),
      weightMax: round(d.weightKg + direction * maxKg * share, 1),
      weightMin: round(d.weightKg + direction * minKg * share, 1),
      bellyCm: start.belly == null ? null : round(start.belly + delta.belly * share, 1),
      chestCm: start.chest == null ? null : round(start.chest + delta.chest * share, 1),
      armCm: start.arm == null ? null : round(start.arm + delta.arm * share, 1),
      legCm: start.leg == null ? null : round(start.leg + delta.leg * share, 1)
    })
  }

  const weeksToTarget = direction < 0 && d.targetWeightKg > 0 && d.targetWeightKg < d.weightKg
    ? Math.ceil((d.weightKg - d.targetWeightKg) / rate) : null
  const proteinG = Math.round(1.8 * d.weightKg)
  const notes = [
    direction < 0
      ? `Bei ${rate} kg pro Woche hält das ${weeks} Wochen durch. Das Maximum nimmt an, dass jede Woche klappt; das Minimum rechnet mit Pausen und Wasser.`
      : direction > 0 ? 'Der Aufbau ist auf ein ruhiges Plus ausgelegt, nicht auf ein schnelles.' : 'Im Fokus Gesundheit bleibt das Gewicht stabil; die Werte sind ein Korridor, kein Ziel.',
    energy ? `Grundumsatz ca. ${energy.bmr} kcal, Tagesbedarf bei deinem Job ca. ${energy.tdee} kcal.` : 'Ohne Größe und Alter lässt sich der Bedarf nur grob schätzen.',
    'Umfänge sind Schätzungen aus dem Gewichtsverlauf, keine Messung. Miss alle 14 Tage nach, dann wird die Tabelle echt.'
  ]

  return {
    version: 1, createdAt: new Date().toISOString(), startDay, endDay: addDays(startDay, weeks * 7),
    data: d, figure, bmi,
    goal: d.goal, goalLabel: GOALS.find(g => g.id === d.goal)?.label || d.goal,
    periodWeeks: weeks, rateKgWeek: rate,
    startWeightKg: d.weightKg, targetWeightKg: d.targetWeightKg,
    energy, targetKcal, proteinG,
    expected: {
      minKg: round(minKg, 1), maxKg: round(maxKg, 1),
      minWeightKg: minWeight, maxWeightKg: maxWeight,
      direction, weeksToTarget
    },
    circumferences: { start, end: projectedEnd },
    table,
    progression: progressionPlan({ mobility: d.mobility, weeks }),
    notes
  }
}

/* ---------------------------------------------------------------- storage */

const shape = row => row ? {
  step: Number(row.step) || 1,
  data: (() => { try { return JSON.parse(row.data || '{}') } catch { return {} } })(),
  figureType: row.figure_type || null,
  report: (() => { try { return row.report ? JSON.parse(row.report) : null } catch { return null } })(),
  completedAt: row.completed_at || null,
  updatedAt: row.updated_at
} : null

export function onboardingOptions() {
  return {
    professions: PROFESSIONS, mobility: MOBILITY, goals: GOALS, periods: PERIODS,
    rates: RATES, maxRate: MAX_RATE, exclusions: EXCLUSIONS,
    figures: FIGURE_TYPES
  }
}

export function getOnboarding(uid) {
  const row = get('SELECT * FROM onboarding WHERE uid = ?', uid)
  const saved = shape(row)
  // The same picker the prognosis uses, offered to step 2 before anything is saved.
  const suggestedFigure = pickFigureType({
    sex: saved?.data?.sex,
    bmi: saved?.data ? bmiOf(saved.data.weightKg, saved.data.heightCm) : null,
    bellyCm: saved?.data?.bellyCm
  })
  return { saved: saved ? { ...saved, suggestedFigure } : null, options: onboardingOptions() }
}

function ensureRow(uid) {
  if (!get('SELECT uid FROM onboarding WHERE uid = ?', uid)) {
    run('INSERT INTO onboarding (uid, step, data, created_at, updated_at) VALUES (?, 1, \'{}\', ?, ?)',
      uid, nowIso(), nowIso())
  }
}

/** Merge a partial answer set. A step moves the wizard forward (never back on its own). */
export function saveOnboarding(uid, body = {}) {
  ensureRow(uid)
  const row = get('SELECT * FROM onboarding WHERE uid = ?', uid)
  const current = shape(row)
  const patch = body.data && typeof body.data === 'object' ? body.data : body
  const data = { ...current.data, ...patch }
  for (const key of Object.keys(data)) if (data[key] === undefined) delete data[key]
  const step = clamp(Math.round(Number(body.step) || current.step || 1), 1, 5)
  const figureType = FIGURE_TYPES.male.some(f => f.id === data.figureType) || FIGURE_TYPES.female.some(f => f.id === data.figureType)
    ? data.figureType : current.figureType
  run('UPDATE onboarding SET step = ?, data = ?, figure_type = ?, updated_at = ? WHERE uid = ?',
    Math.max(step, Number(current.step) || 1), JSON.stringify(data), figureType, nowIso(), uid)
  return getOnboarding(uid)
}

/** Compute the report, store it and write the ordinary settings it implies. */
export function completeOnboarding(uid, body = {}, { st = null, today = todayIn() } = {}) {
  ensureRow(uid)
  const row = get('SELECT * FROM onboarding WHERE uid = ?', uid)
  const current = shape(row)
  const patch = body.data && typeof body.data === 'object' ? body.data : body
  const merged = { ...current.data, ...patch }
  const report = prognosis(merged, { startDay: DAY_RE.test(String(today)) ? today : todayIn() })
  const data = report.data

  run(`UPDATE onboarding SET step = 5, data = ?, figure_type = ?, report = ?, completed_at = ?, updated_at = ?
       WHERE uid = ?`, JSON.stringify(data), data.figureType, JSON.stringify(report), nowIso(), nowIso(), uid)

  // Body facts: only where the core has nothing, since the core profile wins on every sync.
  const core = profileOf(st)
  const birthYear = new Date().getFullYear() - data.age
  run(`UPDATE profiles SET sex = ?, birth_year = ?, height_cm = ?, updated_at = ? WHERE uid = ?`,
    core.sex || data.sex, core.birthYear || birthYear, core.heightCm || data.heightCm, nowIso(), uid)

  const goals = goalsOf(uid)
  saveGoals(uid, {
    ...goals,
    focus: data.goal === 'bulk' ? 'bulk' : data.goal === 'cut' ? 'cut' : 'maintain'
  })
  saveSettings(uid, {
    ...(report.targetKcal > 0 ? { kcalTarget: report.targetKcal } : {}),
    proteinTargetG: report.proteinG,
    exclusions: data.exclusions
  })
  const ai = getAiSettings(uid)
  saveAiSettings(uid, {
    ...ai,
    goalMode: data.goal === 'bulk' ? 'bulk' : data.goal === 'cut' ? 'cut' : data.goal === 'wellbeing' ? 'wellbeing' : 'recomposition'
  })

  return { saved: getOnboarding(uid).saved, report, applied: { kcalTarget: report.targetKcal, proteinG: report.proteinG, exclusions: data.exclusions } }
}

/** The latest report, for Statistik. */
export function latestReport(uid) {
  return getOnboarding(uid).saved?.report || null
}
