// @vitest-environment happy-dom
// The Health and Nutrition sections of Stats: they read Health Hub's API, show the KPIs and the
// charts, and switch their week/month/year window. Empty or unreachable data never throws.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { HealthStatsSection, NutritionStatsSection } from './StatsHealth.jsx'

const day = (i, patch = {}) => {
  const d = new Date('2026-12-12T12:00:00Z')
  d.setUTCDate(d.getUTCDate() - i)
  return {
    day: d.toISOString().slice(0, 10), sleep_min: 420, sleep_deep: 80, sleep_rem: 90,
    resting_hr: 54, hr_avg: 72, bp_sys: 118, bp_dia: 76, spo2_avg: 97, skin_temp_c: 34.2,
    stress_avg: 24, water_ml: 1500, ...patch
  }
}
const DAILY = Array.from({ length: 40 }, (_, i) => day(i, i % 3 === 0 ? { resting_hr: 57, sleep_min: 360 } : {}))
const SERIES = Array.from({ length: 40 }, (_, i) => {
  const d = day(i).day
  return {
    day: d, intake: i % 4 === 0 ? 0 : 1900 + i * 10, rest: 2000, activity: 400 + (i % 5) * 30,
    training: i % 2 ? 300 : 0, budget: 2400, deficit: 200 + i, free: 200, protein_g: i % 4 === 0 ? 0 : 120 + (i % 6) * 5,
    carbs_g: 180, fat_g: 60
  }
})

const mocks = { urls: [] }
const payload = url => {
  const u = String(url)
  mocks.urls.push(u)
  if (u.includes('stats-health')) {
    return {
      from: DAILY.at(-1).day, to: DAILY[0].day, daily: DAILY,
      hrv: DAILY.slice(0, 10).map(r => ({ day: r.day, value: 42 + Number(r.day.slice(-1)) })),
      breathing: [{ at: DAILY[0].day + 'T18:00:00Z', minutes: 12, name: '4-7-8' }],
      tasks: { pct: 62, done: 5, planned: 8, waterMl: 4200, tasks: 3 }
    }
  }
  if (u.includes('nutrition/summary')) {
    return {
      series: SERIES, target: { kcal: 2200, protein_g: 140, carbs_g: 240, fat_g: 70 },
      consumption: 2600, intake: 1900, basisTarget: 2200, trainingBonus: 400, budget: 2600, free: 700, deficit: 700
    }
  }
  if (u.includes('nutrition/onboarding')) {
    return { saved: { report: { goalLabel: 'Abnehmen', periodWeeks: 12, expected: { direction: -1, minKg: 6, maxKg: 10 }, targetKcal: 1800, proteinG: 150 } } }
  }
  if (u.includes('ai-health-reports')) return { reports: [], latest: null }
  if (u.includes('ai-health-analysis')) {
    return { report: { id: 5, title: 'KI-Gesundheitsanalyse', createdAt: new Date().toISOString(), applied: [],
      analysis: { summary: 'Alles ruhig.', findings: [{ area: 'Schlaf', observation: 'Wenig Schlaf in der Woche', possibleCauses: ['Stress'], recommendation: 'Feste Schlafenszeit' }],
        prevention: ['Spaziergang'], disclaimer: 'Kein Arzt.',
        plan: { sleepGoalHours: 8, breathing: [{ title: '4-7-8', minutes: 5 }], training: [], nutrition: {}, shopping: [] } } } }
  }
  if (u.includes('ai-health-plan')) {
    return { applied: ['Schlafziel 8 h', 'Atemübung: 4-7-8'], report: { id: 5, title: 'KI-Gesundheitsanalyse', createdAt: new Date().toISOString(),
      applied: ['Schlafziel 8 h', 'Atemübung: 4-7-8'],
      analysis: { summary: 'Alles ruhig.', findings: [{ area: 'Schlaf', observation: 'Wenig Schlaf in der Woche', recommendation: 'Feste Schlafenszeit' }],
        prevention: [], disclaimer: 'Kein Arzt.', plan: { sleepGoalHours: 8 } } } }
  }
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
  mocks.urls = []
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => payload(url) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('Stats → Health', () => {
  it('shows the KPIs and every Health Hub card', async () => {
    const host = await render(<HealthStatsSection birthYear={1996} />)
    const text = host.textContent
    for (const label of ['Ø Schlaf', 'Ø Ruhepuls', 'Blutdruck Ø', 'Erledigte Aufgaben']) expect(text).toContain(label)
    expect(text).toMatch(/62 %/)
    for (const title of ['Herz & HFV', 'Schlaf', 'Blutdruck', 'SpO₂', 'Stress', 'Aufgaben & Medikamente']) expect(text).toContain(title)
    expect(host.querySelectorAll('svg').length).toBeGreaterThanOrEqual(4)
  })

  it('the anonymised AI analysis shows its payload, the findings and applies the plan', async () => {
    const host = await render(<HealthStatsSection />)
    expect(host.textContent).toContain('KI-Gesundheits- & Statistik-Analyse')
    const details = host.querySelector('details.ah-preview')
    expect(details).toBeTruthy()
    expect(details.querySelector('summary').textContent).toContain('Datenschutz-Vorschau')
    const preview = details.querySelector('pre').textContent
    expect(preview).toContain('avgSleepHours')
    expect(preview).toContain('geschlecht')
    // The preview is exactly the allowlisted aggregate payload.
    expect(preview).not.toMatch(/Safwan|@|YSGfGCR/)

    const analyze = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Anonymisierte Analyse starten'))
    expect(analyze).toBeTruthy()
    await act(async () => analyze.click())
    await act(async () => {})
    expect(host.textContent).toContain('Wenig Schlaf in der Woche')
    expect(host.textContent).toContain('Feste Schlafenszeit')

    const plan = [...host.querySelectorAll('button')].find(b => b.textContent.includes('vollständigen Trainings-'))
    expect(plan).toBeTruthy()
    await act(async () => plan.click())
    await act(async () => {})
    expect(host.textContent).toContain('Schlafziel 8 h')
  })

  it('the week/month/year filter re-asks the API for a shorter window', async () => {
    const host = await render(<HealthStatsSection />)
    const week = [...host.querySelectorAll('button')].find(b => b.textContent === '1 Woche')
    expect(week).toBeTruthy()
    await act(async () => week.click())
    await act(async () => {})
    const last = mocks.urls.filter(u => u.includes('stats-health')).at(-1)
    expect(last).toMatch(/from=/)
  })

  it('an unreachable Health Hub is a note, not a crash', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 503, json: async () => ({ error: 'offline' }) })))
    const host = await render(<HealthStatsSection />)
    expect(host.textContent).toContain('nicht erreichbar')
  })
})

describe('Stats → Ernährung', () => {
  it('shows the KPIs, the three Huawei charts, macros and the saved prognosis', async () => {
    const host = await render(<NutritionStatsSection />)
    const text = host.textContent
    for (const label of ['Ø Kaloriendefizit', 'Ø Aufnahme / Tag', 'Ø Verbrauch / Tag', 'Protein-Ziel']) expect(text).toContain(label)
    for (const title of ['Tägliches Kaloriendefizit', 'Tägliche Kalorienaufnahme', 'Verbrannte Kalorien', 'Makro-Verteilung']) expect(text).toContain(title)
    expect(text).toContain('Abnehmen · 12 Wochen')
    expect(text).toContain('6 bis 10 kg')
    expect(text).toContain('Ruhezustand')
    expect(text).toContain('Aktivität')
    // The nutrition report: the four windows and the single values.
    for (const label of ['🥗 Ernährung & Berichte', 'Fenster', '1 Woche', '1 Monat', '1 Jahr', 'Kalorien gesamt', 'Ballaststoffe gesamt']) expect(text).toContain(label)
    expect(text).toContain('Ballaststoffe')
    // The period bar offers Heute too.
    expect([...host.querySelectorAll('.sh-period button')].map(b => b.textContent)).toContain('Heute')
    // A protein hit rate exists because some days carry protein.
    expect(text).toMatch(/\d+ %/)
  })

  it('without a prognosis report it offers the 5-step wizard instead', async () => {
    vi.stubGlobal('fetch', vi.fn(async url => ({
      ok: true,
      json: async () => (String(url).includes('nutrition/onboarding') ? { saved: null } : payload(url))
    })))
    const host = await render(<NutritionStatsSection />)
    expect(host.textContent).toContain('KI-Plan & Onboarding starten')
  })
})
