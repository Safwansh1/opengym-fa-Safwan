/* The two home-screen widget ranges the Statistik view offers: "Woche · 7 Tage" and
 * "Monat · 30 Tage". A widget cannot call several endpoints, so this returns both ranges
 * in one small JSON: each day already reduced to the numbers a widget draws (sleep, steps,
 * resting pulse, trainings) plus the totals and averages over the range.
 *
 * Read-only, like the rest of the health module: the module's own daily tables plus the
 * core document's finished workouts, never a write to either. */
import { all, nowIso } from '../db.js'
import { CONFIG } from '../config.js'
import { dayIn, dayStartIso, addDays } from '../util/time.js'
import { dailyRows } from './metrics.js'
import { strengthSessions, strengthByDay } from './strength.js'
import { nutritionSummary } from '../nutrition/summary.js'

const num = v => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const round1 = n => Math.round(n * 10) / 10

/** One day, in the shape a widget draws. Missing metrics stay null, never 0. */
function dayFacts(uid, day, tz, strengthMap) {
  const row = dailyRows(uid, day, day)[0] || {}
  const strength = strengthMap.get(day) || { sessions: 0, durationMin: 0, volumeKg: 0 }
  const fromIso = dayStartIso(day, tz)
  const toIso = dayStartIso(addDays(day, 1), tz)
  const imported = all('SELECT start_at FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?',
    uid, fromIso, toIso).filter(w => dayIn(Date.parse(w.start_at), tz) === day).length
  const checks = all(`SELECT c.task_id, t.kind FROM health_task_checks c
      JOIN health_tasks t ON t.id = c.task_id AND t.uid = c.uid
      WHERE c.uid = ? AND c.day = ?`, uid, day)
  const relaxChecks = checks.filter(c => c.kind === 'relax').length
  const breathing = all('SELECT started_at FROM breathing_sessions WHERE uid = ? AND started_at >= ? AND started_at < ?',
    uid, fromIso, toIso).length
  const weight = num(row.weight_kg)
  return {
    day,
    sleepMin: num(row.sleep_min),
    steps: num(row.steps),
    restingHr: num(row.resting_hr),
    hrAvg: num(row.hr_avg),
    activeKcal: num(row.active_kcal),
    weightKg: weight > 0 ? weight : null,
    trainings: strength.sessions + imported,
    trainingMin: strength.durationMin || 0,
    volumeKg: Math.round(strength.volumeKg || 0),
    tasksDone: checks.length,
    breathing: breathing + relaxChecks,
  }
}

function rangeOf(uid, from, to, tz, strengthMap) {
  const days = []
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(dayFacts(uid, day, tz, strengthMap))
  const sum = key => days.reduce((n, d) => n + (Number(d[key]) || 0), 0)
  const avg = key => {
    const vals = days.map(d => d[key]).filter(v => v != null)
    return vals.length ? round1(vals.reduce((a, b) => a + b, 0) / vals.length) : null
  }
  return {
    from,
    to,
    days,
    totals: {
      steps: sum('steps'),
      activeKcal: Math.round(sum('activeKcal')),
      trainings: sum('trainings'),
      trainingMin: sum('trainingMin'),
      volumeKg: sum('volumeKg'),
      tasksDone: sum('tasksDone'),
      breathing: sum('breathing'),
    },
    average: { sleepMin: avg('sleepMin'), restingHr: avg('restingHr'), steps: avg('steps') },
    activeDays: days.filter(d => d.trainings > 0 || d.tasksDone > 0 || (d.steps || 0) > 0).length,
  }
}

/**
 * `{ day, week, month }` for the widget summary endpoint: the last 7 and last 30 days
 * ending on `day` (inclusive), each with per-day facts, totals and averages.
 */
export function widgetSummary({ uid, day, st, tz = CONFIG.tz }) {
  const strength = strengthSessions(st, addDays(day, -29), day)
  const strengthMap = strengthByDay(strength)
  return {
    day,
    week: rangeOf(uid, addDays(day, -6), day, tz, strengthMap),
    month: rangeOf(uid, addDays(day, -29), day, tz, strengthMap),
    generatedAt: nowIso(),
  }
}

/**
 * One mark per day of `year` for the GitHub-style heatmap: every finished training (the core
 * document's sessions and the ones this module imported) and every ticked task, plus a
 * breathing session as a relaxation task. The value is how many things were completed that
 * day, so a day with a workout and three ticks stands out from a day with one.
 */
export function activityHeatmap({ uid, year, st, tz = CONFIG.tz }) {
  const from = `${year}-01-01`
  const to = `${year}-12-31`
  const counts = {}
  const add = day => {
    if (!day || day < from || day > to) return
    counts[day] = (counts[day] || 0) + 1
  }
  for (const s of strengthSessions(st, from, to)) add(s.day)
  const fromIso = dayStartIso(from, tz)
  const toIso = dayStartIso(addDays(to, 1), tz)
  for (const w of all('SELECT start_at FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?', uid, fromIso, toIso)) {
    add(dayIn(Date.parse(w.start_at), tz))
  }
  for (const c of all('SELECT day FROM health_task_checks WHERE uid = ? AND day BETWEEN ? AND ?', uid, from, to)) add(c.day)
  for (const b of all('SELECT started_at FROM breathing_sessions WHERE uid = ? AND started_at >= ? AND started_at < ?', uid, fromIso, toIso)) {
    add(dayIn(Date.parse(b.started_at), tz))
  }
  const total = Object.values(counts).reduce((n, v) => n + v, 0)
  return { year, from, to, counts, activeDays: Object.keys(counts).length, total }
}

/* ------------------------------------------------------------ phone widgets */

/** Days with at least one finished training (core strength sessions plus the
 * workouts this module imported), as a Set of YYYY-MM-DD. */
function trainingDaySet(uid, from, to, tz, st) {
  const days = new Set()
  for (const s of strengthSessions(st, from, to)) days.add(s.day)
  const fromIso = dayStartIso(from, tz)
  const toIso = dayStartIso(addDays(to, 1), tz)
  for (const w of all('SELECT start_at FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?', uid, fromIso, toIso)) {
    const d = dayIn(Date.parse(w.start_at), tz)
    if (d >= from && d <= to) days.add(d)
  }
  return days
}

/** Consecutive Monday-weeks with at least one training, ending this week (an
 * empty current week does not break the streak yet; it ends with the week). */
function streakWeeksOf(uid, day, tz, st) {
  const days = trainingDaySet(uid, addDays(day, -371), day, tz, st)
  const mondayOf = d => {
    const dow = (new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7
    return addDays(d, -dow)
  }
  let monday = mondayOf(day)
  const weekHas = m => {
    for (let i = 0; i < 7; i++) if (days.has(addDays(m, i))) return true
    return false
  }
  if (!weekHas(monday)) monday = addDays(monday, -7)
  let streak = 0
  while (weekHas(monday) && streak < 56) { streak++; monday = addDays(monday, -7) }
  return streak
}

const levelOf = d => d.trainings <= 0 ? 0 : d.trainingMin >= 60 ? 3 : d.trainingMin >= 30 ? 2 : 1

/** The latest non-null value per column over the last two weeks (each metric
 * may arrive on its own day; a widget shows the freshest reading it has). */
function latestHealth(uid, day) {
  const rows = dailyRows(uid, addDays(day, -13), day).slice().reverse()
  const pick = col => {
    for (const r of rows) { const v = num(r[col]); if (v != null) return v }
    return null
  }
  return {
    heartRateBpm: pick('hr_avg'),
    sleepMinutes: pick('sleep_min') == null ? null : Math.round(pick('sleep_min')),
    spo2Pct: pick('spo2_avg'),
    skinTempC: pick('skin_temp_c'),
    weightKg: pick('weight_kg'),
    stressScore: pick('stress_avg')
  }
}

/**
 * Everything the three phone widgets draw, in one small JSON:
 * `{ heatmap, streakWeeks, trainings, stayFit, health, settings, range, day }`.
 * `range` is 'week' (7 days) or 'month' (30 days); there is no year range.
 * stayFit comes from the same day model as Stay Fit itself, so the widget and
 * the page can never disagree.
 */
export function phoneWidgetSummary({ uid, day, st = null, tz = CONFIG.tz, range = 'week', settings = null } = {}) {
  const w = widgetSummary({ uid, day, st, tz })
  const days = (range === 'month' ? w.month : w.week).days
  const heatmap = days.map(d => ({
    date: d.day, level: levelOf(d), trainings: d.trainings, trainingMin: d.trainingMin || 0
  }))
  let stayFit = { intakeKcal: 0, burnKcal: 0, deficitKcal: 0, targetKcal: null, proteinG: 0 }
  try {
    // The token fetch runs without a session, so the core document (st) is often
    // empty: the day model's weight then comes only from daily rows up to the
    // day, and a day without one reads burn 0. Seed the weight history from
    // this module's own daily rows so the burn is right in both paths; a real
    // core document still wins inside weightFor by recency.
    const withWeights = st && Array.isArray(st.bodyweight) && st.bodyweight.length ? st
      : { ...(st || {}), bodyweight: dailyRows(uid, addDays(day, -400), day)
          .filter(r => Number(r.weight_kg) > 0).map(r => ({ d: r.day, w: Number(r.weight_kg) })) }
    const s = nutritionSummary({ uid, day, st: withWeights, tz })
    stayFit = {
      intakeKcal: Math.round(Number(s?.totals?.kcal ?? s?.intake) || 0),
      burnKcal: Math.round(Number(s?.consumption) || 0),
      // nutritionSummary reports deficit as the gauge object {value, clamped, pct,
      // tone}; Number(object) is NaN, which read the widget's deficit as 0.
      deficitKcal: Math.round(Number(s?.deficit?.value ?? s?.deficit) || 0),
      targetKcal: s?.target?.kcal != null ? Math.round(Number(s.target.kcal)) : null,
      proteinG: Math.round((Number(s?.totals?.protein_g) || 0) * 10) / 10
    }
  } catch { /* Stay Fit numbers stay at the zero shape; the widget shows 0 rather than failing */ }
  return {
    range: range === 'month' ? 'month' : 'week',
    day,
    generatedAt: nowIso(),
    heatmap,
    streakWeeks: streakWeeksOf(uid, day, tz, st),
    trainings: heatmap.reduce((n, d) => n + (d.trainings || 0), 0),
    stayFit,
    health: latestHealth(uid, day),
    settings
  }
}
