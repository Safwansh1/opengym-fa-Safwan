import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-feed-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const store = await import('../src/calendar-feed-store.js')

const state = {
  routines: [{ id: 'push', name: 'Push' }],
  week: { 1: ['push'] },
  dayPlan: {},
  trainWindow: { start: '17:30', end: '19:00' },
  schedule: { employment: 'work', workStart: '08:00' },
  calendar: { events: [] },
  bodyweight: [{ d: '2026-12-01', w: 81 }],
  coach: { chat: ['privat'] }
}

test('a saved feed keeps only the plan and gives back a usable token', () => {
  const row = store.saveFeed('u1', state)
  assert.match(row.token, /^[A-Za-z0-9_-]{32,64}$/)
  const feed = store.feedByToken(row.token)
  assert.equal(feed.token, row.token)
  assert.equal(feed.state.routines[0].id, 'push')
  assert.equal(feed.state.schedule.employment, 'work')
  assert.equal(feed.state.bodyweight, undefined)
  assert.equal(feed.state.coach, undefined)
})

test('saving again keeps the same token and replaces the snapshot', () => {
  const first = store.feedFor('u1')
  const next = store.saveFeed('u1', { ...state, trainWindow: { start: '18:00', end: '19:30' } })
  assert.equal(next.token, first.token)
  assert.equal(store.feedFor('u1').state.trainWindow.start, '18:00')
})

test('an unknown or malformed token reads nothing', () => {
  assert.equal(store.feedByToken(''), null)
  assert.equal(store.feedByToken('../../etc/passwd'), null)
  assert.equal(store.feedByToken('A'.repeat(43)), null)
})

test('deleting the feed ends the link', () => {
  const token = store.feedFor('u1').token
  store.deleteFeed('u1')
  assert.equal(store.feedByToken(token), null)
  assert.equal(store.feedFor('u1'), null)
})
