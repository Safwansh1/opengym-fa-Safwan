// @vitest-environment happy-dom
// The Health Hub tabs must render with real API shapes, empty and full, without tripping the
// app's ErrorBoundary. This drives the actual module UI (breathing, Stay Fit) through a render.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import HealthHub from '../../modules/health_hub/ui/HealthHub.jsx'

const TODAY = new Date().toISOString().slice(0, 10)
const OVERVIEW = {
  from: TODAY, to: TODAY, today: TODAY,
  goals: { focus: 'maintain', breathDesign: 'sphere', sex: 'male', birthYear: 1996, heightCm: 180, tz: 'Europe/Berlin' },
  profile: { sex: 'male', birthYear: 1996, heightCm: 180, tz: 'Europe/Berlin' },
  weight: { kg: 80, day: TODAY, source: 'opengym' },
  daily: [], recovery: [], strength: [], importedWorkouts: [],
  energy: { bmr: 1780, base: 2047, activeKcal: 0, strengthKcal: 0, tdee: 2047, model: 'missing', notes: [] },
  target: { kcal: 2047, protein_g: 136, carbs_g: 214, fat_g: 72, deficit: 0, rateKgWeek: 0, floor: 1500, notes: [] },
  recoveryToday: null, recoveryVerdict: { text: '' }, adaptive: null,
  models: { used: 'missing', adaptive: null, notes: [] }, generatedAt: new Date().toISOString()
}
const SUMMARY = {
  day: TODAY,
  settings: { strictMode: false, photoProof: false, exclusions: [], preferredProteins: [], kcalTarget: null, proteinTargetG: null, options: { exclusions: [], proteinSources: [], recipeGoals: [] } },
  profile: {}, meals: [], totals: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 },
  photoProof: null, proofMissing: false,
  rest: 2047, activity: 0, training: 0, consumption: 2047, basisTarget: 2047, trainingBonus: 0,
  budget: 2047, intake: 0, free: 2047, over: 0,
  target: { kcal: 2047, protein_g: 136, carbs_g: 214, fat_g: 72 },
  macros: { target: { kcal: 2047, protein_g: 136, carbs_g: 214, fat_g: 72 }, consumed: { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 }, pct: { kcal: 0, protein: 0, carbs: 0, fat: 0 } },
  deficit: { value: 2047, clamped: 1200, pct: 1, tone: 'deficit' },
  series: [], energy: { weightKg: 80 }, bmr: 1780, generatedAt: new Date().toISOString()
}

const payload = url => {
  const u = String(url)
  if (u.includes('/overview')) return OVERVIEW
  if (u.includes('/status')) return { account: 'u1', tz: 'Europe/Berlin', sources: [], counts: {}, scheduler: { minutes: 0 }, canSync: false, lastRun: null }
  if (u.includes('/health-goals')) return { goals: {} }
  if (u.includes('/breathing-exercises')) return { exercises: [{ id: 7, name: 'Testatem', in_s: 4, hold_s: 0, out_s: 6, pause_s: 0, default_minutes: 3, description: 'ruhig' }] }
  if (u.includes('/breathing-sessions')) return { sessions: [{ id: 3, exercise_name: 'Testatem', started_at: new Date().toISOString(), duration_s: 180, breaths: 18, rate_per_min: 6, completed: 1 }] }
  if (u.includes('/breathing-voice-packs')) return { packs: [] }
  if (u.includes('/breathing-tracks')) return { tracks: [] }
  if (u.includes('/activities')) return { activities: [] }
  if (u.includes('/nutrition/summary')) return SUMMARY
  if (u.includes('/nutrition/recipes')) return { recipes: [] }
  if (u.includes('/nutrition/settings')) return { settings: SUMMARY.settings }
  if (u.includes('/nutrition/ai-settings')) return { ai: { provider: 'gemini', model: '', baseUrl: '', goalMode: 'recomposition', hasKey: false, keyHint: '' } }
  if (u.includes('/nutrition/onboarding')) return { saved: null, options: { professions: [], mobility: [], goals: [], periods: [], rates: [], exclusions: [], figures: { male: [], female: [] } } }
  if (u.includes('/nutrition/foods')) return { foods: [] }
  if (u.includes('/nutrition/shopping')) return { weekStart: TODAY, items: [] }
  if (u.includes('/widget-summary')) return { to: TODAY, week: null, month: null }
  if (u.includes('/activity-heatmap')) return { year: Number(TODAY.slice(0, 4)), counts: {} }
  if (u.includes('/illness-days')) return {
    days: [
      { id: 2, day: TODAY, kind: 'Erkältung / Grippe', symptoms: ['Erkältung / Grippe'], notes: 'Halsschmerzen und Müdigkeit', pain: 6, duration_days: 3 },
      { id: 1, day: `${TODAY.slice(0, 4)}-01-15`, kind: 'Kopfschmerzen', symptoms: ['Kopfschmerzen'], notes: 'Leichter Druck an den Schläfen', pain: 4, duration_days: 1 }
    ]
  }
  if (u.includes('sleep_segment')) return {
    samples: [
      { at: `${TODAY}T01:00:00.000Z`, value: 3, value2: 60 },
      { at: `${TODAY}T02:00:00.000Z`, value: 1, value2: 30 },
      { at: `${TODAY}T02:30:00.000Z`, value: 2, value2: 20 },
      { at: `${TODAY}T02:50:00.000Z`, value: 0, value2: 5 },
      { at: `${TODAY}T02:55:00.000Z`, value: 1, value2: 180 }
    ]
  }
  if (u.includes('/sync-runs')) return { runs: [] }
  if (u.includes('/files')) return { files: [] }
  if (u.includes('/avatar')) return { ok: true }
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
  useUI.setState({ sheets: [] })
  useStore.setState({ S: structuredClone(DEF), user: { id: 'u1', name: 'Safwan' } })
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => payload(url) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('Health Hub renders without the error boundary', () => {
  it('the breathing tab, an exercise detail and the player', async () => {
    const host = await render(<HealthHub initialTab="breathing" />)
    expect(host.textContent).toContain('Atemübungen')
    expect(host.textContent).toContain('4-7-8')
    expect(host.textContent).toContain('Testatem')
    const card = host.querySelector('[aria-label="Testatem Details"]')
    expect(card).toBeTruthy()
    act(() => card.click())
    expect(host.textContent).toContain('Übung starten')
    const start = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Übung starten'))
    act(() => start.click())
    expect(document.querySelector('.hh-player')).toBeTruthy()
  })
  it('the Stay Fit tab and its ingredient calculator', async () => {
    const host = await render(<HealthHub initialTab="stayfit" />)
    expect(host.textContent).toContain('Stay Fit')
    expect(host.textContent).toContain('Gesamtverbrauch')
    const open = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Zutaten-Rechner'))
    act(() => open.click())
    const sheet = useUI.getState().sheets.at(-1)
    expect(sheet).toBeTruthy()
    const sheetHost = await render(sheet.render(() => {}))
    expect(sheetHost.textContent).toContain('Warenkorb')
    expect(sheetHost.textContent).toContain('Fertig · Gericht ins Ernährungsprotokoll übernehmen')
  })
  it('the main tab bar switches from Atemübungen to Stay Fit', async () => {
    const host = await render(<HealthHub initialTab="breathing" />)
    const tab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent === 'Stay Fit')
    expect(tab).toBeTruthy()
    await act(async () => tab.click())
    expect(host.textContent).toContain('Gesamtverbrauch')
  })
  it('the Konto tab and its four main sections', async () => {
    const host = await render(<HealthHub initialTab="account" />)
    const tabs = [...host.querySelectorAll('[role="tab"]')].map(b => b.textContent)
    expect(tabs).toEqual(['Profil & Körperdaten', 'App-Einstellungen', '🥗 Health-Einstellungen', '🏃 Aktivitäten-Einstellungen'])
    // Profil tab: avatar on top, Profil card in the grid; the Körpersdaten/Ziele
    // section now lives in Konto -> Health-Einstellungen.
    expect(host.querySelector('.hh-konto-grid')).toBeTruthy()
    expect(host.textContent).not.toContain('Körperdaten & Ziele')
    const clickTab = async label => {
      const tab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes(label))
      expect(tab, label).toBeTruthy()
      act(() => tab.click())
      await act(async () => {})
    }
    // App tab carries the KI settings and the Handy-Widgets panel unchanged.
    await clickTab('App-Einstellungen')
    expect(host.textContent).toContain('KI-Einstellungen')
    expect(host.textContent).toContain('Persönlicher API-Schlüssel')
    expect(host.textContent).toContain('Server-URL')
    // Health tab: Ernährung, Kalender/Sync and the Atem-Studio (keine Körperdaten mehr).
    // Die Körperdaten (Geschlecht, Geburtsjahr, Größe, Gewicht, Zielgewicht) sind
    // jetzt unter Konto → Profil & Körperdaten zu finden.
    await clickTab('Health-Einstellungen')
    expect(host.textContent).toContain('Ernährungseinstellung')
    expect(host.textContent).toContain('Kalenderdatei (.ics) exportieren')
    expect(host.textContent).toContain('Atem-Studio')
    expect(host.textContent).toContain('Ziel')
    expect(host.textContent).toContain('Zielrate (kg pro Woche)')
    expect(host.textContent).toContain('Eiweiß (g pro kg Körpergewicht)')
    expect(host.textContent).toContain('TDEE-Überschreibung (kcal, optional)')
    // Körperdaten sind weg aus diesem Tab (sind jetzt im Profil-Tab)

    // Profil tab: nun mit Körperdaten-Sektion im Grid
    await clickTab('Profil & Körperdaten')
    expect(host.textContent).toContain('Körperdaten')
    // Die UI zeigt die Geschlechtsoptionen als Männlich/Weiblich/Divers an
    expect(host.textContent).toContain('Männlich')
    expect(host.textContent).toContain('Weiblich')
    expect(host.textContent).toContain('Divers')
    expect(host.textContent).toContain('Geburtsjahr')
    expect(host.textContent).toContain('Größe (cm)')
    expect(host.textContent).toContain('Aktuelles Gewicht')
    expect(host.textContent).toContain('Zielgewicht (kg)')
    // Aktivitäten tab: the complete Tagesablauf & Kalender panel.
    await clickTab('Aktivitäten-Einstellungen')
    expect(host.textContent).toContain('Beruf & Arbeitszeiten')
    expect(host.textContent).toContain('Schritte & Alltagsimpulse')
  })
  it('the glass theme picker applies live to the page root and persists', async () => {
    localStorage.clear()
    try {
      const host = await render(<HealthHub initialTab="account" />)
      const sub = [...host.querySelectorAll('button')].find(b => b.textContent === 'App-Einstellungen')
      expect(sub).toBeTruthy()
      act(() => sub.click())
      await act(async () => {})
      for (const label of ['Standard', 'Champagner Gold', 'Eisblau Glas', 'Salbei Mint', 'Neon Dark', 'Midnight Ozean', 'Obsidian Gold']) {
        expect(host.textContent).toContain(label)
      }
      const card = host.querySelector('[data-theme-id="dark-obsidian"]')
      expect(card).toBeTruthy()
      act(() => card.click())
      await act(async () => {})
      expect(localStorage.getItem('opengym-glass-theme')).toBe('dark-obsidian')
      expect(document.documentElement.dataset.glass).toBe('dark-obsidian')
      expect(document.documentElement.dataset.theme).toBe('dark-obsidian')
      expect(card.className).toContain('on')
      const back = host.querySelector('[data-theme-id="standard"]')
      act(() => back.click())
      await act(async () => {})
      expect(localStorage.getItem('opengym-glass-theme')).toBeNull()
      expect(document.documentElement.dataset.glass).toBeUndefined()
      expect(document.documentElement.dataset.theme).not.toBe('dark-obsidian')
    } finally {
      localStorage.removeItem('opengym-glass-theme')
      delete document.documentElement.dataset.glass
      delete document.documentElement.dataset.glassBase
      document.documentElement.dataset.theme = 'dark'
    }
  })

  it('the Berichte tab gathers panels and reports and opens them with back', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, sleep_min: 430, sleep_deep: 90, sleep_rem: 80, sleep_light: 240, sleep_awake: 20, hr_avg: 72 }]
    try {
      const host = await render(<HealthHub initialTab="berichte" />)
      const tabs = [...host.querySelectorAll('.hh-tabs [role="tab"]')].map(b => b.textContent)
      expect(tabs).toEqual(['Heute', 'Stay Fit', 'Atmen', 'Berichte', 'Aktivitäten'])
      for (const label of ['Einkaufsliste', 'KI-Plan / KI-Auswertungen', 'Daten & Sync-Verlauf', 'Herzfrequenz & HRV-Bericht', 'Schlafbericht', 'Blutdruck-Bericht', 'Wasser- & Stay-Fit-Ernährungsbericht']) {
        expect(host.textContent).toContain(label)
      }
      const clickCard = async label => {
        const c = [...host.querySelectorAll('.hh-berichtcard')].find(x => x.textContent.includes(label))
        expect(c, label).toBeTruthy()
        act(() => c.click())
        await act(async () => {})
      }
      await clickCard('Einkaufsliste')
      expect(host.querySelector('.hh-backpill')).toBeTruthy()
      expect(host.textContent).toContain('Einkaufsliste')
      act(() => host.querySelector('.hh-backpill').click())
      await act(async () => {})
      expect(host.querySelector('.hh-berichtcard')).toBeTruthy()
      await clickCard('Schlafbericht')
      expect(host.textContent).toContain('KI-Analyse & Bewertung')
      expect(host.textContent).toContain('Täglich')
      expect(host.textContent).toContain('Monatlich')
      expect(host.textContent).toContain('Jährlich')
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('Konto → Health-Einstellungen (Atem-Studio) renders', async () => {
    const host = await render(<HealthHub initialTab="account" />)
    const tab = [...host.querySelectorAll('[role="tab"]')].find(b => b.textContent.includes('Health-Einstellungen'))
    expect(tab).toBeTruthy()
    await act(async () => tab.click())
    await act(async () => {})
    expect(host.textContent).toContain('Atem-Studio')
  })
  it('Heute renders with hostile local samples and a firing health-change tick', async () => {
    const today = new Date().toISOString().slice(0, 10)
    localStorage.setItem('opengym-health.json', JSON.stringify({
      readVitals: true, readHr: true, ingestAt: Date.now() - 60000, ingestError: 'permission',
      localSamples: {
        bad1: { metric: 'steps', start_at: '', value: 'x', idempotency_key: 'bad1' },
        bad2: { metric: 'steps', start_at: 'not-a-date', value: 10, idempotency_key: 'bad2', origin: 'com.huawei.health' },
        good: { metric: 'steps', start_at: `${today}T09:00:00.000Z`, end_at: `${today}T09:00:00.000Z`, value: 6740, unit: 'count', value_kind: 'delta', idempotency_key: 'good', origin: 'com.huawei.health', source: 'health_connect' },
        nofc: { metric: 'sleep', value: 400, idempotency_key: 'nofc' }
      }
    }))
    const host = await render(<HealthHub initialTab="today" />)
    expect(host.textContent).not.toContain('Etwas ist schiefgelaufen')
    expect(host.textContent).toContain('Heute')
    // A health-file save while mounted (the 60 s tick / any writer) must not crash either.
    const { saveManualEntry } = await import('./lib/health-sync.js')
    await act(async () => { await saveManualEntry({ metric: 'stress', value: 44, at: `${today}T10:00:00.000Z` }) })
    await act(async () => {})
    expect(host.textContent).not.toContain('Etwas ist schiefgelaufen')
  })

  it('the heart card opens the EKG detail with KPIs and the heart report', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, hr_avg: 84, resting_hr: 61, sleep_min: 294 }]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const heartCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Herzfrequenz'))
      expect(heartCard).toBeTruthy()
      expect(heartCard.querySelector('.hh-beat')).toBeTruthy()
      act(() => heartCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.textContent).toContain('Herzfrequenz & EKG')
      // Full-page detail: hub header, tabs and status pill are gone.
      expect(host.querySelector('.hh-health-head')).toBeNull()
      expect(host.querySelector('.hh-tabs')).toBeNull()
      expect(host.querySelector('.hh-statuspill')).toBeNull()
      expect(host.textContent).toContain('Automatischer Zeitraum')
      expect(host.textContent).toContain('DURCHSCHNITT')
      expect(host.textContent).toContain('BEREICH (MIN / MAX)')
      expect(host.textContent).toContain('KI-Herzbericht')
      act(() => { [...host.querySelectorAll('button')].find(b => b.textContent === 'Jahr').click() })
      await act(async () => {})
      expect(host.textContent).toContain('Jahresübersicht (Jan–Dez)')
      act(() => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Zurück')).click() })
      await act(async () => {})
      expect(host.querySelector('.hh-health-head')).toBeTruthy()
      expect(host.textContent).toContain('Gesundes Leben · Tagesziele')
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('the SpO2 card opens its vital detail with KPIs and info box', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, spo2_avg: 99 }]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const spo2Card = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('SpO₂ & Vital'))
      act(() => spo2Card.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.textContent).toContain('SpO₂ & Vital')
      expect(host.textContent).toContain('DURCHSCHNITT')
      expect(host.textContent).not.toContain('Keine Daten in diesem Zeitraum')
      expect(host.textContent).toContain('99%')
      expect(host.querySelector('.hh-backpill')?.textContent).toContain('Zurück')
      expect(host.textContent).toContain('Infos zu: SpO₂ & Vital')
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('the weight card stays in the grid and opens the existing weight report', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    const prevWeight = OVERVIEW.weight
    OVERVIEW.weight = { kg: 116.2, day: TODAY, source: 'health_connect' }
    OVERVIEW.daily = [{ day: TODAY, weight_kg: 116.2 }]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const weightCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Gewicht & Waage'))
      expect(weightCard).toBeTruthy()
      expect(weightCard.textContent).toContain('116,2')
      // Full-width stacked cards on phones: no pair wrapper, chronicle actions and
      // the weight week strip are present in their own cards.
      expect(host.querySelector('.hh-dashpair')).toBeNull()
      expect(host.querySelector('.hh-weekcheck')).toBeTruthy()
      expect(host.textContent).toContain('+ Symptom')
      act(() => weightCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.querySelector('.hh-health-head')).toBeNull()
      expect(host.textContent).not.toContain('Gesundes Leben · Tagesziele')
      expect(host.querySelector('.hh-tabs')).toBeNull()
      expect(host.querySelector('.hh-detail')).toBeTruthy()
      expect(host.textContent).toContain('WHO BMI-Rechner')
    } finally { OVERVIEW.daily = prevDaily; OVERVIEW.weight = prevWeight }
  })

  it('the sleep detail shows the phase overview and stacked week bars', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, sleep_min: 294, sleep_deep: 83, sleep_rem: 73, sleep_light: 138, sleep_awake: 2 }]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const sleepCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Schlaf'))
      act(() => sleepCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.querySelector('.hh-health-head')).toBeNull()
      expect(host.textContent).toContain('Schlafphasen der Nacht')
      expect(host.textContent).toContain('Tiefschlaf')
      expect(host.textContent).toContain('1h 00m')
      expect(host.querySelector('path[stroke="url(#hh-sleepgrad)"]')).toBeTruthy()
      const phaseRow = host.querySelector('.hh-phase-row')
      expect(phaseRow.textContent).toContain('Tiefschlaf')
      expect(phaseRow.textContent).toContain('1h 00m')
      expect(host.textContent).toContain('Schlafbericht')
      expect(host.querySelector('.hh-sleepdonut-center')?.textContent).toContain('Punkte')
      expect(host.querySelector('.hh-sleepdonut-center strong')?.textContent).toBe('73')
      for (const label of ['Aufwachhäufigkeit', 'Leichter Schlaf', 'Tiefschlafkontinuität', 'Schlafdauer', 'Analyse und Empfehlungen']) {
        expect(host.textContent).toContain(label)
      }
      // Scrubbing maps the finger position (viewBox 0-320) onto the segments:
      // the middle picks the long light segment, the left edge the deep one.
      const wrap = host.querySelector('.hh-scrubwrap')
      wrap.getBoundingClientRect = () => ({ left: 0, width: 320, top: 0, bottom: 130, height: 130, right: 320, x: 0, y: 0, toJSON: () => ({}) })
      act(() => { wrap.dispatchEvent(new window.PointerEvent('pointerdown', { clientX: 160, bubbles: true })) })
      await act(async () => {})
      expect(host.querySelector('.hh-livebar')?.textContent).toContain('Leichtschlaf')
      act(() => { wrap.dispatchEvent(new window.PointerEvent('pointermove', { clientX: 30, pointerType: 'touch', bubbles: true })) })
      await act(async () => {})
      expect(host.querySelector('.hh-livebar')?.textContent).toContain('Tiefschlaf')
      expect(host.textContent).toContain('Infos zu: Schlaf')
      const week = [...host.querySelectorAll('button')].find(b => b.textContent === 'Woche')
      act(() => week.click())
      await act(async () => {})
      expect(host.querySelectorAll('.hh-scrubchart rect').length).toBeGreaterThan(0)
      expect(host.querySelector('.hh-livebar')).toBeTruthy()
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('system back closes the open detail page one layer at a time (overlay + popstate)', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, spo2_avg: 98 }]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const openSpo2 = async () => {
        const card = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('SpO₂ & Vital'))
        act(() => card.querySelector('.hh-dash-main').click())
        await act(async () => {})
      }
      await openSpo2()
      expect(host.querySelector('.hh-health-head')).toBeNull()
      expect(host.querySelector('.hh-backpill')?.textContent).toBe('‹ Zurück')
      // Android hardware/gesture back goes through the overlay stack.
      const { overlayTakesBack } = await import('./lib/back.js')
      act(() => { expect(overlayTakesBack()).toBe(true) })
      await act(async () => {})
      expect(host.querySelector('.hh-health-head')).toBeTruthy()
      // Web fallback: browser back (popstate) closes the detail the same way.
      await openSpo2()
      expect(host.querySelector('.hh-health-head')).toBeNull()
      act(() => { window.dispatchEvent(new window.PopStateEvent('popstate')) })
      await act(async () => {})
      expect(host.querySelector('.hh-health-head')).toBeTruthy()
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('skin temperature and stress details always draw a curve (Tag/Woche/Monat/Jahr)', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    OVERVIEW.daily = [{ day: TODAY, skin_temp_c: 33.8, stress_avg: 44, hrv_avg: 42, resting_hr: 58 }]
    const clickPeriod = async (host, label) => {
      const btn = [...host.querySelectorAll('button')].find(b => b.textContent === label)
      expect(btn, label).toBeTruthy()
      act(() => btn.click())
      await act(async () => {})
      expect(host.textContent).not.toContain('Keine Daten in diesem Zeitraum')
    }
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const skinCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Hauttemperatur'))
      act(() => skinCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.textContent).toContain('Hauttemperatur')
      expect(host.textContent).toContain('°C')
      for (const label of ['Woche', 'Monat', 'Jahr', 'Tag']) await clickPeriod(host, label)
      act(() => { host.querySelector('.hh-backpill').click() })
      await act(async () => {})
      const stressCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Stress & Emotion'))
      expect(stressCard).toBeTruthy()
      act(() => stressCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.textContent).toContain('Stress & Emotion')
      for (const label of ['Woche', 'Monat', 'Jahr', 'Tag']) await clickPeriod(host, label)
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('blood pressure strip follows the required measure days and the entry form saves', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    const prevGoals = OVERVIEW.goals
    const now = new Date()
    const p2 = n => String(n).padStart(2, '0')
    const isoOfDay = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7))
    const mondayIso = isoOfDay(monday)
    const tuesdayIso = isoOfDay(new Date(monday.getTime() + 86400000))
    OVERVIEW.goals = { ...prevGoals, bpDays: [0, 1, 2, 3] }
    OVERVIEW.daily = [
      { day: mondayIso, bp_sys: 120, bp_dia: 80 },
      { day: TODAY, steps: 100 }
    ]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      const bpCard = [...host.querySelectorAll('.hh-dashcard')].find(c => c.textContent.includes('Blutdruck'))
      const cells = [...bpCard.querySelectorAll('.hh-wday')]
      expect(cells).toHaveLength(7)
      expect(cells[0].className).toContain('done')
      expect(cells[1].className).toContain('missed')
      expect(cells[2].className).toContain('due')
      expect(cells[3].className).not.toContain('done')
      act(() => bpCard.querySelector('.hh-dash-main').click())
      await act(async () => {})
      expect(host.textContent).toContain('Blutdruck')
      expect(host.textContent).toContain('Messtage (Blutdruck)')
      const addBtn = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Messung eintragen'))
      act(() => addBtn.click())
      await act(async () => {})
      const setVal = (sel, v) => {
        const el = host.querySelector(sel)
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(el, v)
        el.dispatchEvent(new window.Event('input', { bubbles: true }))
      }
      setVal('input[aria-label="Systole"]', '128')
      setVal('input[aria-label="Diastole"]', '82')
      setVal('input[aria-label="Puls"]', '72')
      await act(async () => {})
      const save = [...host.querySelectorAll('button')].find(b => b.textContent === 'Messung speichern')
      await act(async () => { save.click() })
      await act(async () => {})
      expect(host.textContent).toContain('Verlauf / Einträge')
    } finally { OVERVIEW.daily = prevDaily; OVERVIEW.goals = prevGoals }
  })

  it('the chronicle shows month/year/pain stats, the entry form and entry cards', async () => {
    localStorage.clear()
    const host = await render(<HealthHub initialTab="today" />)
    const chronicTile = [...host.querySelectorAll('.hh-dashcard')].find(t => t.textContent.includes('Krankentagebuch'))
    act(() => chronicTile.querySelector('.hh-dash-main').click())
    await act(async () => {})
    expect(host.textContent).toContain('Krankentagebuch / Chronik')
    expect(host.textContent).not.toContain('Gesundes Leben · Tagesziele')
    expect(host.querySelector('.hh-tzcard')).toBeNull()
    expect(host.textContent).toContain('Dieser Monat')
    expect(host.textContent).toContain('3 T')
    expect(host.textContent).toContain('4 T')
    expect(host.textContent).toContain('5,0 / 10')
    expect(host.textContent).toContain('Erkältung / Grippe')
    expect(host.textContent).toContain('Schmerz 6/10')
    expect(host.textContent).toContain('3 Tage')
    const add = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Hinzufügen'))
    act(() => add.click())
    await act(async () => {})
    expect(host.textContent).toContain('Neuer Krankheitseintrag')
    expect(host.textContent).toContain('Schmerzskala')
    expect(host.textContent).toContain('Dauer (Tage)')
    const kindSel = host.querySelector('select[aria-label="Krankheitsart"]')
    const selSetter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
    await act(async () => { selSetter.call(kindSel, '__custom__'); kindSel.dispatchEvent(new window.Event('change', { bubbles: true })) })
    expect(host.querySelector('input[aria-label="Eigener Krankheitsname"]')).toBeTruthy()
    const save = [...host.querySelectorAll('button')].find(b => b.textContent === 'Eintrag speichern')
    act(() => save.click())
    await act(async () => {})
    expect(host.textContent).toContain('Bitte eigenen Krankheitsnamen angeben.')
  })

  it('water tile and glass fill by 250 ml taps', async () => {
    localStorage.clear()
    const host = await render(<HealthHub initialTab="today" />)
    const waterTile = host.querySelector('.hh-watercard')
    expect(waterTile?.textContent).toContain('Wasser')
    expect(waterTile?.textContent).toContain('0 / 8 Gläser')
    const glass = host.querySelector('.hh-water-glassbtn')
    expect(glass).toBeTruthy()
    expect(host.textContent).toContain('0 / 8 Gläser')
    await act(async () => { glass.click() })
    expect(host.textContent).toContain('1 / 8 Gläser')
    await act(async () => { glass.click() })
    expect(host.textContent).toContain('2 / 8 Gläser')
  })

  it('water minis undo a glass and the card opens the hydration detail', async () => {
    localStorage.clear()
    const host = await render(<HealthHub initialTab="today" />)
    const glass = host.querySelector('.hh-water-glassbtn')
    await act(async () => { glass.click() })
    expect(host.textContent).toContain('1 / 8 Gläser')
    const mini = host.querySelector('button[aria-label="250 ml abziehen"]')
    expect(mini).toBeTruthy()
    await act(async () => { mini.click() })
    expect(host.textContent).toContain('0 / 8 Gläser')
    // A tap on the free card area (title) opens the full-page hydration detail.
    const title = host.querySelector('.hh-water-title')
    act(() => { title.dispatchEvent(new window.MouseEvent('click', { bubbles: true })) })
    await act(async () => {})
    expect(host.textContent).toContain('Wasser · Hydration')
    expect(host.textContent).toContain('DURCHSCHNITT')
    expect(host.querySelector('.hh-health-head')).toBeNull()
    act(() => { [...host.querySelectorAll('button')].find(b => b.textContent.includes('Zurück')).click() })
    await act(async () => {})
    expect(host.textContent).toContain('Gesundes Leben · Tagesziele')
  })

  it('Stay Fit renders completely offline instead of hanging on the loading line', async () => {
    localStorage.clear()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch') }))
    const host = await render(<HealthHub initialTab="stayfit" />)
    await act(async () => {})
    expect(host.textContent).not.toContain('Stay Fit laden…')
    expect(host.textContent).toContain('Stay Fit · Kaloriendefizit')
    expect(host.textContent).toContain('Gesamtverbrauch')
    for (const label of ['Frühstück', 'Mittagessen', 'Abendessen', 'Snack']) {
      expect(host.textContent).toContain(label)
    }
    expect(host.textContent).toContain('Medikamente & Supplements')
    expect(host.textContent).toContain('Foto-Scan')
  })

  it('Stay Fit carries the medications form', async () => {
    const host = await render(<HealthHub initialTab="stayfit" />)
    expect(host.textContent).toContain('Medikamente & Supplements')
    const add = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Neu hinzufügen'))
    expect(add).toBeTruthy()
    act(() => add.click())
    await act(async () => {})
    expect(host.querySelector('input[aria-label="Medikamentenname"]')).toBeTruthy()
    expect(host.querySelector('select[aria-label="Art / Wichtigkeit"]')).toBeTruthy()
    expect(host.querySelector('select[aria-label="Häufigkeit"]')).toBeTruthy()
    expect(host.querySelector('select[aria-label="Einnahmezeit"]')).toBeTruthy()
    const save = [...host.querySelectorAll('button')].find(b => b.textContent === 'Speichern')
    act(() => save.click())
    await act(async () => {})
    expect(host.textContent).toContain('Bitte Medikamentennamen angeben.')
  })

  it('the Tagesziele hero replaces the clover and opens the Monatsverlauf', async () => {
    localStorage.clear()
    const prevDaily = OVERVIEW.daily
    const y = new Date(); y.setDate(y.getDate() - 1)
    const p2 = n => String(n).padStart(2, '0')
    const yesterday = `${y.getFullYear()}-${p2(y.getMonth() + 1)}-${p2(y.getDate())}`
    OVERVIEW.daily = [
      { day: yesterday, steps: 8000, sleep_min: 471, stress_avg: 30, kcal_in: 1500, intakeKcal: 1500, water_ml: 2000 },
      { day: TODAY, steps: 10997, sleep_min: 294, sleep_deep: 83, stress_avg: 44, hr_avg: 84, resting_hr: 61, kcal_in: 1803, intakeKcal: 1803, water_ml: 750 }
    ]
    try {
      const host = await render(<HealthHub initialTab="today" />)
      // Header: title with live dot, compact Sync pill, no Pro badge or big buttons.
      expect(host.textContent).not.toContain('Huawei Health Pro')
      expect(host.textContent).not.toContain('Jetzt synchronisieren')
      expect(host.querySelector('.hh-syncpill')?.textContent).toContain('Sync')
      expect(host.querySelector('.hh-statuspill')).toBeTruthy()
      expect(host.textContent).not.toContain('4-Blatt-Kleeblatt')
      expect(host.textContent).toContain('Gesundes Leben · Tagesziele')
      expect(host.textContent).toContain('Monatsverlauf ›')
      // Four pills, icon + exactly one percent each, no text labels inside them.
      const pills = [...host.querySelectorAll('.hh-tzpill')]
      expect(pills).toHaveLength(4)
      for (const pill of pills) {
        expect(pill.textContent.match(/%/g)).toHaveLength(1)
        expect(pill.textContent).not.toContain('Schlaf')
        expect(pill.textContent).not.toContain('StayFit')
      }
      expect(host.textContent).toContain('Tippe auf Mitte für Monats-Übersicht')
      expect(host.querySelector('.hh-hero-subtiles')).toBeNull()
      // The dashboard grid under the card carries the new vital cards.
      for (const label of ['Herzfrequenz', 'SpO₂ & Vital', 'Blutdruck', 'Hauttemperatur', 'Gewicht & Waage', 'Stress & Emotion']) {
        expect(host.textContent).toContain(label)
      }
      expect(host.querySelectorAll('.hh-dashcard').length).toBeGreaterThanOrEqual(7)
      // The duplicate shortcut tiles and the tasks card are gone from Today.
      expect(host.querySelector('.hh-quickbar')).toBeNull()
      expect(host.textContent).not.toContain('Aufgaben, Medikamente')
      expect(host.textContent).not.toContain('Schlafmusik & Wecker')
      const ring = host.querySelector('.hh-tzringbtn')
      expect(ring).toBeTruthy()
      act(() => ring.click())
      await act(async () => {})
      expect(host.textContent).toContain('Healthy Living')
      const strip = [...host.querySelectorAll('.hh-tzday')]
      expect(strip.length).toBeGreaterThan(27)
      // Today is highlighted with the short night; yesterday has its own values.
      expect(host.textContent).toContain('Offen')
      const yBtn = strip.find(b => b.getAttribute('aria-label') === yesterday)
      expect(yBtn).toBeTruthy()
      act(() => yBtn.click())
      await act(async () => {})
      expect(host.textContent).toContain('7,9')
      // A future day stays empty: its ring arcs have zero length.
      const now = new Date()
      const future = `${now.getFullYear()}-${p2(now.getMonth() + 1)}-${p2(now.getDate() + 1)}`
      const fBtn = strip.find(b => b.getAttribute('aria-label') === future)
      if (fBtn) {
        const arcs = fBtn.querySelectorAll('circle[stroke-dasharray]')
        expect([...arcs].every(c => c.getAttribute('stroke-dasharray').startsWith('0'))).toBe(true)
      }
    } finally { OVERVIEW.daily = prevDaily }
  })

  it('Heute follows the device date, not a stale server snapshot day', async () => {
    localStorage.clear()
    const now = new Date()
    const pad = n => String(n).padStart(2, '0')
    const realToday = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    const y = new Date(now); y.setDate(now.getDate() - 1)
    const yesterday = `${y.getFullYear()}-${pad(y.getMonth() + 1)}-${pad(y.getDate())}`
    const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
    const prevToday = OVERVIEW.today
    OVERVIEW.today = yesterday
    try {
      const host = await render(<HealthHub initialTab="today" />)
      expect(host.textContent).toContain(`${dayLabel(realToday)} · Heute`)
      expect(host.textContent).not.toContain(`${dayLabel(yesterday)} · Heute`)
    } finally { OVERVIEW.today = prevToday }
  })

  it('jumps to the new today when the device day rolls over while mounted', async () => {
    localStorage.clear()
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date(2026, 11, 21, 23, 59))
      const host = await render(<HealthHub initialTab="today" />)
      const dayLabel = d => new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
      expect(host.textContent).toContain(`${dayLabel('2026-12-21')} · Heute`)
      vi.setSystemTime(new Date(2026, 11, 22, 0, 1))
      await act(async () => { window.dispatchEvent(new Event('focus')) })
      await act(async () => {})
      expect(host.textContent).toContain(`${dayLabel('2026-12-22')} · Heute`)
      expect(host.textContent).not.toContain(`${dayLabel('2026-12-21')} · Heute`)
    } finally { vi.useRealTimers() }
  })

  it('a Settings link opens the named Konto section', async () => {
    window.location.hash = '#/health-hub/account?sub=ki'
    const host = await render(<HealthHub initialTab="account" />)
    expect(host.textContent).toContain('Persönlicher API-Schlüssel')
    window.location.hash = ''
  })
})
