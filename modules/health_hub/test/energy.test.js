import test from 'node:test'
import assert from 'node:assert/strict'
import { bmrMifflin, stepsKcal, strengthKcal, energyModel, recommend, adaptiveTdee, FOCI } from '../src/health/energy.js'

test('Mifflin-St Jeor', () => {
  assert.equal(bmrMifflin({ sex: 'male', age: 30, heightCm: 180, weightKg: 80 }), 1780)
  assert.equal(bmrMifflin({ sex: 'female', age: 30, heightCm: 180, weightKg: 80 }), 1614)
  assert.equal(bmrMifflin({ sex: null, age: 30, heightCm: 180, weightKg: 80 }), 1697)
  assert.equal(bmrMifflin({ age: 30, heightCm: 180, weightKg: 80 }), 1697)
  assert.equal(bmrMifflin({ sex: 'male', age: 0, heightCm: 180, weightKg: 80 }), null)
})

test('steps and strength energy', () => {
  assert.equal(stepsKcal(10000, { heightCm: 180, weightKg: 80 }), 317)
  assert.equal(stepsKcal(0), 0)
  assert.equal(strengthKcal([{ durationMin: 60 }], 80), 420)
  assert.equal(strengthKcal([{ durationMin: 0 }], 80), 0)
})

test('a measured active-energy total is not double-counted with its own workouts', () => {
  const model = energyModel({
    profile: { sex: 'male', birthYear: 1996, heightCm: 180 },
    weightKg: 80,
    daily: { steps: 9000, active_kcal: 700 },
    importedWorkouts: [{ calories: 400 }],
    strengthSessions: [{ durationMin: 60 }]
  })
  assert.equal(model.model, 'measured')
  assert.equal(model.activeKcal, 700)
  // base = 1780*1.15 = 2047, + 700 measured + 420 lifting
  assert.equal(model.tdee, 2047 + 700 + 420)
  assert.equal(model.strengthKcal, 420)
})

test('without an active-energy total, steps plus workouts are estimated', () => {
  const model = energyModel({
    profile: { sex: 'male', birthYear: 1996, heightCm: 180 }, weightKg: 80,
    daily: { steps: 10000 }, importedWorkouts: [{ calories: 200 }], strengthSessions: []
  })
  assert.equal(model.model, 'estimated')
  assert.equal(model.activeKcal, 317 + 200)
})

test('a cut is capped, floored and split into macros', () => {
  const energy = { tdee: 2500, bmr: 1780 }
  const rec = recommend({
    energy, goals: { focus: 'cut', targetRateKgWeek: -0.5 }, weightKg: 80, sex: 'male'
  })
  assert.equal(rec.kcal, 2125)          // TDEE - min(0.5 kg/wk, 15%)
  assert.equal(rec.deficit, -375)
  assert.equal(rec.protein_g, 168)
  assert.equal(rec.fat_g, 64)
  assert.ok(rec.carbs_g > 0)
  assert.ok(rec.kcal >= rec.floor)
})

test('maintenance and bulk move the intake the right way', () => {
  const maintain = recommend({ energy: { tdee: 2500, bmr: 1780 }, goals: { focus: 'maintain' }, weightKg: 80, sex: 'male' })
  assert.equal(maintain.kcal, 2500)
  assert.equal(maintain.deficit, 0)
  const bulk = recommend({ energy: { tdee: 2500, bmr: 1780 }, goals: { focus: 'bulk' }, weightKg: 80, sex: 'male' })
  assert.equal(bulk.kcal, 2750)
  assert.ok(bulk.deficit > 0)
})

test('the safety floor wins over a too-large deficit', () => {
  const rec = recommend({
    energy: { tdee: 1700, bmr: 1600 }, goals: { focus: 'cut', targetRateKgWeek: -1 }, weightKg: 80, sex: 'male'
  })
  assert.ok(rec.kcal >= rec.floor)
  assert.ok(rec.notes.some(n => /floor/i.test(n)))
})

test('adaptive TDEE needs enough intake days and weigh-ins', () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, '0')}`, kcal_in: 2000 }))
  const weights = [{ d: '2026-12-01', w: 80 }, { d: '2026-12-07', w: 79.5 }, { d: '2026-12-15', w: 79 }]
  const model = adaptiveTdee({ rows, weights })
  assert.ok(model)
  assert.equal(model.tdee, 2550)
  assert.equal(adaptiveTdee({ rows: rows.slice(0, 4), weights }), null)
})

test('the focus table has the three goals the UI offers', () => {
  assert.deepEqual(Object.keys(FOCI), ['cut', 'maintain', 'bulk'])
})
