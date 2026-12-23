/* Health planning storage: personal tasks with tickable time slots, daily
 * goals, the illness diary and doctor reports. Slot times are derived by the
 * UI from rhythm + time window (see taskSlotsForDay there); this module only
 * persists tasks, their checks and the diary rows, scoped per account. */
import { all, get, run, nowIso } from '../db.js'
import { dayIn, dayStartIso, addDays } from '../util/time.js'
import { strengthSessions } from './strength.js'
import { CONFIG } from '../config.js'

const bad = msg => {
  const err = new Error(msg)
  err.status = 400
  return err
}

export const TASK_KINDS = ['medication', 'water', 'bp', 'training', 'relax']
const RHYTHMS = ['daily', 'weekly', 'monthly']
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

const intIn = (value, min, max, label) => {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min || n > max) throw bad(`${label} is out of range`)
  return Math.round(n)
}

export function parseTaskInput(body = {}) {
  const kind = String(body.kind || '')
  if (!TASK_KINDS.includes(kind)) throw bad('unknown task kind')
  const title = String(body.title || '').trim().slice(0, 80)
  if (!title) throw bad('title is required')
  const rhythm = String(body.rhythm || 'daily')
  if (!RHYTHMS.includes(rhythm)) throw bad('unknown rhythm')
  const startTime = String(body.startTime || body.start_time || '08:00')
  const endTime = String(body.endTime || body.end_time || '22:00')
  if (!TIME_RE.test(startTime) || !TIME_RE.test(endTime)) throw bad('start and end must be HH:MM times')
  const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  if (toMin(endTime) < toMin(startTime)) throw bad('end time is before start time')
  let weekdays = []
  if (Array.isArray(body.weekdays)) {
    weekdays = [...new Set(body.weekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))]
  }
  const intervalHours = [0, 2, 3, 4, 5, 6].includes(Number(body.intervalHours ?? body.interval_hours))
    ? Number(body.intervalHours ?? body.interval_hours) : 0
  const amountRaw = Number(body.amount)
  return {
    kind,
    title,
    details: String(body.details || '').trim().slice(0, 500),
    rhythm,
    perDay: intIn(body.perDay ?? body.per_day ?? 1, 1, 8, 'per day'),
    weekdays,
    perMonth: intIn(body.perMonth ?? body.per_month ?? 1, 1, 4, 'per month'),
    startTime,
    endTime,
    intervalHours,
    amount: Number.isFinite(amountRaw) && amountRaw !== 0 ? amountRaw : null,
    unit: String(body.unit || '').trim().slice(0, 20)
  }
}

const shapeTask = row => ({ ...row, weekdays: JSON.parse(row.weekdays || '[]') })

export function listTasks(uid, day) {
  const rows = all('SELECT * FROM health_tasks WHERE uid = ? ORDER BY id', uid).map(shapeTask)
  if (!day) return rows
  const checks = all('SELECT task_id, slot, done_at FROM health_task_checks WHERE uid = ? AND day = ?', uid, day)
  const byTask = new Map()
  for (const c of checks) {
    if (!byTask.has(c.task_id)) byTask.set(c.task_id, {})
    byTask.get(c.task_id)[c.slot] = c.done_at
  }
  return rows.map(t => ({ ...t, checks: byTask.get(t.id) || {} }))
}

export function createTask(uid, body) {
  const v = parseTaskInput(body)
  const res = run(`INSERT INTO health_tasks
      (uid, kind, title, details, rhythm, per_day, weekdays, per_month, start_time, end_time, interval_hours, amount, unit, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, v.kind, v.title, v.details, v.rhythm, v.perDay, JSON.stringify(v.weekdays), v.perMonth,
    v.startTime, v.endTime, v.intervalHours, v.amount, v.unit, nowIso(), nowIso())
  return shapeTask(get('SELECT * FROM health_tasks WHERE id = ?', Number(res.lastInsertRowid)))
}

export function updateTask(uid, id, body) {
  const existing = get('SELECT id FROM health_tasks WHERE id = ? AND uid = ?', id, uid)
  if (!existing) return null
  const v = parseTaskInput(body)
  run(`UPDATE health_tasks SET kind = ?, title = ?, details = ?, rhythm = ?, per_day = ?,
      weekdays = ?, per_month = ?, start_time = ?, end_time = ?, interval_hours = ?, amount = ?, unit = ?, updated_at = ?
      WHERE id = ? AND uid = ?`,
  v.kind, v.title, v.details, v.rhythm, v.perDay, JSON.stringify(v.weekdays), v.perMonth,
    v.startTime, v.endTime, v.intervalHours, v.amount, v.unit, nowIso(), id, uid)
  return shapeTask(get('SELECT * FROM health_tasks WHERE id = ?', id))
}

export function deleteTask(uid, id) {
  const existing = get('SELECT id FROM health_tasks WHERE id = ? AND uid = ?', id, uid)
  if (!existing) return false
  run('DELETE FROM health_task_checks WHERE task_id = ? AND uid = ?', id, uid)
  run('DELETE FROM health_tasks WHERE id = ? AND uid = ?', id, uid)
  return true
}

export function setTaskCheck(uid, taskId, day, slot, done) {
  if (!DAY_RE.test(String(day || ''))) throw bad('day must be YYYY-MM-DD')
  if (!TIME_RE.test(String(slot || ''))) throw bad('slot must be HH:MM')
  const task = get('SELECT id FROM health_tasks WHERE id = ? AND uid = ?', taskId, uid)
  if (!task) return null
  if (done) {
    run(`INSERT INTO health_task_checks (uid, task_id, day, slot, done_at) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (uid, task_id, day, slot) DO UPDATE SET done_at = excluded.done_at`,
    uid, taskId, day, slot, nowIso())
  } else {
    run('DELETE FROM health_task_checks WHERE uid = ? AND task_id = ? AND day = ? AND slot = ?', uid, taskId, day, slot)
  }
  return { taskId, day, slot, done: !!done }
}

const GOAL_COLUMNS = [
  ['stepsDaily', 'steps_goal_daily', 0, 50000],
  ['stepsMonthly', 'steps_goal_monthly', 0, 1000000],
  ['trainingMinutes', 'training_minutes_goal', 0, 600],
  ['waterMl', 'water_goal_ml', 0, 10000],
  ['caloriesKcal', 'calories_goal_kcal', 0, 10000],
  ['standingHours', 'standing_hours_goal', 0, 24]
]

function ensureProfileRow(uid) {
  if (!get('SELECT uid FROM profiles WHERE uid = ?', uid)) {
    run('INSERT INTO profiles (uid, focus, created_at, updated_at) VALUES (?, ?, ?, ?)',
      uid, 'maintain', nowIso(), nowIso())
  }
}

const parseMeasureDays = raw => {
  if (!raw) return null
  try {
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter(v => Number.isInteger(v) && v >= 0 && v <= 6) : null
  } catch { return null }
}

export function getHealthGoals(uid) {
  ensureProfileRow(uid)
  const row = get('SELECT * FROM profiles WHERE uid = ?', uid)
  const out = {}
  for (const [key, col] of GOAL_COLUMNS) out[key] = row[col] ?? null
  out.bpDays = parseMeasureDays(row.bp_days)
  out.weightDays = parseMeasureDays(row.weight_days)
  return out
}

export function saveHealthGoals(uid, body = {}) {
  ensureProfileRow(uid)
  const sets = []
  const values = []
  for (const [key, col] of [['bpDays', 'bp_days'], ['weightDays', 'weight_days']]) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue
    const raw = body[key]
    const days = raw == null || raw === '' ? null
      : (Array.isArray(raw) ? raw.filter(v => Number.isInteger(v) && v >= 0 && v <= 6) : null)
    if (raw != null && raw !== '' && !Array.isArray(raw)) throw bad(`${key} must be a day list`)
    sets.push(`${col} = ?`)
    values.push(days && days.length ? JSON.stringify([...new Set(days)].sort()) : null)
  }
  for (const [key, col, min, max] of GOAL_COLUMNS) {
    if (!Object.prototype.hasOwnProperty.call(body, key)) continue
    const raw = body[key]
    if (raw === null || raw === '' || raw === 0) {
      sets.push(`${col} = NULL`)
      continue
    }
    sets.push(`${col} = ?`)
    values.push(intIn(raw, min === 0 ? 1 : min, max, key))
  }
  if (sets.length) run(`UPDATE profiles SET ${sets.join(', ')}, updated_at = ? WHERE uid = ?`, ...values, nowIso(), uid)
  return getHealthGoals(uid)
}

export function listIllnessDays(uid) {
  return all('SELECT * FROM illness_days WHERE uid = ? AND deleted_at IS NULL ORDER BY day DESC', uid)
    .map(r => ({ ...r, symptoms: JSON.parse(r.symptoms || '[]') }))
}

export function upsertIllnessDay(uid, body = {}) {
  const day = String(body.day || '')
  if (!DAY_RE.test(day)) throw bad('day must be YYYY-MM-DD')
  const symptoms = Array.isArray(body.symptoms)
    ? body.symptoms.map(s => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 20) : []
  const cause = String(body.cause || '').trim().slice(0, 500)
  const meds = String(body.meds || '').trim().slice(0, 500)
  const notes = String(body.notes || '').trim().slice(0, 500)
  const kind = String(body.kind || '').trim().slice(0, 60)
  const painRaw = body.pain == null || body.pain === '' ? null : Math.round(Number(body.pain))
  if (painRaw != null && !(painRaw >= 1 && painRaw <= 10)) throw bad('pain must be between 1 and 10')
  const durRaw = Math.round(Number(body.durationDays ?? body.duration_days))
  const durationDays = Number.isFinite(durRaw) && durRaw >= 1 ? Math.min(365, durRaw) : 1
  run(`INSERT INTO illness_days (uid, day, symptoms, cause, meds, notes, kind, pain, duration_days, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (uid, day) DO UPDATE SET symptoms = excluded.symptoms, cause = excluded.cause,
        meds = excluded.meds, notes = excluded.notes, kind = excluded.kind, pain = excluded.pain,
        duration_days = excluded.duration_days, updated_at = excluded.updated_at`,
  uid, day, JSON.stringify(symptoms), cause, meds, notes, kind, painRaw, durationDays, nowIso(), nowIso())
  const row = get('SELECT * FROM illness_days WHERE uid = ? AND day = ?', uid, day)
  return { ...row, symptoms: JSON.parse(row.symptoms || '[]') }
}

export function deleteIllnessDay(uid, id) {
  const res = run('DELETE FROM illness_days WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

/* The medication chronicle: name, dose, time/frequency, period and a note per medication.
 * Dose and schedule are free text on purpose ("10 mg", "08:00 morgens"); the frequency is the
 * coarse rhythm. An empty start/end day means open-ended. Like the illness diary this is
 * module-only data and stays out of every AI payload (nutrition/context.js). */
export const MED_FREQUENCIES = ['daily', 'weekly', 'monthly', 'as_needed', '1x', '2x', '3x', '6x']
export const MED_KINDS = ['supplement', 'standard', 'important', 'once']

export function parseMedicationInput(body = {}) {
  const name = String(body.name || '').trim().slice(0, 100)
  if (!name) throw bad('medication name is required')
  const frequency = String(body.frequency || 'daily')
  if (!MED_FREQUENCIES.includes(frequency)) throw bad('unknown frequency')
  const day = (v, label) => {
    const s = String(v || '').trim()
    if (s && !DAY_RE.test(s)) throw bad(`${label} must be YYYY-MM-DD`)
    return s
  }
  const startDay = day(body.startDay ?? body.start_day, 'start day')
  const endDay = day(body.endDay ?? body.end_day, 'end day')
  if (startDay && endDay && endDay < startDay) throw bad('end day is before start day')
  const kind = String(body.kind || '').trim()
  if (kind && !MED_KINDS.includes(kind)) throw bad('unknown kind')
  return {
    name,
    kind,
    dose: String(body.dose || '').trim().slice(0, 60),
    schedule: String(body.schedule || '').trim().slice(0, 80),
    frequency,
    startDay,
    endDay,
    notes: String(body.notes || '').trim().slice(0, 500),
    active: body.active === false || body.active === 0 || body.active === '0' ? 0 : 1
  }
}

const shapeMedication = row => row ? { ...row, active: !!row.active } : null

export function listMedications(uid) {
  return all('SELECT * FROM medications WHERE uid = ? AND deleted_at IS NULL ORDER BY active DESC, name COLLATE NOCASE, id', uid).map(shapeMedication)
}

export function createMedication(uid, body) {
  const v = parseMedicationInput(body)
  const res = run(`INSERT INTO medications
      (uid, name, kind, dose, schedule, frequency, start_day, end_day, notes, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, v.name, v.kind, v.dose, v.schedule, v.frequency, v.startDay, v.endDay, v.notes, v.active, nowIso(), nowIso())
  return shapeMedication(get('SELECT * FROM medications WHERE id = ?', Number(res.lastInsertRowid)))
}

export function updateMedication(uid, id, body) {
  if (!get('SELECT id FROM medications WHERE id = ? AND uid = ?', id, uid)) return null
  const v = parseMedicationInput(body)
  run(`UPDATE medications SET name = ?, kind = ?, dose = ?, schedule = ?, frequency = ?, start_day = ?,
      end_day = ?, notes = ?, active = ?, updated_at = ? WHERE id = ? AND uid = ?`,
  v.name, v.kind, v.dose, v.schedule, v.frequency, v.startDay, v.endDay, v.notes, v.active, nowIso(), id, uid)
  return shapeMedication(get('SELECT * FROM medications WHERE id = ?', id))
}

export function deleteMedication(uid, id) {
  const res = run('DELETE FROM medications WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

/** The doctor-appointment summary over the last 7/14/30 days: illness days in the window,
 * medications active in it (period overlaps the window), and window averages of the daily
 * vitals (sleep, resting/average heart rate, SpO2, steps). Averages skip days without data. */
export function doctorSummary(uid, daysRaw, today) {
  const days = Number(daysRaw)
  if (![7, 14, 30].includes(days)) throw bad('days must be 7, 14 or 30')
  const to = String(today || '')
  if (!DAY_RE.test(to)) throw bad('today must be YYYY-MM-DD')
  const from = addDays(to, -(days - 1))
  const illness = listIllnessDays(uid)
    .filter(d => d.day >= from && d.day <= to)
    .map(d => ({ day: d.day, symptoms: d.symptoms, cause: d.cause, meds: d.meds, notes: d.notes }))
  const medications = all(`SELECT * FROM medications WHERE uid = ? AND active = 1 AND deleted_at IS NULL
      AND (start_day = '' OR start_day <= ?) AND (end_day = '' OR end_day >= ?)
      ORDER BY name COLLATE NOCASE`, uid, to, from).map(shapeMedication)
  const rows = all('SELECT * FROM daily_metrics WHERE uid = ? AND day BETWEEN ? AND ?', uid, from, to)
  const avgOf = col => {
    const vs = rows.filter(r => r[col] != null).map(r => Number(r[col])).filter(v => Number.isFinite(v))
    return vs.length ? Math.round(vs.reduce((a, b) => a + b, 0) / vs.length * 10) / 10 : null
  }
  return {
    days, from, to, illness, medications,
    vitals: {
      sleepAvgMin: avgOf('sleep_min'),
      restingHrAvg: avgOf('resting_hr'),
      hrAvg: avgOf('hr_avg'),
      spo2Avg: avgOf('spo2_avg'),
      stepsAvg: avgOf('steps'),
      daysWithData: rows.filter(r => r.sleep_min != null || r.steps != null || r.hr_avg != null).length
    }
  }
}

export function listDoctorReports(uid) {
  return all('SELECT * FROM doctor_reports WHERE uid = ? ORDER BY day DESC, id DESC', uid)
}

export function createDoctorReport(uid, body = {}) {
  const day = String(body.day || '')
  if (!DAY_RE.test(day)) throw bad('day must be YYYY-MM-DD')
  const doctor = String(body.doctor || '').trim().slice(0, 100)
  if (!doctor) throw bad('doctor is required')
  const res = run(`INSERT INTO doctor_reports (uid, day, doctor, specialty, findings, recommendation, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
  uid, day, doctor, String(body.specialty || '').trim().slice(0, 100),
    String(body.findings || '').trim().slice(0, 2000), String(body.recommendation || '').trim().slice(0, 2000), nowIso())
  return get('SELECT * FROM doctor_reports WHERE id = ?', Number(res.lastInsertRowid))
}

export function deleteDoctorReport(uid, id) {
  const res = run('DELETE FROM doctor_reports WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

/** How many of the planned task slots in a range were ticked, plus the water total. Slots are
 *  what the task's rhythm asks for: per_day * days for daily, the matching weekdays for weekly,
 *  per_month * months for monthly. A task with no weekday list counts as once a week. */
export function taskStats(uid, from, to) {
  if (!DAY_RE.test(String(from || '')) || !DAY_RE.test(String(to || '')) || to < from) {
    throw bad('from and to must be YYYY-MM-DD, from before to')
  }
  const tasks = all('SELECT * FROM health_tasks WHERE uid = ?', uid).map(shapeTask)
  const days = Math.max(1, Math.round((Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / 86400000) + 1)
  let planned = 0
  for (const task of tasks) {
    const perDay = Math.max(1, Number(task.per_day) || 1)
    const perMonth = Math.max(1, Number(task.per_month) || 1)
    if (task.rhythm === 'weekly') {
      if (!task.weekdays.length) { planned += perDay * Math.max(1, Math.round(days / 7)); continue }
      let matching = 0
      for (let i = 0; i < days; i++) {
        const d = new Date(from + 'T12:00:00Z')
        d.setUTCDate(d.getUTCDate() + i)
        if (task.weekdays.includes(d.getUTCDay())) matching++
      }
      planned += perDay * matching
    } else if (task.rhythm === 'monthly') {
      planned += perMonth * Math.max(1, Math.ceil(days / 30))
    } else {
      planned += perDay * days
    }
  }
  const done = Number(get('SELECT COUNT(*) AS n FROM health_task_checks WHERE uid = ? AND day BETWEEN ? AND ?', uid, from, to)?.n) || 0
  const waterMl = Math.round(Number(get('SELECT SUM(water_ml) AS ml FROM daily_metrics WHERE uid = ? AND day BETWEEN ? AND ?', uid, from, to)?.ml) || 0)
  return {
    from, to, days, tasks: tasks.length, planned, done, waterMl,
    pct: planned > 0 ? Math.min(100, Math.round((done / planned) * 100)) : null
  }
}

/** Per-day category flags for one calendar month (the clover calendar):
 *  sleep = a sleep total that day, train = imported workout or openGym
 *  strength session, nutrition = intake recorded, relax = breathing session
 *  practised or a relax task ticked. */
export function monthSummary(uid, month, coreState, tz = CONFIG.tz) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw bad('month must be YYYY-MM')
  const first = `${month}-01`
  const [y, m] = month.split('-').map(Number)
  const next = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}`
  const last = addDays(`${next}-01`, -1)
  const days = {}
  const mark = (day, key) => {
    if (!day || !day.startsWith(month)) return
    if (!days[day]) days[day] = { sleep: false, train: false, nutrition: false, relax: false }
    days[day][key] = true
  }
  for (const r of all('SELECT day, sleep_min, kcal_in FROM daily_metrics WHERE uid = ? AND day BETWEEN ? AND ?', uid, first, last)) {
    if (Number(r.sleep_min) > 0) mark(r.day, 'sleep')
    if (Number(r.kcal_in) > 0) mark(r.day, 'nutrition')
  }
  for (const r of all('SELECT DISTINCT day FROM meals WHERE uid = ? AND day BETWEEN ? AND ?', uid, first, last)) {
    mark(r.day, 'nutrition')
  }
  const fromIso = dayStartIso(first, tz)
  const toIso = dayStartIso(addDays(last, 1), tz)
  for (const w of all('SELECT start_at FROM workouts WHERE uid = ? AND start_at >= ? AND start_at < ?', uid, fromIso, toIso)) {
    mark(dayIn(Date.parse(w.start_at), tz), 'train')
  }
  for (const s of strengthSessions(coreState, first, last)) mark(s.day, 'train')
  for (const s of all("SELECT started_at FROM breathing_sessions WHERE uid = ? AND started_at >= ? AND started_at < ?",
    uid, fromIso, toIso)) {
    mark(dayIn(Date.parse(s.started_at), tz), 'relax')
  }
  for (const c of all(`SELECT c.day FROM health_task_checks c
       JOIN health_tasks t ON t.id = c.task_id AND t.uid = c.uid
       WHERE c.uid = ? AND c.day BETWEEN ? AND ? AND t.kind = 'relax'`, uid, first, last)) {
    mark(c.day, 'relax')
  }
  return { month, days }
}
