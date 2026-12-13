import { describe, expect, test } from 'vitest'
import {
  normaliseSchedule, workBlocks, freeWindows, preferredFreeWindow, scheduledTrainingWindow,
  parseIcs, eventBlocksOn, findFreeSlot, calendarWindowFor, nextFreeDay, calendarNote,
  stepGoalFor, mobilityImpulses, mergeIntervals, stepGoalFor as goal, parseIcsMoment,
  weekdayOf, addDaysIso, STEP_GOAL_MIN, STEP_GOAL_MAX,
} from './dayflow.js'

// 2026-12-07 is a Monday, 2026-12-12 a Saturday.
const MON = '2026-12-07'
const SAT = '2026-12-12'

const work = extra => normaliseSchedule({
  employment: 'work', wake: '06:30', sleep: '22:30', leave: '07:15',
  workStart: '08:00', workEnd: '16:30', home: '17:00',
  lunchFrom: '12:00', lunchTo: '12:30', workdays: [1, 2, 3, 4, 5], activity: 'computer',
  ...extra,
})

describe('daily flow: work hours and free windows', () => {
  test('no job means the whole waking day is free', () => {
    const s = normaliseSchedule({ employment: 'none' })
    expect(freeWindows(s, 1)).toEqual([{ start: 7 * 60, end: 23 * 60 }])
    expect(scheduledTrainingWindow(s, MON)).toBeNull()
    expect(s.employment).toBe('none')
    expect(s.workdays).toEqual([1, 2, 3, 4, 5])
  })

  test('a work day blocks commute, work and lunch, and leaves morning and evening', () => {
    const blocks = workBlocks(work(), 1)
    const kinds = blocks.map(b => b.kind)
    expect(kinds).toContain('commute')
    expect(kinds).toContain('work')
    const free = freeWindows(work(), 1)
    expect(free[0]).toEqual({ start: 6 * 60 + 30, end: 7 * 60 + 15 })
    expect(free.at(-1)).toEqual({ start: 17 * 60, end: 22 * 60 + 30 })
    // The evening is preferred and rounded to the half hour.
    expect(preferredFreeWindow(work(), 1)).toEqual({ start: 17 * 60, end: 22 * 60 + 30 })
    expect(scheduledTrainingWindow(work(), MON)).toEqual({ start: 17 * 60, end: 18 * 60 + 30 })
  })

  test('a day off keeps the plan window, not a work window', () => {
    expect(workBlocks(work(), 6)).toEqual([])
    expect(scheduledTrainingWindow(work(), SAT)).toBeNull()
    expect(freeWindows(work(), 6)).toEqual([{ start: 6 * 60 + 30, end: 22 * 60 + 30 }])
  })

  test('a shorter evening falls back to the morning before work', () => {
    const s = work({ home: '20:30', sleep: '22:00' })
    const free = freeWindows(s, 1)
    // Morning 06:30–07:15 is only 45 min; the evening 20:30–22:00 is 90 min.
    expect(scheduledTrainingWindow(s, MON)).toEqual({ start: 20 * 60 + 30, end: 22 * 60 })
    expect(free.some(w => w.start >= 20 * 60)).toBe(true)
  })
})

describe('daily flow: .ics calendar', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'BEGIN:VEVENT',
    'UID:dentist@example',
    'SUMMARY:Zahnarzt',
    'DTSTART:20261207T170000',
    'DTEND:20261207T180000',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:holiday@example',
    'SUMMARY:Urlaub',
    'DTSTART;VALUE=DATE:20261212',
    'DTEND;VALUE=DATE:20261215',
    'END:VEVENT',
    'BEGIN:VEVENT',
    'UID:call@example',
    'SUMMARY:Teamcall',
    'DTSTART:20261207T090000Z',
    'DTEND:20261207T093000Z',
    'RRULE:FREQ=WEEKLY;COUNT=3',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')

  test('timed, all-day and recurring events are read', () => {
    const events = parseIcs(ics)
    expect(events).toHaveLength(5)
    const dentist = events.find(e => e.summary === 'Zahnarzt')
    expect(dentist).toMatchObject({ start: '2026-12-07', startMin: 17 * 60, endMin: 18 * 60, allDay: false })
    const holiday = events.find(e => e.summary === 'Urlaub')
    expect(holiday).toMatchObject({ start: '2026-12-12', end: '2026-12-15', allDay: true })
    const calls = events.filter(e => e.summary === 'Teamcall')
    expect(calls.length).toBe(3)
    expect(calls[0].start).toBe('2026-12-07')
  })

  test('an event overlaps the window and the next same-day slot is found', () => {
    const events = parseIcs(ics)
    const base = { start: 17 * 60, end: 18 * 60 + 30 }
    const moved = calendarWindowFor(work(), events, MON, base)
    expect(moved.conflict).toBe(true)
    expect(moved.movedFrom).toEqual(base)
    expect(moved.start).toBeGreaterThanOrEqual(18 * 60)
    expect(moved.end - moved.start).toBe(base.end - base.start)
    expect(calendarNote(moved, MON)).toBe(`📅 Training wegen Kalendertermin automatisch auf Mo., ${String(Math.floor(moved.start / 60)).padStart(2, '0')}:${String(moved.start % 60).padStart(2, '0')} Uhr verschoben`)
  })

  test('an all-day event blocks the day and suggests the next free day', () => {
    const events = parseIcs(ics)
    const base = { start: 17 * 60, end: 18 * 60 + 30 }
    const blocked = calendarWindowFor(work(), events, SAT, base)
    expect(blocked.conflict).toBe(true)
    expect(blocked.blocked).toBe(true)
    expect(blocked.suggested?.iso).toBe('2026-12-15')
    expect(calendarNote(blocked, SAT)).toMatch(/^📅 Kalender belegt den Tag\. Nächster freier Termin: Di\., \d{2}:\d{2} Uhr$/)
  })

  test('a day with no event is left exactly as it was', () => {
    const base = { start: 17 * 60, end: 18 * 60 + 30 }
    expect(calendarWindowFor(work(), parseIcs(ics), '2026-12-08', base)).toBe(base)
    expect(eventBlocksOn(parseIcs(ics), '2026-12-08')).toEqual([])
  })

  test('parsing tolerates malformed and empty text', () => {
    expect(parseIcs('')).toEqual([])
    expect(parseIcs('not a calendar')).toEqual([])
    expect(parseIcsMoment('DTSTART', 'nonsense')).toBeNull()
  })

  test('all-day fallback walks to the next day even when today is full', () => {
    const allDay = [{ id: 'x', summary: 'Frei', start: '2026-12-07', end: '2026-12-12', allDay: true }]
    const next = nextFreeDay(work(), allDay, MON, 90)
    expect(next?.iso).toBe('2026-12-12')
  })
})

describe('daily flow: step goal and impulses', () => {
  test('a sitting job with few steps gets the top of the band', () => {
    expect(stepGoalFor({ activity: 'computer', avgSteps: 3000 })).toBe(10000)
    expect(stepGoalFor({ activity: 'computer', avgSteps: 6000 })).toBe(9500)
    expect(stepGoalFor({ activity: 'computer', avgSteps: 9000 })).toBe(8500)
    expect(stepGoalFor({ activity: 'physical', avgSteps: 3000 })).toBe(8500)
    expect(stepGoalFor({ activity: 'mixed', avgSteps: 5000 })).toBe(9000)
    for (const activity of ['computer', 'mixed', 'physical']) {
      const g = goal({ activity, avgSteps: 0 })
      expect(g).toBeGreaterThanOrEqual(STEP_GOAL_MIN)
      expect(g).toBeLessThanOrEqual(STEP_GOAL_MAX)
    }
  })

  test('impulses appear after waking, at lunch on workdays only, and before sleep', () => {
    const monday = mobilityImpulses(work(), 1)
    expect(monday.map(i => i.id)).toEqual(['morning', 'midday', 'evening'])
    const morning = monday.find(i => i.id === 'morning')
    expect(morning.start).toBe(6 * 60 + 35)
    expect(morning.end - morning.start).toBe(8)
    const midday = monday.find(i => i.id === 'midday')
    expect(midday.start).toBe(12 * 60)
    const evening = monday.find(i => i.id === 'evening')
    expect(evening.end).toBe(22 * 60 + 27)
    const saturday = mobilityImpulses(work(), 6)
    expect(saturday.map(i => i.id)).toEqual(['morning', 'evening'])
  })

  test('without a job there is no office impulse', () => {
    const s = normaliseSchedule({ employment: 'none' })
    expect(mobilityImpulses(s, 1).map(i => i.id)).toEqual(['morning', 'evening'])
  })

  test('mergeIntervals joins overlapping blocks and keeps the rest', () => {
    expect(mergeIntervals([{ start: 0, end: 10 }, { start: 5, end: 20 }, { start: 30, end: 40 }]))
      .toEqual([{ start: 0, end: 20 }, { start: 30, end: 40 }])
  })

  test('weekday and day helpers agree', () => {
    expect(weekdayOf(MON)).toBe(1)
    expect(addDaysIso(MON, 5)).toBe(SAT)
    expect(findFreeSlot([{ start: 0, end: 60 }], [{ start: 30, end: 40 }], 20)).toEqual({ start: 0, end: 20 })
  })
})
