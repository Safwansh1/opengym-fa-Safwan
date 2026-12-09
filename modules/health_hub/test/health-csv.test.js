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

test('an unknown file is kept as a diagnostic preview, never half-imported', () => {
  const out = parseHealthCsv('Foo,Bar\n1,2', { tz: 'UTC' })
  assert.equal(out.kind, 'unknown')
  assert.equal(out.samples.length, 0)
  assert.match(out.preview, /Foo \| Bar/)
})
