/* The KI-Daten-Snapshot: everything the app already knows about the person, gathered in one
 * place so the program generator does not have to ask for what is stored anyway.
 *
 * Read only: the core document is asked through core.js (never written), the module's own
 * tables supply the vitals and settings. The result is what the studio's step 1 lists as a
 * checklist ("Diese Daten hat die KI geladen") and what goes into the prompt. It is aggregate
 * data: no name, e-mail or account id is part of it. */
import { all, get } from '../db.js'
import { CONFIG } from '../config.js'
import { addDays, dayIn } from '../util/time.js'
import { latestWeight, profileOf } from '../core.js'
import { dailyRows } from '../health/metrics.js'
import { strengthSessions } from '../health/strength.js'
import { getSettings, intakeByDay } from './store.js'
import { bmiOf, pickFigureType, estimateTdee, normaliseOnboarding } from './onboarding.js'

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const round = (v, d = 1) => (v == null ? null : Math.round(Number(v) * 10 ** d) / 10 ** d)
const avg = list => {
  const v = list.map(num).filter(x => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const sum = list => list.reduce((a, b) => a + (num(b) || 0), 0)

function windowAvg(rows, key) {
  return round(avg(rows.map(r => r[key])))
}

/** Latest core body measurements (canonical cm) by builtin key, plus the arm/leg average. */
export function measurementsOf(st) {
  const list = Array.isArray(st?.measurements) ? st.measurements : []
  const latest = {}
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i]
    for (const key of ['waist', 'chest', 'abdomen', 'hips', 'neck', 'upperArmLeft', 'upperArmRight', 'thighLeft', 'thighRight']) {
      if (latest[key] == null && num(e?.[key]) > 0) latest[key] = num(e[key])
    }
  }
  const arm = avg([latest.upperArmLeft, latest.upperArmRight])
  const leg = avg([latest.thighLeft, latest.thighRight])
  return {
    bellyCm: latest.waist ?? latest.abdomen ?? null,
    chestCm: latest.chest ?? null,
    armCm: round(arm),
    legCm: round(leg),
    hipsCm: latest.hips ?? null,
    neckCm: latest.neck ?? null
  }
}

/** Average daily steps over the window: the stored daily total, or the workouts' distance. */
function stepsOf(rows) {
  return round(avg(rows.map(r => r.steps)))
}

// Privacy first: the illness diary (and the medication chronicle) stay out of the AI context
// by default. `includeIllness` is the only way in (aggregated counts, no free text) and no
// route passes it; a future caller may only do so behind an explicit user opt-in.
export function buildAiContext({ uid, st = null, today = dayIn(Date.now(), CONFIG.tz), tz = CONFIG.tz, includeIllness = false } = {}) {
  const from30 = addDays(today, -29)
  const from7 = addDays(today, -6)
  const daily30 = dailyRows(uid, from30, today)
  const daily7 = dailyRows(uid, from7, today)
  const profile = profileOf(st)
  const stored = get('SELECT * FROM profiles WHERE uid = ?', uid) || {}
  const weight = latestWeight(st)
  const weightKg = weight?.w ?? avg(daily30.map(r => r.weight_kg))
  const settings = getSettings(uid)

  const hrv = all(`SELECT day, AVG(value) AS value FROM samples WHERE uid = ? AND metric = 'hrv' AND day BETWEEN ? AND ? GROUP BY day`, uid, from30, today)
  const hrv7 = hrv.filter(r => r.day >= from7)

  const sleep30 = daily30.map(r => r.sleep_min).filter(v => num(v) > 0)
  const deep = sum(daily30.map(r => r.sleep_deep)), rem = sum(daily30.map(r => r.sleep_rem)), sleepSum = sum(daily30.map(r => r.sleep_min))
  const temps = daily30.map(r => num(r.skin_temp_c)).filter(v => v != null)

  const strength = strengthSessions(st, from30, today)
  const routines = Array.isArray(st?.routines) ? st.routines : []
  const workouts = Array.isArray(st?.workouts) ? st.workouts : []
  const last30 = workouts.filter(w => typeof w?.d === 'string' && w.d >= from30 && w.d <= today)
  const volume = strength.reduce((a, s) => a + (s.volumeKg || 0), 0)

  const illness = includeIllness
    ? all('SELECT day, symptoms FROM illness_days WHERE uid = ? AND day BETWEEN ? AND ? ORDER BY day', uid, from30, today)
      .map(r => ({ day: r.day, symptoms: (() => { try { const v = JSON.parse(r.symptoms || '[]'); return Array.isArray(v) ? v : [] } catch { return [] } })() }))
    : []
  const symptomCounts = {}
  for (const d of illness) for (const s of d.symptoms) symptomCounts[s] = (symptomCounts[s] || 0) + 1

  const intake = intakeByDay(uid, from30, today)
  const measured = daily30.map(r => num(r.active_kcal)).filter(v => v != null)
  const age = profile.birthYear ? new Date().getFullYear() - profile.birthYear : (num(stored.birth_year) ? new Date().getFullYear() - num(stored.birth_year) : null)
  const sex = profile.sex || stored.sex || null
  const heightCm = profile.heightCm || num(stored.height_cm) || null
  const bmi = bmiOf(weightKg, heightCm)
  const figure = pickFigureType({ sex: sex || 'male', bmi, bellyCm: measurementsOf(st).bellyCm })
  const energy = estimateTdee({ sex, age, heightCm, weightKg, profession: 'mixed' })

  const health = {
    days: daily30.length,
    restingHr: { week: windowAvg(daily7, 'resting_hr'), month: windowAvg(daily30, 'resting_hr') },
    heartRate: { week: windowAvg(daily7, 'hr_avg'), month: windowAvg(daily30, 'hr_avg') },
    hrvMs: { week: round(avg(hrv7.map(r => r.value))), month: round(avg(hrv.map(r => r.value))) },
    sleepHours: { week: round(avg(daily7.map(r => r.sleep_min)) / 60), month: round(avg(daily30.map(r => r.sleep_min)) / 60) },
    sleepDeepShare: sleepSum > 0 ? round((deep / sleepSum) * 100) : null,
    sleepRemShare: sleepSum > 0 ? round((rem / sleepSum) * 100) : null,
    bpSys: { week: windowAvg(daily7, 'bp_sys'), month: windowAvg(daily30, 'bp_sys') },
    bpDia: { week: windowAvg(daily7, 'bp_dia'), month: windowAvg(daily30, 'bp_dia') },
    spo2: { week: windowAvg(daily7, 'spo2_avg'), month: windowAvg(daily30, 'spo2_avg') },
    skinTempC: windowAvg(daily30, 'skin_temp_c'),
    tempDeltaC: temps.length >= 3 ? round(temps[temps.length - 1] - avg(temps)) : null,
    steps: { week: round(avg(daily7.map(r => r.steps))), month: stepsOf(daily30) },
    stress: { week: windowAvg(daily7, 'stress_avg'), month: windowAvg(daily30, 'stress_avg') },
    ...(includeIllness ? { illnessDays: illness.length, symptoms: symptomCounts } : {}),
    sleepGoalMin: stored.sleep_goal_min ?? null
  }

  const training = {
    workouts30: last30.length || strength.length,
    routines: routines.map(r => ({ name: String(r?.name || 'Routine'), exercises: Array.isArray(r?.ex) ? r.ex.length : 0 })),
    strengthSessions: strength.length,
    volumeKg: Math.round(volume),
    avgMinutes: strength.length ? Math.round(avg(strength.map(s => s.durationMin)) || 0) : null,
    lastWorkoutDay: last30.map(w => w.d).sort().at(-1) || null,
    ownActivities: st?.activities && typeof st.activities === 'object'
      ? Object.values(st.activities).filter(a => a && typeof a.d === 'string' && a.d >= from30 && a.d <= today).length : 0
  }

  const nutrition = {
    exclusions: settings.exclusions,
    preferredProteins: settings.preferredProteins,
    avgIntakeKcal: Math.round(avg(intake.map(r => r.kcal)) || 0) || null,
    loggedDays: intake.length,
    kcalTarget: settings.kcalTarget,
    proteinTargetG: settings.proteinTargetG
  }

  const body = {
    sex, age, heightCm, weightKg: round(weightKg), targetWeightKg: num(st?.targetW) ?? num(stored.target_weight_kg),
    bmi, figureType: figure?.id || null, figureLabel: figure?.label || null,
    measurements: measurementsFromCore(st),
    bmr: energy?.bmr ?? null, tdee: energy?.tdee ?? null
  }

  // The work day from the core document (lib/dayflow.js writes it): the studio shows it, the
  // rules place training in the free time and the prompt says which days are workdays.
  const rawSchedule = st?.schedule && typeof st.schedule === 'object' ? st.schedule : null
  const schedule = rawSchedule ? {
    employment: rawSchedule.employment === 'work' ? 'work' : 'none',
    activity: ['computer', 'mixed', 'physical'].includes(rawSchedule.activity) ? rawSchedule.activity : 'mixed',
    wake: rawSchedule.wake || null,
    sleep: rawSchedule.sleep || null,
    leave: rawSchedule.leave || null,
    workStart: rawSchedule.workStart || null,
    workEnd: rawSchedule.workEnd || null,
    home: rawSchedule.home || null,
    lunchFrom: rawSchedule.lunchFrom || null,
    lunchTo: rawSchedule.lunchTo || null,
    workdays: Array.isArray(rawSchedule.workdays) ? rawSchedule.workdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : []
  } : null

  const checklist = [
    { id: 'body', label: 'Gewicht & Umfänge', ok: !!(body.weightKg || body.measurements.bellyCm), detail: `${body.weightKg ? body.weightKg + ' kg' : 'kein Gewicht'}${body.measurements.bellyCm ? ` · Bauch ${body.measurements.bellyCm} cm` : ''}` },
    { id: 'vitals', label: 'Puls, Blutdruck & Temperatur', ok: health.restingHr.month != null || health.bpSys.month != null || health.skinTempC != null, detail: `${health.restingHr.month != null ? 'Ruhepuls ' + health.restingHr.month + ' bpm' : 'kein Ruhepuls'}${health.bpSys.month != null ? ` · ${Math.round(health.bpSys.month)}/${Math.round(health.bpDia.month)} mmHg` : ''}` },
    { id: 'sleep', label: 'Schlaf & Schritte', ok: health.sleepHours.month != null || health.steps.month != null, detail: `${health.sleepHours.month != null ? health.sleepHours.month + ' h Schlaf' : 'kein Schlaf'}${health.steps.month != null ? ` · ${health.steps.month} Schritte` : ''}` },
    { id: 'training', label: 'Trainings-Historie', ok: training.workouts30 > 0 || training.routines.length > 0, detail: `${training.workouts30} Workouts · ${training.routines.length} Routinen` },
    { id: 'flow', label: 'Tagesablauf & Kalender', ok: !!schedule, detail: !schedule ? 'kein Tagesablauf hinterlegt' : schedule.employment === 'work' ? `Arbeit ${schedule.workStart || '?'}–${schedule.workEnd || '?'}` : 'ganzer Tag frei' },
    { id: 'food', label: 'Allergien & Ernährung', ok: true, detail: nutrition.exclusions.length ? `${nutrition.exclusions.length} Ausschlüsse` : 'keine Ausschlüsse' }
  ]

  return {
    day: today,
    generatedAt: new Date().toISOString(),
    body,
    health,
    training,
    nutrition,
    schedule,
    checklist,
    source: { core: !!st, module: true }
  }
}

/* Measurements from the core, kept named as the studio shows them. */
function measurementsFromCore(st) {
  const m = measurementsOf(st)
  return { bellyCm: round(m.bellyCm), chestCm: round(m.chestCm), armCm: round(m.armCm), legCm: round(m.legCm) }
}

/** The choices the studio sends along with the snapshot. */
export function normaliseProgramChoices(raw = {}) {
  const base = normaliseOnboarding(raw)
  const sportLevel = ['none', 'beginner', 'active'].includes(raw.sportLevel) ? raw.sportLevel
    : base.mobility === 'athletic' ? 'active' : 'beginner'
  const mode = ['both', 'training', 'nutrition'].includes(raw.mode) ? raw.mode : 'both'
  const customExclusions = Array.isArray(raw.customExclusions)
    ? [...new Set(raw.customExclusions.map(x => String(x).trim().slice(0, 40)).filter(Boolean))].slice(0, 30)
    : []
  return { ...base, sportLevel, mode, customExclusions }
}
