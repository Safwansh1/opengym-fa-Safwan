// The on-phone stress estimate (lib/stress-estimate.js): HRV + resting/average heart
// rate against the own 14-day baseline. Source is always 'estimated' — it never
// touches the imported Huawei values, which the UI shows next to it as 'huawei'.
import { describe, it, expect } from 'vitest'
import { estimateStressSeries, stressBand } from './stress-estimate.js'

const days = n => Array.from({ length: n }, (_, i) => ({
  day: `2026-12-${String(i + 1).padStart(2, '0')}`, hrv: 60, restingHr: 50, hrAvg: 70
}))

describe('estimateStressSeries', () => {
  it('a day at its own baseline is neutral (Normal)', () => {
    const out = estimateStressSeries([...days(14), { day: '2026-12-15', hrv: 60, restingHr: 50, hrAvg: 70 }])
    const last = out.at(-1)
    expect(last.value).toBe(35)
    expect(last.band).toBe('Normal')
    expect(last.source).toBe('estimated')
  })

  it('halved HRV plus raised resting pulse reads as high stress', () => {
    const out = estimateStressSeries([...days(14), { day: '2026-12-15', hrv: 30, restingHr: 60, hrAvg: 78 }])
    expect(out.at(-1).value).toBeGreaterThanOrEqual(75)
    expect(out.at(-1).band).toBe('Hoch')
  })

  it('without HRV the resting/average pulse deviation alone carries', () => {
    const base = days(14).map(d => ({ ...d, hrv: null }))
    const out = estimateStressSeries([...base, { day: '2026-12-15', hrv: null, restingHr: 58, hrAvg: 76 }])
    expect(out.at(-1).value).not.toBeNull()
    expect(out.at(-1).value).toBeGreaterThan(35)
  })

  it('too little baseline means no estimate for that day', () => {
    const out = estimateStressSeries([{ day: '2026-12-01', hrv: 50, restingHr: 55, hrAvg: 70 }])
    expect(out[0].value).toBeNull()
    expect(out[0].band).toBeNull()
  })

  it('never mutates the imported values it was given', () => {
    const input = [...days(14), { day: '2026-12-15', hrv: 30, restingHr: 60, hrAvg: 78, stress_avg: 39 }]
    const copy = JSON.parse(JSON.stringify(input))
    estimateStressSeries(input)
    expect(input).toEqual(copy)
  })
})

describe('stressBand', () => {
  it('uses the same bands as the imported stress display', () => {
    expect(stressBand(10)).toBe('Niedrig')
    expect(stressBand(39)).toBe('Normal')
    expect(stressBand(42)).toBe('Normal')
    expect(stressBand(60)).toBe('Mittel')
    expect(stressBand(90)).toBe('Hoch')
    expect(stressBand(null)).toBeNull()
  })
})
