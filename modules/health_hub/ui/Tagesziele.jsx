/* Gesundes Leben · Tagesziele: the Today hero and its Monatsverlauf detail view.
 * Four daily goals (sleep, mindfulness, water, food) as pill cards around one
 * lime ring; the ring (or the Monatsverlauf button) opens the month view with a
 * segmented ring per day — future days stay empty until they are reached. */
import { useEffect, useMemo, useState } from 'react'
import { healthHubGet } from '../../../frontend/src/lib/healthhub-api.js'
import { isoOf } from '../../../frontend/src/lib/format.js'

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const pctOf = (v, goal) => (num(v) == null || !goal ? 0 : Math.max(0, Math.min(100, Math.round(num(v) / goal * 100))))
const fmtN = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const pad = n => String(n).padStart(2, '0')

export const SLEEP_GOAL_MIN = 480
export const MINDFUL_GOAL_MIN = 10

/** The four daily-goal percentages of one day row. */
export function tageszielPcts({ row, achtsamMin = 0, waterGoal = 2000, kcalTarget = null }) {
  return {
    sleep: pctOf(num(row?.sleep_min), SLEEP_GOAL_MIN),
    water: pctOf(num(row?.water_ml), waterGoal),
    mindful: pctOf(num(achtsamMin), MINDFUL_GOAL_MIN),
    food: pctOf(num(row?.intakeKcal ?? row?.kcal_in), kcalTarget)
  }
}
const avgPct = p => Math.round((p.sleep + p.water + p.mindful + p.food) / 4)

const GOALS = [
  { key: 'sleep', icon: '🌙', label: 'Schlaf', color: '#A78BFA' },
  { key: 'mindful', icon: '🌿', label: 'Achtsamkeit', color: '#2DD4BF' },
  { key: 'water', icon: '💧', label: 'Wasser', color: '#38BDF8' },
  { key: 'food', icon: '🍴', label: 'StayFit', color: '#facc15' }
]

function GoalPill({ goal, pct, value, onClick }) {
  return <button type="button" className="hh-tzpill" style={{ '--tz': goal.color }} onClick={onClick}
    aria-label={`${goal.label}: ${value}`}>
    <span className="hh-tzpill-icon" aria-hidden="true">{goal.icon}</span>
    <span className="hh-tzpill-main">
      <b>{goal.label}</b>
      <small>{value}</small>
      <span className="hh-tzpillbar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
    </span>
    <span className="hh-tzpill-pct">{pct}%</span>
  </button>
}

export function TageszieleCard({ row, achtsamMin = 0, waterGoal = 2000, kcalTarget = null, onOpenRing, onOpenGoal, showHint = true, showHeader = true }) {
  const p = tageszielPcts({ row, achtsamMin, waterGoal, kcalTarget })
  const pct = avgPct(p)
  const C = 2 * Math.PI * 52
  const byKey = Object.fromEntries(GOALS.map(g => [g.key, g]))
  const pill = (key, value) => byKey[key] && <GoalPill goal={byKey[key]} pct={p[key]} value={value} onClick={() => onOpenGoal?.(key)} />
  return <div className="hh-tzcard">
    {showHeader && <div className="hh-tzhead">
      <span className="hh-tz-title">Gesundes Leben · Tagesziele</span>
      {onOpenRing && <button type="button" className="hh-tz-monthbtn" onClick={onOpenRing}>Monatsverlauf ›</button>}
    </div>}
    <div className="hh-tzgrid">
      <div className="hh-tzpills">
        {pill('sleep', `${pctOf(num(row?.sleep_min), SLEEP_GOAL_MIN)}%`)}
        {pill('mindful', `${pctOf(num(achtsamMin), MINDFUL_GOAL_MIN)}%`)}
      </div>
      <button type="button" className="hh-tzringbtn" onClick={onOpenRing} aria-label="Monatsverlauf öffnen">
        <svg viewBox="0 0 120 120" className="hh-tzring" aria-hidden="true">
          <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="10" />
          <circle cx="60" cy="60" r="52" fill="none" stroke="#a3e635" strokeWidth="10" strokeLinecap="round"
            strokeDasharray={`${C * pct / 100} ${C}`} transform="rotate(-90 60 60)" />
        </svg>
        <span className="hh-tzringpct">{pct}%</span>
        <span className="hh-tzringlab">Tagesziele</span>
      </button>
      <div className="hh-tzpills">
        {pill('water', `${pctOf(num(row?.water_ml), waterGoal)}%`)}
        {pill('food', `${pctOf(num(row?.intakeKcal ?? row?.kcal_in), kcalTarget)}%`)}
      </div>
    </div>
    {showHint && <p className="hh-tzhint">Tippe auf Mitte für Monats-Übersicht (4-Ziele-Kalender)</p>}
  </div>
}

function DayRings({ pcts, future }) {
  const C = 2 * Math.PI * 9
  const quarter = C / 4
  const segs = [
    { key: 'sleep', color: '#A78BFA', rot: -90 },
    { key: 'water', color: '#38BDF8', rot: 0 },
    { key: 'mindful', color: '#2DD4BF', rot: 90 },
    { key: 'food', color: '#facc15', rot: 180 }
  ]
  return <svg className="hh-tzdayring" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" />
    {!future && segs.map(s => <circle key={s.key} cx="12" cy="12" r="9" fill="none" stroke={s.color} strokeWidth="3"
      strokeLinecap="round" strokeDasharray={`${Math.max(0, (pcts[s.key] / 100) * quarter - 1)} ${C}`}
      transform={`rotate(${s.rot} 12 12)`} />)}
  </svg>
}

const fmtHours = min => (num(min) == null ? '-' : (num(min) / 60).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))

export function TageszieleDetail({ today, initialDay, daily = [], waterGoal = 2000, kcalTarget = null, onClose, onOpenGoal }) {
  const [month, setMonth] = useState(() => (initialDay || today).slice(0, 7))
  const [selDay, setSelDay] = useState(initialDay || today)
  const [achtsamByDay, setAchtsamByDay] = useState({})

  useEffect(() => { window.scrollTo(0, 0) }, [])
  useEffect(() => {
    let alive = true
    const base = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
    const apiBase = (base.slice(0, base.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
    healthHubGet('breathing-sessions?limit=200', { apiBase })
      .then(d => {
        if (!alive) return
        const map = {}
        for (const s of d.sessions || []) {
          const day = String(s.started_at || '').slice(0, 10) || new Date(Date.parse(s.started_at || '')).toLocaleDateString('en-CA')
          const mins = num(s.duration_s) != null ? num(s.duration_s) / 60 : num(s.durationMin) || 0
          if (day && day.length === 10 && mins) map[day] = (map[day] || 0) + mins
        }
        setAchtsamByDay(map)
      }).catch(() => {})
    return () => { alive = false }
  }, [])

  const monthOptions = useMemo(() => {
    const out = []
    const base = new Date(today.slice(0, 8) + '01T12:00:00Z')
    for (let i = 11; i >= 0; i--) {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1))
      const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
      out.push({ key, label: d.toLocaleDateString([], { month: 'long', year: 'numeric' }) })
    }
    return out
  }, [today])

  const [y, m] = month.split('-').map(Number)
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate()
  const stripDays = Array.from({ length: dim }, (_, i) => `${month}-${pad(i + 1)}`)
  const rowFor = d => daily.find(r => r.day === d) || {}
  const pctsFor = d => d > today ? { sleep: 0, water: 0, mindful: 0, food: 0 }
    : tageszielPcts({ row: rowFor(d), achtsamMin: achtsamByDay[d] || 0, waterGoal, kcalTarget })
  const selRow = rowFor(selDay)
  const selPcts = pctsFor(selDay)
  const selFuture = selDay > today
  const achtsamMin = achtsamByDay[selDay] || 0
  const dayLabelLong = new Date(selDay + 'T12:00:00').toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })

  const pickMonth = key => {
    setMonth(key)
    if (!selDay.startsWith(key)) setSelDay(key === today.slice(0, 7) ? today : `${key}-01`)
  }

  const cards = [
    {
      key: 'sleep', icon: '🌙', label: 'Schlaf', color: '#A78BFA', goalKey: 'sleep',
      value: selFuture || num(selRow.sleep_min) == null ? '-' : `${fmtHours(selRow.sleep_min)} / 8,0 Std.`
    },
    {
      key: 'water', icon: '💧', label: 'Wasser', color: '#38BDF8', goalKey: 'water',
      value: selFuture ? '-' : `${fmtN(num(selRow.water_ml) || 0)} / ${fmtN(waterGoal)} ml`
    },
    {
      key: 'mindful', icon: '🌿', label: 'Achtsamkeit', color: '#2DD4BF', goalKey: 'breathing',
      value: selFuture ? '-' : `${fmtN(Math.round(achtsamMin * 10) / 10)} / ${MINDFUL_GOAL_MIN} Min.`
    },
    {
      key: 'food', icon: '🍴', label: 'StayFit · Essen', color: '#facc15', goalKey: 'stayfit',
      value: selFuture || num(selRow.intakeKcal ?? selRow.kcal_in) == null ? '-' : `${fmtN(num(selRow.intakeKcal ?? selRow.kcal_in))} / ${fmtN(kcalTarget)} kcal`
    }
  ]

  return <section className="hh-tzdetail" aria-label="Healthy Living Monatsverlauf">
    <div className="hh-tzdetail-head">
      <button type="button" className="hh-btn secondary hh-backbtn" onClick={onClose} aria-label="Zurück">‹</button>
      <div className="hh-tzdetail-title">
        <h2>Healthy Living</h2>
        <small>{dayLabelLong}</small>
      </div>
      <label className="hh-tzmonthsel">
        <span className="hh-sronly">Monat wählen</span>
        <select value={month} onChange={e => pickMonth(e.target.value)} aria-label="Monat wählen">
          {monthOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
        </select>
      </label>
    </div>

    <div className="hh-tzstrip" role="group" aria-label="Tage des Monats">
      {stripDays.map(d => {
        const future = d > today
        return <button key={d} type="button" className={'hh-tzday' + (d === selDay ? ' on' : '') + (d === today ? ' today' : '')}
          aria-pressed={d === selDay} aria-label={d} onClick={() => setSelDay(d)}>
          <DayRings pcts={pctsFor(d)} future={future} />
          <span className="hh-tzdaynum">{Number(d.slice(8))}</span>
        </button>
      })}
    </div>

    <div className="hh-card hh-tzdetailcard">
      <TageszieleCard row={selRow} achtsamMin={achtsamMin} waterGoal={waterGoal} kcalTarget={kcalTarget}
        onOpenGoal={onOpenGoal} onOpenRing={null} showHint={false} showHeader={false} />
    </div>

    <div className="hh-tzcards">
      {cards.map(c => {
        const pct = selPcts[c.key]
        return <button key={c.key} type="button" className="hh-tzcard2" style={{ '--tz': c.color }}
          onClick={() => onOpenGoal?.(c.goalKey)} aria-label={`${c.label} Details`}>
          <span className="hh-tzcard2-head">
            <span className="hh-tzpill-icon" aria-hidden="true">{c.icon}</span>
            <b>{c.label}</b>
            <span className={'hh-tzbadge' + (pct >= 100 ? ' ok' : '')}>{pct >= 100 ? 'Erreicht' : 'Offen'}</span>
          </span>
          <strong>{c.value}</strong>
          <small>{pct}% vom Tagesziel</small>
          <span className="hh-tzpillbar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
        </button>
      })}
    </div>
    <p className="hh-tzhint">Zukünftige Tage bleiben leer, bis sie erreicht sind. Tippe einen Tag, um seine Tagesziele zu sehen.</p>
  </section>
}
