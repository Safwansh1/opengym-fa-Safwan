import { describe, expect, test } from 'vitest'
import {
  autoMovesForWeek, applyAutoMoves, moveNote, nextFreeTrainingDay, weekEndIso,
  buildMoveNotifications, movesSummary,
} from './calendar-plan.js'

const MON = '2026-12-14' // Monday
const TUE = '2026-12-15'
const WED = '2026-12-16'
const THU = '2026-12-17'

const allDay = (iso, summary = 'Termin') => ({ id: 'e-' + iso, summary, start: iso, end: nextDay(iso), allDay: true })
const nextDay = iso => {
  const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

const S = (extra = {}) => ({
  routines: [{ id: 'push', name: 'Push Day', ex: [{ id: '0025', sets: 3, reps: 5 }] }],
  week: { 1: ['push'] },
  dayPlan: {},
  trainWindow: { start: '17:30', end: '19:00' },
  schedule: { employment: 'none' },
  calendar: { events: [] },
  ...extra,
})

describe('the automatic calendar shift', () => {
  test('a full Monday moves the session to the next free day of the week', () => {
    const moves = autoMovesForWeek(S({ calendar: { events: [allDay(MON, 'Arbeit')] } }), MON)
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ kind: 'day', from: MON, to: TUE, start: 17 * 60 + 30, end: 19 * 60 })
    expect(moveNote(moves[0])).toContain('Mo')
    expect(moveNote(moves[0])).toContain('Di, 17:30 Uhr')
  })

  test('two blocked days move it to the next day that really is free', () => {
    const moves = autoMovesForWeek(S({ calendar: { events: [allDay(MON), allDay(TUE)] } }), MON)
    expect(moves).toHaveLength(1)
    expect(moves[0].to).toBe(WED)
  })

  test('a day that already has a session is skipped, and the week ends on Sunday', () => {
    const s = S({
      routines: [
        { id: 'push', name: 'Push Day', ex: [{ id: '0025' }] },
        { id: 'pull', name: 'Pull Day', ex: [{ id: '0025' }] },
      ],
      week: { 1: ['push'], 2: ['pull'] },
      calendar: { events: [allDay(MON), allDay(WED), allDay(THU)] },
    })
    expect(nextFreeTrainingDay(s, MON, 90, weekEndIso(MON))).toMatchObject({ iso: '2026-12-18' })
    const moved = autoMovesForWeek({ ...s, calendar: { events: [allDay(MON), allDay(WED), allDay(THU)] } }, MON)
    expect(moved.find(m => m.from === MON)?.to).toBe('2026-12-18')
  })

  test('a fully booked week moves nothing', () => {
    const events = [MON, TUE, WED, THU, '2026-12-18', '2026-12-19', '2026-12-20'].map(d => allDay(d))
    expect(autoMovesForWeek(S({ calendar: { events } }), MON)).toEqual([])
  })

  test('a partial overlap only moves the time inside the same day', () => {
    const event = { id: 'e1', summary: 'Termin', start: MON, end: MON, startMin: 17 * 60, endMin: 18 * 60, allDay: false }
    const moves = autoMovesForWeek(S({ calendar: { events: [event] } }), MON)
    expect(moves).toHaveLength(1)
    expect(moves[0]).toMatchObject({ kind: 'time', from: MON, to: MON, start: 18 * 60 })
  })
})

describe('applying the shift to the plan', () => {
  test('leaves the blocked day as rest and puts the session on the free day', () => {
    const s = S({ calendar: { events: [allDay(MON)] } })
    const moves = autoMovesForWeek(s, MON)
    const applied = applyAutoMoves(s, moves, MON)
    expect(applied).toHaveLength(1)
    expect(s.dayPlan[MON]).toBe('rest')
    expect(s.dayPlan[TUE]).toBe('push')
    expect(s.calendar.moves).toHaveLength(1)
    // Asking again changes nothing: the old day is rest and the new day already trains.
    expect(applyAutoMoves(s, autoMovesForWeek(s, MON), MON)).toEqual([])
  })

  test('a move is not applied twice, and the note says what happened', () => {
    const s = S({ calendar: { events: [allDay(MON)] } })
    const moves = autoMovesForWeek(s, MON)
    applyAutoMoves(s, moves, MON)
    expect(movesSummary(moves)).toContain('1 Training')
    const notes = buildMoveNotifications(s, new Date(2026, 11, 13, 8, 0))
    expect(notes).toHaveLength(1)
    expect(notes[0].title).toContain('verschoben')
    expect(notes[0].schedule.at).toEqual(new Date(2026, 11, 14, 7, 0, 0, 0))
  })

  test('a combined day cannot be pinned, so it stays where it is', () => {
    const s = S({
      routines: [
        { id: 'push', name: 'Push Day', ex: [{ id: '0025' }] },
        { id: 'abs', name: 'Bauch', ex: [{ id: '0025' }] },
      ],
      week: { 1: ['push', 'abs'] },
      calendar: { events: [allDay(MON)] },
    })
    const moves = autoMovesForWeek(s, MON)
    expect(moves).toHaveLength(1)
    expect(moves[0].routineIds).toEqual(['push', 'abs'])
    expect(applyAutoMoves(s, moves, MON)).toEqual([])
  })
})
