// The phone-side health AI (lib/health-ai-device.js): the user's own BYOK key, and the
// privacy gate — no symptom counts, no illness days, no medication/chronicle keys in
// anything sent, at any depth.
import { describe, it, expect } from 'vitest'
import { stripSensitiveKeys, parseJsonText, normalizeAnalysis, runDeviceHealthAi } from './health-ai-device.js'

const payload = {
  alterGruppe: '30-39',
  avgSleepHours: 7.2,
  symptomCounts: { Kopfschmerzen: 3 },
  illnessDays: 4,
  nested: { medications: ['Ibuprofen'], steps: 9000, deep: { chronicNotes: 'frei' } },
  list: [{ symptom: 'Husten' }, { kcal: 400 }]
}

describe('stripSensitiveKeys', () => {
  it('removes symptom/illness/medication/chronic keys at every depth', () => {
    const out = stripSensitiveKeys(payload)
    expect(out.symptomCounts).toBeUndefined()
    expect(out.illnessDays).toBeUndefined()
    expect(out.nested.medications).toBeUndefined()
    expect(out.nested.deep.chronicNotes).toBeUndefined()
    expect(out.list[0]).toEqual({})
    expect(out.nested.steps).toBe(9000)
    expect(out.list[1]).toEqual({ kcal: 400 })
    expect(out.alterGruppe).toBe('30-39')
    // The input is not mutated.
    expect(payload.symptomCounts).toBeDefined()
  })
})

describe('parseJsonText', () => {
  it('reads fenced and prose-wrapped JSON', () => {
    expect(parseJsonText('```json\n{"a":1}\n```')).toEqual({ a: 1 })
    expect(parseJsonText('Hier ist die Antwort: {"a":2} fertig.')).toEqual({ a: 2 })
    expect(() => parseJsonText('kein json')).toThrow()
  })
})

describe('normalizeAnalysis', () => {
  it('shapes the model answer like the server report', () => {
    const out = normalizeAnalysis({
      summary: 'Kurz.',
      findings: [{ area: 'Schlaf', observation: 'Wenig', possibleCauses: ['Stress'], riskFactors: 'x', recommendation: 'Früher ins Bett' }],
      prevention: ['Lichtpause'],
      plan: { sleepGoalHours: 8 }
    })
    expect(out.summary).toBe('Kurz.')
    expect(out.findings[0]).toMatchObject({ area: 'Schlaf', observation: 'Wenig', recommendation: 'Früher ins Bett' })
    expect(out.findings[0].riskFactors).toEqual([])
    expect(out.plan.sleepGoalHours).toBe(8)
    expect(normalizeAnalysis(null).summary).toBe('')
  })
})

describe('runDeviceHealthAi', () => {
  const fakeAdapter = seen => ({
    invoke: async opts => { seen.push(opts); return { code: 0, text: '{"summary":"ok"}' } }
  })

  it('refuses without a BYOK device config or key', async () => {
    await expect(runDeviceHealthAi({ system: 's', instruction: 'i', payload: {} },
      { device: { mode: 'off', provider: 'openai' }, key: 'k', adapters: { openai: fakeAdapter([]) } }))
      .rejects.toMatchObject({ code: 'no-device-key' })
    await expect(runDeviceHealthAi({ system: 's', instruction: 'i', payload: {} },
      { device: { mode: 'byok', provider: 'openai' }, key: null, adapters: { openai: fakeAdapter([]) } }))
      .rejects.toMatchObject({ code: 'no-device-key' })
  })

  it('sends only the stripped payload and returns the model text', async () => {
    const seen = []
    const text = await runDeviceHealthAi(
      { system: 'SYS', instruction: 'Analysiere:', payload },
      { device: { mode: 'byok', provider: 'openai', model: 'gpt-test' }, key: 'secret-key',
        adapters: { openai: fakeAdapter(seen) }, fetch: async () => { throw new Error('must not fetch directly') }, timeoutMs: 1234 })
    expect(text).toBe('{"summary":"ok"}')
    expect(seen).toHaveLength(1)
    expect(seen[0].system).toBe('SYS')
    expect(seen[0].model).toBe('gpt-test')
    expect(seen[0].prompt).not.toContain('symptomCounts')
    expect(seen[0].prompt).not.toContain('Kopfschmerzen')
    expect(seen[0].prompt).not.toContain('illnessDays')
    expect(seen[0].prompt).not.toContain('Ibuprofen')
    expect(seen[0].prompt).toContain('9000')
    expect(seen[0].env.OPENAI_API_KEY).toBe('secret-key')
  })

  it('surfaces provider failures as device-ai-failed', async () => {
    const adapter = { invoke: async () => ({ code: 1, text: '', stderr: 'rate limited' }) }
    await expect(runDeviceHealthAi({ system: 's', instruction: 'i', payload: {} },
      { device: { mode: 'byok', provider: 'openai' }, key: 'k', adapters: { openai: adapter }, fetch: async () => {}, timeoutMs: 1 }))
      .rejects.toMatchObject({ code: 'device-ai-failed' })
  })
})
