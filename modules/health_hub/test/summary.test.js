import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-summary-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { overview } = await import('../src/health/summary.js')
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

test('an implausible birth year or height is refused, not stored', async () => {
  const { saveGoals, goalsOf } = await import('../src/health/summary.js')
  saveGoals('u1', { focus: 'maintain', birthYear: 1800, heightCm: 50, sex: 'robot' })
  const goals = goalsOf('u1')
  assert.equal(goals.birthYear, null)
  assert.equal(goals.heightCm, null)
  assert.equal(goals.sex, null)
})
