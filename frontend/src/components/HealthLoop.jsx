// The Start screen's Vital centre (Health Loop): today's steps, training, movement
// and standing as four rings, then the day's training split, heart/stress, sleep and
// weight cards. Local-first like the Health tab: the phone's own Health Connect
// samples win per field, the last server cache fills what the phone cannot know
// (active kilocalories, blood pressure, goals). Renders nothing until there is
// health data to show, so Start stays exactly as it was without the health module.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import Icon from './Icon.jsx'
import './HealthLoop.css'
import { buildLocalOverview, mergeDailyRows, sleepDurationScore } from '../lib/health-local.js'
import { loadHealth, onHealthChange } from '../lib/health-sync.js'
import { readHealthCache } from '../lib/health-cache.js'
import { stressBand } from '../lib/stress-estimate.js'
import { durationMinOf } from '../lib/workout-date.js'
import { effectiveRoutines } from '../lib/history.js'
import { fmtNum, fmtDur, isoOf } from '../lib/format.js'
import { t, dateLocale } from '../lib/i18n.js'
import { readJsonFile } from '../lib/mobile.js'
import { STAYFIT_LOCAL_FILE, cleanStayFitLocal, mealsForDay, mealTotalsForDay } from '../lib/stayfit-local.js'

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const addDaysIso = (day, n) => {
  const d = new Date(day + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}
const fmtMin = m => (m == null ? '-' : `${fmtNum(Math.round(m))} ${t('min')}`)
const pad = n => String(n).padStart(2, '0')

/** Today's planned training from the core plan (week schedule, queue, KI programme):
 * at a training day the goal is that session's expected length (its last logged
 * duration, else ~8 min per exercise); a rest day keeps a third of the usual goal,
 * so the focus there is recovery and movement through steps. */
export function trainPlanForDay(S, day) {
  let routines = []
  try { routines = effectiveRoutines(S || {}, day) } catch { routines = [] }
  let planned = 0
  for (const r of routines) {
    const last = [...(S?.workouts || [])].reverse()
      .find(w => w.routineId === r.id || (Array.isArray(w.routineIds) && w.routineIds.includes(r.id)))
    planned += last ? durationMinOf(last) : Math.max(20, (r.ex?.length || 0) * 8)
  }
  return { isTrainingDay: routines.length > 0, plannedMin: Math.round(planned) }
}

/** Today's loop figures from local samples, the server cache stand and the core
 * document (workouts, weigh-ins). Pure: the component only loads and renders.
 * `plan` comes from trainPlanForDay: at rest the training goal drops to a third,
 * and the movement goal always follows the steps goal (100 steps ≈ 1 minute of
 * everyday movement, so the steps goal is the movement goal in minutes). */
export function healthLoopModel({ samples = {}, cachedOverview = null, workouts = [], bodyweight = [], today, plan = null }) {
  const weekFrom = addDaysIso(today, -27)
  const localRows = buildLocalOverview(samples, { from: weekFrom, to: today }).daily
  const cacheRows = (cachedOverview?.daily || []).filter(r => r.day >= weekFrom && r.day <= today)
  const rows = mergeDailyRows(cacheRows, localRows)
  const row = rows.find(r => r.day === today) || {}
  const goals = cachedOverview?.goals || {}

  // Training minutes of the last 7 days from the core workouts (w.d is the day).
  const weekTrain = []
  for (let i = 6; i >= 0; i--) {
    const day = addDaysIso(today, -i)
    weekTrain.push(workouts.filter(w => w.d === day).reduce((s, w) => s + durationMinOf(w), 0))
  }
  // Standing up, Huawei-style: the hours in which real movement (steps) happened —
  // pulse samples alone (sitting, sleeping) never count. Goal 10x by default.
  const standCount = new Set(Object.values(samples || {})
    .filter(s => s?.metric === 'steps')
    .map(s => Date.parse(s.start_at || ''))
    .filter(t => Number.isFinite(t) && isoOf(new Date(t)) === today)
    .map(t => new Date(t).getHours())).size

  const localStress = Object.values(samples || {})
    .filter(s => s?.metric === 'stress' && isoOf(new Date(Date.parse(s.start_at || ''))) === today)
    .map(s => num(s.value)).filter(v => v != null)
  const stress = num(row.stress_avg) ?? (localStress.length ? Math.round(localStress.reduce((a, b) => a + b, 0) / localStress.length) : null)

  const recToday = (cachedOverview?.recovery || []).find(r => r.day === today)
    || (cachedOverview?.recoveryToday?.day === today ? cachedOverview.recoveryToday : null)
  const sleepScore = recToday?.sleepScore ?? sleepDurationScore(num(row.sleep_min))
  const lastBw = bodyweight.length ? num(bodyweight[bodyweight.length - 1].w) : null

  const stepsGoal = num(goals.stepsDaily) || 10000
  const usualTrainGoal = num(goals.trainingMinutes) || 60
  const trainGoal = plan?.isTrainingDay
    ? (plan.plannedMin > 0 ? plan.plannedMin : usualTrainGoal)
    : Math.max(10, Math.round(usualTrainGoal / 3))
  const standGoal = num(goals.standingHours) || 10
  const stepsNow = num(row.steps) || 0
  const activeKcal = num(row.active_kcal)
  // Movement minutes: 100 steps ≈ 1 minute of everyday movement; active kilocalories
  // beyond what the steps themselves explain (≈0.07 kcal per step) add ≈1 min per
  // 5 kcal of non-step activity (cycling, stairs), so the ring fills by walking too.
  const moveMin = Math.round((stepsNow / 100 + Math.max(0, (activeKcal || 0) - stepsNow * 0.07) / 5) * 10) / 10
  const moveGoalMin = stepsGoal / 100
  return {
    rows,
    row,
    steps: num(row.steps),
    stepsGoal,
    trainMin: weekTrain[6] || 0,
    trainGoal,
    isTrainingDay: !!plan?.isTrainingDay,
    weekTrain,
    activeKcal,
    moveMin,
    moveGoalMin,
    standCount,
    standGoal,
    sleepMin: num(row.sleep_min),
    sleepScore,
    restingHr: num(row.resting_hr) ?? num(row.hr_avg),
    stress,
    stressLabel: stress != null ? stressBand(stress) : null,
    weightKg: num(row.weight_kg) ?? lastBw,
    weightGoal: num(goals.targetWeightKg),
    spo2: num(row.spo2_avg),
    skinTemp: num(row.skin_temp_c),
    bpSys: num(row.bp_sys),
    bpDia: num(row.bp_dia),
    hasData: Boolean(num(row.steps) != null || num(row.sleep_min) != null || weekTrain.some(v => v > 0)
      || num(row.weight_kg) != null || num(row.hr_avg) != null || num(row.active_kcal) != null)
  }
}

/** The last 7 days ending on `today`, each with its loop completion: full when every
 * ring reached its goal, partial once the average reaches a third, open otherwise. */
export function loopWeekStatus({ samples = {}, cachedOverview = null, workouts = [], bodyweight = [], today }) {
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDaysIso(today, -(6 - i))
    const m = healthLoopModel({ samples, cachedOverview, workouts, bodyweight, today: day })
    const pcts = [
      m.stepsGoal ? (m.steps || 0) / m.stepsGoal : 0,
      m.trainGoal ? m.trainMin / m.trainGoal : 0,
      m.moveGoalMin ? m.moveMin / m.moveGoalMin : 0,
      m.standGoal ? (m.standCount || 0) / m.standGoal : 0
    ].map(v => Math.max(0, Math.min(1, v || 0)))
    const avg = pcts.reduce((a, b) => a + b, 0) / 4
    return { day, avg, status: pcts.every(p => p >= 1) ? 'full' : avg >= 0.35 ? 'partial' : 'open' }
  })
}

const LOOP_COLORS = ['#35c26e', '#f59e0b', '#22b8cf', '#a78bfa']

/** One day as a small 4-colour ring: each quarter arc is one goal's share
 * (steps green, training orange, moving cyan, standing violet). */
function MiniRing({ pcts, future = false }) {
  const C = 2 * Math.PI * 9
  const quarter = C / 4
  return <svg className="hl-dayring" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="9" className="hl-ring-track" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" />
    {!future && pcts.map((pct, i) => <circle key={i} cx="12" cy="12" r="9" fill="none" stroke={LOOP_COLORS[i]} strokeWidth="3"
      strokeLinecap="round" strokeDasharray={`${Math.max(0, Math.min(1, pct || 0) * quarter - 1)} ${C}`}
      transform={`rotate(${-90 + i * 90} 12 12)`} />)}
  </svg>
}

function LoopRings({ model }) {
  const rings = [
    { key: 'steps', color: '#35c26e', pct: model.stepsGoal ? (model.steps || 0) / model.stepsGoal : 0 },
    { key: 'train', color: '#f59e0b', pct: model.trainGoal ? model.trainMin / model.trainGoal : 0 },
    { key: 'move', color: '#22b8cf', pct: model.moveGoalMin ? model.moveMin / model.moveGoalMin : 0 },
    { key: 'stand', color: '#a78bfa', pct: model.standGoal ? (model.standCount || 0) / model.standGoal : 0 }
  ]
  const R = [84, 68, 52, 38]
  return <svg className="hl-ringsvg" viewBox="0 0 200 200" role="img" aria-label={t('Vital centre / Health Loop')}>
    {rings.map((r, i) => {
      const C = 2 * Math.PI * R[i]
      const pct = Math.max(0, Math.min(1, r.pct || 0))
      return <g key={r.key}>
        <circle cx="100" cy="100" r={R[i]} className="hl-ring-track" fill="none" stroke="rgba(255,255,255,.09)" strokeWidth="11" />
        <circle cx="100" cy="100" r={R[i]} fill="none" stroke={r.color} strokeWidth="11" strokeLinecap="round"
          strokeDasharray={`${C * pct} ${C}`} transform="rotate(-90 100 100)" />
      </g>
    })}
    <text x="100" y="97" textAnchor="middle" className="hl-ringnum">{model.steps == null ? '-' : fmtNum(model.steps)}</text>
    <text x="100" y="113" textAnchor="middle" className="hl-ringsub">{`/ ${fmtNum(model.stepsGoal)}`}</text>
  </svg>
}

export default function HealthLoop({ S, onOpenMetric }) {
  const nav = useNavigate()
  const [samples, setSamples] = useState(null)
  const [meals, setMeals] = useState([])
  const [selDay, setSelDay] = useState(() => isoOf(new Date()))
  const [monthOpen, setMonthOpen] = useState(false)
  const stripRef = useRef(null)
  useEffect(() => {
    let alive = true
    const load = () => loadHealth()
      .then(f => { if (alive) setSamples(f?.localSamples || {}) })
      .catch(() => { if (alive) setSamples({}) })
    load()
    const off = onHealthChange(f => { if (alive) setSamples(f?.localSamples || {}) })
    return () => { alive = false; off() }
  }, [])
  useEffect(() => {
    let alive = true
    readJsonFile(STAYFIT_LOCAL_FILE)
      .then(f => { if (alive) setMeals(mealsForDay(cleanStayFitLocal(f), selDay)) })
      .catch(() => { if (alive) setMeals([]) })
    return () => { alive = false }
  }, [selDay])

  const todayStr = isoOf(new Date())
  const cachedOverview = useMemo(() => readHealthCache()?.overview || null, [samples])
  const todayModel = useMemo(() => (samples == null ? null : healthLoopModel({
    samples,
    cachedOverview,
    workouts: S?.workouts || [],
    bodyweight: S?.bodyweight || [],
    today: todayStr,
    plan: trainPlanForDay(S, todayStr)
  })), [samples, cachedOverview, S, todayStr])
  const model = useMemo(() => (samples == null || selDay === todayStr ? todayModel : healthLoopModel({
    samples,
    cachedOverview,
    workouts: S?.workouts || [],
    bodyweight: S?.bodyweight || [],
    today: selDay,
    plan: trainPlanForDay(S, selDay)
  })), [samples, cachedOverview, S, selDay, todayStr, todayModel])
  const weekStrip = useMemo(() => (samples == null ? [] : loopWeekStatus({
    samples, cachedOverview, workouts: S?.workouts || [], bodyweight: S?.bodyweight || [], today: todayStr
  })), [samples, cachedOverview, S, todayStr])

  const monthKey = selDay.slice(0, 7)
  const monthModels = useMemo(() => {
    if (!monthOpen || samples == null) return []
    const [y, mo] = monthKey.split('-').map(Number)
    const dim = new Date(Date.UTC(y, mo, 0)).getUTCDate()
    return Array.from({ length: dim }, (_, i) => {
      const day = `${monthKey}-${pad(i + 1)}`
      const m = healthLoopModel({
        samples, cachedOverview, workouts: S?.workouts || [], bodyweight: S?.bodyweight || [],
        today: day, plan: trainPlanForDay(S, day)
      })
      const pcts = [
        m.stepsGoal ? (m.steps || 0) / m.stepsGoal : 0,
        m.trainGoal ? m.trainMin / m.trainGoal : 0,
        m.moveGoalMin ? m.moveMin / m.moveGoalMin : 0,
        m.standGoal ? (m.standCount || 0) / m.standGoal : 0
      ].map(v => Math.max(0, Math.min(1, v || 0)))
      return { day, m, pcts }
    })
  }, [monthOpen, samples, cachedOverview, S, monthKey])
  useEffect(() => { if (monthOpen) window.scrollTo(0, 0) }, [monthOpen])
  useEffect(() => {
    if (!monthOpen) return
    const strip = stripRef.current
    const active = strip?.querySelector('[aria-pressed="true"]')
    if (strip && active) strip.scrollLeft = Math.max(0, active.offsetLeft - 70)
  }, [monthOpen, monthKey, selDay])

  if (!todayModel?.hasData || !model) return null
  const open = metric => (onOpenMetric ? onOpenMetric(metric) : nav(`/health-hub/metric/${metric}`))
  const openStats = () => (onOpenMetric ? onOpenMetric('training') : nav('/health-hub/stats'))
  const dateLabel = new Date(selDay + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })
  const mealSlots = [
    { id: 'breakfast', label: t('Breakfast'), icon: '🌅' },
    { id: 'lunch', label: t('Lunch'), icon: '☀️' },
    { id: 'dinner', label: t('Dinner'), icon: '🌙' },
    { id: 'snack', label: t('Snack'), icon: '🍎' }
  ]
  const intakeKcal = meals.length
    ? meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0)
    : num(model.row.kcal_in ?? model.row.intakeKcal)
  const intakeTarget = num(cachedOverview?.target?.kcal ?? cachedOverview?.nutritionTargetKcal)
  const weekMax = Math.max(1, ...model.weekTrain)
  const weightDiff = model.weightKg != null && model.weightGoal != null ? Math.round((model.weightKg - model.weightGoal) * 10) / 10 : null
  const sleepWord = model.sleepScore == null ? null
    : model.sleepScore >= 80 ? t('Recovered') : model.sleepScore >= 60 ? t('Okay') : t('Short')
  const boxes = [
    { key: 'steps', icon: 'footsteps', color: '#35c26e', label: t('Steps'), value: model.steps == null ? '-' : fmtNum(model.steps), onClick: () => open('steps') },
    { key: 'train', icon: 'dumbbell', color: '#f59e0b', label: t('Training'), value: fmtMin(model.trainMin), onClick: openStats },
    { key: 'move', icon: 'flame', color: '#22b8cf', label: t('Move'), value: `${fmtNum(Math.round(model.moveMin))} ${t('min')}`, onClick: () => open('steps') },
    { key: 'stand', icon: 'person', color: '#a78bfa', label: t('Standing'), value: model.standCount == null ? '-' : `${fmtNum(model.standCount)} / ${fmtNum(model.standGoal)}`, onClick: () => open('heart_rate') }
  ]
  if (monthOpen) {
    const monthCards = [
      { key: 'steps', icon: 'footsteps', label: t('Steps'), color: LOOP_COLORS[0], value: model.steps || 0, goal: model.stepsGoal, fmt: v => fmtNum(v), unit: '', onClick: () => open('steps') },
      { key: 'train', icon: 'dumbbell', label: t('Training'), color: LOOP_COLORS[1], value: model.trainMin, goal: model.trainGoal, fmt: v => fmtNum(Math.round(v)), unit: t('min'), onClick: openStats },
      { key: 'move', icon: 'flame', label: t('Move'), color: LOOP_COLORS[2], value: model.moveMin, goal: model.moveGoalMin, fmt: v => fmtNum(Math.round(v)), unit: t('min'), onClick: () => open('steps') },
      { key: 'stand', icon: 'person', label: t('Standing'), color: LOOP_COLORS[3], value: model.standCount || 0, goal: model.standGoal, fmt: v => fmtNum(v), unit: '×', onClick: () => open('heart_rate') }
    ]
    const shiftMonth = delta => {
      const [y, mo] = monthKey.split('-').map(Number)
      const d = new Date(Date.UTC(y, mo - 1 + delta, 1))
      setSelDay(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`)
    }
    return <section className="hl hl-month" aria-label="Vital-Zentrum Monatsverlauf">
      <div className="card hl-main">
        <div className="hl-month-head">
          <button type="button" className="hl-backpill" onClick={() => setMonthOpen(false)}>‹ Zurück</button>
          <div className="hl-month-title">
            <h2>{t('Vital centre / Health Loop')}</h2>
            <div className="hl-date">{dateLabel}</div>
          </div>
          <div className="hl-monthnav">
            <button type="button" className="hl-monthnavbtn" aria-label="Voriger Monat" onClick={() => shiftMonth(-1)}>‹</button>
            <span>{new Date(selDay + 'T12:00:00').toLocaleDateString(dateLocale(), { month: 'long', year: 'numeric' })}</span>
            <button type="button" className="hl-monthnavbtn" aria-label="Nächster Monat" disabled={monthKey >= todayStr.slice(0, 7)} onClick={() => shiftMonth(1)}>›</button>
          </div>
        </div>
        <div className="hl-monthstrip" ref={stripRef} role="group" aria-label={t('Month')}>
          {monthModels.map(d => {
            const wd = new Date(d.day + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'short' })
            return <button key={d.day} type="button"
              className={'hl-mday' + (d.day === selDay ? ' on' : '') + (d.day === todayStr ? ' today' : '')}
              aria-pressed={d.day === selDay} aria-label={new Date(d.day + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}
              onClick={() => setSelDay(d.day)}>
              <span className="hl-daywd">{wd}</span>
              <MiniRing pcts={d.pcts} future={d.day > todayStr} />
              <span className="hl-daynum">{Number(d.day.slice(8))}</span>
            </button>
          })}
        </div>
        <div className="hl-monthcards">
          {monthCards.map(c => {
            const pct = c.goal ? Math.max(0, Math.min(1, c.value / c.goal)) : 0
            const reached = c.goal > 0 && c.value >= c.goal
            return <button key={c.key} type="button" className="hl-mcard" style={{ '--mc': c.color }} onClick={c.onClick}
              aria-label={`${c.label}: ${c.fmt(c.value)}${c.unit ? ' ' + c.unit : ''} / ${c.fmt(c.goal)}${c.unit ? ' ' + c.unit : ''} · ${reached ? 'Erreicht' : 'Offen'}`}>
              <span className="hl-mcard-head">
                <span className="hl-mcard-label"><Icon name={c.icon} size={15} />{c.label}</span>
                <span className={'hl-mcard-status' + (reached ? ' ok' : '')}>{reached ? 'Erreicht' : 'Offen'}</span>
              </span>
              <span className="hl-mcard-val">{c.fmt(c.value)}{c.unit ? <small> {c.unit}</small> : null}<span className="hl-mcard-goal"> / {c.fmt(c.goal)}{c.unit ? ` ${c.unit}` : ''}</span></span>
              <span className="hl-mcard-bar" aria-hidden="true"><i style={{ width: `${Math.round(pct * 100)}%` }} /></span>
            </button>
          })}
        </div>
      </div>
    </section>
  }

  return <section className="hl" aria-label={t('Vital centre / Health Loop')}>
    <div className="card hl-main">
      <div className="hl-head">
        <div>
          <h2>{t('Vital centre / Health Loop')}</h2>
          <div className="hl-date">{dateLabel}</div>
        </div>
        <button type="button" className="hl-monthbtn" onClick={() => setMonthOpen(true)}>Monatsverlauf ›</button>
      </div>
      <div className="hl-weekstrip" role="group" aria-label={t('Week')}>
        {weekStrip.map(d => {
          const color = d.status === 'full' ? '#35c26e' : d.status === 'partial' ? '#f59e0b' : 'rgba(255,255,255,.3)'
          const C = 2 * Math.PI * 9
          return <button key={d.day} type="button"
            className={'hl-day' + (d.day === selDay ? ' on' : '') + (d.day === todayStr ? ' today' : '')}
            aria-pressed={d.day === selDay}
            aria-label={new Date(d.day + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}
            onClick={() => setSelDay(d.day)}>
            <span className="hl-daywd">{new Date(d.day + 'T12:00:00').toLocaleDateString(dateLocale(), { weekday: 'short' })}</span>
            <svg className="hl-dayring" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="9" className="hl-ring-track" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="3" />
              <circle cx="12" cy="12" r="9" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"
                strokeDasharray={`${C * Math.max(0, Math.min(1, d.avg))} ${C}`} transform="rotate(-90 12 12)" />
              <circle cx="12" cy="12" r="3.2" fill={d.status === 'full' ? '#35c26e' : d.status === 'partial' ? '#f59e0b' : 'rgba(255,255,255,.25)'} />
            </svg>
            <span className="hl-daynum">{Number(d.day.slice(8))}</span>
          </button>
        })}
      </div>
      <div className="hl-ringwrap">
        <button type="button" className="hl-ringbtn" onClick={() => setMonthOpen(true)} aria-label="Monatsverlauf öffnen">
          <LoopRings model={model} />
        </button>
      </div>
      <div className="hl-boxes">
        {boxes.map(b => <button key={b.key} type="button" className="hl-box" onClick={b.onClick} aria-label={b.label}>
          <span className="hl-box-top" style={{ color: b.color }}><Icon name={b.icon} size={15} />{b.label}</span>
          <b>{b.value}</b>
        </button>)}
      </div>
    </div>

    <div className="hl-grid">
      <button type="button" className="card hl-card" onClick={openStats}>
        <span className="hl-card-title"><Icon name="chart" size={15} />{t('Training breakdown')}</span>
        <span className="hl-card-sub">{fmtMin(model.trainMin)} {t('today')}</span>
        <span className="hl-bars" aria-hidden="true">
          {model.weekTrain.map((v, i) => <i key={i} style={{ height: `${Math.max(8, Math.round(v / weekMax * 100))}%` }} className={i === 6 ? 'on' : ''} />)}
        </span>
      </button>
      <button type="button" className="card hl-card" onClick={() => open('heart_rate')}>
        <span className="hl-card-title"><Icon name="heart" size={15} />{t('Heart rate & stress')}</span>
        <span className="hl-big">{model.restingHr == null ? '-' : fmtNum(Math.round(model.restingHr))} <small>bpm</small></span>
        <span className="hl-card-sub" style={model.stress != null ? { color: '#34d399' } : undefined}>
          {model.stress == null ? '-' : `${t('Stress')} ${fmtNum(Math.round(model.stress))} · ${model.stressLabel}`}
        </span>
        <span className="hl-stressbar" aria-hidden="true">
          <span className="hl-stressmark" style={{ left: `${model.stress == null ? 0 : Math.max(0, Math.min(100, model.stress))}%` }} />
        </span>
      </button>
      <button type="button" className="card hl-card" onClick={() => open('sleep')}>
        <span className="hl-card-title"><Icon name="moon" size={15} />{t('Sleep & recovery')}</span>
        <span className="hl-big">{model.sleepMin == null ? '-' : fmtMin(model.sleepMin)}</span>
        <span className="hl-card-sub violet">
          {model.sleepScore == null ? '-' : `${fmtNum(model.sleepScore)}/100 · ${sleepWord}`}
        </span>
      </button>
      <button type="button" className="card hl-card" onClick={() => open('weight')}>
        <span className="hl-card-title"><Icon name="scale" size={15} />{t('Body weight & goal')}</span>
        <span className="hl-big">{model.weightKg == null ? '-' : `${fmtNum(model.weightKg, 1)} kg`}</span>
        <span className="hl-card-sub" style={weightDiff != null ? { color: '#34d399' } : undefined}>
          {model.weightGoal == null ? '-' : `${t('Goal')}: ${fmtNum(model.weightGoal, 1)} kg${weightDiff != null ? ` (${weightDiff > 0 ? '+' : ''}${fmtNum(weightDiff, 1)} kg)` : ''}`}
        </span>
      </button>
    </div>

    <button type="button" className="card hl-quick" onClick={() => open('skin_temp')}>
      <span className="hl-quick-main">
        <b>{t('Vital signs quick check')}</b>
        <small>
          {`SpO2 ${model.spo2 == null ? '-' : `${fmtNum(model.spo2, 0)} %`} · ${t('Skin temp.')} ${model.skinTemp == null ? '-' : `${fmtNum(model.skinTemp, 1)} °C`} · ${t('Blood pressure')} ${model.bpSys == null ? '-' : `${fmtNum(model.bpSys, 0)}/${fmtNum(model.bpDia ?? 0, 0)} mmHg`}`}
        </small>
      </span>
      <Icon name="chevronRight" className="chev" />
    </button>

    <button type="button" className="card hl-nutrition"
      onClick={() => (onOpenMetric ? onOpenMetric('stayfit') : nav('/health-hub/stayfit'))}>
      <span className="hl-nutrition-head">
        <b>🥗 {t('Nutrition & open meals')}</b>
        <span className="hl-nutrition-kcal">
          {intakeKcal == null ? '-' : `${fmtNum(Math.round(intakeKcal))}${intakeTarget != null ? ` / ${fmtNum(Math.round(intakeTarget))}` : ''} kcal`}
        </span>
      </span>
      <span className="hl-mealchips">
        {mealSlots.map(s => <span key={s.id} className={'hl-mealchip' + (meals.some(m => m.slot === s.id) ? ' on' : '')}>{s.icon} {s.label}</span>)}
      </span>
    </button>
  </section>
}
