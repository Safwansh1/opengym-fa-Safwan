// The doctor printout (lib/doctor-print.js): one page with the vital averages, the active
// medications and the illness days of the window; empty sections say so instead of vanishing.
import { describe, it, expect } from 'vitest'
import { doctorPrintHtml } from './doctor-print.js'

const summary = {
  days: 30, from: '2026-11-21', to: '2026-12-20',
  vitals: { sleepAvgMin: 440, restingHrAvg: 55, hrAvg: 72, spo2Avg: 97.5, stepsAvg: 9000, daysWithData: 2 },
  medications: [
    { name: 'Vitamin D', dose: '1000 IE', schedule: '08:00', frequency: 'daily', start_day: '2026-12-01', end_day: '', notes: 'zum Frühstück' }
  ],
  illness: [
    { day: '2026-12-18', symptoms: ['Husten', 'Fieber'], cause: 'Infekt', meds: 'Tee', notes: 'besser geworden' }
  ]
}

describe('doctorPrintHtml', () => {
  it('prints title, vitals, medications and illness days on one shell page', () => {
    const html = doctorPrintHtml(summary)
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('Doctor summary')
    expect(html).toContain('Vitamin D')
    expect(html).toContain('1000 IE')
    expect(html).toContain('Husten')
    expect(html).toContain('Infekt')
    // Averages: 440 min sleep as 7 h 20 min, steps rounded and grouped by the locale formatter.
    expect(html).toContain('7')
    expect(html).toContain('20')
    expect(html).toContain('55')
    expect(html).toContain('9,000')
  })

  it('escapes user text and handles empty sections', () => {
    const html = doctorPrintHtml({
      ...summary, medications: [{ name: '<script>x</script>', frequency: 'daily' }], illness: []
    })
    expect(html).not.toContain('<script>x</script>')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('No illness days in this period.')
  })

  it('shows a dash for missing vitals instead of inventing numbers', () => {
    const html = doctorPrintHtml({ ...summary, vitals: {} })
    expect(html).toContain('–')
    expect(html).not.toContain('No medications recorded.')
  })
})
