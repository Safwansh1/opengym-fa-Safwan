import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-onboarding-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const ob = await import('../src/nutrition/onboarding.js')
const store = await import('../src/nutrition/store.js')
const { db } = await import('../src/db.js')

test('BMI and the figure picker follow height, weight and waist', () => {
  assert.equal(ob.bmiOf(80, 180), 24.7)
  assert.equal(ob.bmiOf(null, 180), null)
  const slim = ob.pickFigureType({ sex: 'male', bmi: ob.bmiOf(62, 182), bellyCm: 70 })
  const heavy = ob.pickFigureType({ sex: 'male', bmi: ob.bmiOf(130, 178), bellyCm: 128 })
  const idx = f => ob.FIGURE_TYPES.male.findIndex(x => x.id === f.id)
  assert.ok(idx(slim) < idx(heavy))
  assert.equal(ob.FIGURE_TYPES.male.length, 19)
  assert.equal(ob.FIGURE_TYPES.female.length, 19)
  const woman = ob.pickFigureType({ sex: 'female', bmi: 22, bellyCm: 70 })
  assert.ok(woman.id.startsWith('w'))
  // Nothing known still returns a type instead of throwing.
  assert.ok(ob.pickFigureType({}).id)
})

test('energy need uses Mifflin and the job PAL', () => {
  const man = ob.estimateTdee({ sex: 'male', age: 30, heightCm: 180, weightKg: 80, profession: 'desk' })
  const woman = ob.estimateTdee({ sex: 'female', age: 30, heightCm: 165, weightKg: 60, profession: 'desk' })
  assert.ok(man.tdee > woman.tdee)
  const site = ob.estimateTdee({ sex: 'male', age: 30, heightCm: 180, weightKg: 80, profession: 'site' })
  assert.ok(site.tdee > man.tdee)
  assert.equal(ob.estimateTdee({ sex: 'male', age: 30 }), null)
})

test('the prognosis keeps min under max and ends the table at the projected weight', () => {
  const report = ob.prognosis({
    sex: 'male', age: 35, heightCm: 180, weightKg: 95, targetWeightKg: 82,
    bellyCm: 102, chestCm: 106, armCm: 36, legCm: 60,
    goal: 'cut', periodWeeks: 12, rateKgWeek: 0.75, profession: 'mixed', mobility: 'beginner'
  }, { startDay: '2026-12-12' })
  assert.equal(report.periodWeeks, 12)
  assert.ok(report.expected.maxKg > report.expected.minKg)
  assert.ok(report.expected.maxWeightKg < 95)
  assert.ok(report.expected.minWeightKg > report.expected.maxWeightKg)
  assert.equal(report.table.at(-1).week, 12)
  assert.equal(report.table.at(-1).weightMax, report.expected.maxWeightKg)
  assert.ok(report.table.at(-1).bellyCm < report.table[0].bellyCm)
  assert.ok(report.targetKcal > 0)
  assert.ok(report.proteinG > 0)
  assert.ok(report.energy.tdee > report.targetKcal)
  assert.equal(report.table[1].day, '2026-12-26')
  assert.ok(report.progression.length > 1)
  assert.equal(report.figure.id, ob.pickFigureType({ sex: 'male', bmi: report.bmi, bellyCm: 102 }).id)
})

test('the rate is clamped and a long hard cut cannot eat the whole person', () => {
  const wild = ob.prognosis({ weightKg: 70, heightCm: 175, age: 30, periodWeeks: 32, rateKgWeek: 9, goal: 'cut' })
  assert.equal(wild.rateKgWeek, ob.MAX_RATE)
  assert.ok(wild.expected.maxKg <= 70 * 0.3 + 0.01)
  assert.ok(wild.expected.maxWeightKg > 40)
  const low = ob.prognosis({ weightKg: 70, heightCm: 175, age: 30, periodWeeks: 4, rateKgWeek: 0.1 })
  assert.equal(low.rateKgWeek, 0.5)
})

test('a bulk projects upward and wellbeing stays flat', () => {
  const bulk = ob.prognosis({ weightKg: 70, heightCm: 175, age: 25, goal: 'bulk', periodWeeks: 6, rateKgWeek: 0.5 })
  assert.ok(bulk.expected.maxWeightKg > 70)
  assert.equal(bulk.expected.direction, 1)
  const well = ob.prognosis({ weightKg: 70, heightCm: 175, age: 25, goal: 'wellbeing', periodWeeks: 6 })
  assert.equal(well.expected.maxKg, 0)
  assert.equal(well.expected.maxWeightKg, 70)
})

test('the beginner progression rises every two weeks, the athletic one does not', () => {
  const beginner = ob.progressionPlan({ mobility: 'beginner', weeks: 8 })
  assert.ok(beginner.at(-1).stepsFactor > beginner[0].stepsFactor)
  assert.ok(beginner.at(-1).weightFactor >= beginner[0].weightFactor)
  const athletic = ob.progressionPlan({ mobility: 'athletic', weeks: 8 })
  assert.equal(athletic.length, 1)
  assert.equal(athletic[0].stepsFactor, 1)
})

test('the wizard saves its steps and merges later answers', () => {
  const first = ob.saveOnboarding('u1', { step: 2, data: { sex: 'female', weightKg: 64, heightCm: 168, age: 29 } })
  assert.equal(first.saved.step, 2)
  assert.equal(first.saved.data.sex, 'female')
  const second = ob.saveOnboarding('u1', { step: 4, data: { goal: 'recomp', periodWeeks: 6 } })
  assert.equal(second.saved.step, 4)
  assert.equal(second.saved.data.weightKg, 64)
  assert.equal(second.saved.data.goal, 'recomp')
  // A step never moves backwards on its own.
  const back = ob.saveOnboarding('u1', { step: 1, data: { figureType: 'w5' } })
  assert.equal(back.saved.step, 4)
  assert.equal(back.saved.figureType, 'w5')
  assert.equal(back.options.figures.female.length, 19)
  // The step-2 suggestion uses the same picker the prognosis does.
  assert.ok(back.saved.suggestedFigure.id.startsWith('w'))
})

test('completing the wizard stores the report and applies the settings', () => {
  const out = ob.completeOnboarding('u1', {
    data: {
      sex: 'female', weightKg: 64, heightCm: 168, age: 29, targetWeightKg: 60,
      goal: 'cut', periodWeeks: 4, rateKgWeek: 0.5, exclusions: ['nuts', 'lactose']
    }
  }, { st: null, today: '2026-12-12' })
  assert.ok(out.report.expected.maxKg > 0)
  assert.equal(out.saved.completedAt != null, true)
  assert.equal(out.saved.report.startDay, '2026-12-12')
  const settings = store.getSettings('u1')
  assert.deepEqual(settings.exclusions, ['nuts', 'lactose'])
  assert.equal(settings.kcalTarget, out.report.targetKcal)
  assert.equal(settings.proteinTargetG, out.report.proteinG)
  assert.equal(ob.latestReport('u1').startWeightKg, 64)
  const ai = store.getAiSettings('u1')
  assert.equal(ai.goalMode, 'cut')
})

test.after(() => {
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
