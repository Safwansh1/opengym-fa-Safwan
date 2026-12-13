import { describe, expect, test } from 'vitest'
import {
  INDOOR_DEFAULTS, indoorSlots, indoorGroup, customIndoorRoutines, indoorRoutineFor,
  addIndoorRoutine, losGroups, buildIndoorNotifications, indoorNotifyOn, indoorNotificationIds, INDOOR_ID_BASE,
} from './indoor-routines.js'
import { EXIDX } from './exercises.js'

const NOW = new Date(2026, 11, 14, 6, 0, 0) // Monday, 14 Dec 2026, 06:00

const routine = (id, name, extra = {}) => ({ id, name, ex: [{ id: '3905', mode: 'time', sec: 30 }], ...extra })

const state = (extra = {}) => ({
  routines: [
    routine('push', 'Push Day'),
    routine('pull', 'Pull Day', { kind: 'outdoor' }),
    routine('home', 'Meine Mobility', { kind: 'indoor' }),
    ...(extra.routines || []),
  ],
  week: { 1: ['push'], 3: ['pull'] },
  dayPlan: {},
  ...extra,
})

describe('the daily indoor routines', () => {
  test('morning and evening keep the requested times and focus', () => {
    const slots = indoorSlots(state())
    expect(slots.map(s => s.slot)).toEqual(['morning', 'evening'])
    expect(slots[0]).toMatchObject({ start: '07:15', end: '07:25', minutes: 10 })
    expect(slots[1]).toMatchObject({ start: '22:15', end: '22:30', minutes: 15 })
    expect(slots[0].title).toBe('☀️ Morgen-Routine')
    expect(slots[1].title).toBe('🌙 Abend-Routine')
    expect(slots[0].focus).toContain('Aktivierung')
    expect(slots[1].focus).toContain('Haltung')
  })

  test('every exercise in both routines exists in the catalogue', () => {
    for (const slot of Object.values(INDOOR_DEFAULTS)) {
      expect(slot.ex.length).toBeGreaterThanOrEqual(5)
      for (const ex of slot.ex) expect(EXIDX[ex.id], `${slot.slot}: ${ex.id}`).toBeTruthy()
    }
  })

  test('the person can change the times, and a stored routine window wins', () => {
    const edited = indoorSlots(state({ indoorTimes: { morning: { start: '06:45', end: '06:55' } } }))
    expect(edited[0]).toMatchObject({ start: '06:45', end: '06:55', minutes: 10 })
    const withRoutine = state({ routines: [{ ...routine('indoor-morning', 'Morgen', { winStart: '07:00', winEnd: '07:20' }) }] })
    expect(indoorSlots(withRoutine)[0]).toMatchObject({ start: '07:00', end: '07:20', minutes: 20 })
  })

  test('starting a built-in slot materialises it once', () => {
    const s = state()
    expect(indoorRoutineFor(s, 'morning')).toMatchObject({ id: 'indoor-morning', kind: 'indoor', winStart: '07:15' })
    expect(addIndoorRoutine(s, 'morning')).toBe(true)
    expect(addIndoorRoutine(s, 'morning')).toBe(false)
    expect(s.routines.filter(r => r.id === 'indoor-morning')).toHaveLength(1)
    expect(indoorSlots(s)[0].exists).toBe(true)
  })

  test('custom indoor routines are its own group, and the other routines stay out', () => {
    const s = state()
    expect(customIndoorRoutines(s).map(r => r.id)).toEqual(['home'])
    expect(indoorGroup(s).map(x => x.id)).toEqual(['indoor-morning', 'indoor-evening', 'home'])
  })
})

describe('the Los quick-start groups', () => {
  test('indoor routines are separated from gym and outdoor training', () => {
    const { indoor, training } = losGroups(state(), '2026-12-14')
    expect(indoor.map(x => x.title)).toEqual(['☀️ Morgen-Routine', '🌙 Abend-Routine', 'Meine Mobility'])
    expect(training.map(x => x.title)).toEqual(['Push Day'])
    expect(training[0].subtitle).toContain('Fitnessstudio / Outdoor')
  })

  test('an outdoor routine on the day is listed under training, never under indoor', () => {
    const { indoor, training } = losGroups(state(), '2026-12-16')
    expect(training.map(x => x.title)).toEqual(['Pull Day'])
    expect(indoor.map(x => x.title)).not.toContain('Pull Day')
  })
})

describe('the routine notifications', () => {
  test('are on by default and go off when switched off', () => {
    expect(indoorNotifyOn({})).toBe(true)
    expect(indoorNotifyOn({ indoorNotify: false })).toBe(false)
    expect(buildIndoorNotifications({ indoorNotify: false }, NOW)).toEqual([])
  })

  test('schedule the morning and evening with their own times', () => {
    const list = buildIndoorNotifications(state(), NOW)
    expect(list.length).toBe(28)
    const firstMorning = list[0]
    expect(firstMorning.id).toBe(INDOOR_ID_BASE)
    expect(firstMorning.title).toBe('☀️ Morgen-Routine')
    expect(firstMorning.schedule.at).toEqual(new Date(2026, 11, 14, 7, 15, 0, 0))
    const firstEvening = list.find(n => n.title === '🌙 Abend-Routine')
    expect(firstEvening.schedule.at).toEqual(new Date(2026, 11, 14, 22, 15, 0, 0))
    expect(firstEvening.body).toContain('15 Min.')
  })

  test('every scheduled id is in the cancellation window of the maximum routines', () => {
    const ids = new Set(indoorNotificationIds())
    for (const n of buildIndoorNotifications(state(), NOW)) expect(ids.has(n.id), String(n.id)).toBe(true)
    expect(new Set(indoorNotificationIds()).size).toBe(5 * 14)
  })
})
