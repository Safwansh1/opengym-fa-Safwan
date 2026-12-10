/* Health Sync's CSV exports. Their column names move with the app version and the phone's
 * language, so the parser works from a wide alias table and a unit read from the header. A row
 * can carry many metrics at once (steps, sleep, resting pulse, ...), and a workout-shaped file
 * is recognised by an activity column or by duration plus distance.
 *
 * Anything it cannot place is not guessed at: parseHealthCsv returns kind 'unknown' with the
 * headers and the first rows, and the importer keeps that preview on the file, where the UI
 * shows it. That is how a new export format is diagnosed without losing data. */
import { parseCsv, normKey, toNumber } from '../util/csv.js'
import { parseDate, parseDurationSec, parseSleepMinutes, dayIn } from '../util/time.js'
import { sha1 } from '../util/hash.js'

const A = {
  datetime: ['starttime', 'startdatetime', 'datetime', 'date_time', 'timestamp', 'zeitpunkt', 'beginn', 'startzeit', 'start'],
  date: ['date', 'datum', 'day', 'tag'],
  time: ['time', 'zeit', 'uhrzeit'],
  end: ['endtime', 'enddatetime', 'end', 'ende', 'stoptime', 'stopzeit'],
  activity: ['activitytype', 'activity', 'sport', 'sportart', 'workouttype', 'trainingstyp', 'exercise', 'type'],
  duration: ['durationseconds', 'durationsec', 'duration', 'elapsedtime', 'totaltime', 'dauer', 'workoutduration', 'durationminutes', 'durationhours', 'totalduration'],
  distance: ['distancekm', 'distancemi', 'distancem', 'distance', 'distanz', 'totaldistance', 'strecke'],
  steps: ['steps', 'stepcount', 'schritte', 'schrittzahl', 'totalsteps'],
  active_kcal: ['activecalories', 'activeenergy', 'activekcal', 'activitycalories', 'caloriesburned', 'caloriesburnt', 'energyburned', 'energyexpenditure', 'aktivkalorien', 'kalorienverbrauch', 'verbrauchtecalories'],
  kcal_in: ['caloriesintake', 'caloriesin', 'calorieseaten', 'caloriesconsumed', 'consumedcalories', 'energyintake', 'energyconsumed', 'nutritioncalories', 'foodcalories', 'kalorienzufuhr', 'aufgenommeneKalorien'],
  kcal: ['calories', 'kalorien', 'energy', 'energie', 'kcal'],
  sleep: ['sleeptime', 'sleeptotal', 'sleep', 'schlaf', 'schlafdauer', 'sleepduration', 'totalsleep'],
  sleep_deep: ['deepsleep', 'sleepdeep', 'tiefschlaf'],
  sleep_rem: ['remsleep', 'sleeprem', 'remphase', 'rem'],
  sleep_light: ['lightsleep', 'sleeplight', 'leichtschlaf'],
  sleep_awake: ['sleepawake', 'awake', 'wachzeit', 'wach'],
  resting_hr: ['restingheartrate', 'restinghr', 'ruhepuls', 'ruheherzfrequenz', 'restingpulse'],
  heart_rate: ['averageheartrate', 'heartrateavg', 'avgheartrate', 'heartrate', 'avgpulse', 'pulse', 'puls', 'hr'],
  avg_hr: ['averageheartrate', 'heartrateavg', 'avgheartrate', 'avgpulse', 'durchschnittspuls'],
  max_hr: ['maximumheartrate', 'maxheartrate', 'maxpulse', 'maxpuls'],
  weight: ['weightkg', 'weightlb', 'weight', 'bodyweight', 'korpergewicht', 'gewicht'],
  bp: ['bloodpressure', 'blutdruck', 'bp'],
  bp_sys: ['systolicbp', 'systolic', 'systolisch', 'sys'],
  bp_dia: ['diastolicbp', 'diastolic', 'diastolisch', 'dia'],
  glucose: ['bloodglucose', 'blutzucker', 'bloodsugar', 'glucose', 'blutzuckerwert'],
  spo2: ['oxygensaturation', 'sauerstoffsattigung', 'sauerstoffsaturation', 'spo2', 'oxygen', 'o2', 'sauerstoff', 'saturation', 'blutsauerstoff', 'spo2wert'],
  respiration: ['respirationrate', 'breathingrate', 'atemfrequenz', 'respiration', 'atmung'],
  skin_temp: ['skintemperature', 'hauttemperatur', 'sleeptemperature', 'skintemp', 'temperaturedeviation', 'hauttemperaturwert'],
  water: ['waterintake', 'water', 'wasseraufnahme', 'wasser', 'hydration', 'trinken'],
  stress: ['stresslevel', 'stressscore', 'stress'],
  hrv: ['heartratevariability', 'hrvrmssd', 'hrv'],
  protein: ['proteing', 'protein', 'eiweiss'],
  carbs: ['carbohydrates', 'carbsg', 'carbs', 'kohlenhydrate'],
  fat: ['fatg', 'fat', 'fett'],
  elevation: ['elevationgain', 'totalascent', 'ascent', 'hohenmeter', 'climbed'],
  cadence: ['cadence', 'schrittfrequenz', 'stepsperminute']
}

const has = (key, word) => key.includes(word)
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function pick(parsed, aliases, exclude = -1) {
  for (const alias of aliases) {
    const exact = parsed.keys.indexOf(normKey(alias))
    if (exact >= 0 && exact !== exclude) return { i: exact, key: parsed.keys[exact], header: parsed.header[exact] || parsed.keys[exact] }
  }
  for (const alias of aliases) {
    const a = normKey(alias)
    if (a.length < 5) continue
    const at = parsed.keys.findIndex((k, i) => i !== exclude && k.includes(a))
    if (at >= 0) return { i: at, key: parsed.keys[at], header: parsed.header[at] || parsed.keys[at] }
  }
  return null
}

function valueOf(row, col) {
  return col ? row.byKey[col.key] : undefined
}

function dateOfRow(parsed, row, tz, direct, dateCol, timeCol) {
  if (direct) {
    const ms = parseDate(valueOf(row, direct), tz)
    if (ms != null) return ms
  }
  const d = valueOf(row, dateCol)
  const t = valueOf(row, timeCol)
  if (d && t) {
    const ms = parseDate(`${d} ${t}`, tz)
    if (ms != null) return ms
  }
  if (d) return parseDate(d, tz)
  return null
}

function distanceMeters(value, header = '') {
  const n = toNumber(value)
  if (n == null) return null
  const h = String(header).toLowerCase()
  if (/mile|\bmi\b/.test(h)) return n * 1609.344
  if (/\bkm\b|kilometer/.test(h)) return n * 1000
  if (/\bm\b|meter/.test(h)) return n
  // "Distance" with no unit is kilometre in every Health Sync export seen.
  return n * 1000
}

function weightKg(value, header = '') {
  const n = toNumber(value)
  if (n == null) return null
  return /lb|pound/i.test(String(header)) ? n / 2.2046226218 : n
}

function tempC(value, header = '') {
  const n = toNumber(value)
  if (n == null) return null
  return /f\b|fahrenheit/i.test(String(header)) ? (n - 32) * 5 / 9 : n
}

function waterMl(value, header = '') {
  const n = toNumber(value)
  if (n == null) return null
  return /\bl\b|liter|litre/i.test(String(header)) ? n * 1000 : n
}

function glucoseMmol(value) {
  const n = toNumber(value)
  if (n == null) return null
  return n > 35 ? n / 18.0182 : n
}

function spo2Percent(value) {
  const n = toNumber(value)
  if (n == null) return null
  return n > 0 && n <= 1 ? n * 100 : n
}

export function activityOf(text) {
  const s = String(text || '').toLowerCase()
  if (/run|lauf|jog|marathon|treadmill/.test(s)) return 'run'
  if (/walk|wander|hike|geh/.test(s)) return 'walk'
  if (/ride|bike|cycle|\brad\b|cycling|ebike/.test(s)) return 'ride'
  if (/swim|schwimm/.test(s)) return 'swim'
  if (/strength|kraft|weight|hantel|gym/.test(s)) return 'strength'
  return 'other'
}

function workoutExternalId(activity, startAt) {
  return `act-${activity}-${Math.floor(startAt / 60000)}`
}

export function parseHealthCsv(text, { tz = 'UTC', fileName = '', modifiedAt = null } = {}) {
  const parsed = parseCsv(text)
  if (!parsed.header.length) return { kind: 'unknown', samples: [], workouts: [], preview: 'empty file' }

  const datetime = pick(parsed, A.datetime)
  const date = pick(parsed, A.date)
  const time = pick(parsed, A.time)
  const end = pick(parsed, A.end)
  const activity = pick(parsed, A.activity)
  const duration = pick(parsed, A.duration)
  const distance = pick(parsed, A.distance)
  const steps = pick(parsed, A.steps)
  const sleep = pick(parsed, A.sleep)

  const cols = {
    resting_hr: pick(parsed, A.resting_hr),
    heart_rate: pick(parsed, A.heart_rate, pick(parsed, A.resting_hr)?.i ?? -1),
    sleep_deep: pick(parsed, A.sleep_deep), sleep_rem: pick(parsed, A.sleep_rem),
    sleep_light: pick(parsed, A.sleep_light), sleep_awake: pick(parsed, A.sleep_awake),
    avg_hr: pick(parsed, A.avg_hr), max_hr: pick(parsed, A.max_hr),
    weight: pick(parsed, A.weight), bp: pick(parsed, A.bp),
    bp_sys: pick(parsed, A.bp_sys), bp_dia: pick(parsed, A.bp_dia),
    glucose: pick(parsed, A.glucose), spo2: pick(parsed, A.spo2),
    respiration: pick(parsed, A.respiration), skin_temp: pick(parsed, A.skin_temp),
    water: pick(parsed, A.water), stress: pick(parsed, A.stress), hrv: pick(parsed, A.hrv),
    protein: pick(parsed, A.protein), carbs: pick(parsed, A.carbs), fat: pick(parsed, A.fat),
    active_kcal: pick(parsed, A.active_kcal), kcal_in: pick(parsed, A.kcal_in),
    kcal: pick(parsed, A.kcal), elevation: pick(parsed, A.elevation), cadence: pick(parsed, A.cadence)
  }

  const known = !!(steps || sleep || cols.resting_hr || cols.weight || cols.spo2 || cols.bp ||
    cols.bp_sys || cols.glucose || cols.skin_temp || cols.water || cols.stress || cols.respiration ||
    cols.hrv || cols.protein || cols.active_kcal || cols.kcal_in || datetime || date)

  const workoutish = !!(activity || (duration && distance && !steps && !sleep))
  if (!known && !workoutish) {
    const head = parsed.header.join(' | ')
    const first = parsed.rows.slice(0, 3).map(r => Object.values(r.raw).join(' | ')).join('\n')
    return { kind: 'unknown', samples: [], workouts: [], preview: `headers: ${head}\n${first}`.slice(0, 4000) }
  }

  const samples = []
  const workouts = []
  const warnings = []
  let skipped = 0

  for (const row of parsed.rows) {
    let startAt = dateOfRow(parsed, row, tz, datetime, date, time)
    if (startAt == null && modifiedAt != null) startAt = Number(modifiedAt)
    if (startAt == null) { skipped++; continue }
    const endAt = end ? parseDate(valueOf(row, end), tz) : null
    const day = dayIn(startAt, tz)
    const raw = row.raw

    if (workoutish) {
      const act = activityOf(valueOf(row, activity) || fileName)
      const durHint = duration ? duration.header : ''
      let durationS = duration ? parseDurationSec(valueOf(row, duration),
        /hour|stunde/i.test(durHint) ? 'hour' : /min/i.test(durHint) ? 'min' : /sec|sek/i.test(durHint) ? 'sec' : 'auto') : null
      if ((durationS == null || durationS <= 0) && endAt) durationS = Math.max(0, Math.round((endAt - startAt) / 1000))
      const distM = distance ? distanceMeters(valueOf(row, distance), distance.header) : null
      const kcal = cols.active_kcal ? toNumber(valueOf(row, cols.active_kcal)) : cols.kcal ? toNumber(valueOf(row, cols.kcal)) : null
      const avgHr = cols.avg_hr ? toNumber(valueOf(row, cols.avg_hr)) : cols.heart_rate ? toNumber(valueOf(row, cols.heart_rate)) : null
      const maxHr = cols.max_hr ? toNumber(valueOf(row, cols.max_hr)) : null
      const elev = cols.elevation ? toNumber(valueOf(row, cols.elevation)) : null
      const cad = cols.cadence ? toNumber(valueOf(row, cols.cadence)) : null
      const pace = durationS > 0 && distM > 0 ? durationS / (distM / 1000) : null
      workouts.push({
        externalId: workoutExternalId(act, startAt), activity: act,
        startAt, endAt: endAt || (durationS ? startAt + durationS * 1000 : null),
        durationS: num(durationS), distanceM: num(distM), calories: num(kcal),
        avgHr: num(avgHr), maxHr: num(maxHr), paceSPerKm: num(pace),
        cadence: num(cad), elevationGainM: num(elev),
        fileFormat: 'csv', raw
      })
      continue
    }

    const emit = (metric, value, unit, extra = {}) => {
      if (value == null) return
      samples.push({ metric, startAt, endAt: startAt, day, value: num(value), unit, ...extra, raw })
    }

    const sleepHint = sleep ? sleep.header : ''
    const sleepVal = sleep ? parseSleepMinutes(valueOf(row, sleep), sleepHint) : null
    emit('sleep', sleepVal, 'min')
    emit('sleep_deep', cols.sleep_deep ? parseSleepMinutes(valueOf(row, cols.sleep_deep), cols.sleep_deep.header) : null, 'min')
    emit('sleep_rem', cols.sleep_rem ? parseSleepMinutes(valueOf(row, cols.sleep_rem), cols.sleep_rem.header) : null, 'min')
    emit('sleep_light', cols.sleep_light ? parseSleepMinutes(valueOf(row, cols.sleep_light), cols.sleep_light.header) : null, 'min')
    emit('sleep_awake', cols.sleep_awake ? parseSleepMinutes(valueOf(row, cols.sleep_awake), cols.sleep_awake.header) : null, 'min')

    emit('steps', steps ? toNumber(valueOf(row, steps)) : null, 'count')
    emit('distance', distance ? distanceMeters(valueOf(row, distance), distance.header) : null, 'm')
    emit('resting_hr', cols.resting_hr ? toNumber(valueOf(row, cols.resting_hr)) : null, 'bpm')
    emit('heart_rate', cols.heart_rate ? toNumber(valueOf(row, cols.heart_rate)) : null, 'bpm')
    emit('weight', cols.weight ? weightKg(valueOf(row, cols.weight), cols.weight.header) : null, 'kg')

    const sys = cols.bp_sys ? toNumber(valueOf(row, cols.bp_sys)) : null
    const dia = cols.bp_dia ? toNumber(valueOf(row, cols.bp_dia)) : null
    const combined = cols.bp ? String(valueOf(row, cols.bp) || '') : ''
    const split = /^\s*(\d{2,3})\s*[\/-]\s*(\d{2,3})/.exec(combined)
    emit('bp_sys', sys ?? (split ? +split[1] : null), 'mmHg')
    emit('bp_dia', dia ?? (split ? +split[2] : null), 'mmHg')
    emit('glucose', cols.glucose ? glucoseMmol(valueOf(row, cols.glucose)) : null, 'mmol/L')
    emit('spo2', cols.spo2 ? spo2Percent(valueOf(row, cols.spo2)) : null, '%')
    emit('respiration', cols.respiration ? toNumber(valueOf(row, cols.respiration)) : null, '/min')
    emit('skin_temp', cols.skin_temp ? tempC(valueOf(row, cols.skin_temp), cols.skin_temp.header) : null, 'C')
    emit('water', cols.water ? waterMl(valueOf(row, cols.water), cols.water.header) : null, 'ml')
    emit('stress', cols.stress ? toNumber(valueOf(row, cols.stress)) : null, 'score')
    emit('hrv', cols.hrv ? toNumber(valueOf(row, cols.hrv)) : null, 'ms')
    emit('kcal_in', cols.kcal_in ? toNumber(valueOf(row, cols.kcal_in)) : null, 'kcal')
    emit('protein', cols.protein ? toNumber(valueOf(row, cols.protein)) : null, 'g')
    emit('carbs', cols.carbs ? toNumber(valueOf(row, cols.carbs)) : null, 'g')
    emit('fat', cols.fat ? toNumber(valueOf(row, cols.fat)) : null, 'g')
    // "Calories" alone is the day's active energy in Health Sync; intake has its own headers above.
    emit('active_kcal', cols.active_kcal ? toNumber(valueOf(row, cols.active_kcal))
      : cols.kcal_in ? null : cols.kcal ? toNumber(valueOf(row, cols.kcal)) : null, 'kcal')
  }

  if (skipped) warnings.push(`${skipped} row(s) skipped: no parsable timestamp`)
  const kind = workouts.length && samples.length ? 'mixed' : workouts.length ? 'workout' : samples.length ? 'samples' : 'empty'
  return {
    kind, samples, workouts, warnings,
    preview: kind === 'empty' ? `headers: ${parsed.header.join(' | ')}`.slice(0, 4000) : undefined
  }
}

/** Stable id for a manual/CSV workout that carries no id of its own. */
export const csvWorkoutId = (activity, startAt) => sha1(workoutExternalId(activity, startAt)).slice(0, 16)
