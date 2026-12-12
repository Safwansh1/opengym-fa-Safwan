import { describe, expect, test } from 'vitest'
import { planIcs, ICS_FILE_NAME, GOOGLE_CALENDAR_IMPORT_URL } from './calendar-export.js'

const routines = [
  { id: 'push', name: 'Push Day', ex: [] },
  { id: 'pull', name: 'Pull Day', ex: [] },
]
const S = {
  weekStart: 1,
  routines,
  week: { 1: ['push'], 3: ['pull'] },
  dayPlan: {},
  workouts: [],
  trainWindow: { start: '17:30', end: '19:00' },
}
// 2026-12-07 is a Monday, 2026-12-09 a Wednesday.
const FROM = '2026-12-07'

describe('plan .ics export', () => {
  test('writes one event per planned day at its window', () => {
    const ics = planIcs(S, { from: FROM, days: 3 })
    expect(ics.startsWith('BEGIN:VCALENDAR')).toBe(true)
    expect(ics.trimEnd().endsWith('END:VCALENDAR')).toBe(true)
    expect(ics).toContain('DTSTART:20261207T173000')
    expect(ics).toContain('DTEND:20261207T190000')
    expect(ics).toContain('SUMMARY:Push Day')
    expect(ics).toContain('DTSTART:20261209T173000')
    expect(ics).toContain('SUMMARY:Pull Day')
    expect((ics.match(/BEGIN:VEVENT/g) || []).length).toBe(2)
  })

  test('a routine’s own window wins', () => {
    const own = { ...S, routines: [{ ...routines[0], winStart: '06:00', winEnd: '07:15' }, routines[1]] }
    const ics = planIcs(own, { from: FROM, days: 1 })
    expect(ics).toContain('DTSTART:20261207T060000')
    expect(ics).toContain('DTEND:20261207T071500')
  })

  test('a rest day and an empty day write no event', () => {
    const rest = { ...S, dayPlan: { [FROM]: 'rest' } }
    const ics = planIcs(rest, { from: FROM, days: 1 })
    expect(ics).not.toContain('BEGIN:VEVENT')
  })

  test('commas and semicolons in a name are escaped', () => {
    const ics = planIcs({ ...S, routines: [{ ...routines[0], name: 'Push, heavy; day' }] }, { from: FROM, days: 1 })
    expect(ics).toContain('SUMMARY:Push\\, heavy\\; day')
  })

  test('the exported constants name a real file and Google import page', () => {
    expect(ICS_FILE_NAME).toBe('opengym-plan.ics')
    expect(GOOGLE_CALENDAR_IMPORT_URL).toContain('calendar.google.com')
  })
})
