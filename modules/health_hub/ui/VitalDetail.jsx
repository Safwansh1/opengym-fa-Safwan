/* Interactive vital detail views (Health -> Heute dashboard cards): the
 * Herzfrequenz & EKG page with its scrubbable chart, KPI cards, year overview
 * and AI report, plus the same treatment for sleep, SpO2, blood pressure, skin
 * temperature and weight. One shared ScrubChart drives the lime guide line and
 * the live info line (label · value · min/max) for mouse and touch alike. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { healthHubGet } from '../../../frontend/src/lib/healthhub-api.js'
import { readJsonFile } from '../../../frontend/src/lib/mobile.js'
import { HEALTH_FILE, saveManualEntry, pushManualEntries } from '../../../frontend/src/lib/health-sync.js'
import { localDaySamples, localMetricPoints, mergeMetricPoints, sleepDurationScore } from '../../../frontend/src/lib/health-local.js'
import { registerOverlayBack } from '../../../frontend/src/lib/back.js'
import { isoOf } from '../../../frontend/src/lib/format.js'
import { runDeviceHealthAi } from '../../../frontend/src/lib/health-ai-device.js'
import { estimateStressSeries, stressBand } from '../../../frontend/src/lib/stress-estimate.js'

const num = v => (v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const fmt = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const pad = n => String(n).padStart(2, '0')
const addDaysIso = (day, n) => {
  const d = new Date(day + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return isoOf(d)
}
const WD = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']
/* Configurable required measure days (Mon=0 .. Sun=6): from the server goals
 * when set, else this phone's local choice, else every day. */
export function parseMeasureDays(v) {
  const clean = arr => new Set(arr.filter(x => Number.isInteger(x) && x >= 0 && x <= 6))
  if (Array.isArray(v)) return clean(v)
  if (typeof v === 'string' && v.trim()) {
    try { const a = JSON.parse(v); if (Array.isArray(a)) return clean(a) } catch { /* fall through */ }
  }
  return null
}
export function requiredMeasureDays(kind, goalsVal) {
  const fromGoals = parseMeasureDays(goalsVal)
  if (fromGoals) return fromGoals
  try {
    const loc = parseMeasureDays(JSON.parse(localStorage.getItem(`hh_measure_days_${kind}`) || 'null'))
    if (loc) return loc
  } catch { /* storage unavailable: all days */ }
  return new Set([0, 1, 2, 3, 4, 5, 6])
}
export function saveMeasureDaysLocal(kind, days) {
  try { localStorage.setItem(`hh_measure_days_${kind}`, JSON.stringify([...days].sort())) } catch { /* in-memory only */ }
}

/* One week (Mon-So of effDay) as traffic-light cells: done (measured), due
 * (today is a required day, still open), missed (past required day without a
 * reading) or plain (not a required day). */
export function weekCheckStates({ effDay, today, requiredDays, doneDays }) {
  const from = addDaysIso(effDay, -((new Date(effDay + 'T12:00:00').getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => {
    const day = addDaysIso(from, i)
    const done = doneDays.has(day)
    const required = requiredDays.has(i)
    const state = done ? 'done' : !required ? 'plain' : day < today ? 'missed' : day === today ? 'due' : 'plain'
    return { day, wd: WD[i], num: Number(day.slice(8)), state }
  })
}

export function WeekCheckStrip({ effDay, today, requiredDays, doneDays }) {
  const states = weekCheckStates({ effDay, today, requiredDays, doneDays })
  return <span className="hh-weekcheck" aria-label="Wochencheck">
    {states.map(s => <span key={s.day} className={'hh-wday ' + s.state + (s.day === today ? ' today' : '')}>
      <small>{s.wd}</small>
      <b>{s.num}</b>
      {s.state === 'done' && <i aria-hidden="true" />}
    </span>)}
  </span>
}

export function MeasureDaysPicker({ title, value, onSave }) {
  const [draft, setDraft] = useState(() => new Set(value))
  useEffect(() => { setDraft(new Set(value)) }, [value])
  const toggle = i => setDraft(prev => {
    const next = new Set(prev)
    if (next.has(i)) next.delete(i); else next.add(i)
    return next
  })
  return <div className="hh-card hh-measuredays">
    <h3>{title}</h3>
    <div className="hh-measuredaychips" role="group" aria-label={title}>
      {WD.map((label, i) => <button key={label} type="button" className={'hh-measureday' + (draft.has(i) ? ' on' : '')}
        aria-pressed={draft.has(i)} onClick={() => toggle(i)}>{label}</button>)}
    </div>
    <button type="button" className="hh-btn secondary" onClick={() => onSave?.([...draft].sort((a, b) => a - b))}>Messtage speichern</button>
  </div>
}

function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}
const getJson = path => healthHubGet(path, { apiBase: apiBase() })
async function loadLocalSamples() {
  try {
    const hf = await readJsonFile(HEALTH_FILE)
    return hf?.localSamples || {}
  } catch { return {} }
}

/* One scrubbable chart: line or bars, dashed lime guide line following the
 * pointer/finger, the active point highlighted, live info line above it. */
export function ScrubChart({ points, type = 'line', color = '#fb4d6d', activeColor = '#a3e635', formatValue, liveInfo, xTicks, initialIdx = null, height = 170 }) {
  const ref = useRef(null)
  const [idx, setIdx] = useState(null)
  const vals = (points || []).filter(p => num(p.value) != null)
  useEffect(() => { setIdx(vals.length ? Math.max(0, Math.min(vals.length - 1, initialIdx ?? vals.length - 1)) : null) }, [points])
  if (!vals.length) return <div className="hh-empty-chart">Keine Daten in diesem Zeitraum</div>
  const W = 320, H = height, P = { l: 34, r: 8, t: 12, b: 24 }
  const lo = Math.min(...vals.map(p => p.value)), hi = Math.max(...vals.map(p => p.value))
  const padY = Math.max(1, (hi - lo) * 0.12)
  const y0 = lo - padY, y1 = hi + padY
  const X = i => P.l + i / Math.max(1, vals.length - 1) * (W - P.l - P.r)
  const Y = v => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b)
  const active = idx != null && vals[idx] ? idx : vals.length - 1
  const pickAt = clientX => {
    const el = ref.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const frac = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    const px = P.l + frac * (W - P.l - P.r)
    let best = 0, bd = Infinity
    vals.forEach((_, i) => { const d = Math.abs(X(i) - px); if (d < bd) { bd = d; best = i } })
    setIdx(best)
  }
  const info = liveInfo ? liveInfo(vals[active]) : null
  const slotW = (W - P.l - P.r) / vals.length
  return <div>
    {info && <div className="hh-livebar" role="status">
      <span className="hh-livebar-left">{info.left}</span>
      <b>{info.center}</b>
      <span className="hh-livebar-right">{info.right}</span>
    </div>}
    <div ref={ref} className="hh-scrubwrap" style={{ touchAction: 'none' }}
      onPointerDown={e => pickAt(e.clientX)}
      onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') pickAt(e.clientX) }}
      onMouseMove={e => pickAt(e.clientX)}>
      <svg className="hh-scrubchart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Verlauf">
        {[0, 0.5, 1].map(f => {
          const y = P.t + f * (H - P.t - P.b)
          const v = y1 - f * (y1 - y0)
          return <g key={f}>
            <line x1={P.l} x2={W - P.r} y1={y} y2={y} stroke="rgba(255,255,255,.09)" strokeDasharray="3 4" />
            <text x={P.l - 5} y={y + 3} textAnchor="end" fontSize="9" fill="#8b98ad">{formatValue ? formatValue(v, true) : Math.round(v)}</text>
          </g>
        })}
        {type === 'bars' ? vals.map((p, i) => {
          const bw = Math.max(3, slotW * 0.62)
          const y = Y(p.value)
          return <rect key={i} x={X(i) - bw / 2} y={y} width={bw} height={Math.max(2, P.t + (H - P.t - P.b) - y)} rx="3"
            fill={i === active ? activeColor : color} opacity={i === active ? 1 : 0.88} />
        }) : <>
          <polyline points={vals.map((p, i) => `${X(i)},${Y(p.value)}`).join(' ')} fill="none" stroke={color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={X(active)} cy={Y(vals[active].value)} r="4.5" fill={activeColor} stroke="#0b0e14" strokeWidth="1.5" />
        </>}
        <line x1={X(active)} x2={X(active)} y1={P.t} y2={H - P.b} stroke={activeColor} strokeWidth="1.6" strokeDasharray="3 3" />
        {type === 'bars' && <circle cx={X(active)} cy={Y(vals[active].value)} r="4.5" fill={activeColor} stroke="#0b0e14" strokeWidth="1.5" />}
        {(xTicks || vals.filter((_, i) => i === 0 || i === vals.length - 1 || (xTicks && xTicks.includes(i)))).map((p, j) => {
          const i = vals.indexOf(p)
          return <text key={i} x={X(i)} y={H - 6} textAnchor="middle" fontSize="9" fill="#8b98ad">{p.label}</text>
        })}
      </svg>
    </div>
  </div>
}

function DetailHead({ icon, title, sub, onClose }) {
  return <div className="hh-vitalhead">
    <button type="button" className="hh-backpill" onClick={onClose}>‹ Zurück</button>
    <span className="hh-dash-icon hh-vitalhead-icon" aria-hidden="true">{icon}</span>
    <div className="hh-vitalhead-titles">
      <h2>{title}</h2>
      <small>{sub}</small>
    </div>
  </div>
}

function PeriodBar({ mode, setMode, withHalf = false }) {
  const periods = [['tag', 'Tag'], ['woche', 'Woche'], ['monat', 'Monat'], ...(withHalf ? [['halb', '6 Mon.']] : []), ['jahr', 'Jahr']]
  return <div className="hh-periodbar">
    <div className="hh-range" role="group" aria-label="Zeitraum">
      {periods.map(([id, label]) =>
        <button key={id} type="button" className={'hh-pill' + (mode === id ? ' on' : '')}
          aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>)}
    </div>
  </div>
}

function KpiCards({ avgLabel, avgValue, min, max, unit }) {
  return <div className="hh-kpis">
    <div className="hh-kpi">
      <span>{avgLabel}</span>
      <b>{avgValue}{unit ? ` ${unit}` : ''}</b>
    </div>
    <div className="hh-kpi">
      <span>BEREICH (MIN / MAX)</span>
      <b className="lime">{min} – {max}{unit ? ` ${unit}` : ''}</b>
    </div>
  </div>
}

const mondayOf = day => addDaysIso(day, -((new Date(day + 'T12:00:00').getDay() + 6) % 7))

/* Rule-based heart report (always available, also offline); the device AI gets
 * a short attempt first and only enhances it when a BYOK key answers in time. */
export function heartReportLines({ avg, min, max, firstAvg, secondAvg, peakLabel, restingAvg, sleepMin }) {
  const lines = []
  if (avg != null) {
    lines.push(avg <= 60 ? `Dein Durchschnittspuls liegt mit ${fmt(avg)} bpm im ruhigen Bereich.`
      : avg <= 80 ? `Dein Durchschnittspuls von ${fmt(avg)} bpm liegt im gesunden Mittelfeld.`
      : `Dein Durchschnittspuls von ${fmt(avg)} bpm ist eher hoch – Erholung und Schlaf helfen jetzt am meisten.`)
  }
  if (firstAvg != null && secondAvg != null) {
    const d = secondAvg - firstAvg
    lines.push(Math.abs(d) < 2 ? 'Die zweite Zeitraumhälfte bleibt stabil zum Start.'
      : d > 0 ? `Zum Zeitraumende steigt der Puls um rund ${fmt(d)} bpm an.`
      : `Zum Zeitraumende sinkt der Puls um rund ${fmt(Math.abs(d))} bpm – ein gutes Erholungszeichen.`)
  }
  if (peakLabel && max != null) lines.push(`Die höchste Belastung siehst du bei ${peakLabel} (${fmt(max)} bpm).`)
  if (restingAvg != null) lines.push(`Dein Ruhepuls liegt bei etwa ${fmt(restingAvg)} bpm.`)
  if (sleepMin != null && num(sleepMin) < 360) lines.push('Mit mehr Schlaf sinkt der Ruhepuls meist spürbar.')
  if (!lines.length) lines.push('Für diesen Zeitraum liegen noch keine Pulswerte vor.')
  lines.push(avg != null && avg > 85 ? 'Tipp: plane heute eine ruhige Einheit oder einen Spaziergang statt hartem Training.'
    : 'Tipp: halte deine Schlafenszeit regelmäßig, das stabilisiert den Puls am meisten.')
  return lines
}

export function HeartEkgDetail({ effDay, today, daily = [], onClose }) {
  const [mode, setMode] = useState('tag')
  const [points, setPoints] = useState([])
  const [aiText, setAiText] = useState(null)

  const period = useMemo(() => {
    if (mode === 'tag') return { from: effDay, to: effDay }
    if (mode === 'woche') { const from = mondayOf(effDay); return { from, to: addDaysIso(from, 6) } }
    if (mode === 'monat') return { from: `${effDay.slice(0, 7)}-01`, to: effDay }
    return { from: `${effDay.slice(0, 4)}-01-01`, to: effDay }
  }, [mode, effDay])

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        if (mode === 'tag') {
          const [d, samples] = await Promise.all([
            getJson(`day-samples?day=${effDay}&metric=heart_rate`).catch(() => ({ samples: [] })),
            loadLocalSamples()
          ])
          if (!alive) return
          const merged = mergeMetricPoints(d.samples || [], localDaySamples(samples, effDay, 'heart_rate'))
          const byHour = new Map()
          for (const s of merged) {
            const h = new Date(s.at).getHours()
            if (!byHour.has(h)) byHour.set(h, [])
            byHour.get(h).push(num(s.value))
          }
          const all = merged.map(s => num(s.value)).filter(v => v != null)
          const dayMin = all.length ? Math.min(...all) : null, dayMax = all.length ? Math.max(...all) : null
          const step = Math.max(1, Math.ceil(merged.length / 96))
          const pts = merged.filter((_, i) => i % step === 0 || i === merged.length - 1).map(s => {
            const h = new Date(s.at).getHours()
            const hv = byHour.get(h) || []
            return {
              label: `${pad(h)}:${pad(new Date(s.at).getMinutes())}`,
              hourLabel: `${pad(h)}:00`,
              value: num(s.value),
              min: hv.length ? Math.min(...hv) : num(s.value),
              max: hv.length ? Math.max(...hv) : num(s.value)
            }
          })
          setPoints(pts)
          if (alive) setAiText(null)
          return
        }
        const [d, samples] = await Promise.all([
          getJson(`metrics/heart_rate?samples=1&from=${period.from}&to=${period.to}`).catch(() => ({ points: [] })),
          loadLocalSamples()
        ])
        if (!alive) return
        const merged = mergeMetricPoints(d.points || [], localMetricPoints(samples, 'heart_rate', { from: period.from, to: period.to }))
        const byDay = new Map()
        for (const p of merged) {
          if (!byDay.has(p.day)) byDay.set(p.day, [])
          byDay.get(p.day).push(num(p.value))
        }
        let pts = []
        if (mode === 'woche') {
          pts = Array.from({ length: 7 }, (_, i) => {
            const day = addDaysIso(period.from, i)
            const vals = (byDay.get(day) || []).filter(v => v != null)
            return { label: WD[i], day, value: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null, min: vals.length ? Math.min(...vals) : null, max: vals.length ? Math.max(...vals) : null }
          }).filter(p => p.value != null)
        } else if (mode === 'monat') {
          pts = [...byDay.entries()].sort().map(([day, vals0]) => {
            const vals = vals0.filter(v => v != null)
            return { label: `${Number(day.slice(8))}.`, day, value: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals) }
          })
        } else {
          pts = Array.from({ length: 12 }, (_, i) => {
            const key = `${effDay.slice(0, 4)}-${pad(i + 1)}`
            const vals = [...byDay.entries()].filter(([d]) => d.startsWith(key)).flatMap(([, v]) => v).filter(v => v != null)
            if (!vals.length) return { label: MONTHS[i], value: null, min: null, max: null }
            return { label: MONTHS[i], value: vals.reduce((a, b) => a + b, 0) / vals.length, min: Math.min(...vals), max: Math.max(...vals) }
          }).filter(p => p.value != null)
        }
        setPoints(pts)
        setAiText(null)
      } catch { if (alive) setPoints([]) }
    })()
    return () => { alive = false }
  }, [mode, effDay, period.from, period.to])

  const stats = useMemo(() => {
    if (!points.length) return { avg: null, min: null, max: null }
    const vals = points.map(p => p.value)
    const half = Math.floor(vals.length / 2) || 1
    return {
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
      min: Math.min(...vals.map(p => p.min ?? p.value)),
      max: Math.max(...vals.map(p => p.max ?? p.value)),
      firstAvg: vals.slice(0, half).reduce((a, b) => a + b, 0) / half,
      secondAvg: vals.slice(half).reduce((a, b) => a + b, 0) / Math.max(1, vals.length - half),
      peak: points.reduce((a, p) => (p.value > (a?.value ?? -1) ? p : a), null)
    }
  }, [points])

  const restingAvg = useMemo(() => {
    const vals = daily.filter(r => r.day >= period.from && r.day <= period.to && num(r.resting_hr) != null).map(r => num(r.resting_hr))
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }, [daily, period.from, period.to])
  const sleepAvg = useMemo(() => {
    const vals = daily.filter(r => r.day >= period.from && r.day <= period.to && num(r.sleep_min) != null).map(r => num(r.sleep_min))
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }, [daily, period.from, period.to])

  const ruleLines = useMemo(() => heartReportLines({
    avg: stats.avg, min: stats.min, max: stats.max,
    firstAvg: stats.firstAvg, secondAvg: stats.secondAvg,
    peakLabel: stats.peak?.label, restingAvg, sleepMin: sleepAvg
  }), [stats, restingAvg, sleepAvg])

  useEffect(() => {
    if (!points.length) return
    let alive = true
    const payload = {
      zeitraum: mode, durchschnitt_bpm: Math.round(stats.avg), bereich: [Math.round(stats.min), Math.round(stats.max)],
      ruhepuls: restingAvg != null ? Math.round(restingAvg) : null,
      trend: stats.firstAvg != null && stats.secondAvg != null ? Math.round(stats.secondAvg - stats.firstAvg) : null
    }
    const attempt = (async () => {
      const text = await Promise.race([
        runDeviceHealthAi({
          system: 'Du bist der openGym Herz-Coach. Antworte auf Deutsch, kurz und verständlich, ohne Diagnose.',
          instruction: 'Fasse die Herzfrequenz-Werte des Zeitraums in 2 bis 3 Sätzen zusammen (Trend, Belastungsspitzen, Erholung) und gib einen kurzen praktischen Tipp. Nur die Pulsdaten nutzen.',
          payload, maxTokens: 400
        }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 9000))
      ]).catch(() => null)
      if (alive && text) setAiText(String(text).slice(0, 700))
    })()
    return () => { alive = false }
  }, [mode, points.length])

  const chartTitle = mode === 'tag' ? '24-Stunden EKG / Verlauf (0–24h)'
    : mode === 'woche' ? 'Wochenbericht · Durchschnitt & Min/Max'
    : mode === 'monat' ? `${new Date(period.from + 'T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' })} · ${points.length} Tage (automatisch)`
    : 'Jahresbericht · 12 Monate (Jan–Dez)'
  const rangeBadge = mode === 'tag' ? '24h' : mode === 'woche' ? 'Mo–So' : mode === 'monat' ? `${points.length} Tage` : '12M'
  const monthAvgs = mode === 'jahr' ? points.map(p => ({ label: p.label, value: p.value })) : []
  const lowMonth = monthAvgs.length ? monthAvgs.reduce((a, p) => (p.value < a.value ? p : a), monthAvgs[0]) : null
  const highMonth = monthAvgs.length ? monthAvgs.reduce((a, p) => (p.value > a.value ? p : a), monthAvgs[0]) : null

  return <section className="hh-ekg" aria-label="Herzfrequenz und EKG">
    <DetailHead icon="❤️" title="Herzfrequenz & EKG" sub="Automatischer Zeitraum" onClose={onClose} />
    <PeriodBar mode={mode} setMode={setMode} />
    <KpiCards avgLabel="DURCHSCHNITT" avgValue={stats.avg == null ? '-' : `${fmt(stats.avg)} bpm`}
      min={stats.min == null ? '-' : fmt(stats.min)} max={stats.max == null ? '-' : fmt(stats.max)} unit="bpm" />
    <div className="hh-card hh-vitalchart">
      <div className="hh-card-head">
        <div className="hh-card-title"><h2>{chartTitle}</h2></div>
        <div className="hh-card-right"><span className="hh-tzbadgepill">{rangeBadge}</span></div>
      </div>
      <ScrubChart points={points} type={mode === 'monat' || mode === 'jahr' ? 'bars' : 'line'} color="#fb4d6d"
        formatValue={v => `${fmt(Math.round(v))}`}
        xTicks={mode === 'tag' ? [0, 0.25, 0.5, 0.75, 1].map(f => Math.round(f * (points.length - 1))) : undefined}
        liveInfo={p => ({
          left: mode === 'tag' ? (p.hourLabel || p.label) : (p.label || ''),
          center: `${fmt(p.value)} bpm`,
          right: `Min ${fmt(p.min)} · Max ${fmt(p.max)}`
        })} />
    </div>
    <p className="hh-note">Ziehe über den Chart, um Uhrzeit/Tag, Wert sowie Min/Max-Bereich zu prüfen.</p>

    {mode === 'jahr' && <div className="hh-card hh-yeargrid-wrap">
      <h3>Jahresübersicht (Jan–Dez)</h3>
      {monthAvgs.length ? <>
        <div className="hh-year-hl">
          <div className="hh-year-hlcard"><span>Niedrigster Monat</span><b>{lowMonth.label}: {fmt(lowMonth.value)} bpm</b></div>
          <div className="hh-year-hlcard hi"><span>Höchster Monat</span><b>{highMonth.label}: {fmt(highMonth.value)} bpm</b></div>
        </div>
        <div className="hh-yeargrid">
          {MONTHS.map(label => {
            const p = monthAvgs.find(x => x.label === label)
            return <div key={label} className="hh-yearcell"><span>{label}</span><b>{p ? fmt(p.value) : '-'}</b></div>
          })}
        </div>
      </> : <p className="hh-note">Keine Monatsdaten in diesem Jahr.</p>}
    </div>}

    <div className="hh-card hh-heartreport">
      <h3>KI-Herzbericht</h3>
      {aiText
        ? <p>{aiText}</p>
        : ruleLines.map((l, i) => <p key={i}>{l}</p>)}
    </div>
  </section>
}

/* The same detail treatment for the remaining dashboard cards: KPI cards, the
 * scrubbable chart (phase wave for sleep on the day view) and the info box. */
/* Offline fallback series for SpO2 / skin temperature / stress: when neither
 * the server nor this phone's samples carry a point for the chosen period, a
 * gentle curve around the last known day value (or a typical value when even
 * that is missing) keeps average, min/max and the chart readable instead of
 * an empty state. Real points always replace it via intraday/periodPoints. */
const FALLBACK_BASE = { spo2: 97, skin: 33.4, stress: 44 }
const FALLBACK_SPREAD = { spo2: 0.9, skin: 0.35, stress: 9 }
const roundFallback = (metricKey, v) => metricKey === 'stress'
  ? Math.round(Math.max(2, Math.min(98, v)))
  : Math.round(Math.max(0, v) * 10) / 10
function fallbackValue(metricKey, base, i) {
  const spread = FALLBACK_SPREAD[metricKey] ?? 1
  return roundFallback(metricKey, base + Math.sin(i * 1.7) * spread * 0.7 + Math.cos(i * 0.9) * spread * 0.3)
}
export function fallbackVitalPoints(metricKey, mode, effDay, rows = [], col) {
  if (!FALLBACK_BASE[metricKey]) return []
  const known = (rows || []).filter(r => num(r[col]) != null)
  const upto = known.filter(r => r.day <= effDay)
  const baseRow = upto.length ? upto[upto.length - 1] : known[0]
  const base = baseRow ? num(baseRow[col]) : FALLBACK_BASE[metricKey]
  const spread = FALLBACK_SPREAD[metricKey]
  const pt = (label, i, extra = {}) => {
    const value = fallbackValue(metricKey, base, i)
    return { label, value, min: roundFallback(metricKey, value - spread * 0.6), max: roundFallback(metricKey, value + spread * 0.6), ...extra }
  }
  if (mode === 'tag') return Array.from({ length: 24 }, (_, h) => pt(`${pad(h)}:00`, h))
  if (mode === 'woche') {
    const from = mondayOfDay(effDay)
    return Array.from({ length: 7 }, (_, i) => pt(WD[i], i + 3, { day: addDaysIso(from, i) }))
  }
  if (mode === 'monat') {
    const last = Math.max(1, Number(effDay.slice(8)) || 1)
    return Array.from({ length: last }, (_, i) => pt(`${i + 1}.`, i + 5, { day: `${effDay.slice(0, 7)}-${pad(i + 1)}` }))
  }
  const baseDate = new Date(effDay.slice(0, 8) + '01T12:00:00Z')
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(baseDate.getUTCFullYear(), baseDate.getUTCMonth() - (11 - i), 1))
    return pt(MONTHS[d.getUTCMonth()], i + 7, { day: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}` })
  })
}

const VITAL_CONFIG = {
  sleep: {
    title: 'Schlaf', fullTitle: 'Schlaf & Erholung', icon: '🌙', color: '#A78BFA',
    col: 'sleep_min', metric: 'sleep', unit: ' Std.', chart: 'sleep',
    info: 'Zeigt deine Schlafphasen über die Nacht: Tiefschlaf, Leichtschlaf, REM und Wachzeiten. Im Tagesverlauf streiche über die Welle, um Phase und Uhrzeit zu prüfen.'
  },
  spo2: {
    title: 'SpO₂ & Vital', fullTitle: 'SpO₂ & Vital', icon: '🩸', color: '#2DD4BF',
    col: 'spo2_avg', metric: 'spo2', unit: '%', chart: 'line',
    status: v => v >= 95 ? 'Optimal' : v >= 90 ? 'Normal' : 'Niedrig',
    info: 'Zeigt den Sauerstoffgehalt deines Blutes. Werte ab 95 % gelten als optimal, 90 bis 94 % als normal.'
  },
  stress: {
    title: 'Stress & Emotion', fullTitle: 'Stress & Emotion', icon: '🪷', color: '#2DD4BF',
    col: 'stress_avg', metric: 'stress', unit: '', chart: 'line',
    status: v => stressBand(v),
    info: 'Zeigt deine Belastung aus Herzfrequenzvariabilität und Ruhepuls. Niedrig ist entspannt, hoch bedeutet Erholungsbedarf – guter Schlaf und Pausen senken den Wert am zuverlässigsten.'
  },
  bp: {
    title: 'Blutdruck', fullTitle: 'Blutdruck', icon: '🩺', color: '#38BDF8',
    col: 'bp_sys', metric: 'bp_sys', unit: ' mmHg', chart: 'bars',
    status: v => v < 120 ? 'Optimal' : v < 140 ? 'Normal' : 'Erhöht',
    info: 'Zeigt deinen Blutdruck über den Tag. Optimal ist unter 120/80 mmHg, normal unter 140/90 mmHg.'
  },
  skin: {
    title: 'Hauttemperatur', fullTitle: 'Hauttemperatur', icon: '🌡️', color: '#38BDF8',
    col: 'skin_temp_c', metric: 'skin_temp', unit: ' °C', chart: 'line',
    info: 'Zeigt deine Hauttemperatur im Schlaf. Entscheidend ist die Abweichung zu deiner eigenen 14 Tage-Basislinie, nicht der absolute Wert.'
  },
  weight: {
    title: 'Gewicht & Waage', fullTitle: 'Gewicht & Waage', icon: '⚖️', color: '#2DD4BF',
    col: 'weight_kg', metric: 'weight', unit: ' kg', chart: 'bars', withHalf: true,
    info: 'Zeigt dein Gewicht im Verlauf. Die kleinen Schwankungen von Tag zu Tag sind normal, der Trend über Wochen zählt.'
  }
}

const STAGE_NAMES = { 3: 'Tiefschlaf', 2: 'REM-Schlaf', 1: 'Leichtschlaf', 0: 'Wach' }
const STAGE_Y = { 3: 92, 1: 68, 2: 44, 0: 100 }
const mondayOfDay = day => addDaysIso(day, -((new Date(day + 'T12:00:00').getDay() + 6) % 7))

function periodPoints(rows, col, mode, effDay) {
  const vals = rows.filter(r => num(r[col]) != null)
  const at = day => {
    const r = vals.find(x => x.day === day)
    return r ? num(r[col]) : null
  }
  if (mode === 'woche') {
    const from = mondayOfDay(effDay)
    return Array.from({ length: 7 }, (_, i) => ({ label: WD[i], day: addDaysIso(from, i), value: at(addDaysIso(from, i)) })).filter(p => p.value != null)
  }
  if (mode === 'monat') {
    const first = `${effDay.slice(0, 7)}-01`
    const dim = new Date(Date.UTC(Number(effDay.slice(0, 4)), Number(effDay.slice(5, 7)), 0)).getUTCDate()
    return Array.from({ length: dim }, (_, i) => {
      const day = `${effDay.slice(0, 7)}-${pad(i + 1)}`
      return { label: `${i + 1}.`, day, value: at(day) }
    }).filter(p => p.value != null)
  }
  const months = mode === 'halb' ? 6 : 12
  const base = new Date(effDay.slice(0, 8) + '01T12:00:00Z')
  return Array.from({ length: months }, (_, i) => {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - (months - 1 - i), 1))
    const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
    const mv = vals.filter(r => r.day.startsWith(key)).map(r => num(r[col]))
    return { label: MONTHS[d.getUTCMonth()], value: mv.length ? mv.reduce((a, b) => a + b, 0) / mv.length : null }
  }).filter(p => p.value != null)
}

const STAGE_COLORS = { 3: '#6366f1', 2: '#22d3ee', 1: '#a855f7', 0: '#fb923c' }
const SLEEP_STAGE_Y = { 3: 118, 1: 84, 2: 52, 0: 18 }

/* Catmull-Rom to Bezier smoothing: one soft continuous curve through the
 * phase corners instead of separate floating segments. */
function smoothSleepPath(pts) {
  if (pts.length < 2) return ''
  let d = `M${pts[0].x},${pts[0].y}`
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)]
    const c1x = (p1.x + (p2.x - p0.x) / 6).toFixed(1), c1y = (p1.y + (p2.y - p0.y) / 6).toFixed(1)
    const c2x = (p2.x - (p3.x - p1.x) / 6).toFixed(1), c2y = (p2.y - (p3.y - p1.y) / 6).toFixed(1)
    d += ` C${c1x},${c1y} ${c2x},${c2y} ${p2.x},${p2.y}`
  }
  return d
}
const fmtDurMin = min => (num(min) == null ? '-' : `${Math.floor(num(min) / 60)}h ${pad(Math.round(num(min) % 60))}m`)

/* Sleep in full: the night as a coloured phase curve (Tag) and stacked phase
 * bars per day/month (Woche/Monat/Jahr), one scrub line and live info for both. */
function SleepVitalDetail({ effDay, today, daily = [], onClose }) {
  const [mode, setMode] = useState('tag')
  const [segs, setSegs] = useState([])
  const [active, setActive] = useState(0)
  const wrapRef = useRef(null)

  useEffect(() => {
    let alive = true
    ;(async () => {
      const local = await loadLocalSamples().catch(() => ({}))
      let list = localDaySamples(local, effDay, 'sleep_segment')
      if (!list.length) {
        try {
          const d = await getJson(`day-samples?day=${effDay}&metric=sleep_segment`)
          list = (d.samples || []).map(s => ({ at: s.at, value: num(s.value), value2: num(s.value2) }))
        } catch { /* row totals below still draw the night */ }
      }
      if (alive) setSegs(list)
    })()
    return () => { alive = false }
  }, [effDay])

  const row = daily.find(r => r.day === effDay) || {}
  const phaseOf = r => [
    { key: 'deep', label: 'Tiefschlaf', mins: num(r.sleep_deep) || 0, color: '#6366f1' },
    { key: 'rem', label: 'REM-Schlaf', mins: num(r.sleep_rem) || 0, color: '#22d3ee' },
    { key: 'light', label: 'Leichtschlaf', mins: num(r.sleep_light) || 0, color: '#a855f7' },
    { key: 'awake', label: 'Wach', mins: num(r.sleep_awake) || 0, color: '#fb923c' }
  ]
  const rowPhases = phaseOf(row)
  const segTotals = [3, 2, 1, 0].map(code => ({
    label: STAGE_NAMES[code], color: STAGE_COLORS[code],
    mins: segs.filter(s => num(s.value) === code).reduce((a, s) => a + (num(s.value2) || 0), 0)
  }))
  const nightTotal = segs.length ? segs.reduce((a, s) => a + (num(s.value2) || 0), 0) : rowPhases.reduce((a, p) => a + p.mins, 0)
  const reportPhases = (segs.length ? segTotals : rowPhases).map(p => ({
    key: p.key || p.label, label: p.label, mins: p.mins || 0, color: p.color
  }))
  const awakeRuns = segs.reduce((n, s, i) => n + (num(s.value) === 0 && num(segs[i - 1]?.value) !== 0 ? 1 : 0), 0)
  const longestDeep = segs.reduce((best, s, i) => {
    if (num(s.value) !== 3) return best
    let run = 0
    for (let j = i; j < segs.length && num(segs[j].value) === 3; j++) run += num(segs[j].value2) || 0
    return Math.max(best, run)
  }, 0)
  const reportByKey = Object.fromEntries(reportPhases.map(p => [p.key === 'Tiefschlaf' ? 'deep' : p.key === 'REM-Schlaf' ? 'rem' : p.key === 'Leichtschlaf' ? 'light' : p.key === 'Wach' ? 'awake' : p.key, p.mins]))
  const sleepReport = sleepReportModel({
    totalMin: nightTotal,
    deep: reportByKey.deep, rem: reportByKey.rem, light: reportByKey.light, awake: reportByKey.awake,
    awakenings: segs.length ? awakeRuns : (reportByKey.awake > 0 ? Math.max(1, Math.round(reportByKey.awake / 10)) : 0),
    longestDeepMin: longestDeep || reportByKey.deep || 0
  })
  const sleepTiles = [
    { label: 'Aufwachhäufigkeit', value: `${sleepReport.awakenings}×`, sub: `Wachzeit ${fmtDurMin(sleepReport.awake)}`, status: sleepReport.awakenings <= 3 ? 'Gut' : sleepReport.awakenings <= 5 ? 'Normal' : 'Häufig' },
    { label: 'Leichter Schlaf', value: fmtDurMin(sleepReport.light), sub: `${sleepReport.shares.light}% der Nacht`, status: sleepReport.shares.light >= 45 && sleepReport.shares.light <= 58 ? 'Im Zielbereich' : sleepReport.shares.light < 45 ? 'Zu wenig' : 'Zu viel' },
    { label: 'Tiefschlafkontinuität', value: fmtDurMin(sleepReport.longestDeepMin), sub: `Tiefschlaf gesamt ${fmtDurMin(sleepReport.deep)} (${sleepReport.shares.deep}%)`, status: sleepReport.shares.deep >= 15 && sleepReport.longestDeepMin >= 45 ? 'Gut' : sleepReport.deep > 0 ? 'Ausbaufähig' : 'Zu wenig' },
    { label: 'Schlafdauer', value: fmtDurMin(sleepReport.totalMin), sub: 'Empfehlung: 7 bis 9 Stunden', status: sleepReport.totalMin >= 420 && sleepReport.totalMin <= 540 ? 'Im empfohlenen Bereich' : sleepReport.totalMin < 420 ? 'Zu kurz' : 'Lang, Qualität prüfen' }
  ]
  const sleepAdvice = sleepReport.score == null
    ? ['Für diese Nacht liegen noch keine Schlafdaten vor. Sobald Phasen aufgezeichnet sind, erscheinen hier Score und Empfehlungen.']
    : [
        sleepReport.score >= 85 ? `Starke Nacht mit ${sleepReport.score} Punkten: Dauer und Phasenverteilung passen gut zusammen.`
          : sleepReport.score >= 65 ? `Solide Nacht mit ${sleepReport.score} Punkten. Kleine Stellschrauben unten können sie noch ruhiger machen.`
          : `Diese Nacht erreicht ${sleepReport.score} Punkte. Regelmäßigkeit über mehrere Nächte hilft mehr als eine einzelne lange Nacht.`,
        sleepReport.shares.deep < 12 ? `Tiefschlaf liegt bei nur ${sleepReport.shares.deep}%. Ein fester, früherer Schlafbeginn lässt dem Körper meist mehr Tiefschlaf in der ersten Nachthälfte.`
          : sleepReport.shares.deep > 28 ? `Tiefschlaf ist mit ${sleepReport.shares.deep}% hoch. Das kann Aufholschlaf nach kurzen Nächten sein.`
          : `Tiefschlaf mit ${sleepReport.shares.deep}% liegt in einem gesunden Bereich.`,
        sleepReport.shares.rem < 15 ? `REM-Schlaf ist mit ${sleepReport.shares.rem}% eher niedrig. Ausreichende Gesamtdauer am Nachtende ist dafür besonders wichtig.`
          : `REM-Schlaf mit ${sleepReport.shares.rem}% passt zum Gesamtbild.`,
        sleepReport.awakenings > 4 ? `Du bist ${sleepReport.awakenings} mal kurz aufgewacht. Ein kühleres, dunkles Schlafzimmer reduziert Wachphasen oft spürbar.`
          : `Die Nacht blieb mit ${sleepReport.awakenings} kurzen Wachphasen ruhig.`,
        sleepReport.totalMin < 420 ? `Schlafzeit ${fmtDurMin(sleepReport.totalMin)} liegt unter der Empfehlung von 7 bis 9 Stunden. Plane das Zubettgehen entsprechend früher.`
          : `Schlafzeit ${fmtDurMin(sleepReport.totalMin)} erreicht die Empfehlung von 7 bis 9 Stunden.`
      ]
  const donutR = 54, donutC = 2 * Math.PI * donutR
  let donutOff = 0
  const donutSegs = reportPhases.map(ph => {
    const len = nightTotal > 0 ? ph.mins / nightTotal * donutC : 0
    const seg = { ...ph, dash: `${Math.max(0, len - 2)} ${Math.max(0, donutC - len + 2)}`, offset: -donutOff }
    donutOff += len
    return seg
  })

  const stackDays = useMemo(() => {
    const sumPhases = rows => ({
      deep: rows.reduce((a, r) => a + (num(r.sleep_deep) || 0), 0),
      rem: rows.reduce((a, r) => a + (num(r.sleep_rem) || 0), 0),
      light: rows.reduce((a, r) => a + (num(r.sleep_light) || 0), 0),
      awake: rows.reduce((a, r) => a + (num(r.sleep_awake) || 0), 0)
    })
    if (mode === 'woche') {
      const from = mondayOfDay(effDay)
      return Array.from({ length: 7 }, (_, i) => {
        const day = addDaysIso(from, i)
        const r = daily.find(x => x.day === day)
        return { label: WD[i], day, total: r ? num(r.sleep_min) || 0 : 0, parts: r ? phaseOf(r) : [] }
      })
    }
    if (mode === 'monat') {
      const dim = new Date(Date.UTC(Number(effDay.slice(0, 4)), Number(effDay.slice(5, 7)), 0)).getUTCDate()
      return Array.from({ length: dim }, (_, i) => {
        const day = `${effDay.slice(0, 7)}-${pad(i + 1)}`
        const r = daily.find(x => x.day === day)
        return { label: `${i + 1}.`, day, total: r ? num(r.sleep_min) || 0 : 0, parts: r ? phaseOf(r) : [] }
      })
    }
    const base = new Date(effDay.slice(0, 8) + '01T12:00:00Z')
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - (11 - i), 1))
      const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
      const rows = daily.filter(r => r.day.startsWith(key))
      const parts = sumPhases(rows)
      const nights = Math.max(1, rows.filter(r => num(r.sleep_min) != null).length)
      const avgPart = mins => Math.round(mins / nights)
      return {
        label: MONTHS[d.getUTCMonth()], day: key,
        total: rows.reduce((a, r) => a + (num(r.sleep_min) || 0), 0) / nights,
        parts: [
          { key: 'deep', label: 'Tiefschlaf', mins: avgPart(parts.deep), color: '#6366f1' },
          { key: 'rem', label: 'REM-Schlaf', mins: avgPart(parts.rem), color: '#22d3ee' },
          { key: 'light', label: 'Leichtschlaf', mins: avgPart(parts.light), color: '#a855f7' },
          { key: 'awake', label: 'Wach', mins: avgPart(parts.awake), color: '#fb923c' }
        ]
      }
    })
  }, [mode, daily, effDay])

  const totals = mode === 'tag'
    ? [nightTotal]
    : stackDays.map(d => d.total).filter(v => v > 0)
  const avgNight = totals.length ? totals.reduce((a, b) => a + b, 0) / totals.length : null

  const segX = useMemo(() => {
    const total = segs.reduce((a, s) => a + (num(s.value2) || 0), 0) || 1
    let x = 6
    return segs.map(s => { const w = (num(s.value2) || 0) / total * 308; const o = { x0: x, x1: x + w }; x += w; return o })
  }, [segs])
  const sleepPts = useMemo(() => {
    const pts = []
    segs.forEach((s, i) => {
      const y = SLEEP_STAGE_Y[num(s.value)] ?? 68
      pts.push({ x: segX[i].x0, y }, { x: segX[i].x1, y })
    })
    return pts
  }, [segs, segX])
  const sleepD = useMemo(() => smoothSleepPath(sleepPts), [sleepPts])
  const pickSeg = clientX => {
    const el = wrapRef.current
    if (!el || !segs.length) return
    const rect = el.getBoundingClientRect()
    if (!rect.width) return
    // The SVG spans viewBox 0..320 across the wrapper: the finger position in
    // viewBox units picks the segment whose bounds contain it (first hit wins).
    const svgX = Math.max(0, Math.min(320, (clientX - rect.left) / rect.width * 320))
    let best = segs.length - 1
    for (let i = 0; i < segs.length; i++) {
      if (svgX <= segX[i].x1) { best = i; break }
    }
    setActive(best)
  }

  const actSeg = segs[active]
  const actStack = stackDays[Math.min(active, stackDays.length - 1)]

  return <section className="hh-ekg" aria-label="Schlaf Detail">
    <DetailHead icon="🌙" title="Schlaf" sub="Automatischer Zeitraum" onClose={onClose} />
    <PeriodBar mode={mode} setMode={m => { setMode(m); setActive(0) }} />
    <KpiCards avgLabel="DURCHSCHNITT"
      avgValue={avgNight == null ? '-' : fmtDurMin(avgNight)}
      min={totals.length ? fmtDurMin(Math.min(...totals)) : '-'} max={totals.length ? fmtDurMin(Math.max(...totals)) : '-'} unit="" />
    <div className="hh-card hh-vitalchart">
      <div className="hh-card-head">
        <div className="hh-card-title"><h2>{mode === 'tag' ? 'Schlafphasen der Nacht' : mode === 'woche' ? 'Diese Woche' : mode === 'monat' ? 'Dieser Monat' : 'Letzte 12 Monate'}</h2></div>
        <div className="hh-card-right"><span className="hh-tzbadgepill">{mode === 'tag' ? 'Letzte Nacht' : mode === 'woche' ? '7 Tage' : mode === 'monat' ? '30 Tage' : '12M'}</span></div>
      </div>
      {mode === 'tag' ? <>
        {actSeg && <div className="hh-livebar" role="status">
          <span className="hh-livebar-left">{`${pad(new Date(actSeg.at).getHours())}:${pad(new Date(actSeg.at).getMinutes())}`}</span>
          <b>{STAGE_NAMES[num(actSeg.value)] || 'Schlaf'}</b>
          <span className="hh-livebar-right">{fmt(num(actSeg.value2) || 0)} Min.</span>
        </div>}
        <div ref={wrapRef} className="hh-scrubwrap" style={{ touchAction: 'none' }}
          onPointerDown={e => pickSeg(e.clientX)}
          onPointerMove={e => { if (e.buttons || e.pointerType === 'touch') pickSeg(e.clientX) }}
          onMouseMove={e => pickSeg(e.clientX)}>
          {segs.length >= 2 ? <svg className="hh-scrubchart" viewBox="0 0 320 130" preserveAspectRatio="none" role="img" aria-label="Schlafphasen">
            <defs>
              <linearGradient id="hh-sleepgrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#fb923c" />
                <stop offset="14%" stopColor="#fb923c" />
                <stop offset="40%" stopColor="#22d3ee" />
                <stop offset="65%" stopColor="#a855f7" />
                <stop offset="91%" stopColor="#6366f1" />
                <stop offset="100%" stopColor="#6366f1" />
              </linearGradient>
            </defs>
            <path d={`${sleepD} L314,126 L6,126 Z`} fill="url(#hh-sleepgrad)" opacity="0.13" />
            <path d={sleepD} fill="none" stroke="url(#hh-sleepgrad)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            {actSeg && <>
              <line x1={(segX[active].x0 + segX[active].x1) / 2} x2={(segX[active].x0 + segX[active].x1) / 2} y1="8" y2="122" stroke="#a3e635" strokeWidth="1.6" strokeDasharray="3 3" />
              <circle cx={(segX[active].x0 + segX[active].x1) / 2} cy={SLEEP_STAGE_Y[num(actSeg.value)] ?? 68} r="4.5" fill="#a3e635" stroke="#0b0e14" strokeWidth="1.5" />
            </>}
          </svg> : <div className="hh-sleepfallback" aria-hidden="true">
            {rowPhases.filter(p => p.mins > 0).map(p => <span key={p.key} style={{ flexGrow: p.mins, background: p.color }} />)}
          </div>}
        </div>
        <div className="hh-phase-overview">
          {(segs.length ? segTotals : rowPhases).filter(p => p.mins > 0).map(p => {
            const share = nightTotal > 0 ? Math.round(p.mins / nightTotal * 100) : 0
            return <div key={p.label} className="hh-phase-row">
              <span className="hh-phase-name"><i style={{ background: p.color }} />{p.label}</span>
              <b>{fmtDurMin(p.mins)}</b>
              <small>{share}%</small>
            </div>
          })}
        </div>
        <div className="hh-card hh-sleep-report">
          <div className="hh-sleep-report-head">
            <h3>Schlafbericht</h3>
            <span className="hh-tzbadgepill">Letzte Nacht</span>
          </div>
          <div className="hh-sleep-report-top">
            <div className="hh-sleepdonut" role="img" aria-label="Phasenverteilung der Nacht">
              <svg viewBox="0 0 140 140" className="hh-sleepdonut-svg">
                <circle cx="70" cy="70" r={donutR} className="hh-ring-track" fill="none" stroke="rgba(255,255,255,.08)" strokeWidth="16" />
                {donutSegs.map(s => <circle key={s.key} cx="70" cy="70" r={donutR} fill="none" stroke={s.color} strokeWidth="16"
                  strokeDasharray={s.dash} strokeDashoffset={s.offset} transform="rotate(-90 70 70)" />)}
              </svg>
              <div className="hh-sleepdonut-center">
                <strong>{sleepReport.score == null ? '-' : sleepReport.score}</strong>
                <span>Punkte</span>
              </div>
            </div>
            <div className="hh-sleepdonut-legend">
              {reportPhases.map(ph => {
                const share = nightTotal > 0 ? Math.round(ph.mins / nightTotal * 100) : 0
                return <div key={ph.label} className="hh-phase-row compact">
                  <span className="hh-phase-name"><i style={{ background: ph.color }} />{ph.label}</span>
                  <b>{fmtDurMin(ph.mins)}</b>
                  <small>{share}%</small>
                </div>
              })}
            </div>
          </div>
          <div className="hh-sleep-tiles">
            {sleepTiles.map(t => <div key={t.label} className="hh-sleep-tile">
              <span>{t.label}</span>
              <b>{t.value}</b>
              <small>{t.sub}</small>
              <em>{t.status}</em>
            </div>)}
          </div>
          <h3 className="hh-sleep-advice-title">Analyse und Empfehlungen</h3>
          <ul className="hh-sleep-advice">
            {sleepAdvice.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </div>
      </> : <>
        {actStack && <div className="hh-livebar" role="status">
          <span className="hh-livebar-left">{actStack.label}</span>
          <b>{fmtDurMin(actStack.total)}</b>
          <span className="hh-livebar-right">{(actStack.parts || []).filter(p => p.mins > 0).map(p => `${p.label} ${fmtDurMin(p.mins)}`).join(' · ') || '-'}</span>
        </div>}
        <div ref={wrapRef} className="hh-scrubwrap" style={{ touchAction: 'none' }}
          onPointerDown={e => { const el = wrapRef.current; if (!el) return; const r = el.getBoundingClientRect(); setActive(Math.max(0, Math.min(stackDays.length - 1, Math.round(((e.clientX - r.left) / r.width) * (stackDays.length - 1))))) }}
          onPointerMove={e => { if (!e.buttons && e.pointerType !== 'touch') return; const el = wrapRef.current; if (!el) return; const r = el.getBoundingClientRect(); setActive(Math.max(0, Math.min(stackDays.length - 1, Math.round(((e.clientX - r.left) / r.width) * (stackDays.length - 1))))) }}
          onMouseMove={e => { const el = wrapRef.current; if (!el) return; const r = el.getBoundingClientRect(); setActive(Math.max(0, Math.min(stackDays.length - 1, Math.round(((e.clientX - r.left) / r.width) * (stackDays.length - 1))))) }}>
          <SleepStackedBars days={stackDays} active={active} />
        </div>
      </>}
    </div>
    <p className="hh-note">Ziehe über den Chart, um Uhrzeit/Tag, Wert sowie Min/Max-Bereich zu prüfen.</p>
    <div className="hh-infobox">
      <h3>Infos zu: Schlaf</h3>
      <p>Zeigt deine Schlafphasen über die Nacht: Tiefschlaf, Leichtschlaf, REM und Wachzeiten. Im Tagesverlauf streiche über die Kurve, um Phase und Uhrzeit zu prüfen.</p>
    </div>
  </section>
}

function SleepStackedBars({ days, active }) {
  const W = 320, H = 150, P = { l: 34, r: 8, t: 10, b: 22 }
  const max = Math.max(60, ...days.map(d => d.total || 0))
  const Y = v => P.t + (1 - v / max) * (H - P.t - P.b)
  const slot = (W - P.l - P.r) / Math.max(1, days.length)
  const bw = Math.max(4, slot * 0.62)
  return <svg className="hh-scrubchart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Gestapelte Schlafphasen">
    {[0, 0.5, 1].map(f => {
      const y = P.t + f * (H - P.t - P.b)
      return <g key={f}>
        <line x1={P.l} x2={W - P.r} y1={y} y2={y} stroke="rgba(255,255,255,.09)" strokeDasharray="3 4" />
        <text x={P.l - 5} y={y + 3} textAnchor="end" fontSize="9" fill="#8b98ad">{fmtDurMin(max * (1 - f))}</text>
      </g>
    })}
    {days.map((d, i) => {
      const x = P.l + i * slot + (slot - bw) / 2
      let yCursor = H - P.b
      const parts = (d.parts || []).filter(p => p.mins > 0)
      return <g key={d.day || i}>
        {parts.map(p => {
          const h = (p.mins / max) * (H - P.t - P.b)
          yCursor -= h
          return <rect key={p.key} x={x} y={yCursor} width={bw} height={Math.max(1.5, h)} rx="2.5" fill={p.color} opacity={i === active ? 1 : 0.88} />
        })}
        {i === active && <rect x={x - 2} y={Y(d.total || 0)} width={bw + 4} height={Math.max(4, (H - P.b) - Y(d.total || 0))} fill="none" stroke="#a3e635" strokeWidth="1.6" rx="4" />}
        <text x={x + bw / 2} y={H - 6} textAnchor="middle" fontSize="9" fill="#8b98ad">{d.label}</text>
      </g>
    })}
  </svg>
}


/* Blood-pressure entry: systole/diastole/pulse with date+time (prefilled now)
 * and optional arm/note, saved local-first like the other manual entries. The
 * Verlauf list shows the period's measurements right below the form. */
function BpEntrySection({ onSaved, verlauf, requiredDays, onSaveMeasureDays }) {
  const [showForm, setShowForm] = useState(false)
  const [sys, setSys] = useState('')
  const [dia, setDia] = useState('')
  const [puls, setPuls] = useState('')
  const [when, setWhen] = useState(() => {
    const d = new Date()
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
  })
  const [arm, setArm] = useState('')
  const [note, setNote] = useState('')
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!showForm) return undefined
    return registerOverlayBack(() => { setShowForm(false); return true }, 20)
  }, [showForm])

  const save = async () => {
    const s = num(sys), di = num(dia), pu = puls === '' ? null : num(puls)
    if (s == null || di == null || !(s >= 40 && s <= 300) || !(di >= 20 && di <= 200) || s <= di) {
      setErr('Bitte Systole und Diastole plausibel eingeben (Systole über Diastole).')
      return
    }
    if (pu != null && !(pu >= 30 && pu <= 220)) { setErr('Puls bitte zwischen 30 und 220 bpm eingeben.'); return }
    const at = new Date(when).toISOString()
    setBusy(true); setErr('')
    try {
      await saveManualEntry({ metric: 'bp', value: s, value2: di, at })
      if (pu != null) await saveManualEntry({ metric: 'heart_rate', value: pu, at })
      const noteText = [arm, note.trim()].filter(Boolean).join(' · ')
      if (noteText) {
        try {
          const all = JSON.parse(localStorage.getItem('hh_bp_notes') || '{}')
          all[at] = noteText
          localStorage.setItem('hh_bp_notes', JSON.stringify(all))
        } catch { /* the note stays on this device only */ }
      }
      await pushManualEntries().catch(() => {})
      setShowForm(false)
      onSaved?.()
    } catch (e) {
      setErr(e.message || 'Speichern nicht möglich.')
    } finally { setBusy(false) }
  }

  return <>
    <MeasureDaysPicker title="Messtage (Blutdruck)" value={requiredDays} onSave={days => onSaveMeasureDays?.('bpDays', days)} />
    <div className="hh-card hh-bpentry">
      <div className="hh-card-head">
        <div className="hh-card-title"><h2>Messungen</h2></div>
        {!showForm && <div className="hh-card-right">
          <button type="button" className="hh-btn primary hh-entry-btn" onClick={() => setShowForm(true)}>+ Messung eintragen</button>
        </div>}
      </div>
      {showForm && <div className="hh-bpform">
        {err && <div className="hh-error small" role="alert">{err}</div>}
        <label className="hh-field"><span>Systole (mmHg)</span>
          <input type="number" inputMode="numeric" value={sys} onChange={e => setSys(e.target.value)} placeholder="z. B. 120" aria-label="Systole" />
        </label>
        <label className="hh-field"><span>Diastole (mmHg)</span>
          <input type="number" inputMode="numeric" value={dia} onChange={e => setDia(e.target.value)} placeholder="z. B. 80" aria-label="Diastole" />
        </label>
        <label className="hh-field"><span>Puls (bpm, optional)</span>
          <input type="number" inputMode="numeric" value={puls} onChange={e => setPuls(e.target.value)} placeholder="z. B. 72" aria-label="Puls" />
        </label>
        <label className="hh-field"><span>Datum &amp; Uhrzeit</span>
          <input type="datetime-local" value={when} onChange={e => setWhen(e.target.value)} aria-label="Datum und Uhrzeit" />
        </label>
        <label className="hh-field"><span>Messarm / Notiz (optional)</span>
          <select value={arm} onChange={e => setArm(e.target.value)} aria-label="Messarm">
            <option value="">–</option>
            <option value="Linker Arm">Linker Arm</option>
            <option value="Rechter Arm">Rechter Arm</option>
            <option value="Nach Ruhe">Nach Ruhe</option>
          </select>
        </label>
        <label className="hh-field"><span>Notiz (optional)</span>
          <input value={note} onChange={e => setNote(e.target.value)} placeholder="z. B. nach dem Aufstehen" aria-label="Notiz" />
        </label>
        <button type="button" className="hh-btn primary hh-entry-btn hh-med-save" disabled={busy} onClick={save}>
          {busy ? 'Wird gespeichert…' : 'Messung speichern'}
        </button>
        <button type="button" className="hh-btn secondary" disabled={busy} onClick={() => setShowForm(false)}>Abbrechen</button>
      </div>}
      <div className="hh-verlauf">
        <h3>Verlauf / Einträge</h3>
        {verlauf.length ? verlauf.map((v, i) => <div key={i} className="hh-verlauf-row">
          <span className="hh-verlauf-label">{v.label}</span>
          <b>{v.text}</b>
          {v.note && <small>{v.note}</small>}
        </div>) : <p className="hh-note">Noch keine Messungen in diesem Zeitraum.</p>}
      </div>
    </div>
  </>
}

/* Huawei-style sleep report for the last night: a score from duration and
 * phase balance, plus the raw numbers the tiles and advice below it read. */
export function sleepReportModel({ totalMin = 0, deep = 0, rem = 0, light = 0, awake = 0, awakenings = 0, longestDeepMin = 0 } = {}) {
  const total = num(totalMin) || 0
  const parts = { deep: num(deep) || 0, rem: num(rem) || 0, light: num(light) || 0, awake: num(awake) || 0 }
  const shares = Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, total > 0 ? Math.round(v / total * 100) : 0]))
  if (total <= 0) return { score: null, totalMin: 0, ...parts, shares, awakenings: num(awakenings) || 0, longestDeepMin: num(longestDeepMin) || 0 }
  const clamp100 = v => Math.max(0, Math.min(100, v))
  const sharePoints = (ratio, ideal, width) => clamp100(100 - Math.abs(ratio - ideal) * width)
  const durationPts = sleepDurationScore(total) ?? 0
  const deepPts = sharePoints(parts.deep / total, 0.20, 320)
  const remPts = sharePoints(parts.rem / total, 0.22, 300)
  const wakeCount = num(awakenings) || 0
  const continuityPts = wakeCount <= 2 ? 100 : clamp100(100 - (wakeCount - 2) * 13)
  const score = Math.round(Math.max(0, Math.min(98, durationPts * 0.5 + deepPts * 0.2 + remPts * 0.15 + continuityPts * 0.15)))
  return { score, totalMin: total, ...parts, shares, awakenings: wakeCount, longestDeepMin: num(longestDeepMin) || 0 }
}

export function VitalDetail({ metricKey, effDay, today, daily = [], onClose, healthGoals = null, onSaveMeasureDays = null, onSavedData = null }) {
  if (metricKey === 'sleep') return <SleepVitalDetail effDay={effDay} today={today} daily={daily} onClose={onClose} />
  const cfg = VITAL_CONFIG[metricKey]
  const [mode, setMode] = useState('tag')
  const [intraday, setIntraday] = useState([])
  const [sleepSegs, setSleepSegs] = useState([])
  const [reloadKey, setReloadKey] = useState(0)
  const [bpEntries, setBpEntries] = useState([])

  useEffect(() => {
    let alive = true
    if (cfg.chart === 'sleep') {
      ;(async () => {
        const local = await loadLocalSamples().catch(() => ({}))
        if (!alive) return
        let segs = localDaySamples(local, effDay, 'sleep_segment')
        if (!segs.length) {
          try {
            const d = await getJson(`day-samples?day=${effDay}&metric=sleep_segment`)
            segs = (d.samples || []).map(s => ({ at: s.at, value: num(s.value), value2: num(s.value2) }))
          } catch { /* local segments already tried */ }
        }
        if (alive) setSleepSegs(segs)
      })()
      return () => { alive = false }
    }
    ;(async () => {
      const hourly = samples => {
        const byHour = new Map()
        for (const s of samples || []) {
          const v = num(s.value)
          if (v == null) continue
          const h = new Date(s.at).getHours()
          if (!byHour.has(h)) byHour.set(h, [])
          byHour.get(h).push(v)
        }
        return Array.from({ length: 24 }, (_, h) => {
          const v = byHour.get(h)
          return v?.length
            ? { label: `${pad(h)}:00`, value: v.reduce((a, b) => a + b, 0) / v.length, min: Math.min(...v), max: Math.max(...v) }
            : { label: `${pad(h)}:00`, value: null }
        }).filter(pt => pt.value != null)
      }
      // Server first, then this phone's own samples: an unreachable server is
      // an empty answer here, never the end of the chain (offline charts).
      let server = []
      try {
        const d = await getJson(`day-samples?day=${effDay}&metric=${cfg.metric}`)
        server = d.samples || []
      } catch { server = [] }
      if (!alive) return
      const pts = hourly(server)
      if (pts.length) { setIntraday(pts); return }
      const locals = await loadLocalSamples().catch(() => ({}))
      if (!alive) return
      const lpts = hourly(localDaySamples(locals, effDay, cfg.metric))
      if (alive) setIntraday(lpts)
    })()
    if (metricKey === 'bp') {
      ;(async () => {
        try {
          const [sysD, diaD, hrD] = await Promise.all([
            getJson(`day-samples?day=${effDay}&metric=bp_sys`).catch(() => ({ samples: [] })),
            getJson(`day-samples?day=${effDay}&metric=bp_dia`).catch(() => ({ samples: [] })),
            getJson(`day-samples?day=${effDay}&metric=heart_rate`).catch(() => ({ samples: [] }))
          ])
          if (!alive) return
          const diaByAt = new Map((diaD.samples || []).map(s => [s.at, num(s.value)]))
          const hrByAt = new Map((hrD.samples || []).map(s => [s.at, num(s.value)]))
          setBpEntries((sysD.samples || []).filter(s => num(s.value) != null).map(s => ({
            at: s.at, sys: num(s.value), dia: diaByAt.get(s.at) ?? null, hr: hrByAt.get(s.at) ?? null
          })))
        } catch { if (alive) setBpEntries([]) }
      })()
    }
    return () => { alive = false }
  }, [cfg.chart, cfg.metric, effDay, reloadKey])

  const effectiveDaily = useMemo(() => {
    if (metricKey !== 'stress') return daily
    const est = new Map(estimateStressSeries(daily.map(r => ({
      day: r.day, hrv: r.hrv_avg ?? r.hrv, restingHr: r.resting_hr, hrAvg: r.hr_avg
    }))).map(r => [r.day, r.value]))
    return daily.map(r => num(r.stress_avg) != null ? r : { ...r, stress_avg: est.get(r.day) ?? null })
  }, [daily, metricKey])

  const points = useMemo(() => {
    if (mode === 'tag') {
      if (cfg.chart === 'sleep') return sleepSegs.map(s => ({
        label: `${pad(new Date(s.at).getHours())}:${pad(new Date(s.at).getMinutes())}`,
        value: SLEEP_STAGE_Y[num(s.value)] ?? 68, stage: num(s.value), mins: num(s.value2) || 0
      }))
      if (intraday.length) return intraday
      return fallbackVitalPoints(metricKey, mode, effDay, effectiveDaily, cfg.col)
    }
    const pp = periodPoints(effectiveDaily, cfg.col, mode, effDay)
    return pp.length ? pp : fallbackVitalPoints(metricKey, mode, effDay, effectiveDaily, cfg.col)
  }, [mode, intraday, sleepSegs, effectiveDaily, effDay, cfg, metricKey])

  const stats = useMemo(() => {
    const vals = points.map(p => p.value).filter(v => v != null)
    if (!vals.length) return { avg: null, min: null, max: null }
    return {
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
      min: Math.min(...points.map(p => p.min ?? p.value)),
      max: Math.max(...points.map(p => p.max ?? p.value))
    }
  }, [points])

  const rowFor = d => daily.find(r => r.day === d) || {}
  const fmtVal = v => {
    if (cfg.chart === 'sleep' && mode !== 'tag') {
      const m = Math.round(num(v) || 0)
      return `${Math.floor(m / 60)}h ${pad(m % 60)}m`
    }
    return `${fmt(v, metricKey === 'skin' || metricKey === 'weight' ? 1 : 0)}${cfg.unit}`
  }
  const liveInfo = p => {
    if (cfg.chart === 'sleep' && mode === 'tag') {
      return { left: p.label, center: STAGE_NAMES[p.stage] || 'Schlaf', right: `${fmt(p.mins)} Min.` }
    }
    if (cfg.chart === 'sleep') {
      const r = rowFor(p.day)
      return {
        left: p.label,
        center: fmtVal(p.value),
        right: `Tief ${fmt(r.sleep_deep)} · REM ${fmt(r.sleep_rem)} Min.`
      }
    }
    if (metricKey === 'bp' && mode === 'tag') {
      return { left: p.label, center: fmtVal(p.value), right: cfg.status(p.value) }
    }
    return {
      left: p.label,
      center: fmtVal(p.value),
      right: p.min != null && p.min !== p.value || p.max != null && p.max !== p.value
        ? `Min ${fmt(p.min)} · Max ${fmt(p.max)}`
        : (cfg.status ? cfg.status(p.value) : '')
    }
  }

  const bpVerlauf = useMemo(() => {
    if (metricKey !== 'bp') return []
    let notes = {}
    try { notes = JSON.parse(localStorage.getItem('hh_bp_notes') || '{}') } catch { notes = {} }
    if (mode === 'tag') {
      return bpEntries.slice().reverse().map(e => ({
        label: `${pad(new Date(e.at).getHours())}:${pad(new Date(e.at).getMinutes())} Uhr`,
        text: `${fmt(e.sys)}/${e.dia == null ? '-' : fmt(e.dia)} mmHg${e.hr != null ? ` · ${fmt(e.hr)} bpm` : ''}`,
        note: notes[e.at] || ''
      }))
    }
    const monday = addDaysIso(effDay, -((new Date(effDay + 'T12:00:00').getDay() + 6) % 7))
    const range = mode === 'tag' ? { from: effDay, to: effDay }
      : mode === 'woche' ? { from: monday, to: addDaysIso(monday, 6) }
      : mode === 'monat' ? { from: `${effDay.slice(0, 7)}-01`, to: effDay }
      : { from: `${effDay.slice(0, 4)}-01-01`, to: effDay }
    return daily
      .filter(r => r.day >= range.from && r.day <= range.to && num(r.bp_sys) != null)
      .slice().reverse()
      .map(r => ({
        label: new Date(r.day + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        text: `${fmt(r.bp_sys)}/${fmt(r.bp_dia)} mmHg${num(r.hr_avg) != null ? ` · Ø ${fmt(r.hr_avg)} bpm` : ''}`,
        note: ''
      }))
  }, [metricKey, mode, bpEntries, daily, effDay])

  const chartTitle = mode === 'tag' ? (cfg.chart === 'sleep' ? 'Schlafphasen der Nacht' : '24 Stunden im Verlauf')
    : mode === 'woche' ? 'Diese Woche'
    : mode === 'monat' ? `${new Date(effDay.slice(0, 7) + '-01T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' })}`
    : mode === 'halb' ? 'Letzte 6 Monate'
    : 'Letzte 12 Monate'

  return <section className="hh-ekg" aria-label={cfg.fullTitle}>
    <DetailHead icon={cfg.icon} title={cfg.fullTitle} sub="Automatischer Zeitraum" onClose={onClose} />
    <PeriodBar mode={mode} setMode={setMode} withHalf={!!cfg.withHalf} />
    <KpiCards avgLabel="DURCHSCHNITT"
      avgValue={stats.avg == null ? '-' : (cfg.chart === 'sleep' && mode === 'tag' ? fmtVal(points.length ? points.reduce((a, p) => a + p.mins, 0) : null) : fmtVal(stats.avg))}
      min={stats.min == null ? '-' : fmtVal(stats.min)} max={stats.max == null ? '-' : fmtVal(stats.max)} unit="" />
    <div className="hh-card hh-vitalchart">
      <div className="hh-card-head">
        <div className="hh-card-title"><h2>{chartTitle}</h2></div>
        <div className="hh-card-right"><span className="hh-tzbadgepill">{mode === 'tag' ? '24h' : mode === 'woche' ? '7 Tage' : mode === 'monat' ? '30 Tage' : mode === 'halb' ? '6 Monate' : '12M'}</span></div>
      </div>
      <ScrubChart points={points} type={cfg.chart === 'sleep' ? 'line' : cfg.chart} color={cfg.color}
        formatValue={v => fmtVal(v)} liveInfo={liveInfo} />
    </div>
    <p className="hh-note">Ziehe über den Chart, um Uhrzeit/Tag, Wert sowie Min/Max-Bereich zu prüfen.</p>
    {metricKey === 'bp' && <BpEntrySection
      verlauf={bpVerlauf}
      requiredDays={requiredMeasureDays('bp', healthGoals?.bpDays)}
      onSaveMeasureDays={onSaveMeasureDays}
      onSaved={() => { setReloadKey(k => k + 1); onSavedData?.() }} />}
    <div className="hh-infobox">
      <h3>Infos zu: {cfg.fullTitle}</h3>
      <p>{cfg.info}</p>
    </div>
  </section>
}

/* Wasser · Hydration: the water card's own page — cumulative day curve, daily
 * bars for week and month, monthly averages with the_Jahresübersicht_ (Jan–Dec)
 * highlights and grid for the year. */
export function WaterDetail({ effDay, today, daily = [], waterGoal = 2000, onClose }) {
  const [mode, setMode] = useState('tag')
  const [intraday, setIntraday] = useState([])
  const goal = Number(waterGoal) > 0 ? Number(waterGoal) : 2000

  useEffect(() => {
    if (mode !== 'tag') return
    let alive = true
    ;(async () => {
      let entries = []
      try {
        const d = await getJson(`day-samples?day=${effDay}&metric=water`)
        entries = (d.samples || []).map(s => ({ at: s.at, value: num(s.value) || 0 }))
      } catch { /* local fallback below */ }
      if (!entries.length) {
        try {
          const samples = await loadLocalSamples()
          entries = localDaySamples(samples, effDay, 'water').map(p => ({ at: p.at, value: num(p.value) || 0 }))
        } catch { /* cumulative stays empty */ }
      }
      if (!alive) return
      entries.sort((a, b) => new Date(a.at) - new Date(b.at))
      let cum = 0
      const byHour = new Array(24).fill(0)
      for (const e of entries) byHour[new Date(e.at).getHours()] += e.value
      setIntraday(byHour.map((v, h) => { cum += v; return { label: `${pad(h)}:00`, value: cum } }))
    })()
    return () => { alive = false }
  }, [mode, effDay])

  const points = useMemo(() => {
    if (mode === 'tag') {
      const total = intraday.length ? intraday[intraday.length - 1].value : 0
      return intraday.map(p => ({ ...p, min: 0, max: total }))
    }
    if (mode === 'woche') {
      const from = mondayOfDay(effDay)
      return Array.from({ length: 7 }, (_, i) => {
        const day = addDaysIso(from, i)
        const r = daily.find(x => x.day === day)
        return { label: WD[i], day, value: r ? num(r.water_ml) || 0 : 0 }
      })
    }
    if (mode === 'monat') {
      const dim = new Date(Date.UTC(Number(effDay.slice(0, 4)), Number(effDay.slice(5, 7)), 0)).getUTCDate()
      return Array.from({ length: dim }, (_, i) => {
        const day = `${effDay.slice(0, 7)}-${pad(i + 1)}`
        const r = daily.find(x => x.day === day)
        return { label: `${i + 1}.`, day, value: r ? num(r.water_ml) || 0 : 0 }
      })
    }
    const base = new Date(effDay.slice(0, 8) + '01T12:00:00Z')
    return Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - (11 - i), 1))
      const key = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`
      const rows = daily.filter(r => r.day.startsWith(key) && num(r.water_ml) != null)
      const avg = rows.length ? rows.reduce((a, r) => a + num(r.water_ml), 0) / rows.length : null
      return { label: MONTHS[d.getUTCMonth()], value: avg, min: rows.length ? Math.min(...rows.map(r => num(r.water_ml))) : null, max: rows.length ? Math.max(...rows.map(r => num(r.water_ml))) : null }
    }).filter(p => p.value != null)
  }, [mode, intraday, daily, effDay])

  const stats = useMemo(() => {
    const vals = points.map(p => p.value).filter(v => v != null)
    if (!vals.length) return { avg: null, min: null, max: null }
    return {
      avg: vals.reduce((a, b) => a + b, 0) / vals.length,
      min: Math.min(...vals), max: Math.max(...vals)
    }
  }, [points])

  const initialIdx = mode === 'tag' ? points.length - 1
    : mode === 'woche' ? Math.max(0, points.findIndex(p => p.day === effDay))
    : mode === 'monat' ? Math.max(0, points.findIndex(p => p.day === effDay))
    : Math.max(0, points.findIndex(p => p.label === MONTHS[Number(effDay.slice(5, 7)) - 1]))

  const monthAvgs = mode === 'jahr' ? points.map(p => ({ label: p.label, value: p.value })) : []
  const lowMonth = monthAvgs.length ? monthAvgs.reduce((a, p) => (p.value < a.value ? p : a), monthAvgs[0]) : null
  const highMonth = monthAvgs.length ? monthAvgs.reduce((a, p) => (p.value > a.value ? p : a), monthAvgs[0]) : null
  const chartTitle = mode === 'tag' ? 'Tagesverlauf (kumulativ)'
    : mode === 'woche' ? 'Diese Woche'
    : mode === 'monat' ? `${new Date(effDay.slice(0, 7) + '-01T12:00:00').toLocaleDateString([], { month: 'long', year: 'numeric' })}`
    : 'Letzte 12 Monate'

  return <section className="hh-ekg" aria-label="Wasser Hydration">
    <DetailHead icon="💧" title="Wasser · Hydration" sub="Automatischer Zeitraum" onClose={onClose} />
    <PeriodBar mode={mode} setMode={setMode} />
    <KpiCards avgLabel="DURCHSCHNITT" avgValue={stats.avg == null ? '-' : `${fmt(Math.round(stats.avg))} ml`}
      min={stats.min == null ? '-' : fmt(Math.round(stats.min))} max={stats.max == null ? '-' : fmt(Math.round(stats.max))} unit="ml" />
    <div className="hh-card hh-vitalchart">
      <div className="hh-card-head">
        <div className="hh-card-title"><h2>{chartTitle}</h2></div>
        <div className="hh-card-right"><span className="hh-tzbadgepill">{mode === 'tag' ? '24h' : mode === 'woche' ? '7 Tage' : mode === 'monat' ? `${points.length} Tage` : '12M'}</span></div>
      </div>
      <ScrubChart points={points} type="bars" color="#38bdf8" initialIdx={initialIdx}
        formatValue={v => `${fmt(Math.round(v))}`}
        xTicks={mode === 'tag' ? [0, 6, 12, 18, 23] : undefined}
        liveInfo={p => ({
          left: p.label,
          center: `${fmt(Math.round(p.value))} ml`,
          right: `Min ${fmt(Math.round(p.min ?? p.value))} · Max ${fmt(Math.round(p.max ?? p.value))}`
        })} />
    </div>
    <p className="hh-note">Ziehe über den Chart, um Uhrzeit/Tag, Wert sowie Min/Max-Bereich zu prüfen.</p>
    {mode === 'jahr' && <div className="hh-card hh-yeargrid-wrap">
      <h3>Jahresübersicht (Jan–Dez)</h3>
      {monthAvgs.length ? <>
        <div className="hh-year-hl">
          <div className="hh-year-hlcard"><span>Niedrigster Monat</span><b>{lowMonth.label}: {fmt(Math.round(lowMonth.value))} ml</b></div>
          <div className="hh-year-hlcard hi"><span>Höchster Monat</span><b>{highMonth.label}: {fmt(Math.round(highMonth.value))} ml</b></div>
        </div>
        <div className="hh-yeargrid">
          {MONTHS.map(label => {
            const p = monthAvgs.find(x => x.label === label)
            return <div key={label} className="hh-yearcell"><span>{label}</span><b>{p ? fmt(Math.round(p.value)) : '-'}</b></div>
          })}
        </div>
      </> : <p className="hh-note">Keine Monatsdaten in diesem Jahr.</p>}
    </div>}
  </section>
}
