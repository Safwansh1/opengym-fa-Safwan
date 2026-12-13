import { describe, expect, test } from 'vitest'
import {
  parseHHMM, fmtHHMM, routineWindow, planWindow, windowForDay, windowLabel,
  windowPhase, snoozeDay, snoozeOf, pruneSnooze, TRAIN_LATER_MINUTES,
} from './training-window.js'

// 2026-12-12 is a Saturday; a Monday plan is 2026-12-07.
const MON = '2026-12-07'
const routines = [
  { id: 'push', name: 'Push', ex: [] },
  { id: 'pull', name: 'Pull', ex: [], winStart: '18:00', winEnd: '19:30' },
]
const base = extra => ({ weekStart: 1, routines, week: {}, dayPlan: {}, ...extra })

describe('training window', () => {
  test('HH:MM parses and formats both ways', () => {
    expect(parseHHMM('17:30')).toBe(1050)
    expect(parseHHMM('7:30')).toBeNull()
    expect(parseHHMM('24:00')).toBeNull()
    expect(fmtHHMM(1050)).toBe('17:30')
    expect(fmtHHMM(1445)).toBe('00:05')
  })

  test('the plan default is 17:30–19:00, and null turns it off', () => {
    expect(planWindow({})).toEqual({ start: 1050, end: 1140 })
    expect(planWindow({ trainWindow: null })).toBeNull()
    expect(planWindow({ trainWindow: { start: '06:00', end: '07:00' } })).toEqual({ start: 360, end: 420 })
    expect(planWindow({ trainWindow: { start: '20:00', end: '06:00' } })).toEqual({ start: 1050, end: 1140 })
  })

  test('a routine can set its own window', () => {
    expect(routineWindow({ winStart: '18:00', winEnd: '19:30' })).toEqual({ start: 1080, end: 1170 })
    expect(routineWindow({ winStart: '19:00', winEnd: '18:00' })).toBeNull()
    expect(routineWindow({})).toBeNull()
  })

  test('a day uses its routines’ windows and unions a combined day', () => {
    const S = base({ week: { 1: ['push', 'pull'] } })
    expect(windowForDay(S, MON)).toEqual({ start: 1050, end: 1170, snooze: 0 })
    expect(windowForDay(base({ week: { 1: ['push'] } }), MON)).toEqual({ start: 1050, end: 1140, snooze: 0 })
    expect(windowForDay(S, '2026-12-08')).toBeNull()
  })

  test('a rest override leaves no window', () => {
    const S = base({ week: { 1: ['push'] }, dayPlan: { [MON]: 'rest' } })
    expect(windowForDay(S, MON)).toBeNull()
  })

  test('snoozing shifts the window and is kept per day', () => {
    const S = base({ week: { 1: ['push'] } })
    const map = snoozeDay(S, MON)
    expect(map[MON]).toBe(TRAIN_LATER_MINUTES)
    const later = { ...S, trainSnooze: map }
    expect(windowForDay(later, MON)).toEqual({ start: 1050 + 120, end: 1140 + 120, snooze: 120 })
    expect(windowLabel(windowForDay(later, MON))).toBe('19:30–21:00')
    expect(snoozeOf({ trainSnooze: { [MON]: -5 } }, MON)).toBe(0)
    expect(pruneSnooze({ trainSnooze: { [MON]: 120, '2026-01-01': 60 } }, MON)).toEqual({ [MON]: 120 })
  })

  test('the clock reads before, open or after the window', () => {
    const w = { start: 1050, end: 1140 }
    expect(windowPhase(w, new Date(2026, 11, 7, 17, 29))).toBe('before')
    expect(windowPhase(w, new Date(2026, 11, 7, 17, 30))).toBe('open')
    expect(windowPhase(w, new Date(2026, 11, 7, 18, 59))).toBe('open')
    expect(windowPhase(w, new Date(2026, 11, 7, 19, 0))).toBe('after')
    expect(windowPhase(null)).toBeNull()
  })

  test('work hours move the plan window, a day off keeps it', () => {
    const schedule = {
      employment: 'work', wake: '06:30', sleep: '22:30', leave: '07:15',
      workStart: '08:00', workEnd: '16:30', home: '17:00',
      lunchFrom: '12:00', lunchTo: '12:30', workdays: [1, 2, 3, 4, 5], activity: 'computer',
    }
    const S = base({ week: { 1: ['push'], 6: ['push'] }, schedule })
    // Monday: the free evening after work, not the stored 17:30 default.
    expect(planWindow(S, MON)).toEqual({ start: 1020, end: 1110 })
    expect(windowForDay(S, MON)).toEqual({ start: 1020, end: 1110, snooze: 0 })
    // A Saturday has no work, so the stored window stays.
    expect(windowForDay(S, '2026-12-12')).toEqual({ start: 1050, end: 1140, snooze: 0 })
  })

  test('a calendar event moves the same-day window and says so', () => {
    const S = base({
      week: { 1: ['push'] },
      calendar: { events: [{ id: 'x', summary: 'Termin', start: MON, end: MON, startMin: 1020, endMin: 1080, allDay: false }] },
    })
    const w = windowForDay(S, MON)
    expect(w.conflict).toBe(true)
    expect(w.movedFrom).toEqual({ start: 1050, end: 1140 })
    expect(w.start).toBeGreaterThanOrEqual(1080)
    expect(w.end - w.start).toBe(90)
  })
})
