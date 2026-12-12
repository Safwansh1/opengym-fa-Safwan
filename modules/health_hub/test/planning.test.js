import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-planning-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const {
  createTask, updateTask, deleteTask, listTasks, setTaskCheck,
  getHealthGoals, saveHealthGoals, upsertIllnessDay, listIllnessDays, deleteIllnessDay,
  createDoctorReport, listDoctorReports, deleteDoctorReport, monthSummary, taskStats
} = await import('../src/health/planning.js')
const { saveSession } = await import('../src/health/breathing.js')
const { goalsOf } = await import('../src/health/summary.js')
const { db, run, get } = await import('../src/db.js')

test('tasks round-trip with rhythm, window and ticked slots per day', () => {
  const task = createTask('u1', {
    kind: 'water', title: 'Trinken', rhythm: 'daily', perDay: 4,
    startTime: '08:00', endTime: '22:00', intervalHours: 0, amount: 250, unit: 'ml'
  })
  assert.equal(task.kind, 'water')
  assert.equal(task.amount, 250)
  assert.equal(listTasks('u1').length, 1)
  assert.equal(listTasks('someone-else').length, 0)

  setTaskCheck('u1', task.id, '2026-12-11', '08:00', true)
  setTaskCheck('u1', task.id, '2026-12-11', '12:40', true)
  let [listed] = listTasks('u1', '2026-12-11')
  assert.ok(listed.checks['08:00'])
  assert.ok(listed.checks['12:40'])
  setTaskCheck('u1', task.id, '2026-12-11', '08:00', false)
  ;[listed] = listTasks('u1', '2026-12-11')
  assert.equal(listed.checks['08:00'], undefined)
  assert.ok(listed.checks['12:40'])

  const updated = updateTask('u1', task.id, {
    kind: 'medication', title: 'Tablette', rhythm: 'weekly', weekdays: [1, 3, 5],
    startTime: '08:00', endTime: '22:00', intervalHours: 4
  })
  assert.deepEqual(updated.weekdays, [1, 3, 5])
  assert.equal(updated.interval_hours, 4)

  assert.throws(() => createTask('u1', { kind: 'magic', title: 'X' }), /unknown task kind/)
  assert.throws(() => createTask('u1', { kind: 'water', title: 'X', startTime: '22:00', endTime: '08:00' }), /end time/)

  assert.equal(deleteTask('u1', task.id), true)
  assert.equal(listTasks('u1').length, 0)
  const checks = get('SELECT COUNT(*) AS n FROM health_task_checks WHERE uid = ?', 'u1')
  assert.equal(checks.n, 0)
})

test('health goals store daily and monthly steps splits', () => {
  const goals = saveHealthGoals('u1', { stepsDaily: 12000, stepsMonthly: 300000, waterMl: 2500, standingHours: 12 })
  assert.equal(goals.stepsDaily, 12000)
  assert.equal(goals.stepsMonthly, 300000)
  assert.equal(goals.waterMl, 2500)
  assert.equal(getHealthGoals('u1').standingHours, 12)
  const cleared = saveHealthGoals('u1', { stepsMonthly: 0 })
  assert.equal(cleared.stepsMonthly, null)
  assert.equal(cleared.stepsDaily, 12000)
  assert.throws(() => saveHealthGoals('u1', { stepsDaily: 999999 }), /out of range/)
})

test('illness days upsert by day and doctor reports round-trip', () => {
  const day = upsertIllnessDay('u1', {
    day: '2026-12-10', symptoms: ['Fieber', 'Kopfschmerzen'], cause: 'Erkältung', meds: 'Ibuprofen'
  })
  assert.equal(day.day, '2026-12-10')
  const again = upsertIllnessDay('u1', { day: '2026-12-10', symptoms: ['Fieber'], cause: 'Grippe' })
  assert.equal(again.id, day.id)
  assert.equal(listIllnessDays('u1').length, 1)
  assert.deepEqual(listIllnessDays('u1')[0].symptoms, ['Fieber'])

  const report = createDoctorReport('u1', {
    day: '2026-12-10', doctor: 'Dr. Sommer', specialty: 'Allgemeinmedizin',
    findings: 'Akuter Infekt', recommendation: 'Ruhe, viel trinken'
  })
  assert.equal(report.doctor, 'Dr. Sommer')
  assert.equal(listDoctorReports('u1').length, 1)
  assert.equal(deleteDoctorReport('u1', report.id), true)
  assert.equal(deleteIllnessDay('u1', day.id), true)
  assert.equal(listIllnessDays('u1').length, 0)
})

test('the month summary flags sleep, training, nutrition and relax days', () => {
  run(`INSERT INTO daily_metrics (uid, day, sleep_min, kcal_in, updated_at) VALUES (?, ?, ?, ?, ?)`,
    'u1', '2026-12-05', 420, 0, '2026-12-05T00:00:00.000Z')
  run(`INSERT INTO daily_metrics (uid, day, sleep_min, kcal_in, updated_at) VALUES (?, ?, ?, ?, ?)`,
    'u1', '2026-12-06', 0, 2100, '2026-12-06T00:00:00.000Z')
  saveSession('u1', {
    exerciseName: 'Bauchatmung', durationS: 180, breaths: 18, completed: true,
    startedAt: '2026-12-11T18:00:00.000Z'
  }, 'Europe/Berlin')
  const st = {
    workouts: [{ id: 'w1', d: '2026-12-07', start: Date.parse('2026-12-07T09:00:00Z'), end: Date.parse('2026-12-07T10:00:00Z'), name: 'Push', entries: [] }],
    bodyweight: []
  }
  const summary = monthSummary('u1', '2026-12', st, 'Europe/Berlin')
  assert.deepEqual(summary.days['2026-12-05'], { sleep: true, train: false, nutrition: false, relax: false })
  assert.deepEqual(summary.days['2026-12-06'], { sleep: false, train: false, nutrition: true, relax: false })
  assert.equal(summary.days['2026-12-07'].train, true)
  assert.equal(summary.days['2026-12-11'].relax, true)
  assert.equal(summary.days['2026-12-20'], undefined)
  assert.throws(() => monthSummary('u1', '2026-13-40', st), /month/)
})

test('goalsOf carries the breath design default without clash', () => {
  assert.equal(goalsOf('u1').breathDesign, 'sphere')
})

test('taskStats counts planned slots against ticked ones and the water total', () => {
  // A fresh account: one daily task with two slots, one ticked, and 750 ml of water.
  const daily = createTask('u1', { kind: 'water', title: 'Wasser', rhythm: 'daily', perDay: 2, startTime: '08:00', endTime: '22:00' })
  setTaskCheck('u1', daily.id, '2026-12-01', '08:00', true)
  run("INSERT INTO daily_metrics (uid, day, water_ml, updated_at) VALUES ('u1', '2026-12-01', 750, 'x')")
  const week = taskStats('u1', '2026-12-01', '2026-12-07')
  assert.equal(week.days, 7)
  assert.equal(week.planned, 14)
  assert.equal(week.done, 1)
  assert.equal(week.pct, 7)
  assert.equal(week.waterMl, 750)
  // A weekly task on Mondays only adds one slot per Monday in range.
  const weekly = createTask('u1', { kind: 'training', title: 'Training', rhythm: 'weekly', perDay: 1, weekdays: [1], startTime: '18:00', endTime: '19:00' })
  assert.equal(taskStats('u1', '2026-12-01', '2026-12-07').planned, 15)
  // No tasks at all is a null rate, not a division by zero.
  assert.equal(taskStats('u2', '2026-12-01', '2026-12-07').pct, null)
  assert.throws(() => taskStats('u1', '2026-12-07', '2026-12-01'), /from and to/)
  deleteTask('u1', daily.id)
  deleteTask('u1', weekly.id)
})

test.after(() => db.close())
