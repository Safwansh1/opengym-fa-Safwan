// @vitest-environment happy-dom
// Stay Fit · the studio card on Start: it draws the gauge, the pills, the macros, the four meal
// tiles and the recipe suggestions from Health Hub's day model, and its one-tap amounts.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { StayFitBuffer, StayFitGauge, amountPresets } from './StayFitBuffer.jsx'

const SUMMARY = {
  day: '2026-12-12',
  settings: { strictMode: true, photoProof: true, exclusions: ['pork', 'nuts'], options: {} },
  meals: [{ id: 1, slot: 'breakfast', name: 'Haferbrei', kcal: 400 }],
  totals: { kcal: 1850, protein_g: 138, carbs_g: 148, fat_g: 66 },
  rest: 2439, activity: 700, training: 316, consumption: 3455,
  basisTarget: 2000, trainingBonus: 316, budget: 2316, intake: 1850, free: 466, over: 0,
  target: { kcal: 2404, protein_g: 180, carbs_g: 240, fat_g: 75 },
  macros: {
    target: { kcal: 2404, protein_g: 180, carbs_g: 240, fat_g: 75 },
    consumed: { kcal: 1850, protein_g: 138, carbs_g: 148, fat_g: 66 },
    pct: { kcal: 77, protein: 77, carbs: 62, fat: 88 }
  },
  deficit: { value: 1605, clamped: 1200, pct: 1, tone: 'deficit' },
  photoProof: null, proofMissing: true, series: []
}
const RECIPES = {
  recipes: [
    { id: 'r1', title: 'Test-Bowl', perServing: { kcal: 500, protein_g: 30 }, tags: ['High Protein'], timeMin: 20 },
    { id: 'r2', title: 'Test-Curry', perServing: { kcal: 620, protein_g: 22 }, tags: ['Vegan'], timeMin: 30 }
  ]
}

const mounted = []
const render = async el => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  await act(async () => { root.render(el) })
  return host
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  useUI.setState({ sheets: [] })
  useStore.setState({ S: structuredClone(DEF), user: { id: 'u1', name: 'Safwan' } })
  vi.stubGlobal('fetch', vi.fn(async url => {
    const u = String(url)
    if (u.includes('nutrition/summary')) return { ok: true, json: async () => SUMMARY }
    if (u.includes('nutrition/recipes')) return { ok: true, json: async () => RECIPES }
    if (u.includes('nutrition/foods')) return { ok: true, json: async () => ({ foods: [] }) }
    return { ok: false, json: async () => ({ error: 'not mocked' }) }
  }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('Stay Fit studio on Start', () => {
  it('shows the gauge, the two pills, the macros, four meals and two recipes', async () => {
    const host = await render(<StayFitBuffer />)
    const text = host.textContent
    expect(text).toContain('Stay Fit · Kaloriendefizit & Ernährungsprotokoll')
    expect(text).toMatch(/1[.,]605/) // the deficit in the gauge
    expect(text).toMatch(/3[.,]455 kcal/) // total burn
    expect(text).toMatch(/Ruhe\s*2[.,]439\s*\+\s*Akt\.\s*1[.,]016/)
    expect(text).toMatch(/1[.,]850 \/ 2[.,]404 kcal/)
    expect(text).toContain('Eiweiß (Protein)')
    expect(text).toContain('Kohlenhydrate')
    expect(text).toContain('Gesunde Fette')
    for (const meal of ['Frühstück', 'Mittagessen', 'Abendessen', 'Zusatz-Mahlzeit']) expect(text).toContain(meal)
    expect(text).toContain('Strenger Abnehm-Modus')
    expect(text).toContain('Test-Bowl')
    expect(text).toContain('+ Essen')
    expect(text).toContain('KEIN SCHWEINEFLEISCH')
    expect(text).toContain('KEINE NÜSSE')
  })

  it('a meal tile opens the ingredient calculator for that meal', async () => {
    const host = await render(<StayFitBuffer />)
    const add = [...host.querySelectorAll('button')].find(b => b.getAttribute('aria-label') === 'Frühstück hinzufügen')
    act(() => add.click())
    const sheet = useUI.getState().sheets.at(-1)
    expect(sheet).toBeTruthy()
    const sheetHost = await render(sheet.render(() => {}))
    expect(sheetHost.textContent).toContain('Zutaten-Rechner')
    expect(sheetHost.querySelector('select').value).toBe('breakfast')
  })

  it('the gauge clamps a deep deficit and still names the value', async () => {
    const host = await render(<><StayFitGauge gauge={{ value: 1605, clamped: 1200, pct: 1, tone: 'deficit' }} /><StayFitGauge gauge={{ value: 300, clamped: 300, pct: 0.625, tone: 'deficit' }} /></>)
    expect(host.textContent).toMatch(/1[.,]605/)
    expect(host.querySelector('line[stroke="#fff"]')).toBeTruthy()
    // Two gauges on one page must not share a gradient id: the second arc would point at the
    // first instance's gradient.
    const ids = [...host.querySelectorAll('linearGradient')].map(g => g.id)
    expect(ids).toHaveLength(2)
    expect(new Set(ids).size).toBe(2)
    const arcs = [...host.querySelectorAll('path')].filter(p => p.getAttribute('stroke')?.startsWith('url('))
    expect(arcs.length).toBe(2)
    expect(arcs[0].getAttribute('stroke')).not.toBe(arcs[1].getAttribute('stroke'))
  })

  it('one-tap amounts follow the food: half a piece, grams, millilitres', () => {
    const tomato = amountPresets({ basis: 'g', gramsPerPiece: 120, pieceLabel: 'Stück' }).map(p => p.label)
    expect(tomato).toContain('½ Stück')
    expect(tomato).toContain('1× Stück')
    expect(tomato).toContain('100 g')
    expect(tomato).toContain('250 g')
    const sauce = amountPresets({ basis: 'ml' }).map(p => p.label)
    expect(sauce).toContain('100 ml')
    expect(sauce).toContain('1 Liter')
    expect(sauce).not.toContain('250 g')
    // Half a 120 g tomato really is 60 g.
    expect(amountPresets({ basis: 'g', gramsPerPiece: 120, pieceLabel: 'Stück' }).find(p => p.label === '½ Stück').grams).toBe(60)
  })
})
