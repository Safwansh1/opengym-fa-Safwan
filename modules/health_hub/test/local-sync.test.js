import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// Phase 4 sync: the phone pushes its local meals/medications/illness days up with
// client ids; the same batch twice creates nothing twice, newer wins, tombstones
// delete soft and cannot be resurrected by an older push.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-localsync-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const { applyLocalSync } = await import('../src/sync/local-sync.js')
const { listMeals, intakeByDay, createMeal } = await import('../src/nutrition/store.js')
const { listMedications, listIllnessDays } = await import('../src/health/planning.js')
const { get, db } = await import('../src/db.js')

const T = n => Date.parse('2026-12-20T00:00:00Z') + n * 3600000
const meal = (clientId, name, kcal, updatedAt, extra = {}) => ({
  clientId, day: '2026-12-20', slot: 'lunch', name, kcal,
  protein_g: 10, carbs_g: 20, fat_g: 5, fiber_g: 2, updatedAt, ...extra
})

test('the same batch twice inserts once and then only skips', async () => {
  const batch = {
    meals: [meal('m-1', 'Suppe', 420, T(1)), meal('m-2', 'Brot', 80, T(1))],
    medications: [{ clientId: 'med-1', name: 'Vitamin D', dose: '1000 IE', schedule: '08:00', frequency: 'daily', startDay: '2026-12-01', endDay: '', notes: '', active: true, updatedAt: T(1) }],
    illnessDays: [{ clientId: 'ill-1', day: '2026-12-18', symptoms: ['Husten'], cause: 'Infekt', meds: '', notes: '', updatedAt: T(1) }]
  }
  const first = applyLocalSync('u1', batch)
  assert.deepEqual([first.meals.upserted, first.meals.skipped], [2, 0])
  assert.equal(first.medications.upserted, 1)
  assert.equal(first.illnessDays.upserted, 1)
  assert.ok(first.serverIds.meals['m-1'] > 0)
  assert.equal(listMeals('u1', '2026-12-20').meals.length, 2)
  assert.equal(intakeByDay('u1', '2026-12-20', '2026-12-20')[0].kcal, 500)

  const again = applyLocalSync('u1', batch)
  assert.deepEqual([again.meals.upserted, again.meals.skipped], [0, 2])
  assert.equal(again.medications.upserted, 0)
  assert.equal(again.illnessDays.upserted, 0)
  assert.equal(listMeals('u1', '2026-12-20').meals.length, 2, 'no duplicates on re-sync')
  assert.equal(listMedications('u1').length, 1)
  assert.equal(listIllnessDays('u1').length, 1)
})

test('last write wins per client id, tombstones soft-delete and cannot resurrect', () => {
  const newer = applyLocalSync('u1', { meals: [meal('m-1', 'Suppe groß', 500, T(5))] })
  assert.equal(newer.meals.upserted, 1)
  assert.equal(listMeals('u1', '2026-12-20').meals.find(m => m.name === 'Suppe groß')?.kcal, 500)

  const stale = applyLocalSync('u1', { meals: [meal('m-1', 'Alt', 1, T(2))] })
  assert.equal(stale.meals.skipped, 1)
  assert.equal(listMeals('u1', '2026-12-20').meals.find(m => m.name === 'Suppe groß')?.kcal, 500)

  const gone = applyLocalSync('u1', { meals: [meal('m-1', 'Suppe groß', 500, T(9), { deletedAt: T(9) })] })
  assert.equal(gone.meals.upserted, 1)
  assert.deepEqual(listMeals('u1', '2026-12-20').meals.map(m => m.name), ['Brot'])
  assert.equal(intakeByDay('u1', '2026-12-20', '2026-12-20')[0].kcal, 80)
  const row = get("SELECT deleted_at FROM meals WHERE client_id = 'm-1'")
  assert.ok(row.deleted_at, 'the tombstone row is kept server-side')

  const resurrect = applyLocalSync('u1', { meals: [meal('m-1', 'Suppe groß', 500, T(10))] })
  // Newer than the tombstone: an explicit newer write legitimately revives the row.
  assert.equal(resurrect.meals.upserted, 1)
  assert.equal(listMeals('u1', '2026-12-20').meals.length, 2)

  const staleAgain = applyLocalSync('u1', { meals: [meal('m-1', 'Suppe groß', 500, T(9), { deletedAt: T(9) })] })
  assert.equal(staleAgain.meals.skipped, 1, 'the older tombstone does not re-delete')
})

test('account isolation: the same client id under another uid is its own row', () => {
  const out = applyLocalSync('someone-else', { meals: [meal('m-1', 'Fremd', 1, T(1))] })
  assert.equal(out.meals.upserted, 1)
  assert.equal(listMeals('u1', '2026-12-20').meals.some(m => m.name === 'Fremd'), false)
  assert.equal(listMeals('someone-else', '2026-12-20').meals.length, 1)
})

test('invalid entries are rejected with reasons, valid ones land', () => {
  const out = applyLocalSync('u1', {
    meals: [
      meal('m-good', 'Gut', 10, T(3)),
      { day: '2026-12-20', slot: 'lunch', name: 'OhneId', kcal: 1, updatedAt: T(3) },
      meal('m-bad-day', 'Schlecht', 1, T(3), { day: '20.12.2026' }),
      meal('m-no-ts', 'OhneZeit', 1, NaN)
    ],
    medications: [{ clientId: 'med-bad', name: '', updatedAt: T(3) }]
  })
  assert.equal(out.meals.upserted, 1)
  assert.equal(out.meals.rejected.length, 3)
  assert.equal(out.medications.rejected.length, 1)
  assert.ok(out.meals.rejected.every(r => r.error))
})

test('srv-<id> tombstones delete a server row by its numeric id', () => {
  const created = createMeal('u1', { day: '2026-12-19', slot: 'lunch', name: 'Serveressen', kcal: 300, protein_g: 1, carbs_g: 1, fat_g: 1 })
  const ts = Date.now() + 3600000
  const out = applyLocalSync('u1', {
    meals: [{ clientId: 'srv-' + created.id, day: '2026-12-19', slot: 'lunch', name: 'Serveressen', kcal: 0, updatedAt: ts, deletedAt: ts }]
  })
  assert.equal(out.meals.upserted, 1)
  assert.equal(listMeals('u1', '2026-12-19').meals.length, 0)
})

test.after(() => db.close())
