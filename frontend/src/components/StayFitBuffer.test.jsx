// @vitest-environment happy-dom
// Stay Fit · the studio card on Start: it draws the gauge, the pills, the macros, the four meal
// tiles and the recipe suggestions from Health Hub's day model, and its one-tap amounts.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { StayFitBuffer, StayFitGauge, amountPresets, ampelOf } from './StayFitBuffer.jsx'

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
  it('renders the complete card from zeroes when the server is unreachable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const host = await render(<StayFitBuffer />)
    await act(async () => {})
    const text = host.textContent
    expect(text).toContain('Stay Fit · Kaloriendefizit & Ernährungsprotokoll')
    expect(text).toContain('Gesamtverbrauch')
    expect(text).toContain('Gesamtaufnahme')
    expect(text).toContain('Eiweiß (Protein)')
    for (const label of ['Frühstück', 'Mittagessen', 'Abendessen']) expect(text).toContain(label)
    expect(text).toContain('Foto-Scan (KI)')
    expect(text).toContain('Zutaten-Rechner')
  })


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
    // 1.850 eaten against 3.455 burned and a 1.756 minimum: the green traffic light.
    expect(text).toContain('Perfekt im Zielbereich')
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
    // No gradient and no url(#...) reference anywhere: the arc is five direct-hex segments,
    // which is what finally made it visible.
    expect(host.querySelector('linearGradient')).toBeNull()
    expect(host.innerHTML).not.toMatch(/url\(#/)
    const segments = [...host.querySelectorAll('g.sf-gauge-arcs path')]
    expect(segments).toHaveLength(10) // 5 per gauge, two gauges
    const colors = new Set(segments.map(p => p.getAttribute('stroke')))
    for (const c of ['#EF4444', '#F97316', '#FACC15', '#A3E635', '#10B981']) expect(colors.has(c)).toBe(true)
    for (const p of segments) {
      expect(p.getAttribute('fill')).toBe('none')
      expect(p.getAttribute('stroke-width')).toBe('14')
      expect(p.style.stroke).toMatch(/^#[0-9A-F]{6}$/)
    }
    // The dark track behind them is there too.
    expect(host.querySelector('path[stroke="rgba(255,255,255,0.14)"]')).toBeTruthy()
    // The scale sits clear of the big centre number (its `0` was on top of
    // the 1,605): the middle labels ride above the number's band, the end
    // labels stay low under the arc ends, outside the centre.
    for (const t of host.querySelectorAll('text')) {
      const y = Number(t.getAttribute('y'))
      if (['−600', '0', '600'].includes(t.textContent)) expect(y).toBeLessThan(140)
      expect(y).toBeGreaterThan(20)
      expect(Number(t.getAttribute('x'))).toBeGreaterThan(30)
      expect(Number(t.getAttribute('x'))).toBeLessThan(280)
    }
    // The scale is coloured like the arc.
    const labels = [...host.querySelectorAll('text')].map(t => [t.textContent, t.getAttribute('fill')])
    expect(labels).toContainEqual(['−1200', '#EF4444'])
    expect(labels).toContainEqual(['0', '#FACC15'])
    expect(labels).toContainEqual(['+1200', '#10B981'])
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

  describe('the calorie traffic light', () => {
    it('red when more was eaten than burned, needle far left', () => {
      const a = ampelOf({ consumption: 3000, intake: 5000, rest: 2400 })
      expect(a.tone).toBe('surplus')
      expect(a.pct).toBe(0)
      expect(a.bilanz).toBe(-2000)
      expect(a.surplus).toBe(2000)
      expect(a.text).toMatch(/^🚨 Zu viel gegessen \(\+2[.,]000 kcal über Verbrauch\) – Du bist im roten Bereich!$/)
    })
    it('amber while below the minimum, with the missing amount', () => {
      const a = ampelOf({ consumption: 3000, intake: 0, rest: 2400 })
      expect(a.tone).toBe('under')
      expect(a.minimum).toBe(1728)
      expect(a.missing).toBe(1728)
      expect(a.pct).toBeGreaterThan(0.3)
      expect(a.pct).toBeLessThan(0.5)
      expect(a.text).toMatch(/^⚠️ Noch unter deinem Grundbereich – Iss noch ca\. 1[.,]728 kcal/)
    })
    it('the minimum never drops below 1200 kcal', () => {
      expect(ampelOf({ consumption: 2000, intake: 0, rest: 1000 }).minimum).toBe(1200)
    })
    it('green in the healthy deficit, needle in the target segment', () => {
      const a = ampelOf({ consumption: 3000, intake: 2000, rest: 2400 })
      expect(a.tone).toBe('optimal')
      expect(a.bilanz).toBe(1000)
      expect(a.pct).toBeGreaterThanOrEqual(0.75)
      expect(a.pct).toBeLessThanOrEqual(1)
      expect(a.text).toMatch(/^✓ Perfekt im Zielbereich – Gesundes Kaloriendefizit \(1[.,]000 kcal\)/)
    })
    it('eating exactly what was burned is still optimal, at the left edge of the target', () => {
      const a = ampelOf({ consumption: 2500, intake: 2500, rest: 2400 })
      expect(a.tone).toBe('optimal')
      expect(a.bilanz).toBe(0)
      expect(a.pct).toBe(0.75)
    })
  })
})
