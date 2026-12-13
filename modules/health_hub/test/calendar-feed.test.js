import test from 'node:test'
import assert from 'node:assert/strict'
import { planFeedIcs, windowFor } from '../src/calendar-feed.js'

const state = {
  routines: [
    { id: 'push', name: 'Push' },
    { id: 'pull', name: 'Pull' }
  ],
  week: { 1: ['push'], 3: ['pull'] },
  dayPlan: {},
  trainWindow: { start: '17:30', end: '19:00' },
  schedule: {
    employment: 'work', wake: '06:30', sleep: '22:30', leave: '07:15', workStart: '08:00',
    workEnd: '16:30', home: '17:00', lunchFrom: '12:00', lunchTo: '12:30',
    workdays: [1, 2, 3, 4, 5], activity: 'computer'
  },
  calendar: { events: [] }
}

test('the feed has one event per planned day, with the work-day window', () => {
  const text = planFeedIcs(state, { from: '2026-12-07', days: 7 })
  assert.match(text, /BEGIN:VCALENDAR/)
  assert.match(text, /SUMMARY:Push/)
  assert.match(text, /SUMMARY:Pull/)
  assert.match(text, /DTSTART:20261207T170000/)
  assert.match(text, /DTEND:20261207T183000/)
  assert.match(text, /DTSTART:20261209T170000/)
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, 2)
})

test('without a job the stored window is the plan window', () => {
  const free = { ...state, schedule: { ...state.schedule, employment: 'none' } }
  const text = planFeedIcs(free, { from: '2026-12-07', days: 1 })
  assert.match(text, /DTSTART:20261207T173000/)
  assert.match(text, /DTEND:20261207T190000/)
})

test('a calendar event moves the session and says so', () => {
  const busy = { ...state, calendar: { events: [{ id: 'x', summary: 'Termin', start: '2026-12-07', end: '2026-12-07', startMin: 1020, endMin: 1080, allDay: false }] } }
  const w = windowFor(busy, '2026-12-07')
  assert.equal(w.start, 1080)
  assert.equal(w.conflict, true)
  const text = planFeedIcs(busy, { from: '2026-12-07', days: 1 })
  assert.match(text, /DTSTART:20261207T180000/)
  assert.match(text, /verschoben/)
})

test('an all-day event leaves the day out instead of inventing a time', () => {
  const away = { ...state, calendar: { events: [{ id: 'holiday', summary: 'Urlaub', start: '2026-12-07', end: '2026-12-08', allDay: true }] } }
  assert.equal(windowFor(away, '2026-12-07'), null)
  assert.equal((planFeedIcs(away, { from: '2026-12-07', days: 1 }).match(/BEGIN:VEVENT/g) || []).length, 0)
})

test('a one-day override replaces the weekday and rest clears it', () => {
  const swap = { ...state, dayPlan: { '2026-12-07': 'pull', '2026-12-09': 'rest' } }
  const text = planFeedIcs(swap, { from: '2026-12-07', days: 3 })
  assert.match(text, /SUMMARY:Pull/)
  assert.doesNotMatch(text, /SUMMARY:Push/)
  assert.equal((text.match(/BEGIN:VEVENT/g) || []).length, 1)
})
