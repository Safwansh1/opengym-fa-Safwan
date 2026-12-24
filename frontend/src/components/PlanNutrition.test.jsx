// @vitest-environment happy-dom
// Plan's two AI views: the day-centric meal cards with recipe detail + full-screen cooking mode,
// and the checkable shopping list grouped by meal.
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
  if (u.includes('nutrition/shopping/export')) return { text: 'Haferflocken 500 g' }
  if (init?.method === 'POST' && u.endsWith('nutrition/shopping')) return { item: { id: 7, name: 'Kaffee', amount: null, unit: 'g', checked: false, day: null } }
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
const btn = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))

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
  it('shows one day of three meal cards and opens the recipe without a Stay Fit button', async () => {
    const host = await render(<NutritionPlanView />)
    expect(host.textContent).toContain('Ernährungsplan (Mo–So)')
    for (const d of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) expect(host.textContent).toContain(d)
    expect(host.textContent).toContain('Frühstück')
    expect(host.textContent).toContain('Mittagessen')
    expect(host.textContent).toContain('Abendessen')
    expect(host.querySelectorAll('.plan-meal-card').length).toBe(3)
    const first = host.querySelector('.plan-meal-main')
    await act(async () => first.click())
    expect(host.textContent).toContain('Haferflocken')
    expect(host.textContent).toContain('10 Min.')
    expect(host.textContent).toContain('So kochst du es')
    expect(host.textContent).toContain('Schritt 1')
    expect(host.textContent).toContain('Haferflocken vorbereiten')
    expect(btn(host, 'Rezept vorbereiten')).toBeTruthy()
    expect(btn(host, 'In Stay Fit eintragen')).toBeFalsy()
  })

  it('runs the full-screen #prep-view checklist, steps and Stay Fit finish', async () => {
    const host = await render(<NutritionPlanView />)
    await act(async () => host.querySelector('.plan-meal-main').click())
    await act(async () => btn(host, 'Rezept vorbereiten').click())
    const prep = document.querySelector('#prep-view')
    expect(prep).toBeTruthy()
    expect(prep.textContent).toContain('Checkliste')
    expect(prep.textContent).toContain('Hast du alle Zutaten?')
    expect(prep.textContent).toContain('Haferflocken')
    await act(async () => btn(prep, 'Nächster Schritt ›').click())
    expect(prep.textContent).toContain('Schritt 1 von 1')
    expect(prep.textContent).toContain('Haferflocken vorbereiten')
    expect(prep.querySelector('img')).toBeTruthy()
    await act(async () => btn(prep, 'Abschließen ›').click())
    expect(prep.textContent).toContain('Guten Appetit!')
    expect(btn(prep, 'Abbrechen')).toBeTruthy()
    expect(btn(prep, '+ In Stay Fit eintragen & schließen')).toBeTruthy()
    await act(async () => btn(prep, '+ In Stay Fit eintragen & schließen').click())
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/recipes/r_egg_oats/log'))).toBe(true)
  })

  it('swaps one meal without touching the other two', async () => {
    const host = await render(<NutritionPlanView />)
    const mo = [...host.querySelectorAll('.plan-daychip')].find(b => b.textContent.startsWith('Mo'))
    await act(async () => mo.click())
    await act(async () => host.querySelector('.plan-meal-swap').click())
    expect(useStore.getState().S.aiMealPlan.days[0].meals[0].title).not.toBe('Protein-Haferbrei')
    expect(useStore.getState().S.aiMealPlan.days[0].meals[1].title).toBe('Hähnchen-Bowl')
  })

  it('rolls new dishes for the week in one tap', async () => {
    const host = await render(<NutritionPlanView />)
    await act(async () => btn(host, 'Woche würfeln').click())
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
  it('starts on today, switches to all days and back, and keeps the home check', async () => {
    const host = await render(<PlanShoppingView />)
    expect(host.textContent).toContain('Einkaufsliste')
    expect(host.textContent).toContain('Haferflocken')
    for (const d of ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']) expect(host.textContent).toContain(d)
    expect(host.textContent).toContain('🍳 Frühstück (1)')
    await act(async () => btn(host, 'Alle Tage').click())
    await act(async () => {})
    expect(host.textContent).toContain('Alle Tage')
    await act(async () => btn(host, 'Nach Mahlzeiten').click())
    await act(async () => {})
    const wed = [...host.querySelectorAll('button')].find(b => b.textContent.startsWith('Mi'))
    await act(async () => wed.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('shopping') && u.includes('day='))).toBe(true)
    const box = host.querySelector('input[type="checkbox"]')
    await act(async () => box.click())
    await act(async () => {})
    expect(calls.some(u => u.includes('nutrition/shopping/1'))).toBe(true)
  })

  it('adds a quick ingredient to the selected meal group and reports the open count', async () => {
    const onOpenCount = vi.fn()
    const host = await render(<PlanShoppingView onOpenCount={onOpenCount} />)
    const input = host.querySelector('input[aria-label="Zutat hinzufügen"]')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Kaffee')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => host.querySelector('.plan-add-btn').click())
    await act(async () => {})
    const addCall = vi.mocked(globalThis.fetch).mock.calls.find(([u, init]) =>
      String(u).endsWith('nutrition/shopping') && init?.method === 'POST' && String(init.body).includes('Kaffee'))
    expect(addCall).toBeTruthy()
    expect(onOpenCount).toHaveBeenCalled()
  })
})
