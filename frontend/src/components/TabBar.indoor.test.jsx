// @vitest-environment happy-dom
// The Los sheet's two sides (lib/indoor-routines.js losGroups): the daily indoor routines with
// their times on one side, the gym and outdoor sessions planned for today on the other.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { QuickStartSheet } from './TabBar.jsx'
import { DEF, useStore } from '../store/useStore.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let host, root, originalS

const routine = (id, name, extra = {}) => ({ id, name, ex: [{ id: '3905', mode: 'time', sec: 30 }], ...extra })

beforeEach(() => {
  originalS = useStore.getState().S
  useStore.setState({
    S: {
      ...JSON.parse(JSON.stringify(DEF)),
      routines: [routine('push', 'Push Day'), routine('run', 'Lauf draußen', { kind: 'outdoor' })],
      // A weekday for the test's fixed "today": 14 Dec 2026 is a Monday.
      week: { 1: ['push'] },
    },
  })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  useStore.setState({ S: originalS })
})

const text = () => host.textContent

describe('the Los quick-start sheet', () => {
  it('groups the indoor routines apart from the trainings, with their times', () => {
    act(() => { root.render(<QuickStartSheet close={() => {}} nav={() => {}} onOutdoor={() => {}} today="2026-12-14" />) })
    const body = text()
    expect(body).toContain('🏠 Routinen')
    expect(body).toContain('Indoor, Zuhause, ohne Geräte')
    expect(body).toContain('Morgen-Frische')
    expect(body).toContain('Abend-Rücken & gerade Haltung')
    expect(body).toContain('07:15 bis 07:25 Uhr')
    expect(body).toContain('22:15 bis 22:30 Uhr')
    expect(body).toContain('🏋️ / 🏃 Trainings')
    expect(body).toContain('Fitnessstudio & Outdoor')
    expect(body).toContain('Push Day')
    expect(body).toContain('Outdoor-Training & GPS')
    // The outdoor routine is not on today's plan, so it is not on the training side today; and no
    // indoor routine leaks into it.
    expect(body).not.toContain('Lauf draußen')
  })

  it('shows a custom indoor routine on the routine side, never among the trainings', () => {
    act(() => {
      useStore.getState().update(s => {
        s.routines.push(routine('mob', 'Mobility zu Hause', { kind: 'indoor', winStart: '20:00', winEnd: '20:20' }))
        s.week = { 1: ['push', 'mob'] }
      })
    })
    act(() => { root.render(<QuickStartSheet close={() => {}} nav={() => {}} onOutdoor={() => {}} today="2026-12-14" />) })
    const body = text()
    expect(body).toContain('Mobility zu Hause')
    expect(body).toContain('20:00 bis 20:20 Uhr')
    // The indoor routine sits above the trainings header, so it is not counted as a training.
    expect(body.indexOf('Mobility zu Hause')).toBeLessThan(body.indexOf('🏋️ / 🏃 Trainings'))
  })
})
