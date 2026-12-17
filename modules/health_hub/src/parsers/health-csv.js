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
  datetime: ['starttime', 'startdatetime', 'datetime', 'date_time', 'timestamp', 'zeitpunkt', 'beginn', 'startzeit', 'startdatum', 'start'],
  date: ['date', 'datum', 'day', 'tag'],
  time: ['time', 'zeit', 'uhrzeit'],
  end: ['endtime', 'enddatetime', 'endzeit', 'ende', 'endezeit', 'enddatum', 'end', 'stoptime', 'stopzeit'],
  activity: ['activitytype', 'activity', 'sport', 'sportart', 'workouttype', 'trainingstyp', 'training', 'aktivitat', 'aktivitaet', 'exercise', 'type'],
  duration: ['durationseconds', 'durationsec', 'dureeensecondes', 'duree', 'duration', 'elapsedtime', 'totaltime', 'dauerensekunden', 'dauer', 'workoutduration', 'durationminutes', 'durationhours', 'totalduration'],
  distance: ['distancekm', 'distancemi', 'distancem', 'distanzkm', 'distance', 'distanz', 'totaldistance', 'strecke', 'kilometer'],
  steps: ['steps', 'stepcount', 'schritte', 'schrittzahl', 'totalsteps'],
  active_kcal: ['activecalories', 'activeenergy', 'activekcal', 'aktivitatskalorien', 'aktivitatsenergie', 'aktivekalorien', 'aktiveenergie', 'verbrannteenergie', 'verbranntecalorien', 'verbrauchtekalorien', 'energieverbrauch', 'activitycalories', 'caloriesburned', 'caloriesburnt', 'energyburned', 'energyexpenditure', 'aktivkalorien', 'kalorienverbrauch', 'verbrauchtecalories'],
  kcal_in: ['caloriesintake', 'caloriesin', 'calorieseaten', 'caloriesconsumed', 'consumedcalories', 'energyintake', 'energyconsumed', 'nutritioncalories', 'foodcalories', 'kalorienzufuhr', 'kalorienaufnahme', 'aufgenommeneenergie', 'aufgenommeneKalorien'],
  kcal: ['calories', 'kalorien', 'gesamtkalorien', 'totalcalories', 'energy', 'energie', 'kcal'],
  sleep: ['sleeptime', 'sleeptotal', 'schlafdauer', 'sleepduration', 'totalsleep', 'sleep', 'schlaf'],
  sleep_deep: ['deepsleep', 'sleepdeep', 'tiefschlafphase', 'tiefschlaf'],
  sleep_rem: ['remsleep', 'sleeprem', 'remphase', 'remschlaf', 'remdauer', 'remzeit', 'rem'],
  sleep_light: ['lightsleep', 'sleeplight', 'leichtschlafphase', 'leichtschlaf'],
  sleep_awake: ['sleepawake', 'awake', 'wachzeit', 'wachphase', 'wach'],
  sleep_stage: ['schlafstadium', 'sleepstage', 'schlafphase', 'sleepphase', 'stadium'],
  resting_hr: ['restingheartrate', 'restinghr', 'ruheherzfrequenz', 'ruhepuls', 'restingpulse', 'ruhepulsbpm'],
  heart_rate: ['averageheartrate', 'heartrateavg', 'avgheartrate', 'herzfrequenz', 'heartrate', 'avgpulse', 'durchschnittspuls', 'pulse', 'puls', 'bpm', 'hr'],
  avg_hr: ['averageheartrate', 'heartrateavg', 'avgheartrate', 'durchschnittsherzfrequenz', 'durchschnittlicherpuls', 'avgpulse', 'durchschnittspuls'],
  max_hr: ['maximumheartrate', 'maxheartrate', 'maxherzfrequenz', 'maxpuls', 'maxpulse'],
  weight: ['weightkg', 'weightlb', 'gewichtkg', 'gewichtinkg', 'bodyweight', 'korpergewicht', 'weight', 'gewicht'],
  body_fat: ['korperfettanteil', 'bodyfatpercent', 'bodyfat'],
  fat_free_mass: ['fettfreiemasse', 'fatfreemass'],
  skeletal_muscle: ['skelettmuskelmasse', 'skeletalmusclemass'],
  muscle_mass: ['muskelmasse', 'muskelmassekg', 'musclemass'],
  bone_mass: ['knochenmasse', 'bonemass'],
  body_water: ['gesamtkorperwasser', 'korperwasser', 'bodywater'],
  basal_metabolism: ['grundumsatz', 'basalmetabolicrate', 'bmr'],
  bp: ['bloodpressure', 'blutdruck', 'bp'],
  bp_sys: ['systolicbp', 'systolic', 'systolisch', 'sys'],
  bp_dia: ['diastolicbp', 'diastolic', 'diastolisch', 'dia'],
  glucose: ['bloodglucose', 'blutzucker', 'bloodsugar', 'glucose', 'blutzuckerwert'],
  spo2: ['oxygensaturation', 'sauerstoffsattigung', 'sauerstoffsaturation', 'spo2', 'oxygen', 'o2', 'sauerstoff', 'saturation', 'blutsauerstoff', 'spo2wert'],
  respiration: ['respirationrate', 'breathingrate', 'atemfrequenz', 'respiration', 'atmung'],
  skin_temp: ['skintemperature', 'hauttemperatur', 'sleeptemperature', 'skintemp', 'hauttemp', 'korpertemperatur', 'bodytemperature', 'temperaturedeviation', 'hauttemperaturwert', 'temperatur', 'temperature'],
  water: ['waterintake', 'wasseraufnahme', 'water', 'wasser', 'hydration', 'trinken'],
  stress: ['stresslevel', 'stressscore', 'stresswert', 'stresspegel', 'stress'],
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
    // Health Sync's Datum column already carries the full timestamp and Zeit repeats
    // the time, so the combined string is unparsable; the date column alone is not.
    const dOnly = parseDate(d, tz)
    if (dOnly != null) return dOnly
    return parseDate(t, tz)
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
  if (/ride|bike|cycle|rad|cycling|ebike|fahren/.test(s)) return 'ride'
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
  let activity = pick(parsed, A.activity)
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
    body_fat: pick(parsed, A.body_fat), fat_free_mass: pick(parsed, A.fat_free_mass),
    skeletal_muscle: pick(parsed, A.skeletal_muscle), muscle_mass: pick(parsed, A.muscle_mass),
    bone_mass: pick(parsed, A.bone_mass), body_water: pick(parsed, A.body_water),
    basal_metabolism: pick(parsed, A.basal_metabolism),
    bp_sys: pick(parsed, A.bp_sys), bp_dia: pick(parsed, A.bp_dia),
    glucose: pick(parsed, A.glucose), spo2: pick(parsed, A.spo2),
    respiration: pick(parsed, A.respiration), skin_temp: pick(parsed, A.skin_temp),
    water: pick(parsed, A.water), stress: pick(parsed, A.stress), hrv: pick(parsed, A.hrv),
    protein: pick(parsed, A.protein), carbs: pick(parsed, A.carbs), fat: pick(parsed, A.fat),
    active_kcal: pick(parsed, A.active_kcal), kcal_in: pick(parsed, A.kcal_in),
    kcal: pick(parsed, A.kcal), elevation: pick(parsed, A.elevation), cadence: pick(parsed, A.cadence)
  }

  // Two columns masquerade as intake: Gesamtkörperwasser is body composition, not
  // drinking water, and Ruhekalorien is resting energy, not active energy. Skip a
  // generic pick that landed on either and take the next candidate instead.
  for (let guard = 0; cols.water && /korperwasser|wasseranteil|wasserprozent/.test(cols.water.key) && guard < 3; guard++) {
    cols.water = pick(parsed, A.water, cols.water.i)
  }
  for (let guard = 0; cols.kcal && /ruhe|resting/.test(cols.kcal.key) && guard < 3; guard++) {
    cols.kcal = pick(parsed, A.kcal, cols.kcal.i)
  }
  // Health Sync names its resting-pulse export "RHF ..." but labels the column just
  // "Puls"; without this the daily resting value would be averaged into hr_avg.
  if (/rhf|ruheherz/i.test(fileName) && !cols.resting_hr && cols.heart_rate) {
    cols.resting_hr = cols.heart_rate
    cols.heart_rate = null
  }

  // "Aktivitätskalorien" contains the activity alias "aktivitat" but is an energy
  // column, not an activity type; a daily energy export must stay samples, not
  // become a workout per row.
  for (let guard = 0; activity && /kalorien|energie|calor|energy/.test(activity.key) && guard < 3; guard++) {
    activity = pick(parsed, A.activity, activity.i)
  }

  // A sleep-stage file: one row per stage segment (Datum, Zeit, Durée, Schlafstadium).
  // It is aggregated into per-night totals below, never treated as a workout.
  const sleepStage = pick(parsed, A.sleep_stage)
  const stageFile = !!(sleepStage && duration)

  const known = !!(stageFile || steps || sleep || cols.resting_hr || cols.weight || cols.spo2 || cols.bp || cols.heart_rate ||
    cols.bp_sys || cols.glucose || cols.skin_temp || cols.water || cols.stress || cols.respiration ||
    cols.hrv || cols.protein || cols.active_kcal || cols.kcal_in || datetime || date)

  const workoutish = !stageFile && !!(activity || (duration && distance && !steps && !sleep))
  if (!known && !workoutish) {
    const head = parsed.header.join(' | ')
    const first = parsed.rows.slice(0, 3).map(r => Object.values(r.raw).join(' | ')).join('\n')
    return { kind: 'unknown', samples: [], workouts: [], preview: `headers: ${head}\n${first}`.slice(0, 4000) }
  }

  const samples = []
  const workouts = []
  const warnings = []
  let skipped = 0

  if (stageFile) {
    // Health Sync sleep exports list every stage segment: start, duration in seconds
    // ("Durée en secondes") and the stage name (light/deep/rem/awake, occasionally
    // German). Segments of one night are contiguous; a gap over six hours starts a
    // new night (or nap). Each night becomes one sample per stage plus the total
    // asleep time, attributed to the wake-up day, so re-importing a corrected file
    // overwrites the same sample instead of adding to it.
    const durHint = duration.header
    const durUnit = /sec|sek|second/i.test(durHint) ? 'sec'
      : /min/i.test(durHint) ? 'min'
      : /hour|std/i.test(durHint) ? 'hour' : 'auto'
    const segs = []
    for (const row of parsed.rows) {
      let startAt = dateOfRow(parsed, row, tz, datetime, date, time)
      if (startAt == null && modifiedAt != null) startAt = Number(modifiedAt)
      if (startAt == null) { skipped++; continue }
      const durS = parseDurationSec(valueOf(row, duration), durUnit)
      if (durS == null || durS <= 0) { skipped++; continue }
      segs.push({ startAt, endAt: startAt + durS * 1000, durS, stage: normKey(valueOf(row, sleepStage) || ''), raw: row.raw })
    }
    segs.sort((a, b) => a.startAt - b.startAt)
    const GAP_MS = 6 * 3600 * 1000
    let group = null
    const flush = () => {
      if (!group || !group.segs.length) return
      const tot = { deep: 0, light: 0, rem: 0, awake: 0, asleep: 0 }
      for (const s of group.segs) {
        const st = s.stage
        if (/deep|tief/.test(st)) tot.deep += s.durS
        else if (/rem/.test(st)) tot.rem += s.durS
        else if (/awake|wach/.test(st)) tot.awake += s.durS
        else if (/light|leicht|core/.test(st)) tot.light += s.durS
        else tot.asleep += s.durS
      }
      const day = dayIn(group.lastEnd, tz)
      const startAt = group.firstStart
      const raw = group.segs[0].raw
      // The segments themselves, for the hypnogram: stage code in value
      // (0 awake, 1 light, 2 REM, 3 deep), segment minutes in value2. The daily
      // rebuild ignores this metric; the totals below are what counts.
      for (const s of group.segs) {
        const code = /deep|tief/.test(s.stage) ? 3 : /rem/.test(s.stage) ? 2 : /awake|wach/.test(s.stage) ? 0 : 1
        samples.push({
          metric: 'sleep_segment', startAt: s.startAt, endAt: s.startAt,
          day: dayIn(s.startAt, tz), value: code, value2: Math.round(s.durS / 60), unit: 'stage', raw: s.raw
        })
      }
      const emitAgg = (metric, sec) => {
        if (sec <= 0) return
        samples.push({ metric, startAt, endAt: startAt, day, value: Math.round(sec / 60), unit: 'min', raw })
      }
      emitAgg('sleep', tot.deep + tot.light + tot.rem + tot.asleep)
      emitAgg('sleep_deep', tot.deep)
      emitAgg('sleep_light', tot.light)
      emitAgg('sleep_rem', tot.rem)
      emitAgg('sleep_awake', tot.awake)
    }
    for (const s of segs) {
      if (group && s.startAt - group.lastEnd > GAP_MS) { flush(); group = null }
      if (!group) group = { firstStart: s.startAt, lastEnd: s.endAt, segs: [] }
      group.segs.push(s)
      group.lastEnd = Math.max(group.lastEnd, s.endAt)
    }
    flush()
    if (skipped) warnings.push(`${skipped} row(s) skipped: no parsable timestamp or duration`)
    return {
      kind: samples.length ? 'samples' : 'empty', samples, workouts: [], warnings,
      preview: samples.length ? undefined : `headers: ${parsed.header.join(' | ')}`.slice(0, 4000)
    }
  }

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

    // A row with an end time, or a clock time, is one interval of the day ('delta'):
    // its value adds to the others. A date-only row is the whole-day total Huawei
    // writes ('total'): it already contains the intervals, so the daily rebuild must
    // never add the two together (see importer.js dedupeSumSamples).
    const hasEnd = endAt != null && endAt > startAt
    const timeText = time ? String(valueOf(row, time) || '').trim() : ''
    const dateTimeText = datetime ? String(valueOf(row, datetime) || '') : ''
    const midnightOnly = text => /^(0?\d{1,2}:\d{2}(:\d{2})?(\.\d+)?\s*(am|pm)?)$/i.test(text.trim()) && /^0{1,2}:00/.test(text.trim())
    const hasClock = hasEnd
      || (timeText !== '' && !midnightOnly(timeText))
      || (/\d{1,2}:\d{2}/.test(dateTimeText) && !/(T|\s)0{1,2}:00(:00)?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?\s*$/.test(dateTimeText.trim()))
    const rowKind = hasClock ? 'delta' : 'total'
    const rowEnd = hasEnd ? endAt : startAt

    // Only the deduped metrics (steps, distance, water, kcal_in, protein, carbs, fat,
    // active_kcal) carry a row kind: their end time is the interval end. Other metrics
    // keep their own end (start, or the sleep's end when the row has one).
    const DEDUP_METRICS = new Set(['steps', 'distance', 'water', 'kcal_in', 'protein', 'carbs', 'fat', 'active_kcal'])
    const emit = (metric, value, unit, extra = {}) => {
      if (value == null) return
      const sample = { metric, startAt, endAt: DEDUP_METRICS.has(metric) ? rowEnd : startAt,
        day, value: num(value), unit, kind: DEDUP_METRICS.has(metric) ? rowKind : null, raw }
      Object.assign(sample, extra)
      samples.push(sample)
    }

    // A sleep session belongs to its wake-up day: with an Endzeit column the night
    // that starts on the 10th at 23:00 and ends on the 11th at 06:25 counts for
    // the 11th, which is how the Today view expects to find it.
    const sleepDay = endAt != null && endAt > startAt && endAt - startAt <= 36 * 3600 * 1000
      ? dayIn(endAt, tz) : day
    const sleepHint = sleep ? sleep.header : ''
    const sleepVal = sleep ? parseSleepMinutes(valueOf(row, sleep), sleepHint) : null
    emit('sleep', sleepVal, 'min', { day: sleepDay })
    emit('sleep_deep', cols.sleep_deep ? parseSleepMinutes(valueOf(row, cols.sleep_deep), cols.sleep_deep.header) : null, 'min', { day: sleepDay })
    emit('sleep_rem', cols.sleep_rem ? parseSleepMinutes(valueOf(row, cols.sleep_rem), cols.sleep_rem.header) : null, 'min', { day: sleepDay })
    emit('sleep_light', cols.sleep_light ? parseSleepMinutes(valueOf(row, cols.sleep_light), cols.sleep_light.header) : null, 'min', { day: sleepDay })
    emit('sleep_awake', cols.sleep_awake ? parseSleepMinutes(valueOf(row, cols.sleep_awake), cols.sleep_awake.header) : null, 'min', { day: sleepDay })

    emit('steps', steps ? toNumber(valueOf(row, steps)) : null, 'count')
    emit('distance', distance ? distanceMeters(valueOf(row, distance), distance.header) : null, 'm')
    emit('resting_hr', cols.resting_hr ? toNumber(valueOf(row, cols.resting_hr)) : null, 'bpm')
    emit('heart_rate', cols.heart_rate ? toNumber(valueOf(row, cols.heart_rate)) : null, 'bpm')
    emit('weight', cols.weight ? weightKg(valueOf(row, cols.weight), cols.weight.header) : null, 'kg')
    // Body-composition scale columns (Huawei scale exports): only positive readings
    // count — a file without the sensor writes zeros across the row.
    const emitPositive = (metric, col, unit) => {
      const v = col ? toNumber(valueOf(row, col)) : null
      emit(metric, v != null && v > 0 ? v : null, unit)
    }
    emitPositive('body_fat', cols.body_fat, '%')
    emitPositive('fat_free_mass', cols.fat_free_mass, 'kg')
    emitPositive('skeletal_muscle', cols.skeletal_muscle, 'kg')
    emitPositive('muscle_mass', cols.muscle_mass, 'kg')
    emitPositive('bone_mass', cols.bone_mass, 'kg')
    emitPositive('body_water', cols.body_water, '%')
    emitPositive('basal_metabolism', cols.basal_metabolism, 'kcal')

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
