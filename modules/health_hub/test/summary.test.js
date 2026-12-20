import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-summary-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { overview, wakeTimesByDay } = await import('../src/health/summary.js')
const { run: runSql } = await import('../src/db.js')
const { db } = await import('../src/db.js')

// The core document names sex `body` (the app's profile), not `sex`.
const st = {
  body: 'male', birthYear: 1996, heightCm: 180,
  bodyweight: [{ d: '2026-12-09', w: 80 }],
  workouts: []
}

test('a core weigh-in reaches the calorie engine in the shape it expects', () => {
  const out = overview({ uid: 'u1', from: '2026-12-09', to: '2026-12-09', st, today: '2026-12-09' })
  assert.equal(out.weight.kg, 80)
  assert.equal(out.weight.source, 'opengym')
  // Mifflin-St Jeor for a 30 year old man, 180 cm, 80 kg.
  assert.equal(out.energy.bmr, 1780)
  assert.ok(out.energy.tdee > 1780)
  assert.ok(out.target.kcal >= out.target.floor)
})

test('a profile synced from the core survives a second overview', () => {
  overview({ uid: 'u1', from: '2026-12-09', to: '2026-12-09', st, today: '2026-12-09' })
  const out = overview({ uid: 'u1', from: '2026-12-09', to: '2026-12-09', st, today: '2026-12-09' })
  assert.equal(out.profile.sex, 'male')
  assert.equal(out.profile.heightCm, 180)
})

test('wakeTime comes from the last sleep segment end, else the main sleep sample', () => {
  const sample = (metric, start, end, day, value, value2 = null) => runSql(
    `INSERT INTO samples (uid, metric, start_at, end_at, day, value, value2, unit, source, created_at, updated_at)
     VALUES ('u1', ?, ?, ?, ?, ?, ?, ?, 'drive', '2026-12-10T00:00:00.000Z', '2026-12-10T00:00:00.000Z')`,
    metric, start, end, day, value, value2, metric === 'sleep_segment' ? 'stage' : 'min')
  // Night of 9->10 Dec: last segment starts 04:12Z and runs 6 min, so the
  // wake time is 04:18Z = 05:18 Berlin (CET, UTC+1 in December).
  sample('sleep_segment', '2026-12-10T03:40:00.000Z', '2026-12-10T03:40:00.000Z', '2026-12-10', 1, 32)
  sample('sleep_segment', '2026-12-10T04:12:00.000Z', '2026-12-10T04:12:00.000Z', '2026-12-10', 0, 6)
  // The aggregated sleep sample of the same night must not override the segments.
  sample('sleep', '2026-12-09T23:02:00.000Z', '2026-12-09T23:02:00.000Z', '2026-12-10', 376)
  // Night of 10->11 Dec without segments: main sleep 01:00Z (=02:00 Berlin) + 420 min = 09:00 Berlin.
  sample('sleep', '2026-12-11T01:00:00.000Z', '2026-12-11T01:00:00.000Z', '2026-12-11', 420)
  // Night of 11->12 Dec with an explicit session end stored on the sample.
  sample('sleep', '2026-12-11T22:30:00.000Z', '2026-12-12T05:45:00.000Z', '2026-12-12', 400)

  const wake = wakeTimesByDay('u1', '2026-12-10', '2026-12-12', 'Europe/Berlin')
  assert.equal(wake.get('2026-12-10'), '05:18')
  assert.equal(wake.get('2026-12-11'), '09:00')
  assert.equal(wake.get('2026-12-12'), '06:45')
  assert.equal(wake.has('2026-12-09'), false)

  // And the overview carries it onto the daily rows the clover tile reads.
  runSql(`INSERT INTO daily_metrics (uid, day, steps, sleep_min, updated_at)
          VALUES ('u1', '2026-12-10', 100, 376, '2026-12-10T00:00:00.000Z')
          ON CONFLICT (uid, day) DO UPDATE SET sleep_min = excluded.sleep_min, updated_at = excluded.updated_at`)
  const out = overview({ uid: 'u1', from: '2026-12-10', to: '2026-12-10', st, today: '2026-12-10' })
  assert.equal(out.daily.find(r => r.day === '2026-12-10').wakeTime, '05:18')
})

test.after(() => db.close())

test('body facts saved in the module feed the calorie model when the core has none', async () => {
  const { saveGoals, goalsOf } = await import('../src/health/summary.js')
  const lean = { bodyweight: [{ d: '2026-12-09', w: 80 }], workouts: [] }
  saveGoals('u1', { focus: 'cut', sex: 'female', birthYear: 1990, heightCm: 175 })
  const goals = goalsOf('u1')
  assert.equal(goals.targetRateKgWeek, null)
  const out = overview({ uid: 'u1', from: '2026-12-09', to: '2026-12-09', st: lean, today: '2026-12-09' })
  assert.equal(out.profile.sex, 'female')
  assert.equal(out.profile.birthYear, 1990)
  assert.equal(out.profile.heightCm, 175)
  assert.ok(out.energy.bmr > 1400 && out.energy.bmr < 1700)
  assert.ok(out.energy.tdee > out.energy.bmr)
  assert.ok(out.target.kcal > 0)
  assert.ok(out.target.kcal >= out.target.floor)
  // With no explicit rate, the focus's own -0.5 kg/week drives the deficit (capped at 15 %).
  assert.ok(out.target.kcal < out.energy.tdee)
  assert.ok(out.target.rateKgWeek < 0 && out.target.rateKgWeek >= -0.5)
})

test('sex stored in the core as body wins over the module profile', () => {
  const out = overview({
    uid: 'u1', from: '2026-12-09', to: '2026-12-09', today: '2026-12-09',
    st: { body: 'female', birthYear: 1996, heightCm: 180, bodyweight: [{ d: '2026-12-09', w: 70 }], workouts: [] }
  })
  assert.equal(out.profile.sex, 'female')
  assert.ok(out.energy.bmr < 1780)
})

test('a target weight is stored with the goals and range-checked', async () => {
  const { saveGoals, goalsOf } = await import('../src/health/summary.js')
  saveGoals('u1', { targetWeightKg: 110 })
  assert.equal(goalsOf('u1').targetWeightKg, 110)
  saveGoals('u1', { targetWeightKg: 9999 })
  assert.equal(goalsOf('u1').targetWeightKg, null)
})

test('overview intake unifies meals and imported kcal_in, with the nutrition target', async () => {
  // Regression (2026-12-20): Stay Fit showed 420 kcal from the meals table while the
  // four-leaf tile read daily_metrics.kcal_in (null, no meals materialised there) and
  // showed "- kcal" with a different target. The overview now carries the intake the
  // same way Stay Fit computes it: meals when logged, kcal_in samples otherwise.
  const { createMeal } = await import('../src/nutrition/store.js')
  const day = '2026-12-15'
  runSql("INSERT INTO daily_metrics (uid, day, steps, updated_at) VALUES ('u1', ?, 5000, '2026-12-16T00:00:00.000Z')", day)
  createMeal('u1', { day, slot: 'lunch', name: 'Testessen', kcal: 420, protein_g: 20, carbs_g: 40, fat_g: 10 })
  const out = overview({ uid: 'u1', from: day, to: day, st, today: day })
  const row = out.daily.find(r => r.day === day)
  assert.equal(row.intakeKcal, 420)
  assert.equal(typeof out.nutritionTargetKcal, 'number')
  assert.ok(out.nutritionTargetKcal > 0)

  // Without meals, an imported kcal_in day still shows its imported value (never both summed).
  const day2 = '2026-12-16'
  runSql("INSERT INTO daily_metrics (uid, day, steps, kcal_in, updated_at) VALUES ('u1', ?, 6000, 700, '2026-12-17T00:00:00.000Z')", day2)
  const out2 = overview({ uid: 'u1', from: day2, to: day2, st, today: day2 })
  assert.equal(out2.daily.find(r => r.day === day2).intakeKcal, 700)
})

test('an implausible birth year or height is refused, not stored', async () => {
  const { saveGoals, goalsOf } = await import('../src/health/summary.js')
  saveGoals('u1', { focus: 'maintain', birthYear: 1800, heightCm: 50, sex: 'robot' })
  const goals = goalsOf('u1')
  assert.equal(goals.birthYear, null)
  assert.equal(goals.heightCm, null)
  assert.equal(goals.sex, null)
})
