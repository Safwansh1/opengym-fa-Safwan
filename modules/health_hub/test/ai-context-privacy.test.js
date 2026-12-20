import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Datenschutz zuerst: Illness-Tagebuch (und spaeter die Medikamenten-Chronik) gehoeren nicht
// in den Ernaehrungs-KI-Kontext. Default ist aus; nur ein explizites includeIllness=true
// (kein Aufrufer in den Routen setzt es) wuerde die aggregierten Zahlen wieder aufnehmen.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-privacy-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { buildAiContext } = await import('../src/nutrition/context.js')
const { upsertIllnessDay } = await import('../src/health/planning.js')
const { programPrompt } = await import('../src/nutrition/program.js')
const { db } = await import('../src/db.js')

upsertIllnessDay('u1', { day: '2026-12-18', symptoms: ['GeheimSymptomXyz'], cause: 'Test', meds: 'TestMedikament' })

test('the default AI context contains no illness days or symptom names', () => {
  const ctx = buildAiContext({ uid: 'u1', st: {}, today: '2026-12-20' })
  const text = JSON.stringify(ctx)
  assert.ok(!text.includes('GeheimSymptomXyz'), 'no symptom names in the payload')
  assert.ok(!text.includes('TestMedikament'), 'no medication text in the payload')
  assert.equal(ctx.health.illnessDays, undefined)
  assert.equal(ctx.health.symptoms, undefined)
})

test('includeIllness is the only way back in, and it stays aggregated', () => {
  const ctx = buildAiContext({ uid: 'u1', st: {}, today: '2026-12-20', includeIllness: true })
  assert.equal(ctx.health.illnessDays, 1)
  assert.deepEqual(ctx.health.symptoms, { GeheimSymptomXyz: 1 })
})

test('the program prompt never mentions illness days', () => {
  const prompt = programPrompt({ health: {}, training: {}, nutrition: {}, body: {} }, {}, {})
  assert.ok(!prompt.includes('Krankentage'))
})

test.after(() => db.close())
