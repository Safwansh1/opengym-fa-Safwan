import { describe, expect, it } from 'vitest'
import { buildAnonymizedStatsPayload, KNOWN_SYMPTOMS } from './anonymized-stats.js'

const daily = Array.from({ length: 20 }, (_, i) => ({
  day: `2026-12-${String(i + 1).padStart(2, '0')}`,
  sleep_min: 400 + i, resting_hr: 52 + (i % 3), bp_sys: 118, bp_dia: 76,
  skin_temp_c: i === 19 ? 35.2 : 34.4, spo2_avg: 96 + (i % 2), stress_avg: 24,
  active_kcal: 300 + i
}))

describe('buildAnonymizedStatsPayload', () => {
  it('never carries a name, e-mail, account id, birth date or a free note', () => {
    const payload = buildAnonymizedStatsPayload({
      name: 'Safwan', email: 'safwan@example.com', id: 'YSGfGCRyYb7NXnzk', uid: 'YSGfGCRyYb7NXnzk',
      birthYear: 1996, birthDate: '1996-04-01', notes: [{ text: 'Safwan hatte Grippe' }],
      age: 30, sex: 'male', heightCm: 180, weightKg: 80,
      daily, hrv: [{ day: '2026-12-01', value: 42 }], series: [{ day: '2026-12-01', deficit: 400 }],
      breathing: [{ minutes: 10 }], tasksPct: 60,
      illness: [
        { day: '2026-12-02', symptoms: ['Kopfschmerzen', 'Safwan-Spezial'], cause: 'Stress mit Safwan', meds: 'Ibuprofen', notes: 'private note' },
        { day: '2026-12-05', symptoms: ['Kopfschmerzen', 'Husten'], cause: 'Erkältung', meds: '', notes: '' }
      ]
    })
    const text = JSON.stringify(payload)
    for (const secret of ['Safwan', 'safwan@example.com', 'YSGfGCRyYb7NXnzk', '1996', 'Grippe', 'Ibuprofen', 'private note', 'Stress mit']) {
      expect(text).not.toContain(secret)
    }
    // Unknown symptom labels are dropped; the fixed ones are counted.
    expect(payload.symptomCounts).toEqual({ Kopfschmerzen: 2, Husten: 1 })
    for (const key of Object.keys(payload.symptomCounts)) expect(KNOWN_SYMPTOMS).toContain(key)
    expect(payload.illnessDays).toBe(2)
  })

  it('keeps only the aggregate fields, in the documented shape', () => {
    const payload = buildAnonymizedStatsPayload({
      age: 37, sex: 'female', heightCm: 165, weightKg: 70, sleepGoalMin: 480,
      daily, hrv: [{ value: 30 }, { value: 32 }, { value: 34 }, { value: 36 }],
      series: [{ deficit: 300 }, { deficit: 500 }], breathing: [{ minutes: 5 }, { minutes: 7.5 }], tasksPct: 75
    })
    expect(Object.keys(payload).sort()).toEqual([
      'alterGruppe', 'avgHrv', 'avgRestingHr', 'avgSleepHours', 'avgStress', 'bmiBereich',
      'bpAvg', 'breathingMinutes', 'calorieBalance', 'geschlecht', 'hrvTrend', 'restingHrTrend',
      'sleepGoalHours', 'spo2Min', 'tasksPct', 'tempDelta', 'workoutLoad'
    ])
    expect(payload.alterGruppe).toBe('30-39')
    expect(payload.geschlecht).toBe('weiblich')
    expect(payload.bmiBereich).toBe('25-29,9')
    expect(payload.sleepGoalHours).toBe(8)
    expect(payload.hrvTrend).toBe('steigend')
    expect(payload.bpAvg).toBe('118/76')
    expect(payload.calorieBalance).toBe(400)
    expect(payload.breathingMinutes).toBe(13)
  })

  it('an empty input gives an empty payload, not a crash', () => {
    expect(buildAnonymizedStatsPayload()).toEqual({})
    expect(buildAnonymizedStatsPayload(null)).toEqual({})
    expect(buildAnonymizedStatsPayload({ daily: [] })).toEqual({})
  })

  it('a rising resting pulse is reported as a trend', () => {
    const rising = Array.from({ length: 10 }, (_, i) => ({ resting_hr: 50 + i * 2 }))
    expect(buildAnonymizedStatsPayload({ daily: rising }).restingHrTrend).toBe('steigend')
    const flat = Array.from({ length: 10 }, () => ({ resting_hr: 55 }))
    expect(buildAnonymizedStatsPayload({ daily: flat }).restingHrTrend).toBe('stabil')
  })
})
