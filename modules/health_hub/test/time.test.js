import test from 'node:test'
import assert from 'node:assert/strict'
import { parseDate, parseSleepMinutes, parseDurationSec, dayIn, addDays, dayStartIso } from '../src/util/time.js'

test('parseDate reads ISO, offsets, zoned wall-clock and German dates', () => {
  assert.equal(parseDate('2026-12-09T07:30:00Z', 'Europe/Berlin'), Date.parse('2026-12-09T07:30:00Z'))
  assert.equal(parseDate('2026-12-09 07:30', 'Europe/Berlin'), Date.parse('2026-12-09T06:30:00Z'))
  assert.equal(parseDate('09.12.2026 07:30', 'Europe/Berlin'), Date.parse('2026-12-09T06:30:00Z'))
  // a day above 12 can only be day-first
  assert.equal(parseDate('25.12.2026', 'Europe/Berlin'), Date.parse('2026-12-24T23:00:00Z'))
})

test('a DST boundary does not change the local day', () => {
  const summer = parseDate('2026-07-01 12:00', 'Europe/Berlin')
  const winter = parseDate('2026-01-01 12:00', 'Europe/Berlin')
  assert.equal(dayIn(summer, 'Europe/Berlin'), '2026-07-01')
  assert.equal(dayIn(winter, 'Europe/Berlin'), '2026-01-01')
})

test('sleep and duration accept the shapes health apps export', () => {
  assert.equal(parseSleepMinutes('7:30'), 450)
  assert.equal(parseSleepMinutes('7h 32m'), 452)
  assert.equal(parseSleepMinutes('7.5', 'Sleep (hours)'), 450)
  assert.equal(parseSleepMinutes('452'), 452)
  assert.equal(parseDurationSec('00:30:00'), 1800)
  assert.equal(parseDurationSec('45:00'), 2700)
  assert.equal(parseDurationSec('1.5', 'hour'), 5400)
})

test('dayStartIso and addDays walk the calendar', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-03-01', -1), '2026-02-28')
  assert.equal(dayStartIso('2026-12-09', 'UTC'), '2026-12-09T00:00:00.000Z')
})
