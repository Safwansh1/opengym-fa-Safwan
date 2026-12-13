import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-program-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const program = await import('../src/nutrition/program.js')
const store = await import('../src/nutrition/store.js')
const { db, get } = await import('../src/db.js')

const CTX = {
  day: '2026-12-12',
  body: {
    sex: 'male', age: 30, heightCm: 180, weightKg: 90, targetWeightKg: 80, bmi: 27.8,
    figureType: 'm10', measurements: { bellyCm: 98, chestCm: 104, armCm: 35, legCm: 58 },
    bmr: 1850, tdee: 2700
  },
  health: {
    restingHr: { week: 55, month: 56 }, hrvMs: { month: 42 }, sleepHours: { month: 6.8 },
    sleepDeepShare: 18, sleepRemShare: 22, bpSys: { month: 122 }, bpDia: { month: 78 },
    spo2: { month: 97 }, skinTempC: 34.4, tempDeltaC: 0.2, steps: { month: 7500 },
    stress: { month: 30 }, illnessDays: 1, symptoms: { Kopfschmerzen: 1 }
  },
  training: { workouts30: 6, routines: [{ name: 'Push', exercises: 6 }], strengthSessions: 6, volumeKg: 24000, avgMinutes: 55 },
  nutrition: { exclusions: ['nuts'], preferredProteins: ['Skyr'], avgIntakeKcal: 2100, loggedDays: 14 }
}
const CHOICES = {
  goal: 'cut', periodWeeks: 12, rateKgWeek: 0.75, profession: 'mixed', mobility: 'beginner',
  sportLevel: 'beginner', exclusions: ['nuts'], sex: 'male', age: 30, heightCm: 180, weightKg: 90,
  targetWeightKg: 80, bellyCm: 98
}

test('the rule program is complete and believable', () => {
  const p = program.buildRuleProgram(CTX, CHOICES)
  assert.equal(p.source, 'rules')
  assert.equal(p.training.length, 3)
  const weekdays = p.training.map(d => d.weekday)
  assert.deepEqual(weekdays, [...weekdays].sort((a, b) => a - b))
  for (const d of p.training) {
    assert.ok(d.exercises.length >= 3)
    for (const e of d.exercises) {
      assert.ok(Object.values(program.LIB).some(l => l.name === e.name), e.name)
      assert.ok(e.sets >= 1 && e.reps >= 1)
      assert.ok(e.startWeightKg === 0 || e.startWeightKg % 2.5 === 0)
    }
  }
  assert.ok(p.nutrition.kcal >= 1200)
  assert.ok(p.nutrition.protein_g > 100)
  assert.ok(p.nutrition.stepsGoal >= 6000)
  // No recipe with an excluded ingredient.
  for (const r of p.nutrition.recipes) assert.ok(!/Skyr-Bowl/.test(r.title), 'the nut bowl is excluded')
  assert.ok(p.prognosis.expected.maxKg > 0)
  assert.ok(p.summary.includes('kcal'))
})

test('a meal plan for the whole week, and the requested mode decides what is built', () => {
  const both = program.buildRuleProgram(CTX, { ...CHOICES, mode: 'both' })
  assert.equal(both.mealPlan.days.length, 7)
  for (const d of both.mealPlan.days) {
    assert.deepEqual(d.meals.map(m => m.slot), ['breakfast', 'lunch', 'dinner'])
    for (const m of d.meals) {
      assert.ok(m.title && m.kcal > 0)
      assert.ok(m.ingredients.length > 0)
      assert.ok(m.ingredients.every(i => i.name && i.qty > 0 && i.unit))
    }
  }
  assert.match(both.transformation, /Du beginnst heute bei 90 kg/)
  assert.match(both.transformation, /Muskulatur an Schultern, Brust, Rücken und Beinen/)
  // No excluded ingredient anywhere in the week (nuts are excluded in CHOICES).
  const allNames = both.mealPlan.days.flatMap(d => d.meals.flatMap(m => m.ingredients.map(i => i.name.toLowerCase())))
  assert.ok(!allNames.some(n => /mandel|walnuss|erdnuss/.test(n)))
  assert.equal(program.buildRuleProgram(CTX, { ...CHOICES, mode: 'training' }).mealPlan, null)
  assert.deepEqual(program.buildRuleProgram(CTX, { ...CHOICES, mode: 'nutrition' }).training, [])
})

test('free-text allergies hide matching recipes', () => {
  const noNuts = program.buildRuleProgram(CTX, { ...CHOICES, exclusions: [], customExclusions: ['Keine Nüsse'] })
  const titles = noNuts.nutrition.recipes.map(r => r.title)
  assert.ok(!titles.some(t => /Skyr-Bowl/.test(t)))
  const noLentils = program.buildRuleProgram(CTX, { ...CHOICES, exclusions: [], customExclusions: ['Keine Linsen'] })
  assert.ok(!noLentils.nutrition.recipes.some(r => /Linsen/.test(r.title)))
})

test('a beginner trains less than an active person and the load follows body weight', () => {
  const beginner = program.buildRuleProgram(CTX, CHOICES)
  const active = program.buildRuleProgram(CTX, { ...CHOICES, sportLevel: 'active', mobility: 'athletic' })
  assert.ok(active.training.length > beginner.training.length)
  const heavy = program.buildRuleProgram({ ...CTX, body: { ...CTX.body, weightKg: 120 } }, CHOICES)
  const light = program.buildRuleProgram({ ...CTX, body: { ...CTX.body, weightKg: 60 } }, CHOICES)
  const squat = p => p.training.flatMap(d => d.exercises).find(e => e.name === 'barbell full squat')?.startWeightKg
  assert.ok(squat(heavy) > squat(light))
})

test('the AI answer is merged and every bad part falls back to the rules', () => {
  const rules = program.buildRuleProgram(CTX, CHOICES)
  const shaped = program.shapeProgram({
    summary: 'KI-Plan',
    training: [{ weekday: 2, name: 'KI-Tag', exercises: [{ name: 'barbell bench press', sets: 99, reps: 8, startWeightKg: 40 }] }, { weekday: 9, exercises: [] }],
    nutrition: { kcal: 50000, protein_g: 'viel', stepsGoal: 50000 },
    coaching: ['A', 7, '']
  }, rules)
  assert.equal(shaped.source, 'ai')
  assert.equal(shaped.summary, 'KI-Plan')
  assert.equal(shaped.training.length, 1)
  assert.equal(shaped.training[0].weekday, 2)
  assert.equal(shaped.training[0].exercises[0].sets, 10) // clamped
  assert.equal(shaped.nutrition.kcal, 8000) // clamped, never 50000
  assert.equal(shaped.nutrition.protein_g, rules.nutrition.protein_g) // invalid -> rules
  assert.equal(shaped.nutrition.stepsGoal, 30000)
  assert.deepEqual(shaped.coaching, ['A'])
  // A junk answer leaves the rules as they were.
  const junk = program.shapeProgram('nope', rules)
  assert.equal(junk.training.length, rules.training.length)
})

test('without a key the rules run; a failing provider also falls back, never throws', async () => {
  const noKey = await program.generateProgram({ ai: { provider: 'openai', apiKey: '' }, ctx: CTX, choices: CHOICES })
  assert.equal(noKey.source, 'rules')
  assert.match(noKey.note, /Kein API-Schlüssel/)
  const failing = async () => { throw new Error('network down') }
  const fallback = await program.generateProgram({ ai: { provider: 'openai', apiKey: 'k' }, ctx: CTX, choices: CHOICES, fetchImpl: failing })
  assert.equal(fallback.source, 'rules')
  assert.match(fallback.note, /network down/)
})

test('a provider answer becomes the program', async () => {
  const fake = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: JSON.stringify({
      summary: 'KI-Plan', training: [{ weekday: 1, name: 'Push', exercises: [{ name: 'push-up', sets: 3, reps: 12 }] }],
      nutrition: { kcal: 2300, protein_g: 170 }, coaching: ['Schlaf zuerst']
    }) } }] })
  })
  const out = await program.generateProgram({ ai: { provider: 'openai', apiKey: 'k' }, ctx: CTX, choices: CHOICES, fetchImpl: fake })
  assert.equal(out.source, 'ai')
  assert.equal(out.training[0].name, 'Push')
  assert.equal(out.nutrition.kcal, 2300)
  assert.equal(out.prognosis.expected.maxKg > 0, true)
})

test('applying writes nutrition, steps and the report', () => {
  const p = program.buildRuleProgram(CTX, CHOICES)
  const out = program.applyProgram('u1', p)
  assert.equal(out.training.length, 3)
  assert.equal(store.getSettings('u1').kcalTarget, p.nutrition.kcal)
  assert.equal(store.getSettings('u1').proteinTargetG, p.nutrition.protein_g)
  assert.equal(get('SELECT steps_goal_daily FROM profiles WHERE uid = ?', 'u1').steps_goal_daily, p.nutrition.stepsGoal)
  const report = get("SELECT report FROM onboarding WHERE uid = 'u1'")
  assert.ok(JSON.parse(report.report).expected.maxKg > 0)
})

test.after(() => {
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
