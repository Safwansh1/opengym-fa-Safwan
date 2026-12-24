// @vitest-environment happy-dom
// Drives the real /#/plan route through the app's ErrorBoundary: the rebuilt Plan must render
// with exactly one 3-tab bar, three live overview tiles and all three tabs working.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { HashRouter, Route, Routes } from 'react-router-dom'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { GLASS_THEME_KEY } from './lib/glass-theme.js'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import Plan from './views/Plan.jsx'

const TODAY = new Date().toISOString().slice(0, 10)
const MEAL_PLAN = {
  note: 'aus deinem KI-Programm',
  week: '2026-12-21',
  days: Array.from({ length: 7 }, (_, i) => ({
    weekday: i + 1,
    meals: [
      { slot: 'breakfast', title: 'Protein-Haferbrei', kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 12, ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }], steps: ['Haferflocken kochen.'] },
      { slot: 'lunch', title: 'Hähnchen-Bowl', kcal: 640, protein_g: 42, carbs_g: 70, fat_g: 14, ingredients: [{ name: 'Hähnchenbrust', qty: 180, unit: 'g' }], steps: ['Hähnchen braten.'] },
      { slot: 'dinner', title: 'Lachs mit Quinoa', kcal: 600, protein_g: 40, carbs_g: 55, fat_g: 18, ingredients: [{ name: 'Lachs', qty: 150, unit: 'g' }], steps: ['Lachs braten.'] },
    ],
  })),
}
const SHOPPING = { weekStart: '2026-12-21', items: [
  { id: 1, name: 'Haferflocken', amount: 500, unit: 'g', checked: false, day: TODAY },
  { id: 2, name: 'Hähnchenbrust', amount: 300, unit: 'g', checked: false, day: TODAY },
] }

const payload = url => {
  const u = String(url)
  if (u.includes('nutrition/meal-plan')) return { mealPlan: MEAL_PLAN, rotated: false }
  if (u.includes('nutrition/shopping')) return SHOPPING
  return {}
}

const mounted = []
const render = async () => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  await act(async () => {
    window.location.hash = '#/plan'
    root.render(<ErrorBoundary><HashRouter>
      <Routes><Route path="/plan" element={<Plan />} /></Routes>
    </HashRouter></ErrorBoundary>)
  })
  await act(async () => {})
  return host
}
const btn = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  useUI.setState({ sheets: [], toastMsg: '' })
  localStorage.removeItem(GLASS_THEME_KEY)
  document.documentElement.removeAttribute('data-glass')
  document.documentElement.removeAttribute('data-glass-base')
  document.documentElement.dataset.theme = 'dark'
  const S = {
    ...structuredClone(DEF),
    routines: [{ id: 'r1', name: 'Ganzkörper C', emoji: 'dumbbell', ex: [{ id: '0001', sets: 3, reps: 8 }] }],
    week: { 5: ['r1'] },
    trainWindow: { start: '17:00', end: '18:30' },
    aiMealPlan: MEAL_PLAN,
  }
  useStore.setState({ S, user: { id: 'u1', name: 'Safwan' } })
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => payload(url) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
  document.body.replaceChildren()
})

describe('Plan route /#/plan', () => {
  it('renders without the Error-Boundary and with exactly one 3-tab bar', async () => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const host = await render()
    expect(host.textContent).not.toContain('Something went wrong')
    expect(host.textContent).toContain('Deine Routinen, Ernährung & Einkaufsliste')
    expect(host.textContent).toContain('✨ KI Coach')
    expect(host.querySelectorAll('.plan-theme-dot').length).toBe(0)
    expect(host.querySelectorAll('.plan-tile').length).toBe(3)
    expect(host.textContent).toContain('Ganzkörper C · Fr · 17:00–18:30 Uhr')
    expect(host.textContent).toContain('1.760 kcal · 3 Gerichte heute')
    const bars = host.querySelectorAll('.seg.plan-ai-views')
    expect(bars.length).toBe(1)
    expect([...bars[0].querySelectorAll('button')].map(b => b.textContent)).toEqual(['Trainingsplan', 'Ernährung', 'Einkaufsliste'])
    expect(host.querySelector('.plan-head-segmented')).toBeNull()
    expect(errors).not.toHaveBeenCalled()
    errors.mockRestore()
  })

  it('switches glass themes from the header and back to Standard', async () => {
    const host = await render()
    await act(async () => host.querySelector('[data-theme-id="light-champagne"]').click())
    expect(document.documentElement.dataset.glass).toBe('light-champagne')
    await act(async () => host.querySelector('[data-theme-id="dark-neon"]').click())
    expect(document.documentElement.dataset.glass).toBe('dark-neon')
    await act(async () => host.querySelector('[data-theme-id="standard"]').click())
    expect(document.documentElement.dataset.glass).toBeUndefined()
    expect(localStorage.getItem(GLASS_THEME_KEY)).toBeNull()
  })

  it('shows the day-centric Trainingsplan with window, indoor cards, 7 week cards and extras', async () => {
    const host = await render()
    expect(host.querySelectorAll('.plan-daychip').length).toBe(7)
    expect(host.textContent).toContain('(Heute)')
    expect(host.textContent).toContain('Fenster')
    expect(host.textContent).toContain('Morgen-Routine')
    expect(host.textContent).toContain('Abend-Routine')
    expect(host.querySelectorAll('.plan-indoor-card').length).toBe(2)
    expect(host.textContent).toContain('Verschieben')
    expect(host.textContent).toContain('Heute keine Lust')
    expect(host.textContent).toContain('Erinnerung')
    expect(host.textContent).toContain('Diese Woche (Mo–So)')
    expect(host.querySelectorAll('.plan-week-card').length).toBe(7)
    await act(async () => btn(host, 'Fenster').click())
    expect(host.querySelector('input[aria-label="Von"]')).toBeTruthy()
    expect(host.querySelector('input[aria-label="Bis"]')).toBeTruthy()
    await act(async () => host.querySelector('.plan-more-toggle').click())
    expect(host.textContent).toContain('Feste Woche')
    expect(host.textContent).toContain('Rotation')
    expect(host.textContent).toContain('Tagesablauf & Kalender')
    expect(host.textContent).toContain('Calendar file (.ics)')
    expect(host.textContent).toContain('Import into Google Calendar')
    expect(host.textContent).toContain('Weekly muscle volume')
  })

  it('jumps from the overview tiles to Ernährung and Einkaufsliste with live state', async () => {
    const host = await render()
    await act(async () => host.querySelector('.tile-nutrition').click())
    expect(host.querySelectorAll('.plan-meal-card').length).toBe(3)
    expect(host.textContent).toContain('Ernährungsplan (Mo–So)')
    expect(host.textContent).toContain('Woche würfeln')
    expect(host.textContent).toContain('Anpassen')
    await act(async () => host.querySelector('.tile-shopping').click())
    expect(host.querySelector('input[placeholder="Zutat hinzufügen..."]')).toBeTruthy()
    expect(host.textContent).toContain('Alle Tage')
    expect(host.textContent).toContain('🍳 Frühstück (1)')
    expect(host.textContent).toContain('🍲 Mittagessen (1)')
    expect(host.textContent).toContain('🍽️ Abendessen (0)')
    expect(host.querySelector('.tile-shopping').textContent).toContain('2 offen · Nach Mahlzeiten')
  })
})
