import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-healthai-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const ai = await import('../src/nutrition/health-ai.js')
const store = await import('../src/nutrition/store.js')
const { listTasks } = await import('../src/health/planning.js')
const { db, get } = await import('../src/db.js')

test('cleanPayload keeps only the allowlisted aggregate keys', () => {
  const out = ai.cleanPayload({
    alterGruppe: '30-39', name: 'Safwan', email: 'safwan@example.com', id: 'YSGfGCRyYb7NXnzk',
    bpAvg: '118/76', symptomCounts: { Kopfschmerzen: 2, geheim: 1 }, avgSleepHours: '7,5',
    restingHrTrend: 'steigend', hack: { a: 1 }, hrvTrend: 'fallend'
  })
  assert.deepEqual(Object.keys(out).sort(), ['alterGruppe', 'avgSleepHours', 'bpAvg', 'hrvTrend', 'restingHrTrend', 'symptomCounts'])
  assert.equal(out.bpAvg, '118/76')
  assert.equal(out.avgSleepHours, 7.5)
  const text = JSON.stringify(out)
  for (const secret of ['Safwan', 'example.com', 'YSGfGCRyYb7NXnzk', 'hack']) assert.ok(!text.includes(secret))
  // The bp field only accepts numbers.
  assert.equal(ai.cleanPayload({ bpAvg: 'javascript:alert(1)' }).bpAvg, undefined)
  assert.equal(ai.cleanPayload({ avgSleepHours: 'viel' }).avgSleepHours, undefined)
})

test('shapeAnalysis fills defaults and clamps the plan', () => {
  const out = ai.shapeAnalysis({
    summary: 'Kurz',
    findings: [{ area: 'Schlaf', observation: 'wenig', possibleCauses: ['Stress'], riskFactors: null, recommendation: 'mehr' }, {}],
    prevention: ['Spaziergang', 7],
    plan: {
      training: [{ title: 'Locker', intensity: 'extrem' }],
      breathing: [{ title: '4-7-8', minutes: 999 }],
      sleepGoalHours: 14,
      nutrition: { kcal: 100, proteinG: 900 },
      shopping: [{ name: 'Hafer', amount: 500, unit: 'g' }, { amount: 1 }]
    }
  })
  assert.equal(out.findings.length, 1)
  assert.deepEqual(out.prevention, ['Spaziergang'])
  assert.equal(out.plan.training[0].intensity, 'mittel')
  assert.equal(out.plan.breathing[0].minutes, 30)
  assert.equal(out.plan.sleepGoalHours, 10)
  assert.equal(out.plan.nutrition.kcal, 500)
  assert.equal(out.plan.nutrition.proteinG, 400)
  assert.equal(out.plan.shopping.length, 1)
  assert.match(out.disclaimer, /ärztliche Diagnose/)
})

test('generateHealthAnalysis refuses without a key or without data', async () => {
  await assert.rejects(ai.generateHealthAnalysis({ ai: { provider: 'openai', apiKey: '' }, payload: { alterGruppe: '30-39' } }), /API-Schlüssel/)
  await assert.rejects(ai.generateHealthAnalysis({ ai: { provider: 'openai', apiKey: 'k' }, payload: {} }), /Keine Statistikdaten/)
})

test('generateHealthAnalysis reads the provider answer into the stable shape', async () => {
  const fake = async () => ({
    ok: true,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify({
        summary: 'Alles ruhig', findings: [{ area: 'Herz', observation: 'HFV sinkt', recommendation: 'Ruhe' }],
        prevention: ['Schlaf'], plan: { sleepGoalHours: 9, nutrition: { kcal: 2100, proteinG: 150 }, breathing: [{ title: '4-7-8', minutes: 5 }] },
        disclaimer: 'Kein Arzt.'
      }) } }]
    })
  })
  const out = await ai.generateHealthAnalysis({ ai: { provider: 'openai', apiKey: 'k' }, payload: { alterGruppe: '30-39', avgSleepHours: 6.2 }, fetchImpl: fake })
  assert.equal(out.analysis.summary, 'Alles ruhig')
  assert.equal(out.analysis.plan.sleepGoalHours, 9)
  assert.equal(out.payload.alterGruppe, '30-39')
  assert.equal(JSON.stringify(out.payload).includes('name'), false)
})

test('saving a report and applying its plan writes the settings, sleep goal and tasks', () => {
  const report = ai.saveHealthReport('u1', {
    payload: { alterGruppe: '30-39' },
    analysis: {
      plan: {
        nutrition: { kcal: 2000, proteinG: 140 }, sleepGoalHours: 8,
        breathing: [{ title: '4-7-8 abends', minutes: 5 }],
        training: [{ title: 'Lockerer Push', details: '60 %', intensity: 'leicht' }]
      }
    }
  })
  assert.ok(report.id > 0)
  assert.equal(ai.latestHealthReport('u1').id, report.id)
  const out = ai.applyHealthPlan('u1', report.id)
  assert.equal(out.applied.length, 4)
  assert.equal(store.getSettings('u1').kcalTarget, 2000)
  assert.equal(store.getSettings('u1').proteinTargetG, 140)
  assert.equal(get('SELECT sleep_goal_min FROM profiles WHERE uid = ?', 'u1').sleep_goal_min, 480)
  const tasks = listTasks('u1')
  assert.ok(tasks.some(t => t.kind === 'relax' && t.title === '4-7-8 abends'))
  assert.ok(tasks.some(t => t.kind === 'training' && t.title === 'Lockerer Push'))
  assert.equal(out.report.applied.length, 4)
  assert.equal(ai.listHealthReports('u1').length, 1)
  assert.throws(() => ai.applyHealthPlan('u1', 999999), /Kein KI-Bericht/)
})

test.after(() => {
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
