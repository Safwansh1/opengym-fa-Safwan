import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// The module's database lives in DATA_DIR, read once at import. Give this test its own.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-test-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'

const { importParsed, rebuildDay } = await import('../src/sync/importer.js')
const { db, all, get } = await import('../src/db.js')
const { parseHealthCsv } = await import('../src/parsers/health-csv.js')

const DAILY = [
  'Date,Steps,Sleep,Deep Sleep,Resting Heart Rate,Weight (kg),Blood Pressure,SpO2 (%),Water (ml)',
  '2026-12-01,8000,7:30,1:20,52,80.2,120/80,97,1500'
].join('\n')

test('a day file writes each metric once and materialises the daily row', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  const out = importParsed({ uid: 'u1', parsed, source: 'local' })
  assert.equal(out.samples, 9)
  assert.equal(out.workouts, 0)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-01')
  assert.equal(dm.steps, 8000)
  assert.equal(dm.sleep_min, 450)
  assert.equal(dm.sleep_deep, 80)
  assert.equal(dm.resting_hr, 52)
  assert.equal(dm.weight_kg, 80.2)
  assert.equal(dm.bp_sys, 120)
  assert.equal(dm.bp_dia, 80)
  assert.equal(dm.spo2_avg, 97)
  assert.equal(dm.water_ml, 1500)
})

test('importing the same file again is a no-op', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  const n = get('SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND day = ?', 'u1', '2026-12-01').n
  assert.equal(n, 9)
})

test('the same run from two sources is one workout', () => {
  const csv = [
    'Start Time,Activity Type,Duration,Distance (km),Calories,Average Heart Rate',
    '2026-12-02 07:30, Running, 00:30:00, 5.0, 350, 150'
  ].join('\n')
  const parsed = parseHealthCsv(csv, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  importParsed({ uid: 'u1', parsed, source: 'drive' })
  const n = get('SELECT COUNT(*) AS n FROM workouts WHERE uid = ?', 'u1').n
  assert.equal(n, 1)
  const w = get('SELECT * FROM workouts WHERE uid = ?', 'u1')
  assert.equal(w.activity, 'run')
  assert.equal(w.distance_m, 5000)
})

test('repeated step samples for a day are summed, point metrics take the latest', () => {
  const rows = [
    { metric: 'steps', startAt: Date.parse('2026-12-03T08:00:00Z'), endAt: Date.parse('2026-12-03T08:00:00Z'), day: '2026-12-03', value: 3000, unit: 'count' },
    { metric: 'steps', startAt: Date.parse('2026-12-03T18:00:00Z'), endAt: Date.parse('2026-12-03T18:00:00Z'), day: '2026-12-03', value: 5000, unit: 'count' },
    { metric: 'weight', startAt: Date.parse('2026-12-03T07:00:00Z'), endAt: Date.parse('2026-12-03T07:00:00Z'), day: '2026-12-03', value: 80.5, unit: 'kg' },
    { metric: 'weight', startAt: Date.parse('2026-12-03T20:00:00Z'), endAt: Date.parse('2026-12-03T20:00:00Z'), day: '2026-12-03', value: 80.1, unit: 'kg' }
  ]
  importParsed({ uid: 'u1', parsed: { samples: rows, workouts: [] }, source: 'local' })
  rebuildDay('u1', '2026-12-03')
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-03')
  assert.equal(dm.steps, 8000)
  assert.equal(dm.weight_kg, 80.1)
})

test('the same day from two sources is not counted twice', () => {
  const parsed = parseHealthCsv(DAILY, { tz: 'Europe/Berlin' })
  importParsed({ uid: 'u1', parsed, source: 'local' })
  importParsed({ uid: 'u1', parsed, source: 'drive' })
  const n = get('SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND day = ?', 'u1', '2026-12-01').n
  assert.equal(n, 9)
  const dm = get('SELECT * FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-01')
  assert.equal(dm.steps, 8000)
})

test('the database is keyed by uid, so a second account sees its own rows', () => {
  const n = all('SELECT day FROM daily_metrics WHERE uid = ?', 'someone-else').length
  assert.equal(n, 0)
})

test.after(() => db.close())
