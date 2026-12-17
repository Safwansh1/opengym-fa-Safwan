import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-widgets-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { run, db } = await import('../src/db.js')
const { phoneWidgetSummary } = await import('../src/health/widgets.js')
const { getWidgetSettings, saveWidgetSettings } = await import('../src/widget-store.js')
const { feedTokenFor, feedUidByToken } = await import('../src/calendar-feed-store.js')

const UID = 'u1'
const DAY = '2026-12-17'
const shifted = n => {
  const d = new Date(DAY + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

function seed() {
  // One training day with a long session (from the core document side) is
  // covered by an imported workout row below; metrics on the newest day.
  for (let i = 0; i < 30; i++) {
    run('INSERT INTO daily_metrics (uid, day, steps, sleep_min, hr_avg, spo2_avg, skin_temp_c, weight_kg, stress_avg, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      UID, shifted(i), 5000 + i, 405, 74, 98, 31.2, 81.5, 32, new Date().toISOString())
  }
  run(`INSERT INTO workouts (uid, external_id, activity, start_at, end_at, duration_s, source, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    UID, 'w-today', 'run', DAY + 'T07:00:00.000Z', DAY + 'T07:45:00.000Z', 2700, 'drive', new Date().toISOString(), new Date().toISOString())
  run(`INSERT INTO meals (uid, day, slot, name, kcal, protein_g, carbs_g, fat_g, fiber_g, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    UID, DAY, 'lunch', 'Bowl', 700, 42, 60, 18, 9, 'manual', new Date().toISOString())
}

seed()

test('week range returns 7 heatmap entries, month returns 30', () => {
  const week = phoneWidgetSummary({ uid: UID, day: DAY, st: { workouts: [] }, range: 'week' })
  assert.equal(week.heatmap.length, 7)
  assert.equal(week.range, 'week')
  assert.equal(week.heatmap[6].date, DAY)
  assert.ok(week.heatmap[6].level >= 1, 'today has a training')
  const month = phoneWidgetSummary({ uid: UID, day: DAY, st: { workouts: [] }, range: 'month' })
  assert.equal(month.heatmap.length, 30)
  assert.equal(month.range, 'month')
})

test('stayFit carries intake, burn, deficit and target from the day model', () => {
  const w = phoneWidgetSummary({ uid: UID, day: DAY, st: { workouts: [] }, range: 'week' })
  assert.equal(w.stayFit.intakeKcal, 700)
  assert.equal(w.stayFit.proteinG, 42)
  assert.ok(typeof w.stayFit.burnKcal === 'number')
  assert.ok(typeof w.stayFit.deficitKcal === 'number')
  assert.ok('targetKcal' in w.stayFit)
})

test('health carries the latest readings of the last two weeks', () => {
  const w = phoneWidgetSummary({ uid: UID, day: DAY, st: { workouts: [] }, range: 'week' })
  assert.equal(w.health.heartRateBpm, 74)
  assert.equal(w.health.sleepMinutes, 405)
  assert.equal(w.health.spo2Pct, 98)
  assert.equal(w.health.skinTempC, 31.2)
  assert.equal(w.health.weightKg, 81.5)
  assert.equal(w.health.stressScore, 32)
})

test('widget settings round-trip and clamp the range to week or month', () => {
  assert.deepEqual(getWidgetSettings(UID), {
    trainings: true, stayFit: true, health: true, range: 'week', extraWeight: false, extraStress: false, updatedAt: null
  })
  const saved = saveWidgetSettings(UID, { trainings: false, range: 'month', extraWeight: true, bogus: 1 })
  assert.equal(saved.trainings, false)
  assert.equal(saved.range, 'month')
  assert.equal(saved.extraWeight, true)
  assert.equal(getWidgetSettings(UID).range, 'month')
  assert.equal(saveWidgetSettings(UID, { range: 'year' }).range, 'month', 'a year range is refused')
})

test('the feed token is stable and resolves back to the account', () => {
  const token = feedTokenFor(UID)
  assert.ok(/^[A-Za-z0-9_-]{32,64}$/.test(token))
  assert.equal(feedTokenFor(UID), token)
  assert.equal(feedUidByToken(token), UID)
  assert.equal(feedUidByToken('not-a-token'), null)
})

test.after(() => db.close())
