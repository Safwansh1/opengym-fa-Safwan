import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-widgets-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { widgetSummary } = await import('../src/health/widgets.js')
const { createTask, setTaskCheck } = await import('../src/health/planning.js')
const { db, run } = await import('../src/db.js')

const at = (iso, h) => new Date(`${iso}T${String(h).padStart(2, '0')}:00:00`).getTime()
const st = {
  workouts: [
    { id: 'w1', d: '2026-12-11', start: at('2026-12-11', 17), end: at('2026-12-11', 18), name: 'Push', entries: [{ sets: [{ w: 100, r: 5, done: true }] }] },
    { id: 'w2', d: '2026-11-01', start: at('2026-11-01', 10), end: at('2026-11-01', 11), name: 'Old', entries: [] },
  ],
}

test('the widget summary carries seven and thirty days, ending on the asked day', () => {
  run('INSERT INTO daily_metrics (uid, day, steps, sleep_min, resting_hr, active_kcal, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    'u1', '2026-12-10', 8000, 420, 55, 300, new Date().toISOString())
  const task = createTask('u1', { kind: 'water', title: 'Trinken', rhythm: 'daily', perDay: 2, startTime: '08:00', endTime: '20:00' })
  setTaskCheck('u1', task.id, '2026-12-10', '08:00', true)

  const out = widgetSummary({ uid: 'u1', day: '2026-12-11', st })
  assert.equal(out.day, '2026-12-11')
  assert.equal(out.week.from, '2026-12-05')
  assert.equal(out.week.to, '2026-12-11')
  assert.equal(out.week.days.length, 7)
  assert.equal(out.week.days[6].day, '2026-12-11')
  assert.equal(out.month.from, '2026-11-12')
  assert.equal(out.month.days.length, 30)
  // The 1 November workout is outside the window; the 11 December one is in.
  assert.equal(out.week.totals.trainings, 1)
  assert.equal(out.week.totals.trainingMin, 60)
  assert.equal(out.week.totals.volumeKg, 500)
  assert.equal(out.week.totals.steps, 8000)
  assert.equal(out.week.totals.tasksDone, 1)
  assert.equal(out.week.average.sleepMin, 420)
  assert.equal(out.week.average.restingHr, 55)
  // 10 December (metrics/task) and 11 December (workout).
  assert.equal(out.week.activeDays, 2)
})

test('a day without metrics keeps nulls, never zeroes', () => {
  const out = widgetSummary({ uid: 'u1', day: '2026-12-20', st: { workouts: [] } })
  const empty = out.week.days.find(d => d.day === '2026-12-19')
  assert.equal(empty.sleepMin, null)
  assert.equal(empty.steps, null)
  assert.equal(empty.restingHr, null)
  assert.equal(empty.weightKg, null)
  assert.equal(empty.trainings, 0)
  assert.equal(out.week.average.sleepMin, null)
  assert.equal(out.month.totals.trainings, 0)
})

test('another account sees nothing of these rows', () => {
  const out = widgetSummary({ uid: 'u2', day: '2026-12-11', st: { workouts: [] } })
  assert.equal(out.week.totals.steps, 0)
  assert.equal(out.week.totals.tasksDone, 0)
})

test('the heatmap counts finished trainings and ticked tasks per day', async () => {
  const { activityHeatmap } = await import('../src/health/widgets.js')
  // The water task from the first test still has its 10 December tick.
  const out = activityHeatmap({ uid: 'u1', year: 2026, st })
  assert.equal(out.year, 2026)
  assert.equal(out.from, '2026-01-01')
  assert.equal(out.to, '2026-12-31')
  assert.equal(out.counts['2026-12-11'], 1) // the core workout
  assert.equal(out.counts['2026-12-10'], 1) // the ticked task
  assert.equal(out.counts['2026-11-01'], 1) // the older core workout
  assert.equal(out.activeDays, 3)
  assert.equal(out.total, 3)
  // The 2025 workout must not leak into 2026.
  const earlier = activityHeatmap({ uid: 'u1', year: 2025, st: { workouts: [] } })
  assert.equal(earlier.counts['2026-12-11'], undefined)
  assert.equal(earlier.total, 0)
})

test.after(() => db.close())
