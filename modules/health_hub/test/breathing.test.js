import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-breathing-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { createExercise, updateExercise, deleteExercise, listExercises, listSessions, saveSession } = await import('../src/health/breathing.js')
const { db, get, all } = await import('../src/db.js')

test('a custom exercise round-trips through create, list and update', () => {
  const created = createExercise('u1', {
    name: 'Abendruhe', description: 'Langsam ausatmen vor dem Schlafen.',
    inS: 4, holdS: 0, outS: 8, pauseS: 2, defaultMinutes: 5
  })
  assert.equal(created.name, 'Abendruhe')
  assert.equal(created.in_s, 4)
  assert.equal(created.default_minutes, 5)
  assert.equal(listExercises('u1').length, 1)
  assert.equal(listExercises('someone-else').length, 0)

  const updated = updateExercise('u1', created.id, {
    name: 'Abendruhe II', inS: 5, holdS: 1, outS: 7, pauseS: 0, defaultMinutes: 3
  })
  assert.equal(updated.name, 'Abendruhe II')
  assert.equal(updated.out_s, 7)
  assert.equal(updateExercise('someone-else', created.id, { name: 'X', inS: 4, outS: 4 }), null)
})

test('implausible phase lengths are refused', () => {
  assert.throws(() => createExercise('u1', { name: 'X', inS: 0, outS: 6 }), /Einatmen/)
  assert.throws(() => createExercise('u1', { name: 'X', inS: 4, outS: 99 }), /Ausatmen/)
  assert.throws(() => createExercise('u1', { name: '  ', inS: 4, outS: 6 }), /name is required/)
})

test('a finished session stores its rate and lands on the respiration tile', () => {
  const startedAt = '2026-12-11T18:00:00.000Z'
  const session = saveSession('u1', {
    exerciseName: 'Bauchatmung', durationS: 180, breaths: 18, completed: true, startedAt
  }, 'Europe/Berlin')
  assert.equal(session.rate, 6)
  assert.equal(session.completed, true)

  const rows = all('SELECT * FROM breathing_sessions WHERE uid = ?', 'u1')
  assert.equal(rows.length, 1)
  assert.equal(rows[0].exercise_name, 'Bauchatmung')
  assert.equal(rows[0].rate_per_min, 6)

  const sample = get("SELECT * FROM samples WHERE uid = ? AND metric = 'respiration'", 'u1')
  assert.equal(sample.value, 6)
  assert.equal(sample.source, 'manual')
  assert.equal(sample.day, '2026-12-11')
  const dm = get('SELECT respiration FROM daily_metrics WHERE uid = ? AND day = ?', 'u1', '2026-12-11')
  assert.equal(dm.respiration, 6)
})

test('an early-ended session is stored with its practised rate, no sample when too short', () => {
  const session = saveSession('u1', {
    exerciseName: 'Box-Atmung', durationS: 40, breaths: 2, completed: false, startedAt: '2026-12-11T19:00:00.000Z'
  }, 'Europe/Berlin')
  assert.equal(session.rate, 3)
  assert.equal(session.completed, false)
  assert.equal(listSessions('u1', 1).length, 1)
  assert.equal(listSessions('u1')[0].exercise_name, 'Box-Atmung')

  const tiny = saveSession('u1', {
    exerciseName: 'Box-Atmung', durationS: 3, breaths: 0, completed: false, startedAt: '2026-12-11T19:05:00.000Z'
  }, 'Europe/Berlin')
  assert.equal(tiny.rate, null)
  // The finished session and the early-ended one each left a sample; the tiny
  // three-second one (no breaths, no rate) left none.
  const samples = all("SELECT COUNT(*) AS n FROM samples WHERE uid = ? AND metric = 'respiration'", 'u1')
  assert.equal(samples[0].n, 2)
})

test('deleting an exercise keeps the session history', () => {
  const created = createExercise('u1', { name: 'Weg damit', inS: 4, outS: 6 })
  assert.equal(deleteExercise('u1', created.id), true)
  assert.equal(deleteExercise('u1', created.id), false)
  assert.equal(listExercises('u1').some(e => e.name === 'Weg damit'), false)
  assert.ok(listSessions('u1').length >= 3)
})

test.after(() => db.close())
