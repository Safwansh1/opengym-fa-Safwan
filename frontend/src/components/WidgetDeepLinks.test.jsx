// @vitest-environment happy-dom
// The Stay Fit widget quick actions: action=add opens the ingredient
// calculator (the meal entry sheet), action=scan the photo scanner panel.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { StayFitView } from '../../../modules/health_hub/ui/StayFit.jsx'
import { widgetActionOfHash } from '../lib/widget-links.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const TODAY = new Date().toISOString().slice(0, 10)
const SUMMARY = {
  day: TODAY,
  settings: { strictMode: false, photoProof: false, exclusions: [], kcalTarget: null, proteinTargetG: null, options: { exclusions: [], proteinSources: [], recipeGoals: [] } },
  profile: {}, meals: [], totals: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  photoProof: null, proofMissing: false,
  rest: 2047, activity: 0, training: 0, consumption: 2047, basisTarget: 2047, trainingBonus: 0,
  budget: 2047, intake: 0, free: 2047, over: 0,
  target: { kcal: 2047, protein_g: 136, carbs_g: 214, fat_g: 72 },
  deficit: { value: 2047, clamped: 1200, pct: 1, tone: 'deficit' },
  series: [], energy: { weightKg: 80 }, bmr: 1780, generatedAt: new Date().toISOString()
}

const mounted = []
const render = async action => {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  await act(async () => { root.render(<StayFitView day={TODAY} action={action} />) })
  await act(async () => {})
  return host
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async url => ({
    ok: true,
    json: async () => (String(url).includes('/nutrition/summary') ? SUMMARY : {})
  })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('Stay Fit widget actions', () => {
  it('action=scan opens the photo scanner panel', async () => {
    expect(widgetActionOfHash('#/health-hub?sub=nutrition&action=scan')).toBe('scan')
    const host = await render('scan')
    const text = host.textContent
    expect(text).toContain('Foto-Scan')
    // The scanner panel is the selected one (its heading and upload control show).
    expect(text).toMatch(/Kamera|Foto|Scan/i)
    expect(host.querySelector('input[type="file"]')).toBeTruthy()
  })

  it('action=add opens the ingredient calculator entry sheet', async () => {
    expect(widgetActionOfHash('#/health-hub?sub=nutrition&action=add')).toBe('add')
    const host = await render('add')
    // The meal entry (ingredient builder) sheet is open over Stay Fit.
    expect(host.textContent).toContain('Lebensmittel suchen (BLS 4.0)')
  })

  it('without an action Stay Fit opens on the day panel', async () => {
    const host = await render(null)
    expect(host.textContent).toContain('Mahlzeiten')
    expect(host.textContent).not.toContain('Lebensmittel suchen (BLS 4.0)')
  })
})
