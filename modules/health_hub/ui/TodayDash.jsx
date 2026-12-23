/* The Today dashboard cards (Health -> Heute, under the Tagesziele hero): heart
 * rate with its EKG curve, sleep with its phase wave, the water glass and tank,
 * the chronicle mini card, SpO2, blood pressure, skin temperature and weight —
 * big glowing icons, large values, a chart each and the period pills. Every card
 * loads its own intraday points for the Tag view and reads the merged day rows
 * for Woche/Monat/Jahr, so the grid works offline from cache and local samples. */
import { useEffect, useMemo, useState } from 'react'
import { healthHubGet } from '../../../frontend/src/lib/healthhub-api.js'
import { readJsonFile } from '../../../frontend/src/lib/mobile.js'
import { HEALTH_FILE } from '../../../frontend/src/lib/health-sync.js'
import { STAYFIT_LOCAL_FILE, cleanStayFitLocal, illnessInRange } from '../../../frontend/src/lib/stayfit-local.js'
import { localDaySamples, sleepDurationScore } from '../../../frontend/src/lib/health-local.js'
import { WeekCheckStrip } from './VitalDetail.jsx'
import { isoOf } from '../../../frontend/src/lib/format.js'
import { estimateStressSeries, stressBand } from '../../../frontend/src/lib/stress-estimate.js'
import WaterGlass from './WaterGlass.jsx'

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const fmt = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const pad = n => String(n).padStart(2, '0')
const addDaysIso = (day, n) => {
  const d = new Date(day + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}
function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}
const getJson = path => healthHubGet(path, { apiBase: apiBase() })

const WD_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
const PERIODS = [['tag', 'Tag (24h)'], ['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr']]

function PeriodPills({ mode, setMode }) {
  return <div className="hh-dash-pills" role="group" aria-label="Zeitraum">
    {PERIODS.map(([id, label]) =>
      <button key={id} type="button" className={'hh-dash-pill' + (mode === id ? ' on' : '')}
        aria-pressed={mode === id} onClick={e => { e.stopPropagation(); setMode(id) }}>{label}</button>)}
  </div>
}

/* One smooth coloured line with a soft area under it and dots on the points. */
function DashLine({ points, from = '#fb7185', to = '#2dd4bf', height = 44, gid }) {
  const vals = (points || []).filter(p => num(p.value) != null)
  if (vals.length < 2) {
    // No intraday points today: a quiet stylized wave keeps the chart alive
    // instead of an empty panel (the real curve takes over with data).
    return <svg className="hh-dash-line hh-dash-fallback" viewBox="0 0 260 44" preserveAspectRatio="none" aria-hidden="true">
      <defs>
        <linearGradient id={`dl${gid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor={from} /><stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <polygon points="4,42 30,30 58,36 88,22 118,30 148,18 178,28 208,20 256,26 256,42" fill={`url(#dl${gid})`} opacity="0.12" />
      <polyline points="4,30 30,30 58,36 88,22 118,30 148,18 178,28 208,20 256,26" fill="none" stroke={`url(#dl${gid})`} strokeWidth="2.2" strokeLinejoin="round" opacity="0.55" />
    </svg>
  }
  const W = 260, H = height, P = { l: 4, r: 4, t: 6, b: 6 }
  const lo = Math.min(...vals.map(p => p.value)), hi = Math.max(...vals.map(p => p.value)), span = Math.max(1, hi - lo)
  const X = i => P.l + i / (vals.length - 1) * (W - P.l - P.r)
  const Y = v => P.t + (1 - (v - lo) / span) * (H - P.t - P.b)
  const line = vals.map((p, i) => `${X(i)},${Y(p.value)}`).join(' ')
  const area = `${P.l},${H - 2} ${line} ${W - P.r},${H - 2}`
  return <svg className="hh-dash-line" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Verlauf">
    <defs>
      <linearGradient id={`dl${gid}`} x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor={from} /><stop offset="100%" stopColor={to} />
      </linearGradient>
    </defs>
    <polygon points={area} fill={`url(#dl${gid})`} opacity="0.14" />
    <polyline points={line} fill="none" stroke={`url(#dl${gid})`} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
    {vals.filter((_, i) => i === 0 || i === vals.length - 1 || vals.length <= 8).map((p, j, arr) => {
      const i = vals.indexOf(p)
      return <circle key={i} cx={X(i)} cy={Y(p.value)} r="3" fill={i === vals.length - 1 ? to : from} stroke="#0b0e14" strokeWidth="1"><title>{`${p.label}: ${p.value}`}</title></circle>
    })}
  </svg>
}

/* Daily values of one column shaped by the period: last 7 days, last 30 days,
 * or the 12 monthly averages ending this month. */
function dailyPoints(daily, col, mode, effDay) {
  const rows = (daily || []).filter(r => num(r[col]) != null)
  if (mode === 'woche') {
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDaysIso(effDay, -(6 - i))
      const r = rows.find(x => x.day === day)
      return { label: WD_SHORT[(new Date(day + 'T12:00:00').getDay() + 6) % 7], value: r ? num(r[col]) : null }
    }).filter(p => p.value != null)
  }
  if (mode === 'monat') {
    return rows.filter(r => r.day >= addDaysIso(effDay, -29)).slice(-30).map(r => ({ label: `${Number(r.day.slice(8))}.`, value: num(r[col]) }))
  }
  const out = []
  const base = new Date(effDay.slice(0, 8) + '01T12:00:00Z')
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1))
    const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
    const vals = rows.filter(r => r.day.startsWith(key)).map(r => num(r[col]))
    out.push({ label: MONTH_SHORT[d.getUTCMonth()], value: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null })
  }
  return out.filter(p => p.value != null)
}

/* Intraday points for the Tag view: hourly averages (raw samples decimated for
 * the heart curve's EKG look), from the server day-samples. */
function useIntraday(metric, effDay, decimate = false) {
  const [points, setPoints] = useState([])
  useEffect(() => {
    let alive = true
    const bucketize = samples => {
      const clean = (samples || []).filter(s => num(s.value) != null)
      if (decimate && clean.length > 64) {
        const step = Math.ceil(clean.length / 64)
        return clean.filter((_, i) => i % step === 0).map(s => ({ label: s.at, value: num(s.value) }))
      }
      const byHour = new Map()
      for (const s of clean) {
        const h = new Date(s.at).getHours()
        if (!byHour.has(h)) byHour.set(h, [])
        byHour.get(h).push(num(s.value))
      }
      return Array.from({ length: 24 }, (_, h) => {
        const v = byHour.get(h)
        return { label: `${pad(h)}:00`, value: v?.length ? v.reduce((a, b) => a + b, 0) / v.length : null }
      }).filter(p => p.value != null)
    }
    getJson(`day-samples?day=${effDay}&metric=${metric}`)
      .then(async d => {
        if (!alive) return
        let pts = bucketize(d.samples || [])
        if (!pts.length) {
          // Offline: this phone's own samples for the day carry the chart.
          try {
            const hf = await readJsonFile(HEALTH_FILE)
            pts = bucketize(localDaySamples(hf?.localSamples || {}, effDay, metric).map(p => ({ at: p.at, value: p.value })))
          } catch { /* the stylized fallback wave takes over */ }
        }
        if (alive) setPoints(pts)
      })
      .catch(async () => {
        if (!alive) return
        try {
          const hf = await readJsonFile(HEALTH_FILE)
          const pts = bucketize(localDaySamples(hf?.localSamples || {}, effDay, metric).map(p => ({ at: p.at, value: p.value })))
          if (alive) setPoints(pts)
        } catch { if (alive) setPoints([]) }
      })
    return () => { alive = false }
  }, [metric, effDay, decimate])
  return points
}

/* The glowing clipboard-with-plus for the chronicle card (teal, same drop-shadow
 * family as the emoji icons around it). */
export function ClipboardIcon() {
  return <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
    <rect x="7" y="5" width="18" height="24" rx="4" fill="rgba(45,212,191,.16)" stroke="#2dd4bf" strokeWidth="2" />
    <rect x="12" y="2.5" width="8" height="5" rx="2" fill="#2dd4bf" />
    <path d="M16 13v10M11 18h10" stroke="#5eead4" strokeWidth="2.6" strokeLinecap="round" />
  </svg>
}

/* A plain modern scale: rounded body, weight display on top, dial arc below. */
export function ScaleIcon() {
  return <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
    <rect x="4" y="6" width="24" height="22" rx="6" fill="rgba(163,230,53,.14)" stroke="#a3e635" strokeWidth="2" />
    <rect x="10" y="9.5" width="12" height="5" rx="2.5" fill="#a3e635" opacity="0.85" />
    <path d="M9 24a7 7 0 0 1 14 0" fill="none" stroke="#d9f99d" strokeWidth="2" strokeLinecap="round" />
    <line x1="16" y1="24" x2="19.5" y2="19.5" stroke="#d9f99d" strokeWidth="2" strokeLinecap="round" />
  </svg>
}

function ChartCard({ icon, iconStyle, iconClassName, className = '', glow, title, value, unit, sub, subTone, onClick, children, pills }) {
  return <section className={'hh-dashcard' + (className ? ' ' + className : '')}>
    <button type="button" className="hh-dash-main" onClick={onClick} aria-label={`${title} Details`}>
      <span className="hh-dash-head">
        <span className={'hh-dash-icon' + (iconClassName ? ' ' + iconClassName : '')} style={{ filter: `drop-shadow(0 0 10px ${glow})`, ...iconStyle }} aria-hidden="true">{icon}</span>
        <span className="hh-dash-titles">
          <b>{title}</b>
          <span className="hh-dash-value">{value}{unit && <small> {unit}</small>}</span>
          {sub && <small className={'hh-dash-sub' + (subTone ? ' ' + subTone : '')}>{sub}</small>}
        </span>
      </span>
      {children}
    </button>
    {pills}
  </section>
}

export default function TodayDash({ row, daily = [], effDay, today, weightNow, weightGoal, onOpenMetric, onOpenHeart, onOpenVital, onOpenChronicle, waterMl, waterGoalMl, onAddWater, onRemoveWater, onOpenWaterDetail, bpRequiredDays = null, weightRequiredDays = null }) {
  const [hrMode, setHrMode] = useState('tag')
  const [spo2Mode, setSpo2Mode] = useState('tag')
  const [skinMode, setSkinMode] = useState('tag')
  const [bpMode, setBpMode] = useState('tag')
  const hrDay = useIntraday('heart_rate', effDay, true)
  const spo2Day = useIntraday('spo2', effDay)
  const skinDay = useIntraday('skin_temp', effDay)
  const bpDay = useIntraday('bp_sys', effDay)
  const stressDay = useIntraday('stress', effDay)
  const [stressMode, setStressMode] = useState('tag')
  const [segs, setSegs] = useState([])
  const [chronic, setChronic] = useState(null)
  useEffect(() => {
    let alive = true
    readJsonFile(HEALTH_FILE).then(f => {
      if (alive) setSegs(localDaySamples(f?.localSamples || {}, effDay, 'sleep_segment'))
    }).catch(() => {})
    ;(async () => {
      try {
        const d = await getJson('illness-days')
        if (alive && (d.days || []).length) { setChronic(d.days[0]); return }
        throw new Error('empty')
      } catch {
        try {
          const store = cleanStayFitLocal(await readJsonFile(STAYFIT_LOCAL_FILE).catch(() => null))
          const local = illnessInRange(store, '0000-01-01', '9999-12-31')
          if (alive && local.length) setChronic(local[0])
        } catch { /* the card simply shows its empty line */ }
      }
    })()
    return () => { alive = false }
  }, [effDay])

  const pick = (mode, intraday, col) => mode === 'tag' ? intraday : dailyPoints(daily, col, mode, effDay)
  const hrPoints = pick(hrMode, hrDay, 'hr_avg')
  const spo2Points = pick(spo2Mode, spo2Day, 'spo2_avg')
  const skinPoints = pick(skinMode, skinDay, 'skin_temp_c')

  // Latest known reading per metric: the card never shows '-' while an earlier
  // day (or today's local samples) already measured it.
  const latestOf = col => {
    const r = [...daily].reverse().find(x => x.day <= effDay && num(x[col]) != null)
    return r ? num(r[col]) : null
  }
  const spo2Value = num(row.spo2_avg) ?? latestOf('spo2_avg')
  const skinValue = num(row.skin_temp_c) ?? latestOf('skin_temp_c')
  const stressEst = estimateStressSeries(daily.map(r => ({ day: r.day, hrv: r.hrv_avg ?? r.hrv, restingHr: r.resting_hr, hrAvg: r.hr_avg })))
    .find(r => r.day === effDay)?.value
  const stressValue = num(row.stress_avg) ?? stressEst ?? null
  const stressPoints = pick(stressMode, stressDay, 'stress_avg')
  const skinPrior = daily.filter(d => d.day < effDay && num(d.skin_temp_c) != null).slice(-14)
  const skinBase = skinPrior.length ? skinPrior.reduce((a, d) => a + num(d.skin_temp_c), 0) / skinPrior.length : null
  const skinDev = num(row?.skin_temp_c) != null && skinBase != null ? num(row.skin_temp_c) - skinBase : null

  const bpBarsRaw = bpMode === 'tag'
    ? bpDay.slice(-5).map(p => ({ label: p.label.slice(0, 2), value: p.value }))
    : dailyPoints(daily, 'bp_sys', bpMode, effDay).slice(-5)
  const bpBars = bpBarsRaw.length ? bpBarsRaw
    : dailyPoints(daily, 'bp_sys', 'woche', effDay).slice(-5)
  const bpMax = Math.max(1, ...bpBars.map(p => p.value || 0))
  const weekStart = addDaysIso(effDay, -((new Date(effDay + 'T12:00:00').getDay() + 6) % 7))
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const day = addDaysIso(weekStart, i)
    return { day, wd: WD_SHORT[i], num: Number(day.slice(8)) }
  })
  const weighedDays = new Set(daily.filter(r => num(r.weight_kg) != null).map(r => r.day))
  const chronicText = chronic
    ? [chronic.kind || (chronic.symptoms || [])[0] || '', chronic.meds || chronic.notes || ''].filter(Boolean).join(' · ')
    : 'Keine Einträge'

  const sleepWave = useMemo(() => {
    const yOf = code => ({ 3: 26, 1: 48, 2: 66, 0: 12 }[code] ?? 48)
    if (segs.length >= 2) {
      const total = segs.reduce((a, s) => a + (num(s.value2) || 0), 0) || 1
      let x = 6
      const pts = [{ x, y: yOf(segs[0].value) }]
      for (const s of segs) { x += (num(s.value2) || 0) / total * 248; pts.push({ x, y: yOf(s.value) }) }
      return pts
    }
    const defs = [[row.sleep_deep, 3], [row.sleep_light, 1], [row.sleep_rem, 2], [row.sleep_awake, 0]].filter(([v]) => num(v) > 0)
    const total = defs.reduce((a, [v]) => a + num(v), 0) || 1
    let x = 6
    const pts = []
    for (const [v, code] of defs) { pts.push({ x, y: yOf(code) }); x += num(v) / total * 248 }
    pts.push({ x: 254, y: yOf(defs[defs.length - 1]?.[1] ?? 1) })
    return pts
  }, [segs, row])

  return <div className="hh-dashgrid">
    <ChartCard icon="❤️" glow="rgba(248,113,133,.8)" title="Herzfrequenz"
      iconClassName="hh-beat" iconStyle={num(row.hr_avg) ? { animationDuration: `${60 / num(row.hr_avg)}s` } : undefined}
      value={num(row.hr_avg) == null ? '-' : fmt(row.hr_avg)} unit="bpm"
      sub={num(row.resting_hr) == null ? '-' : `Ruhe: ${fmt(row.resting_hr)} bpm`}
      onClick={() => (onOpenHeart ? onOpenHeart() : onOpenMetric('heart_rate'))}
      pills={<PeriodPills mode={hrMode} setMode={setHrMode} />}>
      <DashLine points={hrPoints} from="#fb7185" to="#2dd4bf" gid="hr" />
    </ChartCard>

    <ChartCard icon="🌙" glow="rgba(167,139,250,.8)" title="Schlaf"
      value={num(row.sleep_min) == null ? '-' : `${Math.floor(num(row.sleep_min) / 60)}h ${pad(Math.round(num(row.sleep_min) % 60))}m`}
      sub={`Erholung: ${num(row.sleep_min) == null ? '-' : `${sleepDurationScore(num(row.sleep_min))}%`}`}
      onClick={() => (onOpenVital ? onOpenVital('sleep') : onOpenMetric('sleep'))}>
      <svg className="hh-dash-line" viewBox="0 0 260 88" preserveAspectRatio="none" role="img" aria-label="Schlafphasen">
        <defs>
          <linearGradient id="dlslp" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#6366f1" /><stop offset="40%" stopColor="#22d3ee" />
            <stop offset="70%" stopColor="#a855f7" /><stop offset="100%" stopColor="#fb923c" />
          </linearGradient>
        </defs>
        {sleepWave.length >= 2 && <>
          <polygon points={`6,86 ${sleepWave.map(p => `${p.x},${p.y}`).join(' ')} 254,86`} fill="url(#dlslp)" opacity="0.14" />
          <polyline points={sleepWave.map(p => `${p.x},${p.y}`).join(' ')} fill="none" stroke="url(#dlslp)" strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          {sleepWave.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="3" fill="#fff" opacity="0.85" />)}
        </>}
      </svg>
      <span className="hh-sleep-legend" aria-hidden="true">
        <span><i style={{ background: '#6366f1' }} />Tief</span>
        <span><i style={{ background: '#22d3ee' }} />REM</span>
        <span><i style={{ background: '#a855f7' }} />Leicht</span>
        <span><i style={{ background: '#fb923c' }} />Wach</span>
      </span>
    </ChartCard>

    <WaterGlass ml={waterMl} goalMl={waterGoalMl} onAdd={onAddWater} onRemove={onRemoveWater} onOpenDetail={onOpenWaterDetail} />

    <section className="hh-dashcard hh-chronic-card">
      <div className="hh-chronic-top">
        <button type="button" className="hh-dash-main" onClick={onOpenChronicle} aria-label="Krankentagebuch Details">
          <span className="hh-dash-head">
            <span className="hh-dash-icon" style={{ filter: 'drop-shadow(0 0 10px rgba(45,212,191,.8))' }} aria-hidden="true"><ClipboardIcon /></span>
            <span className="hh-dash-titles">
              <b>Krankentagebuch / Chronik</b>
              <small className="hh-dash-sub">{chronicText}</small>
            </span>
          </span>
        </button>
        <button type="button" className="hh-chronic-add" onClick={onOpenChronicle}>+ Symptom</button>
      </div>
      <div className="hh-chronic-actions">
        <button type="button" className="hh-chronic-act" onClick={onOpenChronicle}>Verlauf</button>
        <button type="button" className="hh-chronic-act" onClick={onOpenChronicle}>Berichte</button>
      </div>
    </section>
    <ChartCard className="hh-dash-weight" icon={<ScaleIcon />} glow="rgba(163,230,53,.8)" title="Gewicht & Waage"
      value={num(weightNow) == null ? '-' : fmt(weightNow, 1)} unit="kg"
      sub={num(weightGoal) == null ? '-' : `Ziel: ${fmt(weightGoal, 1)} kg`}
      onClick={() => onOpenMetric('weight')}>
      <WeekCheckStrip effDay={effDay} today={today}
        requiredDays={weightRequiredDays || new Set([0, 1, 2, 3, 4, 5, 6])}
        doneDays={weighedDays} />
    </ChartCard>

    <ChartCard icon="🩸" glow="rgba(248,113,133,.8)" title="SpO₂ & Vital"
      value={spo2Value == null ? '-' : fmt(spo2Value)} unit="%"
      sub={spo2Value == null ? '-' : `${spo2Value >= 95 ? 'Optimal' : spo2Value >= 90 ? 'Normal' : 'Niedrig'} · 95–100%`}
      subTone="ok"
      onClick={() => (onOpenVital ? onOpenVital('spo2') : onOpenMetric('spo2'))}
      pills={<PeriodPills mode={spo2Mode} setMode={setSpo2Mode} />}>
      <DashLine points={spo2Points} from="#2dd4bf" to="#a3e635" gid="spo2" />
    </ChartCard>

    <ChartCard icon="🩺" glow="rgba(45,212,191,.8)" title="Blutdruck"
      value={num(row.bp_sys) == null ? '-' : `${fmt(row.bp_sys)}/${fmt(row.bp_dia)}`} unit="mmHg"
      sub={num(row.bp_sys) == null ? 'Heute nicht gemessen' : `Normal · HRV ${num(row.hrv_avg) == null ? '-' : `${fmt(row.hrv_avg)} ms`}`}
      onClick={() => (onOpenVital ? onOpenVital('bp') : onOpenMetric('bp'))}
      pills={<PeriodPills mode={bpMode} setMode={setBpMode} />}>
      <WeekCheckStrip effDay={effDay} today={today}
        requiredDays={bpRequiredDays || new Set([0, 1, 2, 3, 4, 5, 6])}
        doneDays={new Set([...daily.filter(r => num(r.bp_sys) != null).map(r => r.day), ...(bpDay.length ? [effDay] : [])])} />
    </ChartCard>

    <ChartCard icon="🌡️" glow="rgba(56,189,248,.8)" title="Hauttemperatur"
      value={skinValue == null ? '-' : fmt(skinValue, 1)} unit="°C"
      sub={skinDev == null ? 'Basis in den Details' : `${skinDev >= 0 ? '+' : ''}${fmt(skinDev, 1).replace('.', ',')} °C zur 14-Tage-Basis`}
      onClick={() => (onOpenVital ? onOpenVital('skin') : onOpenMetric('skin_temp'))}
      pills={<PeriodPills mode={skinMode} setMode={setSkinMode} />}>
      <DashLine points={skinPoints} from="#38bdf8" to="#2dd4bf" gid="skin" />
    </ChartCard>


    <ChartCard icon="🪷" glow="rgba(45,212,191,.8)" title="Stress & Emotion"
      value={stressValue == null ? '-' : fmt(Math.round(stressValue))} unit=""
      sub={stressValue == null ? 'Nicht gemessen' : stressBand(stressValue)}
      subTone={stressValue != null && stressValue < 50 ? 'ok' : undefined}
      onClick={() => (onOpenVital ? onOpenVital('stress') : onOpenMetric('stress'))}
      pills={<PeriodPills mode={stressMode} setMode={setStressMode} />}>
      <span className="hh-stressscale" aria-hidden="true">
        <span className="hh-stressmark2" style={{ left: `${stressValue == null ? 0 : Math.max(0, Math.min(100, stressValue))}%` }} />
      </span>
      {row.emotion && <span className="hh-dash-sub">Emotion: {row.emotion}</span>}
      <DashLine points={stressPoints} from="#34d399" to="#f87171" gid="stress" />
    </ChartCard>

  </div>
}
