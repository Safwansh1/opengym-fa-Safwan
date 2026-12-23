/* The compact morning/evening routine block on Start: from today's health tasks
 * it shows only the routine that is current by the clock (morning before evening),
 * ticking its slots off right here; once that block is fully done it steps aside
 * for the next one, and with nothing due it renders nothing at all. Task slots
 * follow the same rules as the Health tab's task card (HealthHub.jsx). */
import { useEffect, useState } from 'react'
import Icon from './Icon.jsx'
import './HomeRoutine.css'
import { isoOf } from '../lib/format.js'

const getJson = async path => {
  const res = await fetch('/health-hub/api/' + path, { credentials: 'include', headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
  return body
}
const sendJson = async (path, method, body) => {
  const res = await fetch('/health-hub/api/' + path, {
    method, credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

export function slotsForTask(task, day) {
  const [y, m, d] = day.split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  if (task.rhythm === 'weekly' && !(task.weekdays || []).includes(dow)) return []
  if (task.rhythm === 'monthly') {
    const dim = new Date(Date.UTC(y, m, 0)).getUTCDate()
    const days = Array.from({ length: task.per_month || 1 }, (_, i) => 1 + Math.floor((i * dim) / (task.per_month || 1)))
    if (!days.includes(d)) return []
  }
  const toMin = t => { const [a, b] = String(t || '08:00').split(':').map(Number); return (a || 0) * 60 + (b || 0) }
  const fmtM = mins => `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`
  const start = toMin(task.start_time)
  const end = toMin(task.end_time)
  if (task.interval_hours > 0) {
    const out = []
    for (let t = start; t <= end; t += task.interval_hours * 60) out.push(fmtM(t))
    return out
  }
  const n = task.rhythm === 'daily' ? (task.per_day || 1) : 1
  if (n === 1) return [task.start_time]
  return Array.from({ length: n }, (_, i) => fmtM(Math.round(start + ((end - start) * i) / (n - 1))))
}

export default function HomeRoutine() {
  const [tasks, setTasks] = useState(null)
  const today = isoOf(new Date())
  const hour = new Date().getHours()

  useEffect(() => {
    let alive = true
    getJson(`health-tasks?day=${today}`)
      .then(d => { if (alive) setTasks(d.tasks || []) })
      .catch(() => { if (alive) setTasks([]) })
    return () => { alive = false }
  }, [today])

  if (!tasks?.length) return null
  const items = tasks.flatMap(t => slotsForTask(t, today).map(slot => ({
    task: t, slot, done: !!t.checks?.[slot]
  })))
  const morning = { label: 'Morgenroutine', icon: 'sunrise', items: items.filter(i => i.slot < '12:00') }
  const evening = { label: 'Abendroutine', icon: 'moon', items: items.filter(i => i.slot >= '17:00') }
  const seq = hour < 17 ? [morning, evening] : [evening, morning]
  const current = seq.find(g => g.items.length && !g.items.every(i => i.done))
  if (!current) return null
  const doneCount = current.items.filter(i => i.done).length

  const toggle = item => {
    const done = !item.done
    setTasks(prev => (prev || []).map(t => t.id === item.task.id
      ? { ...t, checks: { ...(t.checks || {}), [item.slot]: done } }
      : t))
    sendJson(`health-tasks/${item.task.id}/check`, 'POST', { day: today, slot: item.slot, done })
      .catch(() => {})
  }

  return <section className="card hl-routine" aria-label={current.label}>
    <div className="hl-routine-head">
      <span className="hl-routine-title"><Icon name={current.icon} size={17} />{current.label}</span>
      <small>{doneCount}/{current.items.length} erledigt</small>
    </div>
    {current.items.map(item => <button key={`${item.task.id}-${item.slot}`} type="button"
      className={'hl-routine-row' + (item.done ? ' on' : '')} aria-pressed={item.done}
      aria-label={`${item.task.title} ${item.slot} ${item.done ? 'erledigt' : 'offen'}`}
      onClick={() => toggle(item)}>
      <span className="hl-routine-check" aria-hidden="true">{item.done ? '✓' : ''}</span>
      <span className="hl-routine-name">{item.task.title}</span>
      <span className="hl-routine-time">{item.slot}</span>
    </button>)}
  </section>
}
