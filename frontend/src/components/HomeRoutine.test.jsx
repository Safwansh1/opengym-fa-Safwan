// @vitest-environment happy-dom
// The Start screen's routine block: the current routine by the clock (morning,
// then evening once morning is ticked off), gone when nothing is due.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import HomeRoutine from './HomeRoutine.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const TASKS = [
  { id: 1, kind: 'bp', title: 'Blutdruck messen', rhythm: 'daily', per_day: 1, start_time: '08:00', end_time: '08:30', checks: {} },
  { id: 2, kind: 'relax', title: 'Bildschirm-Detox', rhythm: 'daily', per_day: 1, start_time: '21:00', end_time: '21:30', checks: {} }
]

let host, root, posts
beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  vi.setSystemTime(new Date(2026, 11, 23, 9, 0))
  posts = []
  vi.stubGlobal('fetch', vi.fn(async (url, init) => {
    const u = String(url)
    if (init?.method === 'POST') { posts.push({ u, body: JSON.parse(init.body || '{}') }); return { ok: true, json: async () => ({}) } }
    if (u.includes('health-tasks')) return { ok: true, json: async () => ({ tasks: TASKS }) }
    return { ok: false, json: async () => ({}) }
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  act(() => root.unmount())
  host.remove()
})

const renderIt = async () => {
  await act(async () => { root.render(<HomeRoutine />) })
  await act(async () => {})
  return host
}

describe('HomeRoutine', () => {
  it('shows the morning routine first and steps to the evening once it is ticked off', async () => {
    await renderIt()
    expect(host.textContent).toContain('Morgenroutine')
    expect(host.textContent).toContain('Blutdruck messen')
    expect(host.textContent).not.toContain('Abendroutine')
    const row = [...host.querySelectorAll('.hl-routine-row')].find(b => b.textContent.includes('Blutdruck'))
    await act(async () => { row.click() })
    expect(posts).toHaveLength(1)
    expect(posts[0].u).toContain('health-tasks/1/check')
    expect(posts[0].body).toMatchObject({ slot: '08:00', done: true })
    expect(host.textContent).toContain('Abendroutine')
    expect(host.textContent).toContain('Bildschirm-Detox')
    expect(host.textContent).not.toContain('Blutdruck messen')
  })

  it('renders nothing when no tasks are due', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ tasks: [] }) })))
    await renderIt()
    expect(host.textContent).toBe('')
  })
})
