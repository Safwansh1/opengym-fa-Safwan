import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCsv, findColumn, normKey, toNumber } from '../src/util/csv.js'
import { parseHealthCsv } from '../src/parsers/health-csv.js'

test('the CSV reader handles quotes, semicolons and a newline inside a field', () => {
  const semi = parseCsv('Date;Steps;Note\n2026-12-01;8 000;"a;b"\n')
  assert.equal(semi.delimiter, ';')
  assert.equal(semi.rows[0].byKey.date, '2026-12-01')
  assert.equal(semi.rows[0].byKey.steps, '8 000')
  assert.equal(semi.rows[0].byKey.note, 'a;b')

  const quoted = parseCsv('a,b\n"x\ny",2\n')
  assert.equal(quoted.rows[0].byKey.a, 'x\ny')
  assert.equal(toNumber(quoted.rows[0].byKey.b), 2)
})

test('numbers in either decimal convention parse', () => {
  assert.equal(toNumber('1 234,5'), 1234.5)
  assert.equal(toNumber('1,234.5'), 1234.5)
  assert.equal(toNumber('80,2'), 80.2)
  assert.equal(toNumber('-5'), -5)
  assert.equal(toNumber('not a number'), null)
})

test('column aliases match exact then contain', () => {
  const keys = [normKey('Ruhepuls (bpm)'), normKey('Steps')]
  assert.equal(findColumn(keys, ['restingheartrate', 'ruhepuls']), 0)
  assert.equal(findColumn(keys, ['steps']), 1)
})

test('a Health Sync day exports every metric on one row', () => {
  const csv = [
    'Date,Steps,Sleep,Deep Sleep,Resting Heart Rate,Weight (kg),Blood Pressure,SpO2 (%),Water (ml)',
    '2026-12-01,8000,7:30,1:20,52,80.2,120/80,97,1500'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  assert.equal(out.kind, 'samples')
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.steps, 8000)
  assert.equal(by.sleep, 450)
  assert.equal(by.sleep_deep, 80)
  assert.equal(by.resting_hr, 52)
  assert.equal(by.weight, 80.2)
  assert.equal(by.bp_sys, 120)
  assert.equal(by.bp_dia, 80)
  assert.equal(by.spo2, 97)
  assert.equal(by.water, 1500)
  assert.equal(out.samples[0].day, '2026-12-01')
})

test('a workout export is recognised and keeps duration, distance and heart rate', () => {
  const csv = [
    'Start Time,Activity Type,Duration,Distance (km),Calories,Average Heart Rate',
    '2026-12-01 07:30, Running, 00:30:00, 5.0, 350, 150'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  assert.equal(out.kind, 'workout')
  assert.equal(out.workouts.length, 1)
  const w = out.workouts[0]
  assert.equal(w.activity, 'run')
  assert.equal(w.durationS, 1800)
  assert.equal(w.distanceM, 5000)
  assert.equal(w.calories, 350)
  assert.equal(w.avgHr, 150)
  assert.equal(w.paceSPerKm, 360)
})

test('nutrition intake is not mistaken for burned active energy', () => {
  const csv = [
    'Date,Steps,Calories Consumed,Protein (g),Carbs (g),Fat (g),Calories Burned',
    '2026-12-01,8000,2100,150,210,70,700'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.kcal_in, 2100)
  assert.equal(by.active_kcal, 700)
  assert.equal(by.protein, 150)
})

test('a German sleep-stage export is aggregated per night, awake excluded from sleep', () => {
  // The exact shape Health Sync uploads for the Schlaf folder: one row per segment.
  const csv = [
    'Datum,Zeit,Durée en secondes,Schlafstadium',
    '2026.12.11 01:05:00,01:05:00,720,light',
    '2026.12.11 01:17:00,01:17:00,360,deep',
    '2026.12.11 01:45:00,01:45:00,360,awake',
    '2026.12.11 01:57:00,01:57:00,180,rem',
    '2026.12.11 02:00:00,02:00:00,660,light'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Schlaf 2026.12.11 00.00 Health Connect.csv' })
  assert.equal(out.kind, 'samples')
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.sleep, 32)
  assert.equal(by.sleep_deep, 6)
  assert.equal(by.sleep_light, 23)
  assert.equal(by.sleep_rem, 3)
  assert.equal(by.sleep_awake, 6)
  assert.equal(out.samples[0].day, '2026-12-11')
})

test('a German summary row: wake-day sleep, Herzfrequenz, Ruhepuls and "116,2 kg"', () => {
  const csv = [
    'Startzeit,Endzeit,Schlafdauer,Tiefschlaf,Leichtschlaf,REM,Herzfrequenz,Ruhepuls,Gewicht (kg)',
    '2026.12.10 23:00:00,2026.12.11 06:25:00,7:25,1:30,4:55,59,72,54,"116,2 kg"'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Schlaf Health Connect.csv' })
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.sleep, 445)
  assert.equal(by.sleep_deep, 90)
  assert.equal(by.sleep_light, 295)
  assert.equal(by.sleep_rem, 59)
  assert.equal(by.heart_rate, 72)
  assert.equal(by.resting_hr, 54)
  assert.equal(by.weight, 116.2)
  const sleep = out.samples.find(s => s.metric === 'sleep')
  assert.equal(sleep.day, '2026-12-11')
})

test('German skin temperature, stress level and blood pressure', () => {
  const csv = [
    'Datum,Zeit,Hauttemperatur (°C),Stresslevel,Blutdruck',
    '2026.12.11 07:00:00,07:00:00,"28,9",42,120/80'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.skin_temp, 28.9)
  assert.equal(by.stress, 42)
  assert.equal(by.bp_sys, 120)
  assert.equal(by.bp_dia, 80)

  const separate = parseHealthCsv(
    'Datum,Zeit,Systolisch,Diastolisch\n2026.12.11 07:00:00,07:00:00,121,79',
    { tz: 'Europe/Berlin' })
  const bySeparate = Object.fromEntries(separate.samples.map(s => [s.metric, s.value]))
  assert.equal(bySeparate.bp_sys, 121)
  assert.equal(bySeparate.bp_dia, 79)

  const plainTemp = parseHealthCsv(
    'Datum,Zeit,Temperatur (°C)\n2026.12.11 08:00:00,08:00:00,"36,4"',
    { tz: 'Europe/Berlin' })
  assert.equal(plainTemp.samples.find(s => s.metric === 'skin_temp')?.value, 36.4)
})

test('the burned-energy day export stays active energy, resting stays out', () => {
  const csv = [
    'Datum,Zeit,Aktivitätskalorien,Ruhekalorien,Gesamtkalorien',
    '2026.12.11 00:00:00,00:00:00,"45.5","12.0","0.0"'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Verbrannte Energie 2026.12.11 Health Connect.csv' })
  assert.equal(out.kind, 'samples')
  assert.equal(out.workouts.length, 0)
  const active = out.samples.filter(s => s.metric === 'active_kcal')
  assert.equal(active.length, 1)
  assert.equal(active[0].value, 45.5)
})

test('a body-composition weigh-in is weight only, not drinking water', () => {
  const csv = [
    'Datum,Zeit,Gewicht,Körperfettanteil,Gesamtkörperwasser,Grundumsatz',
    '2026.12.09 21:34:13,21:34:13,"114.0","0.0","0.0","0"'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Gewicht 2026.12.09 Health Connect.csv' })
  assert.deepEqual(out.samples.map(s => s.metric), ['weight'])
  assert.equal(out.samples[0].value, 114)
})

test('an RHF export column called Puls is the resting pulse', () => {
  const csv = 'Datum,Zeit,Puls\n2026.12.10 00:00:00,00:00:00,58'
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'RHF 2026.12.10 Health Connect.csv' })
  assert.equal(out.samples.length, 1)
  assert.equal(out.samples[0].metric, 'resting_hr')
  assert.equal(out.samples[0].value, 58)
})

test('a German workout export uses Aktivität, Dauer, Distanz and Aktive Kalorien', () => {
  const csv = [
    'Datum,Zeit,Aktivität,Dauer,Distanz (km),Aktive Kalorien,Herzfrequenz',
    '2026.12.11 07:30:00,07:30:00,Laufen,1800,5.0,350,150'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Laufen Health Connect.csv' })
  assert.equal(out.kind, 'workout')
  assert.equal(out.workouts.length, 1)
  const w = out.workouts[0]
  assert.equal(w.activity, 'run')
  assert.equal(w.durationS, 1800)
  assert.equal(w.distanceM, 5000)
  assert.equal(w.calories, 350)
  assert.equal(w.avgHr, 150)
})

test('sleep segments are kept for the hypnogram without changing the totals', () => {
  const csv = [
    'Datum,Zeit,Durée en secondes,Schlafstadium',
    '2026.12.11 01:05:00,01:05:00,720,light',
    '2026.12.11 01:17:00,01:17:00,360,deep',
    '2026.12.11 01:45:00,01:45:00,360,awake',
    '2026.12.11 01:57:00,01:57:00,180,rem'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Schlaf 2026.12.11 00.00 Health Connect.csv' })
  const segs = out.samples.filter(s => s.metric === 'sleep_segment')
  assert.equal(segs.length, 4)
  assert.deepEqual(segs.map(s => s.value), [1, 3, 0, 2])
  assert.deepEqual(segs.map(s => s.value2), [12, 6, 6, 3])
  const by = Object.fromEntries(out.samples.filter(s => s.metric !== 'sleep_segment').map(s => [s.metric, s.value]))
  assert.equal(by.sleep, 21)
})

test('a body-composition weigh-in emits the scale readings above zero', () => {
  const csv = [
    'Datum,Zeit,Gewicht,Körperfettanteil,Körperfettmasse,Fettfreier Prozentsatz,Fettfreie Masse,Skelettmuskelanteil,Skelettmuskelmasse,Muskelmasse-Prozentsatz,Muskelmasse,Knochenmasse,Gesamtkörperwasser,Grundumsatz',
    '2026.12.11 07:00:00,07:00:00,"116.2","24.5","28.5","75.5","87.7","38.1","44.3","37.9","83.0","3.4","52.0","2100"'
  ].join('\n')
  const out = parseHealthCsv(csv, { tz: 'Europe/Berlin', fileName: 'Gewicht 2026.12.11 Health Connect.csv' })
  const by = Object.fromEntries(out.samples.map(s => [s.metric, s.value]))
  assert.equal(by.weight, 116.2)
  assert.equal(by.body_fat, 24.5)
  assert.equal(by.fat_free_mass, 87.7)
  assert.equal(by.skeletal_muscle, 44.3)
  assert.equal(by.muscle_mass, 83)
  assert.equal(by.bone_mass, 3.4)
  assert.equal(by.body_water, 52)
  assert.equal(by.basal_metabolism, 2100)
  assert.equal(by.water, undefined)
})

test('an unknown file is kept as a diagnostic preview, never half-imported', () => {
  const out = parseHealthCsv('Foo,Bar\n1,2', { tz: 'UTC' })
  assert.equal(out.kind, 'unknown')
  assert.equal(out.samples.length, 0)
  assert.match(out.preview, /Foo \| Bar/)
})
