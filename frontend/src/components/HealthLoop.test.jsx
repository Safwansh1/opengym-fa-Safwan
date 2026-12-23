// @vitest-environment happy-dom
// The Start screen's Vital centre (components/HealthLoop.jsx): rings, icon boxes and
// the day cards from this phone's samples over the server cache — and nothing at all
// when the phone holds no health data.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import HealthLoop, { healthLoopModel, trainPlanForDay } from './HealthLoop.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const now = new Date()
const pad = n => String(n).padStart(2, '0')
const TODAY = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
const at = (h, m = 0) => `${TODAY}T${pad(h)}:${pad(m)}:00`

const mocks = vi.hoisted(() => ({ samples: {} }))
vi.mock('../lib/health-sync.js', () => ({
  loadHealth: async () => ({ localSamples: mocks.samples }),
  onHealthChange: () => () => {}
}))

const S = {
  workouts: [{ d: TODAY, start: Date.parse(at(17)), end: Date.parse(at(17)) + 73 * 60000 }],
  bodyweight: [{ w: 116.2, d: TODAY }]
}
const samples = {
  st1: { metric: 'steps', start_at: at(9), end_at: at(9), value: 6000, unit: 'count', value_kind: 'delta', idempotency_key: 'st1', source: 'health_connect' },
  st2: { metric: 'steps', start_at: at(18), end_at: at(18), value: 4997, unit: 'count', value_kind: 'delta', idempotency_key: 'st2', source: 'health_connect' },
  slp: { metric: 'sleep', start_at: at(1, 48), end_at: at(6, 42), value: 294, unit: 'min', value_kind: 'total', idempotency_key: 'slp', source: 'health_connect' },
  hr1: { metric: 'heart_rate', start_at: at(8), end_at: at(8), value: 72, unit: 'bpm', value_kind: 'delta', idempotency_key: 'hr1', source: 'health_connect' },
  hr2: { metric: 'heart_rate', start_at: at(13), end_at: at(13), value: 80, unit: 'bpm', value_kind: 'delta', idempotency_key: 'hr2', source: 'health_connect' },
  hr3: { metric: 'heart_rate', start_at: at(19), end_at: at(19), value: 76, unit: 'bpm', value_kind: 'delta', idempotency_key: 'hr3', source: 'health_connect' },
  w1: { metric: 'weight', start_at: at(7), end_at: at(7), value: 116.2, unit: 'kg', value_kind: 'delta', idempotency_key: 'w1', source: 'health_connect' }
}
const cachedOverview = {
  goals: { stepsDaily: 10000, trainingMinutes: 60, targetWeightKg: 114 },
  daily: [{ day: TODAY, active_kcal: 738, resting_hr: 72, stress_avg: 44, spo2_avg: 98, skin_temp_c: 31.1, bp_sys: 128, bp_dia: 78 }],
  recovery: [{ day: TODAY, sleepScore: 61 }]
}

let host, root
beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('gym_health_cache_v1', JSON.stringify({ savedAt: Date.now(), account: null, overview: cachedOverview, status: null, nutrition: null }))
  mocks.samples = samples
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

const render = async (onOpenMetric = () => {}) => {
  await act(async () => {
    root.render(<MemoryRouter><HealthLoop S={S} onOpenMetric={onOpenMetric} /></MemoryRouter>)
  })
  await act(async () => {})
  return host
}

describe('healthLoopModel', () => {
  it('takes today\u2019s figures from the phone samples over the cache', () => {
    const m = healthLoopModel({ samples, cachedOverview, workouts: S.workouts, bodyweight: S.bodyweight, today: TODAY })
    expect(m.steps).toBe(10997)
    expect(m.trainMin).toBe(73)
    expect(m.weekTrain).toHaveLength(7)
    expect(m.activeKcal).toBe(738)
    // Standing counts only hours with real steps (9 and 18 here), goal 10x.
    expect(m.standCount).toBe(2)
    expect(m.standGoal).toBe(10)
    // Movement: 100 steps ≈ 1 min; the steps goal sets the movement goal.
    expect(m.moveMin).toBe(110)
    expect(m.moveGoalMin).toBe(100)
    // No plan passed: a rest day keeps a third of the usual training goal.
    expect(m.trainGoal).toBe(20)
    expect(m.isTrainingDay).toBe(false)
    expect(m.sleepMin).toBe(294)
    expect(m.sleepScore).toBe(61)
    expect(m.weightKg).toBe(116.2)
    expect(m.weightGoal).toBe(114)
    expect(m.hasData).toBe(true)
  })

  it('a training day takes its goal from the plan, a rest day keeps a third', () => {
    const rest = healthLoopModel({ samples, cachedOverview, workouts: S.workouts, bodyweight: S.bodyweight, today: TODAY })
    const planned = healthLoopModel({ samples, cachedOverview, workouts: S.workouts, bodyweight: S.bodyweight, today: TODAY, plan: { isTrainingDay: true, plannedMin: 45 } })
    expect(rest.trainGoal).toBe(20)
    expect(planned.trainGoal).toBe(45)
    expect(planned.isTrainingDay).toBe(true)
  })

  it('trainPlanForDay reads the week plan and the routine\u2019s last duration', () => {
    const wd = new Date().getDay()
    const withPlan = {
      routines: [{ id: 'r1', name: 'KI Plan', ex: [{ id: '1' }, { id: '2' }] }],
      week: { [wd]: ['r1'] },
      dayPlan: {},
      workouts: [{ routineId: 'r1', d: '2026-12-20', start: 0, end: 50 * 60000 }]
    }
    expect(trainPlanForDay(withPlan, TODAY)).toEqual({ isTrainingDay: true, plannedMin: 50 })
    expect(trainPlanForDay({ routines: [], week: {}, workouts: [] }, TODAY)).toEqual({ isTrainingDay: false, plannedMin: 0 })
  })

  it('has no data without samples, cache or workouts', () => {
    const m = healthLoopModel({ samples: {}, cachedOverview: null, workouts: [], bodyweight: [], today: TODAY })
    expect(m.hasData).toBe(false)
  })
})

describe('HealthLoop on Start', () => {
  it('shows the rings, the four icon boxes and the day cards, and opens details', async () => {
    const opened = []
    await render(m => opened.push(m))
    expect(host.textContent).toContain('Vital centre / Health Loop')
    expect(host.textContent).toContain('10,997')
    for (const label of ['Steps', 'Training', 'Move', 'Standing']) expect(host.textContent).toContain(label)
    expect(host.querySelectorAll('.hl-box')).toHaveLength(4)
    expect(host.querySelector('[data-icon="footsteps"]')).toBeTruthy()
    expect(host.textContent).toContain('73 min')
    expect(host.textContent).toContain('110 min')
    expect(host.textContent).toContain('2 / 10')
    // The week strip carries today and the nutrition mini card is present.
    expect(host.querySelectorAll('.hl-day')).toHaveLength(7)
    expect(host.textContent).toContain('Nutrition & open meals')
    expect(host.textContent).toContain('Heart rate & stress')
    expect(host.textContent).toContain('Stress 44')
    expect(host.textContent).toContain('Sleep & recovery')
    expect(host.textContent).toContain('61/100')
    expect(host.textContent).toContain('Body weight & goal')
    expect(host.textContent).toContain('Vital signs quick check')
    expect(host.textContent).toContain('98 %')
    // A box and a card hand their metric to the opener.
    host.querySelectorAll('.hl-box')[0].click()
    expect(opened).toContain('steps')
    const sleepCard = [...host.querySelectorAll('.hl-card')].find(c => c.textContent.includes('Sleep & recovery'))
    act(() => sleepCard.click())
    expect(opened).toContain('sleep')
  })

  it('opens the month view with day rings and goal cards that hand their metric on', async () => {
    const opened = []
    await render(m => opened.push(m))
    const monthBtn = [...host.querySelectorAll('button')].find(b => b.textContent.includes('Monatsverlauf'))
    expect(monthBtn).toBeTruthy()
    act(() => monthBtn.click())
    await act(async () => {})
    // Scrollable month strip with a mini ring per day, today selected.
    const strip = host.querySelector('.hl-monthstrip')
    expect(strip).toBeTruthy()
    expect(host.querySelectorAll('.hl-mday').length).toBeGreaterThanOrEqual(28)
    expect(host.querySelector('.hl-mday.on')).toBeTruthy()
    // Four goal cards for the selected day, with reached/open status.
    const cards = host.querySelectorAll('.hl-mcard')
    expect(cards).toHaveLength(4)
    expect(host.textContent).toContain('Erreicht')
    expect(host.textContent).toContain('Offen')
    act(() => cards[0].click())
    expect(opened).toContain('steps')
    act(() => cards[1].click())
    expect(opened).toContain('training')
    // Back returns to the ring view.
    act(() => host.querySelector('.hl-backpill').click())
    await act(async () => {})
    expect(host.querySelector('.hl-monthstrip')).toBeNull()
    expect(host.querySelectorAll('.hl-box')).toHaveLength(4)
  })

  it('renders nothing without health data', async () => {
    mocks.samples = {}
    localStorage.removeItem('gym_health_cache_v1')
    await act(async () => {
      root.render(<MemoryRouter><HealthLoop S={{ workouts: [], bodyweight: [] }} onOpenMetric={() => {}} /></MemoryRouter>)
    })
    await act(async () => {})
    expect(host.textContent).toBe('')
  })
})
