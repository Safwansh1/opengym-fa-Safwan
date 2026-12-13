// @vitest-environment happy-dom
// The KI-Programm-Studio: data checklist, figure picker, goal questions, generation and the
// apply that really writes routines into the week plan.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { DEF, useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { aiProgramSheet, FigureZones } from './AiProgramStudio.jsx'

const CONTEXT = {
  day: '2026-12-12',
  body: {
    sex: 'male', age: 30, heightCm: 180, weightKg: 90, targetWeightKg: 80, bmi: 27.8,
    figureType: 'm10', measurements: { bellyCm: 98, chestCm: 104, armCm: 35, legCm: 58 }
  },
  health: { restingHr: { month: 56 }, sleepHours: { month: 6.8 }, steps: { month: 7500 } },
  training: { workouts30: 6, routines: [{ name: 'Push', exercises: 6 }] },
  nutrition: { exclusions: ['nuts'], preferredProteins: ['Skyr'] },
  checklist: [
    { id: 'body', label: 'Gewicht & Umfänge', ok: true, detail: '90 kg · Bauch 98 cm' },
    { id: 'vitals', label: 'Puls, Blutdruck & Temperatur', ok: true, detail: 'Ruhepuls 56 bpm' },
    { id: 'sleep', label: 'Schlaf & Schritte', ok: true, detail: '6.8 h Schlaf · 7500 Schritte' },
    { id: 'training', label: 'Trainings-Historie', ok: true, detail: '6 Workouts · 1 Routinen' },
    { id: 'food', label: 'Allergien & Ernährung', ok: true, detail: '1 Ausschlüsse' }
  ]
}
const PROGRAM = {
  source: 'rules', summary: 'Regelbasierter Plan, 3 Trainingstage, 2200 kcal.', note: 'Regelbasiert.',
  transformation: 'Du beginnst heute bei 90 kg und Bauchumfang 98 cm. In 12 Wochen nimmst du 3,6–6 kg ab und baust Muskulatur an Schultern, Brust, Rücken und Beinen auf.',
  mealPlan: {
    note: 'Gefiltert nach Ausschlüssen.',
    days: Array.from({ length: 7 }, (_, i) => ({
      weekday: i + 1,
      meals: [
        { slot: 'breakfast', title: 'Protein-Haferbrei', kcal: 520, protein_g: 32, carbs_g: 60, fat_g: 12, ingredients: [{ name: 'Haferflocken', qty: 60, unit: 'g' }] },
        { slot: 'lunch', title: 'Hähnchen-Reis-Bowl', kcal: 640, protein_g: 42, carbs_g: 70, fat_g: 14, ingredients: [{ name: 'Hähnchenbrust', qty: 150, unit: 'g' }] },
        { slot: 'dinner', title: 'Linsen-Kokos-Curry', kcal: 700, protein_g: 30, carbs_g: 80, fat_g: 20, ingredients: [{ name: 'Linsen', qty: 200, unit: 'g' }] }
      ]
    }))
  },
  training: [
    { weekday: 1, name: 'Ganzkörper A', focus: 'Beine · Brust', exercises: [{ name: 'barbell bench press', sets: 3, reps: 8, unit: 'reps', startWeightKg: 40, progression: '+2,5 kg alle 2 Wochen' }] },
    { weekday: 3, name: 'Ganzkörper B', focus: 'Rücken', exercises: [{ name: 'cable seated row', sets: 3, reps: 10, unit: 'reps', startWeightKg: 30 }] }
  ],
  firstTrainingWeekday: 1,
  nutrition: { kcal: 2200, protein_g: 160, carbs_g: 220, fat_g: 72, stepsGoal: 9000, note: '0.5 kg pro Woche.', recipes: [{ id: 'r_lentil_curry', title: 'Linsen-Kokos-Curry' }] },
  prognosis: { periodWeeks: 12, expected: { direction: -1, minKg: 3.6, maxKg: 6, minWeightKg: 84, maxWeightKg: 86.4 } },
  coaching: ['Starte mit 3 Einheiten.']
}

const calls = []
const payload = url => {
  const u = String(url)
  calls.push(u)
  if (u.includes('ai/context')) return CONTEXT
  if (u.includes('nutrition/settings')) return { settings: { options: { exclusions: [{ id: 'nuts', label: 'Nüsse' }, { id: 'pork', label: 'Schweinefleisch' }], proteinSources: ['Skyr'] } } }
  if (u.includes('ai/program/apply')) return { applied: ['Ernährung: 2200 kcal · 160 g Protein', 'Schritte: 9000 / Tag'], training: PROGRAM.training, mealPlan: PROGRAM.mealPlan }
  if (u.includes('ai/program')) return { program: PROGRAM, choices: {} }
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
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(text))

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  useUI.setState({ sheets: [] })
  useStore.setState({ S: structuredClone(DEF), user: { id: 'u1', name: 'Safwan' } })
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, json: async () => payload(url) })))
})
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => { mounted.splice(0).forEach(r => r.unmount()) })
})

describe('KI-Programm-Studio', () => {
  it('opens from the pill and lists the loaded data with green checks', async () => {
    aiProgramSheet()
    const sheet = useUI.getState().sheets.at(-1)
    expect(sheet).toBeTruthy()
    const host = await render(sheet.render(() => {}))
    expect(host.textContent).toContain('KI-Programm-Studio')
    expect(host.textContent).toContain('Diese Daten hat die KI aus deinem Profil, Health Hub & Statistik geladen')
    for (const label of ['Gewicht & Umfänge', 'Puls, Blutdruck & Temperatur', 'Schlaf & Schritte', 'Trainings-Historie', 'Allergien & Ernährung']) {
      expect(host.textContent).toContain(label)
    }
    expect(host.textContent).toContain('Weiter → Figurtyp & Ziel')
    expect(calls.some(u => u.includes('/health-hub/api/ai/context'))).toBe(true)
  })

  it('walks through figure type and goals, generates and applies into Plan', async () => {
    aiProgramSheet()
    const host = await render(useUI.getState().sheets.at(-1).render(() => {}))

    await act(async () => button(host, 'Weiter → Figurtyp & Ziel').click())
    expect(host.textContent).toContain('Muskel-Zonen')
    expect(host.textContent).toContain('Fett-Zonen')
    expect(host.querySelectorAll('.aip-figurebtn')).toHaveLength(19)
    // The figure from the context is preselected.
    expect(host.querySelector('.aip-figurebtn.on')).toBeTruthy()

    await act(async () => button(host, 'Weiter → Ziel & Zeitraum').click())
    expect(host.textContent).toContain('Zeitraum')
    expect(host.textContent).toContain('Wöchentliche Abnahme')

    await act(async () => button(host, 'KI-Programm erstellen').click())
    await act(async () => {})
    expect(host.textContent).toContain('Trainingswoche')
    expect(host.textContent).toContain('Ganzkörper A')
    expect(host.textContent).toContain('Ernährung & Schritte')
    expect(host.textContent).toContain('Prognose')
    expect(host.textContent).toContain('Linsen-Kokos-Curry')
    expect(host.textContent).toContain('KI-Transformations- & Prognose-Bericht')
    expect(host.textContent).toContain('Du beginnst heute bei 90 kg')
    expect(host.textContent).toContain('7-Tage-Ernährungsplan (Mo–So)')
    expect(host.textContent).toContain('Protein-Haferbrei')

    const before = useStore.getState().S.routines.length
    await act(async () => button(host, 'Dieses KI-Programm jetzt übernehmen').click())
    await act(async () => {})
    const S = useStore.getState().S
    expect(S.routines.length).toBe(before + 2)
    expect(S.week[1]).toHaveLength(1)
    expect(S.week[3]).toHaveLength(1)
    const routine = S.routines.find(r => r.name === 'Ganzkörper A')
    expect(routine.ex[0]).toMatchObject({ id: '0025', sets: 3, reps: 8, weight: 40 })
    // The meal plan comes over too, for Plan's Ernährungsplan view.
    expect(S.aiMealPlan?.days).toHaveLength(7)
    expect(S.aiMealPlan.days[0].meals[0].title).toBe('Protein-Haferbrei')
  })

  it('offers the creation modes and takes free-text allergies', async () => {
    aiProgramSheet()
    const host = await render(useUI.getState().sheets.at(-1).render(() => {}))
    await act(async () => button(host, 'Weiter → Figurtyp & Ziel').click())
    await act(async () => button(host, 'Weiter → Ziel & Zeitraum').click())
    expect(host.textContent).toContain('Was soll die KI erstellen?')
    expect(host.textContent).toContain('Nur Ernährungsplan')
    const onlyTraining = button(host, 'Nur Trainingsplan')
    await act(async () => onlyTraining.click())
    expect(onlyTraining.className).toContain('on')
    const input = host.querySelector('input[placeholder*="Haselnüsse"]')
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Keine Haselnüsse')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => button(host, '+ Hinzufügen').click())
    expect(host.textContent).toContain('Keine Haselnüsse ✕')
  })

  it('the figure zones draw muscle green and fat red', async () => {
    const host = await render(<FigureZones index={12} sex="male" />)
    expect(host.querySelectorAll('.aip-fat').length).toBeGreaterThan(0)
    expect(host.querySelectorAll('.aip-muscle').length).toBeGreaterThan(0)
    expect(host.querySelector('.aip-chest')).toBeTruthy()
  })
})
