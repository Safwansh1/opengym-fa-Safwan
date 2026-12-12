/* The privacy shield in front of the AI: buildAnonymizedStatsPayload turns health statistics
 * into the ONLY object the model ever sees. It is an allowlist: every field is computed or
 * copied one by one and the input object is never spread, so a name, e-mail, account id, birth
 * date or free note cannot leak even if the caller passes one in.
 *
 * Symptoms are kept only when they are one of the app's own fixed labels: a symptom string a
 * user typed themselves could contain anything, so unknown ones are dropped. */

export const KNOWN_SYMPTOMS = [
  'Übelkeit / Erbrechen', 'Fieber', 'Kopfschmerzen', 'Halsschmerzen', 'Erschöpfung',
  'Magen-Darm', 'Husten', 'Schnupfen', 'Gliederschmerzen'
]

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const round = (v, d = 1) => (v == null ? null : Math.round(Number(v) * 10 ** d) / 10 ** d)
const avg = list => {
  const v = list.map(num).filter(x => x != null)
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
const clean = obj => Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== null && v !== undefined))

const ageGroup = age => {
  const a = num(age)
  if (a == null) return null
  if (a < 20) return '<20'
  const lo = Math.floor(a / 10) * 10
  return `${lo}-${lo + 9}`
}
const bmiBand = bmi => {
  if (bmi == null) return null
  if (bmi < 18.5) return '<18,5'
  if (bmi < 25) return '18,5-24,9'
  if (bmi < 30) return '25-29,9'
  if (bmi < 35) return '30-34,9'
  return '>=35'
}
const trendOf = values => {
  const v = values.map(num).filter(x => x != null)
  if (v.length < 4) return null
  const half = Math.floor(v.length / 2)
  const first = avg(v.slice(0, half))
  const last = avg(v.slice(-half))
  const delta = last - first
  const threshold = Math.max(2, Math.abs(first) * 0.05)
  return delta > threshold ? 'steigend' : delta < -threshold ? 'fallend' : 'stabil'
}

export function buildAnonymizedStatsPayload(stats = {}) {
  const s = stats && typeof stats === 'object' ? stats : {}
  const daily = Array.isArray(s.daily) ? s.daily : []
  const hrv = Array.isArray(s.hrv) ? s.hrv : []
  const series = Array.isArray(s.series) ? s.series : []
  const illness = Array.isArray(s.illness) ? s.illness : []
  const breathing = Array.isArray(s.breathing) ? s.breathing : []
  const height = num(s.heightCm)
  const weight = num(s.weightKg)
  const bmi = height > 0 && weight > 0 ? weight / ((height / 100) ** 2) : null

  const symptomCounts = {}
  for (const entry of illness) {
    const symptoms = Array.isArray(entry?.symptoms) ? entry.symptoms : []
    for (const symptom of symptoms) {
      if (!KNOWN_SYMPTOMS.includes(symptom)) continue
      symptomCounts[symptom] = (symptomCounts[symptom] || 0) + 1
    }
  }

  const sys = avg(daily.map(r => r?.bp_sys))
  const dia = avg(daily.map(r => r?.bp_dia))
  const temps = daily.map(r => num(r?.skin_temp_c)).filter(v => v != null)
  const tempBase = avg(temps)
  const tempDelta = temps.length ? avg(temps.map(v => v - tempBase)) : null
  const lastTemp = temps.length ? temps[temps.length - 1] : null
  const spo2 = daily.map(r => num(r?.spo2_avg)).filter(v => v != null)

  return clean({
    alterGruppe: ageGroup(s.age),
    geschlecht: s.sex === 'female' ? 'weiblich' : s.sex === 'male' ? 'männlich' : null,
    bmiBereich: bmiBand(round(bmi, 1)),
    avgSleepHours: round(avg(daily.map(r => r?.sleep_min)) == null ? null : avg(daily.map(r => r?.sleep_min)) / 60, 1),
    sleepGoalHours: num(s.sleepGoalMin) > 0 ? round(num(s.sleepGoalMin) / 60, 1) : null,
    restingHrTrend: trendOf(daily.map(r => r?.resting_hr)),
    avgRestingHr: round(avg(daily.map(r => r?.resting_hr))),
    hrvTrend: trendOf(hrv.map(p => p?.value)),
    avgHrv: round(avg(hrv.map(p => p?.value))),
    bpAvg: sys != null && dia != null ? `${Math.round(sys)}/${Math.round(dia)}` : null,
    tempDelta: lastTemp != null && tempBase != null ? round(lastTemp - tempBase, 1) : round(tempDelta, 1),
    spo2Min: spo2.length ? round(Math.min(...spo2), 1) : null,
    symptomCounts: Object.keys(symptomCounts).length ? symptomCounts : null,
    illnessDays: illness.length || null,
    workoutLoad: Math.round(avg(daily.map(r => (num(r?.active_kcal) || 0))) ?? 0) || null,
    calorieBalance: series.length ? round(avg(series.map(r => r?.deficit))) : null,
    avgStress: round(avg(daily.map(r => r?.stress_avg))),
    breathingMinutes: Math.round(breathing.reduce((a, b) => a + (num(b?.minutes) || 0), 0)) || null,
    tasksPct: num(s.tasksPct)
  })
}
