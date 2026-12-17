// @vitest-environment happy-dom
// Plan's two AI views: the week's meal plan and the checkable shopping list.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { NutritionPlanView, PlanShoppingView, logPlannedMeal } from './PlanNutrition.jsx'

const MEAL_PLAN = {
  note: 'aus deinem KI-Programm',
  week: '2026-12-07',
  days: Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1,
    meals: [
      { slot: 'breakfast', recipeId: 'r_egg_oats', title: 'Protein-Haferbrei', kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 12, timeMin: 10, ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }], imageUrl: 'https://example.com/dish.jpg', steps: [{ title: 'Haferflocken vorbereiten', desc: 'Den Haferflocken vorbereiten.', img: 'https://example.com/step1.jpg' }] },
      { slot: 'lunch', title: 'Hähnchen-Bowl', kcal: 640, protein_g: 42, carbs_g: 70, fat_g: 14, timeMin: 25, ingredients: [{ name: 'Hähnchenbrust', qty: 150, unit: 'g' }], steps: ['Reis kochen.', 'Hähnchen braten und alles in eine Schale füllen.'] },
      { slot: 'dinner', title: 'Linsen-Curry', kcal: 700, protein_g: 30, carbs_g: 80, fat_g: 20, timeMin: 30, ingredients: [{ name: 'Linsen', qty: 200, unit: 'g' }], steps: ['Zwiebel anbraten.', 'Linsen und Kokosmilch köcheln lassen.'] }
    ]
  }))
}

const REROLLED = {
  ...MEAL_PLAN,
  week: '2026-12-14',
  days: MEAL_PLAN.days.map(d => ({ ...d, meals: d.meals.map(m => ({ ...m, title: m.title + ' neu' })) }))
}

const calls = []
const payload = (url, init = {}) => {
  const u = String(url)
  calls.push(u)
  if (u.includes('meal-plan/reroll')) return { mealPlan: REROLLED, shopping: 5 }
  if (u.includes('nutrition/meal-plan')) return { mealPlan: MEAL_PLAN, rotated: false }
  if (u.includes('nutrition/shopping')) return { weekStart: '2026-12-07', items: [{ id: 1, name: 'Haferflocken', amount: 500, unit: 'g', checked: false, day: '2026-12-07' }] }
  if (u.includes('recipes/')) return { meal: { id: 9, kcal: 520 } }
  if (u.includes('nutrition/meals')) return { meal: { id: 10, kcal: 640 } }
  return {}
}

const mounted = []
const render = async el => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  await act(async () => { root.render(el) })
  await act(async () => {})
  return host
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  useUI.setState({ sheets: [] })
  useStore.setState({ S: { ...structuredClone(DEF), aiMealPlan: MEAL_PLAN }, user: { id: 'u1', name: 'Safwan' } })
  vi.stubGlobal('fetch', vi.fn(async (url, init) => ({ ok: true, json: async () => payload(url, init) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('Plan → Ernährungsplan', () => {
  it('shows the whole week with three meals a day and logs a meal into Stay Fit', async () => {
    const host = await render(<NutritionPlanView />)
    for (const day of ['Montag', 'Sonntag']) expect(host.textContent).toContain(day)
    expect(host.textContent).toContain('Frühstück')
    expect(host.textContent).toContain('Mittagessen')
    expect(host.textContent).toContain('Abendessen')
    const first = host.querySelector('.plan-ai-meal-head')
    await act(async () => first.click())
    expect(host.textContent).toContain('Haferflocken')
    expect(host.textContent).toContain('10 Min.')
    expect(host.textContent).toContain('So kochst du es')
    expect(host.textContent).toContain('Schritt 1')
    expect(host.textContent).toContain('Haferflocken vorbereiten')
    expect(host.textContent).toContain('👨‍🍳 Schritt-für-Schritt Zubereitung starten')
    const link = host.querySelector('a.plan-ai-weblink')
    expect(link.getAttribute('href')).toContain('Ern%C3%A4hrungs-Docs')
    expect(link.getAttribute('target')).toBe('_blank')
    const log = [...host.querySelectorAll('button')].find(b => b.textContent.includes('In Stay Fit für heute eintragen'))
    await act(async () => log.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/recipes/r_egg_oats/log'))).toBe(true)
  })

  it('rolls new dishes for the week in one tap', async () => {
    const host = await render(<NutritionPlanView />)
    const roll = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Neue Gerichte für diese Woche würfeln'))
    await act(async () => roll.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('meal-plan/reroll'))).toBe(true)
    expect(useStore.getState().S.aiMealPlan.week).toBe('2026-12-14')
    expect(host.textContent).toContain('Protein-Haferbrei neu')
  })

  it('turns an old week over automatically', async () => {
    useStore.setState({ S: { ...structuredClone(DEF), aiMealPlan: { ...MEAL_PLAN, week: '2026-11-30', days: MEAL_PLAN.days.map(d => ({ ...d, meals: d.meals.map(m => ({ ...m, title: 'Alter Plan' })) })) } } })
    const host = await render(<NutritionPlanView />)
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/meal-plan?day='))).toBe(true)
    expect(useStore.getState().S.aiMealPlan.week).toBe('2026-12-07')
    expect(host.textContent).toContain('Protein-Haferbrei')
  })

  it('an AI-written meal without a recipe is saved with its own numbers', async () => {
    await logPlannedMeal({ slot: 'lunch', title: 'Hähnchen-Bowl', kcal: 640, protein_g: 42 })
    const call = calls.find(u => u.endsWith('nutrition/meals'))
    expect(call).toBeTruthy()
  })

  it('without a plan it invites the studio instead', async () => {
    useStore.setState({ S: { ...structuredClone(DEF), aiMealPlan: null } })
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ mealPlan: null }) })))
    const host = await render(<NutritionPlanView />)
    expect(host.textContent).toContain('Noch kein KI-Ernährungsplan')
    expect(host.textContent).toContain('Mit KI Programm erstellen')
  })
})

describe('Plan → Einkaufsliste', () => {
  it('switches between the week and a single day and keeps the home check', async () => {
    const host = await render(<PlanShoppingView />)
    expect(host.textContent).toContain('Einkaufsliste')
    expect(host.textContent).toContain('Haferflocken')
    const day = [...host.querySelectorAll('button')].find(b => b.textContent.includes('📆 Täglich'))
    await act(async () => day.click())
    await act(async () => {})
    // Monday to Sunday chips appear.
    for (const d of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) expect(host.textContent).toContain(d)
    const wed = [...host.querySelectorAll('button')].find(b => b.textContent.startsWith('Mi '))
    await act(async () => wed.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('shopping') && u.includes('day='))).toBe(true)
    // Ticking an item is the "have it at home" check.
    const box = host.querySelector('input[type="checkbox"]')
    await act(async () => box.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/shopping/1'))).toBe(true)
  })
})
