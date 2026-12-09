import test from 'node:test'
import assert from 'node:assert/strict'
import { recoverySeries, recoveryVerdict } from '../src/health/recovery.js'

const day = i => `2026-12-${String(i).padStart(2, '0')}`

test('a steady week reads as well recovered, and a bad night pulls the score down', () => {
  const rows = Array.from({ length: 10 }, (_, i) => ({
    day: day(i + 1), sleep_min: 480, resting_hr: 50, skin_temp_c: 36.5
  }))
  rows.push({ day: day(11), sleep_min: 240, resting_hr: 65, skin_temp_c: 37.5 })
  const out = recoverySeries({ rows })
  const last = out[out.length - 1]
  assert.ok(last.score < 75)
  assert.ok(last.sleepScore < 70)
  assert.ok(last.rhrScore < 70)
  assert.ok(last.tempScore < 80)
  assert.ok(last.missing.includes('load'))
  assert.ok(recoveryVerdict(last).tone === 'warn' || recoveryVerdict(last).tone === 'bad')
})

test('without training load the three health signals still produce a score', () => {
  const out = recoverySeries({ rows: [{ day: '2026-12-01', sleep_min: 480, resting_hr: 50, skin_temp_c: 36.5 }] })
  assert.equal(out[0].score, 100)
  assert.equal(out[0].missing.length, 3)
})

test('a hard week of strength work lowers the load component', () => {
  const rows = Array.from({ length: 14 }, (_, i) => ({
    day: day(i + 1), sleep_min: 480, resting_hr: 50, skin_temp_c: 36.5
  }))
  const load = new Map()
  for (let i = 5; i <= 11; i++) load.set(day(i), { durationMin: 90 })
  const out = recoverySeries({ rows, strengthByDay: load })
  const last = out[out.length - 1]
  assert.ok(last.loadScore != null)
  assert.ok(last.loadScore < 100)
})

test('recoveryVerdict handles a day with no score', () => {
  assert.equal(recoveryVerdict(null).tone, 'muted')
})
