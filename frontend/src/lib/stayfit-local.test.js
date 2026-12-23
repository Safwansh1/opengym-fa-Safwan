// The local StayFit/chronicle store (lib/stayfit-local.js): meals, medications and
// illness days with stable client ids, updatedAt and tombstones — merged last-write-wins
// per entry, so the same entry synced twice (or edited offline, then synced) is one row.
import { describe, it, expect } from 'vitest'
import {
  emptyStayFitLocal, upsertMeal, upsertMedication, upsertIllnessDay, tombstoneEntry,
  mergeStayFitLocal, pruneStayFitLocal, mealTotalsForDay, mealsForDay,
  activeMedications, illnessInRange, doctorSummaryFromLocal, mealTotalsFromLines,
  pendingSyncEntries, buildSyncPayload, applySyncResponse,
  STAYFIT_LOCAL_FILE
} from './stayfit-local.js'

const NOW = Date.parse('2026-12-20T12:00:00Z')
const ids = () => { let n = 0; return () => `test-${++n}` }

describe('stayfit-local CRUD', () => {
  it('meals keep a stable clientId across edits', () => {
    const idFn = ids()
    let s = upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', slot: 'lunch', name: 'Suppe', kcal: 420, protein_g: 20 }, { now: NOW, idFn })
    expect(s.meals).toHaveLength(1)
    const id = s.meals[0].clientId
    expect(id).toBe('test-1')
    s = upsertMeal(s, { clientId: id, day: '2026-12-20', slot: 'lunch', name: 'Suppe groß', kcal: 500 }, { now: NOW + 1000, idFn })
    expect(s.meals).toHaveLength(1)
    expect(s.meals[0].name).toBe('Suppe groß')
    expect(s.meals[0].updatedAt).toBe(NOW + 1000)
    expect(STAYFIT_LOCAL_FILE).toBe('opengym-stayfit.json')
  })

  it('validates the minimum shape', () => {
    expect(() => upsertMeal(emptyStayFitLocal(), { day: '20.12.2026', name: 'X' })).toThrow()
    expect(() => upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', name: '' })).toThrow()
    expect(() => upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', name: 'X', kcal: -5 })).toThrow()
    expect(() => upsertMedication(emptyStayFitLocal(), { name: '' })).toThrow()
    expect(() => upsertMedication(emptyStayFitLocal(), { name: 'X', frequency: 'hourly' })).toThrow()
    expect(() => upsertIllnessDay(emptyStayFitLocal(), { day: 'x' })).toThrow()
  })

  it('tombstones hide entries and merge last-write-wins', () => {
    let a = upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', slot: 'lunch', name: 'A', kcal: 100 }, { now: NOW, idFn: ids() })
    const id = a.meals[0].clientId
    a = tombstoneEntry(a, 'meals', id, NOW + 5000)
    expect(mealTotalsForDay(a, '2026-12-20').kcal).toBe(0)
    // An older edit arriving later loses against the tombstone.
    const stale = upsertMeal(emptyStayFitLocal(), { clientId: id, day: '2026-12-20', slot: 'lunch', name: 'Alt', kcal: 999 }, { now: NOW + 1000 })
    const merged = mergeStayFitLocal(a, stale)
    expect(merged.meals).toHaveLength(1)
    expect(merged.meals[0].deletedAt).toBe(NOW + 5000)
    // A newer edit wins over the tombstone.
    const newer = upsertMeal(emptyStayFitLocal(), { clientId: id, day: '2026-12-20', slot: 'lunch', name: 'Neu', kcal: 200 }, { now: NOW + 9000 })
    const merged2 = mergeStayFitLocal(a, newer)
    expect(merged2.meals[0].deletedAt).toBeNull()
    expect(merged2.meals[0].kcal).toBe(200)
  })

  it('prunes old tombstones only', () => {
    let s = upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', slot: 'lunch', name: 'A', kcal: 1 }, { now: NOW, idFn: ids() })
    const id = s.meals[0].clientId
    s = tombstoneEntry(s, 'meals', id, NOW - 100 * 86400000)
    const pruned = pruneStayFitLocal(s, { now: NOW, tombstoneDays: 90 })
    expect(pruned.meals).toHaveLength(0)
    const kept = pruneStayFitLocal(s, { now: NOW, tombstoneDays: 400 })
    expect(kept.meals).toHaveLength(1)
  })
})

describe('day views', () => {
  it('sums meals per day and lists active medications in their period', () => {
    const idFn = ids()
    let s = emptyStayFitLocal()
    s = upsertMeal(s, { day: '2026-12-20', slot: 'lunch', name: 'A', kcal: 420, protein_g: 20, carbs_g: 40, fat_g: 10, fiber_g: 5 }, { now: NOW, idFn })
    s = upsertMeal(s, { day: '2026-12-20', slot: 'dinner', name: 'B', kcal: 80 }, { now: NOW, idFn })
    s = upsertMeal(s, { day: '2026-12-19', slot: 'lunch', name: 'Gestern', kcal: 999 }, { now: NOW, idFn })
    expect(mealTotalsForDay(s, '2026-12-20')).toMatchObject({ kcal: 500, protein_g: 20, meals: 2 })
    expect(mealsForDay(s, '2026-12-20').map(m => m.name)).toEqual(['A', 'B'])

    s = upsertMedication(s, { name: 'Vitamin D', dose: '1000 IE', schedule: '08:00', frequency: 'daily', startDay: '2026-12-01' }, { now: NOW, idFn })
    s = upsertMedication(s, { name: 'Alt', startDay: '2026-01-01', endDay: '2026-01-31' }, { now: NOW, idFn })
    s = upsertMedication(s, { name: 'Pausiert', active: false }, { now: NOW, idFn })
    expect(activeMedications(s, '2026-12-20').map(m => m.name)).toEqual(['Vitamin D'])
  })

  it('meal totals from builder lines use the per-100 nutrient fields', () => {
    const t = mealTotalsFromLines([
      { qty: 200, unit: 'g', food: { kcal100: 100, protein100: 10, carbs100: 5, fat100: 2, fiber100: 1 } },
      { qty: 50, unit: 'g', food: { kcal100: 400 } }
    ])
    expect(t).toMatchObject({ kcal: 400, protein_g: 20, carbs_g: 10, fat_g: 4, fiber_g: 2 })
  })

  it('doctor summary from local data carries illness, active meds and vital averages', () => {
    const idFn = ids()
    let s = emptyStayFitLocal()
    s = upsertIllnessDay(s, { day: '2026-12-18', kind: 'Erkältung / Grippe', pain: 6, durationDays: 3, symptoms: ['Husten'], cause: 'Infekt', meds: 'Tee' }, { now: NOW, idFn })
    expect(s.illnessDays[0]).toMatchObject({ kind: 'Erkältung / Grippe', pain: 6, durationDays: 3 })
    s = upsertIllnessDay(s, { day: '2026-11-01', symptoms: ['Alt'] }, { now: NOW, idFn })
    s = upsertMedication(s, { name: 'Vitamin D', dose: '1000 IE', schedule: '08:00', frequency: 'daily', startDay: '2026-12-01' }, { now: NOW, idFn })
    const daily = [
      { day: '2026-12-18', sleep_min: 420, resting_hr: 55, hr_avg: 70, spo2_avg: 97, steps: 8000 },
      { day: '2026-12-19', sleep_min: 480, resting_hr: null, hr_avg: 74, spo2_avg: 99, steps: 10000 }
    ]
    const sum = doctorSummaryFromLocal(s, daily, 7, '2026-12-20')
    expect(sum.from).toBe('2026-12-14')
    expect(sum.illness.map(d => d.day)).toEqual(['2026-12-18'])
    expect(sum.medications.map(m => m.name)).toEqual(['Vitamin D'])
    expect(sum.medications[0].start_day).toBe('2026-12-01')
    expect(sum.vitals).toMatchObject({ sleepAvgMin: 450, restingHrAvg: 55, hrAvg: 72, spo2Avg: 98, stepsAvg: 9000, daysWithData: 2 })
    expect(() => doctorSummaryFromLocal(s, daily, 10, '2026-12-20')).toThrow()
  })

  it('sync payload: pending only, server ids and stamps applied back', () => {
    const idFn = ids()
    let s = upsertMeal(emptyStayFitLocal(), { day: '2026-12-20', slot: 'lunch', name: 'A', kcal: 420 }, { now: NOW, idFn })
    const cid = s.meals[0].clientId
    expect(pendingSyncEntries(s).meals).toHaveLength(1)
    const payload = buildSyncPayload(s)
    expect(payload.meals).toEqual([{
      clientId: cid, day: '2026-12-20', slot: 'lunch', name: 'A', kcal: 420,
      protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, updatedAt: NOW, deletedAt: null
    }])

    s = applySyncResponse(s, { serverIds: { meals: { [cid]: 77 } } })
    expect(s.meals[0].serverId).toBe(77)
    expect(s.meals[0].pushedAt).toBe(NOW)
    expect(pendingSyncEntries(s).meals).toHaveLength(0, 'nothing pending after a confirmed push')

    // Editing again makes it pending again, serverId preserved.
    s = upsertMeal(s, { clientId: cid, day: '2026-12-20', slot: 'lunch', name: 'A2', kcal: 500 }, { now: NOW + 5000, idFn })
    expect(s.meals[0].serverId).toBe(77)
    expect(pendingSyncEntries(s).meals).toHaveLength(1)

    // Tombstone after a confirmed push is pending again.
    s = tombstoneEntry(s, 'meals', cid, NOW + 9000)
    expect(pendingSyncEntries(s).meals).toHaveLength(1)
    s = applySyncResponse(s, { serverIds: { meals: { [cid]: 77 } } })
    expect(pendingSyncEntries(s).meals).toHaveLength(0)
  })

  it('illness in range respects the window', () => {
    const idFn = ids()
    let s = upsertIllnessDay(emptyStayFitLocal(), { day: '2026-12-18', symptoms: ['Husten'] }, { now: NOW, idFn })
    s = upsertIllnessDay(s, { day: '2026-12-01', symptoms: ['Alt'] }, { now: NOW, idFn })
    expect(illnessInRange(s, '2026-12-14', '2026-12-20').map(d => d.day)).toEqual(['2026-12-18'])
  })
})
