// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import { DEF } from '../store/useStore.js'
import {
  nextTrainingSummary, dayNutritionSummary, swapMealInPlan,
  slotForShoppingItem, moveWeekdayTo,
} from './plan-overview.js'

const st = patch => ({ ...structuredClone(DEF), ...patch })
const MEALS = (nameA, nameB) => ({
  week: '2026-12-21',
  days: [1, 2].map(weekday => ({
    weekday,
    meals: [
      { slot: 'breakfast', title: weekday === 1 ? nameA : nameB, kcal: 420, protein_g: 25, carbs_g: 45, fat_g: 12, ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }] },
      { slot: 'lunch', title: `Mittag ${weekday}`, kcal: 700, protein_g: 45, carbs_g: 70, fat_g: 20, ingredients: [{ name: 'Hähnchenbrust', qty: 180, unit: 'g' }] },
      { slot: 'dinner', title: `Abend ${weekday}`, kcal: 640, protein_g: 40, carbs_g: 60, fat_g: 18, ingredients: [{ name: 'Lachs', qty: 150, unit: 'g' }] },
    ],
  })),
})

describe('Plan overview helpers', () => {
  it('shows today’s training with its window on the Trainingsplan tile', () => {
    const S = st({
      routines: [{ id: 'r1', name: 'Ganzkörper C', ex: [{ id: '0001', sets: 3, reps: 8 }] }],
      week: { 1: ['r1'] },
      trainWindow: { start: '17:00', end: '18:30' },
    })
    const sum = nextTrainingSummary(S, '2026-12-21') // Monday
    expect(sum.name).toBe('Ganzkörper C')
    expect(sum.weekday).toBe('Mo')
    expect(sum.window).toBe('17:00–18:30 Uhr')
    expect(sum.text).toBe('Ganzkörper C · Mo · 17:00–18:30 Uhr')
  })

  it('falls forward to the next training day when today is a rest day', () => {
    const S = st({
      routines: [{ id: 'r1', name: 'Ganzkörper C', ex: [{ id: '0001', sets: 3, reps: 8 }] }],
      week: { 5: ['r1'] },
      trainWindow: { start: '17:00', end: '18:30' },
    })
    const sum = nextTrainingSummary(S, '2026-12-21') // Monday -> Friday
    expect(sum.weekday).toBe('Fr')
    expect(sum.text).toContain('Ganzkörper C · Fr · 17:00–18:30 Uhr')
  })

  it('shows today’s kcal and dish count on the Ernährung tile', () => {
    const S = st({ aiMealPlan: MEALS('Haferbrei', 'Skyr Bowl') })
    expect(dayNutritionSummary(S, '2026-12-21')).toMatchObject({ kcal: 1760, dishes: 3, text: '1.760 kcal · 3 Gerichte heute' })
  })

  it('swaps just one meal in its slot from another day of the week', () => {
    const plan = MEALS('Haferbrei', 'Skyr Bowl')
    const next = swapMealInPlan(plan, 1, 'breakfast')
    expect(next.days[0].meals[0].title).toBe('Skyr Bowl')
    expect(next.days[0].meals[0].kcal).toBe(420)
    expect(next.days[0].meals[1].title).toBe('Mittag 1')
    expect(next.days[1].meals[0].title).toBe('Skyr Bowl')
  })

  it('groups shopping items by the day’s meals and by quick-add overrides', () => {
    const plan = MEALS('Haferbrei', 'Skyr Bowl')
    expect(slotForShoppingItem({ id: 1, name: 'Haferflocken' }, '2026-12-21', plan)).toBe('breakfast')
    expect(slotForShoppingItem({ id: 2, name: 'Lachs' }, '2026-12-21', plan)).toBe('dinner')
    expect(slotForShoppingItem({ id: 3, name: 'Kaffee' }, '2026-12-21', plan, { 3: 'breakfast' })).toBe('breakfast')
    expect(slotForShoppingItem({ id: 4, name: 'Kaffee' }, '2026-12-21', plan)).toBe('lunch')
  })

  it('moves weekday routines to another day without losing an existing double booking', () => {
    const S = st({ week: { 1: ['r1'], 3: ['r2'] } })
    expect(moveWeekdayTo(S, 1, 3, '2026-12-21', '2026-12-23')).toBe(true)
    expect(S.week[1]).toEqual([])
    expect(S.week[3]).toEqual(['r2', 'r1'])
    expect(S.dayPlan['2026-12-21']).toBe('rest')
  })
})
