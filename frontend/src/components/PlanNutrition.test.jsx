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
  days: Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1,
    meals: [
      { slot: 'breakfast', recipeId: 'r_egg_oats', title: 'Protein-Haferbrei', kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 12, ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }] },
      { slot: 'lunch', title: 'Hähnchen-Bowl', kcal: 640, protein_g: 42, carbs_g: 70, fat_g: 14, ingredients: [{ name: 'Hähnchenbrust', qty: 150, unit: 'g' }] },
      { slot: 'dinner', title: 'Linsen-Curry', kcal: 700, protein_g: 30, carbs_g: 80, fat_g: 20, ingredients: [{ name: 'Linsen', qty: 200, unit: 'g' }] }
    ]
  }))
}

const calls = []
const payload = url => {
  const u = String(url)
  calls.push(u)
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
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => payload(url) })))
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
    const log = [...host.querySelectorAll('button')].find(b => b.textContent.includes('In Stay Fit für heute eintragen'))
    await act(async () => log.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/recipes/r_egg_oats/log'))).toBe(true)
  })

  it('an AI-written meal without a recipe is saved with its own numbers', async () => {
    await logPlannedMeal({ slot: 'lunch', title: 'Hähnchen-Bowl', kcal: 640, protein_g: 42 })
    const call = calls.find(u => u.endsWith('nutrition/meals'))
    expect(call).toBeTruthy()
  })

  it('without a plan it invites the studio instead', async () => {
    useStore.setState({ S: { ...structuredClone(DEF), aiMealPlan: null } })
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
