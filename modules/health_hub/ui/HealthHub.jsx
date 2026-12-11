/* Health Hub: the screen behind /health-hub. It is a route in the existing openGym app on
 * purpose: the PWA's service worker, theme and session come for free, and on the phone a reload
 * is the whole update. The code itself stays in modules/health_hub so the core only carries one
 * lazy route and one menu row.
 *
 * All data comes from the module's own API under /health-hub/api. Nothing here writes to the
 * openGym store or the core document; strength workouts are shown read only. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../../frontend/src/store/useStore.js'
import { AvatarSection } from '../../../frontend/src/components/Avatar.jsx'
import './health-hub.css'

function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}

async function getJson(path) {
  const res = await fetch(apiBase() + '/health-hub/api/' + path, {
    credentials: 'include', headers: { accept: 'application/json' }
  })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
  return body
}

async function sendJson(path, method, body) {
  const res = await fetch(apiBase() + '/health-hub/api/' + path, {
    method, credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

const todayISO = () => new Date().toISOString().slice(0, 10)
const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const fmt = (v, digits = 0) => (num(v) == null ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const fmtDur = min => {
  const n = num(min)
  if (n == null) return '-'
  const h = Math.floor(n / 60), m = Math.round(n % 60)
  return h > 0 ? `${h}h ${m}m` : `${m}m`
}
const fmtClock = s => {
  const n = num(s)
  if (n == null) return '-'
  const h = Math.floor(n / 3600), m = Math.floor((n % 3600) / 60), sec = Math.round(n % 60)
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`
}
const dayLabel = d => {
  if (!d) return ''
  return new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })
}
const timeLabel = iso => (iso ? new Date(iso).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '')
const toneOfScore = n => (n == null ? 'muted' : n >= 80 ? 'good' : n >= 60 ? 'ok' : n >= 40 ? 'warn' : 'bad')

/* Only the main views live in the top tab bar. Everything settings-shaped —
 * profile, breathing studio, connections, backup — is bundled in the account
 * view behind the bottom Konto tab (/health-hub/account). */
const TABS = [
  ['today', 'Today'], ['trends', 'Trends'], ['breathing', 'Breathing'], ['goal', 'Goal'], ['activities', 'Activities'], ['data', 'Data']
]

/* The daily-goal denominator for the steps tile. The module has no per-user steps
 * goal of its own, so the Huawei-style 10,000 default is shown as the reference. */
const STEPS_GOAL = 10000

function Tabs({ value, onChange }) {
  return <div className="hh-tabs" role="tablist" aria-label="Health Hub">
    {TABS.map(([id, label]) => (
      <button key={id} type="button" role="tab" aria-selected={value === id}
        className={'hh-tab' + (value === id ? ' on' : '')} onClick={() => onChange(id)}>
        {label}
      </button>
    ))}
  </div>
}

function Card({ title, sub, right, children, className = '' }) {
  return <section className={'hh-card ' + className}>
    {(title || right) && <div className="hh-card-head">
      <div className="hh-card-title">
        <h2>{title}</h2>
        {sub && <div className="hh-sub">{sub}</div>}
      </div>
      {right && <div className="hh-card-right">{right}</div>}
    </div>}
    {children}
  </section>
}

function Stat({ label, value, unit, sub, tone }) {
  return <div className={'hh-stat' + (tone ? ' ' + tone : '')}>
    <div className="hh-stat-label">{label}</div>
    <div className="hh-stat-value">{value}<span>{unit}</span></div>
    {sub && <div className="hh-stat-sub">{sub}</div>}
  </div>
}

function Bar({ value, max = 100, color = 'var(--acc)' }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (Number(value) / max) * 100)) : 0
  return <div className="hh-bar"><span style={{ width: pct + '%', background: color }} /></div>
}

function Ring({ score }) {
  const n = num(score)
  const r = 34, c = 2 * Math.PI * r
  const pct = n == null ? 0 : Math.max(0, Math.min(100, n))
  const tone = toneOfScore(n)
  const color = tone === 'good' ? 'var(--green)' : tone === 'ok' ? 'var(--blue)'
    : tone === 'warn' ? 'var(--orange)' : tone === 'bad' ? 'var(--red)' : 'var(--label-3)'
  return <div className={'hh-ring ' + tone} role="img" aria-label={n == null ? 'No recovery score' : `Recovery ${n} of 100`}>
    <svg viewBox="0 0 80 80">
      <circle cx="40" cy="40" r={r} className="hh-ring-bg" />
      <circle cx="40" cy="40" r={r} className="hh-ring-fg" stroke={color}
        strokeDasharray={`${c * pct / 100} ${c}`} transform="rotate(-90 40 40)" />
    </svg>
    <div className="hh-ring-text"><strong>{n == null ? '-' : n}</strong><span>/100</span></div>
  </div>
}

function Spark({ points, color = 'var(--acc)', height = 44 }) {
  const vals = points.map(p => num(p.value)).filter(v => v != null)
  if (vals.length < 2) return <div className="hh-empty-chart">Not enough points yet</div>
  const min = Math.min(...vals), max = Math.max(...vals)
  const span = max - min || 1
  const w = 100
  const coords = vals.map((v, i) => {
    const x = (i / (vals.length - 1)) * w
    const y = height - 4 - ((v - min) / span) * (height - 8)
    return `${x},${y}`
  })
  return <svg className="hh-spark" viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" role="img"
    aria-label={`${points.length} points from ${fmt(min, 1)} to ${fmt(max, 1)}`}>
    <polyline points={coords.join(' ')} fill="none" stroke={color} strokeWidth="1.6"
      vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
  </svg>
}

function TrendRow({ metric, daily, onSelect }) {
  const points = daily.map(d => ({ day: d.day, value: d[metric.key] })).filter(p => num(p.value) != null)
  const vals = points.map(p => num(p.value))
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  const last = vals.length ? vals[vals.length - 1] : null
  return <button type="button" className="hh-trendbtn" onClick={onSelect} aria-label={`${metric.label} details`}>
    <span className="hh-trend-head">
      <span>{metric.label}</span>
      <span className="hh-trend-val">{last == null ? '-' : fmt(last, metric.digits)}<small>{metric.unit}</small></span>
    </span>
    <Spark points={points} color={metric.color} />
    <span className="hh-trend-foot">avg {avg == null ? '-' : fmt(avg, metric.digits)}{metric.unit} · {points.length} days</span>
  </button>
}

/* Everything a tile and its detail view need about one metric: the daily_metrics
 * column, display shape, tile colour/icon, and which manual-entry metric (if any)
 * feeds it. `manual` is the key the manual sheet posts to /manual. */
const METRIC_META = {
  sleep: { label: 'Sleep', col: 'sleep_min', unit: ' min', digits: 0, color: 'var(--blue)', icon: '🌙' },
  steps: { label: 'Steps', col: 'steps', unit: '', digits: 0, color: 'var(--green)', icon: '👣' },
  heart_rate: { label: 'Pulse', col: 'hr_avg', unit: ' bpm', digits: 0, color: 'var(--red)', icon: '❤️' },
  spo2: { label: 'SpO2', col: 'spo2_avg', unit: ' %', digits: 0, color: 'var(--teal)', icon: '🫁' },
  weight: { label: 'Weight', col: 'weight_kg', unit: ' kg', digits: 1, color: 'var(--purple)', icon: '⚖️', manual: 'weight' },
  bp: { label: 'Blood pressure', col: 'bp_sys', unit: ' mmHg', digits: 0, color: 'var(--orange)', icon: '🩺', manual: 'bp' },
  skin_temp: { label: 'Skin temperature', col: 'skin_temp_c', unit: ' °C', digits: 1, color: 'var(--teal)', icon: '🌡️', manual: 'skin_temp' },
  stress: { label: 'Stress', col: 'stress_avg', unit: '', digits: 0, color: 'var(--orange)', icon: '🧘', manual: 'stress' },
  glucose: { label: 'Blood glucose', col: 'glucose', unit: ' mmol/L', digits: 1, color: 'var(--orange)', icon: '🍬', manual: 'glucose' },
  respiration: { label: 'Respiration', col: 'respiration', unit: ' /min', digits: 0, color: 'var(--teal)', icon: '🌬️', manual: 'respiration' },
  water: { label: 'Water', col: 'water_ml', unit: ' ml', digits: 0, color: 'var(--blue)', icon: '💧', manual: 'water' },
  resting_hr: { label: 'Resting pulse', col: 'resting_hr', unit: ' bpm', digits: 0, color: 'var(--red)', icon: '💓', manual: 'resting_hr' }
}

const MANUAL_OPTIONS = [
  ['weight', 'Weight (kg)'],
  ['bp', 'Blood pressure (mmHg)'],
  ['skin_temp', 'Skin temperature (°C)'],
  ['stress', 'Stress (0-100)'],
  ['glucose', 'Blood glucose (mmol/L)'],
  ['respiration', 'Respiration (/min)'],
  ['water', 'Water (ml)'],
  ['resting_hr', 'Resting pulse (bpm)']
]

/* The sleep-phase strip: deep, light, REM and awake as shares of the night. */
function SleepPhaseBar({ row }) {
  const parts = [
    ['Deep', row?.sleep_deep, 'var(--blue)'],
    ['Light', row?.sleep_light, 'var(--teal)'],
    ['REM', row?.sleep_rem, 'var(--purple)'],
    ['Awake', row?.sleep_awake, 'var(--label-3)']
  ].filter(([, v]) => num(v) > 0)
  const total = parts.reduce((sum, [, v]) => sum + num(v), 0)
  if (!total) return null
  return <>
    <span className="hh-phasebar" aria-hidden="true">
      {parts.map(([label, v, color]) =>
        <span key={label} title={`${label} ${fmtDur(v)}`} style={{ width: `${(num(v) / total) * 100}%`, background: color }} />)}
    </span>
    <span className="hh-phase-legend">
      {parts.map(([label, v]) => <span key={label}>{label} {fmtDur(v)}</span>)}
    </span>
  </>
}

function Tile({ metaKey, value, sub, children, onClick }) {
  const meta = METRIC_META[metaKey]
  const style = { background: `color-mix(in srgb, ${meta.color} 16%, transparent)` }
  return <button type="button" className="hh-tile" onClick={onClick} aria-label={`${meta.label} details`}>
    <span className="hh-tile-head">
      <span className="hh-badge" style={style} aria-hidden="true">{meta.icon}</span>
      <span className="hh-tile-label">{meta.label}</span>
      <span className="hh-tile-go" aria-hidden="true">›</span>
    </span>
    <span className="hh-tile-value">{value}</span>
    {sub && <span className="hh-tile-sub">{sub}</span>}
    {children}
  </button>
}

/* "+ Wert eintragen": a reading the sync cannot deliver (weight scale, blood
 * pressure cuff, skin temperature, ...), stored through POST /manual as source
 * 'manual'. Numbers accept the comma decimal ("28,9") German keyboards produce. */
function ManualEntry({ initialMetric = 'weight', defaultDay, onClose, onSaved }) {
  const [metric, setMetric] = useState(MANUAL_OPTIONS.some(([id]) => id === initialMetric) ? initialMetric : 'weight')
  const [value, setValue] = useState('')
  const [value2, setValue2] = useState('')
  const [day, setDay] = useState(defaultDay || todayISO())
  const [time, setTime] = useState(() => {
    const d = new Date()
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  })
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const parseNum = v => {
    const n = Number(String(v).trim().replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }
  const submit = async () => {
    setMsg('')
    const v = parseNum(value)
    if (v == null) { setMsg('Please enter a number.'); return }
    const body = { metric, value: v, day, time }
    if (metric === 'bp') {
      const d = parseNum(value2)
      if (d == null) { setMsg('Please enter systolic and diastolic values.'); return }
      body.value2 = d
    }
    setBusy(true)
    try {
      await sendJson('manual', 'POST', body)
      onSaved(metric)
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy(false)
    }
  }
  const placeholder = metric === 'weight' ? '116,2' : metric === 'skin_temp' ? '28,9' : metric === 'bp' ? '120' : ''
  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet" role="dialog" aria-modal="true" aria-label="+ Wert eintragen" onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>+ Wert eintragen</h2>
        <button type="button" className="hh-link" onClick={onClose}>Cancel</button>
      </div>
      <p className="hh-note">For values Health Sync does not deliver. Manual entries are kept at later syncs and show on the tiles right away.</p>
      <label className="hh-field"><span>Metric</span>
        <select value={metric} onChange={e => setMetric(e.target.value)}>
          {MANUAL_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      {metric === 'bp' ? <>
        <label className="hh-field"><span>Systolic (mmHg)</span>
          <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder="120" />
        </label>
        <label className="hh-field"><span>Diastolic (mmHg)</span>
          <input inputMode="decimal" value={value2} onChange={e => setValue2(e.target.value)} placeholder="80" />
        </label>
      </> : <label className="hh-field"><span>Value</span>
        <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} />
      </label>}
      <div className="hh-form-row">
        <label className="hh-field"><span>Day</span>
          <input type="date" value={day} onChange={e => setDay(e.target.value)} />
        </label>
        <label className="hh-field"><span>Time</span>
          <input type="time" value={time} onChange={e => setTime(e.target.value)} />
        </label>
      </div>
      {msg && <div className="hh-error small" role="alert">{msg}</div>}
      <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
        {busy ? 'Saving…' : 'Save value'}
      </button>
    </div>
  </div>
}

/* One metric in full: today's (or latest) value, the range chart and its stats,
 * the sleep phases for sleep, and the manual-entry shortcut where the sync may
 * not deliver the reading. */
function MetricDetail({ metricKey, overview, today, onBack, onManual }) {
  const meta = METRIC_META[metricKey]
  if (!meta) return null
  const daily = overview?.daily || []
  const points = daily.map(d => ({ day: d.day, value: d[meta.col] })).filter(p => num(p.value) != null)
  const vals = points.map(p => num(p.value))
  const todayRow = daily.find(d => d.day === today) || {}
  const latestRow = [...daily].reverse().find(d => num(d[meta.col]) != null)
  const isToday = num(todayRow[meta.col]) != null
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  const style = { background: `color-mix(in srgb, ${meta.color} 16%, transparent)` }
  const big = metricKey === 'bp'
    ? (latestRow ? `${fmt(latestRow.bp_sys)}/${fmt(latestRow.bp_dia)}` : '-')
    : metricKey === 'sleep'
      ? (num(todayRow.sleep_min) != null ? fmtDur(todayRow.sleep_min) : num(latestRow?.sleep_min) != null ? fmtDur(latestRow.sleep_min) : '-')
      : `${fmt(num(todayRow[meta.col]) ?? (vals.length ? vals[vals.length - 1] : null), meta.digits)}${meta.unit}`
  return <div className="hh-detail">
    <div className="hh-sheet-head">
      <h2>{meta.label}</h2>
      <button type="button" className="hh-link" onClick={onBack}>Back</button>
    </div>
    <div className="hh-detail-big">
      <span className="hh-badge big" style={style} aria-hidden="true">{meta.icon}</span>
      <strong>{big}</strong>
      <span className="hh-stat-sub">{isToday ? 'today' : latestRow ? `latest ${dayLabel(latestRow.day)}` : 'no values yet'}</span>
    </div>
    <Spark points={points} color={meta.color} height={72} />
    <div className="hh-breakdown">
      <div><span>Average</span><b>{avg == null ? '-' : `${fmt(avg, meta.digits)}${meta.unit}`}</b></div>
      <div><span>Days with values</span><b>{vals.length}</b></div>
      {vals.length > 0 && <>
        <div><span>Lowest</span><b>{fmt(Math.min(...vals), meta.digits)}{meta.unit}</b></div>
        <div><span>Highest</span><b>{fmt(Math.max(...vals), meta.digits)}{meta.unit}</b></div>
      </>}
    </div>
    {metricKey === 'sleep' && <SleepPhaseBar row={num(todayRow.sleep_min) != null ? todayRow : latestRow} />}
    {metricKey === 'steps' && <Bar value={todayRow.steps || 0} max={STEPS_GOAL} color="var(--green)" />}
    {meta.manual && <button type="button" className="hh-btn primary hh-sheet-save" onClick={() => onManual(meta.manual)}>
      + Wert eintragen
    </button>}
  </div>
}

/* ---- Guided breathing -------------------------------------------------------
 * Presets live here in the UI (Huawei Health style catalogues); only the user's
 * own exercises and finished sessions are stored server-side. The player derives
 * everything from one elapsed-time value: phases cycle in -> hold -> out ->
 * pause, the bubble scales with the phase, and every phase change is announced
 * in German (speechSynthesis de-DE) with an optional soft tone. */

const fmtSec = v => (num(v) == null ? '-' : Number.isInteger(num(v)) ? String(num(v)) : String(num(v)).replace('.', ','))

function rhythmOf(ex) {
  return [ex.inS, ex.holdS, ex.outS, ex.pauseS].filter(v => num(v) > 0).map(fmtSec).join('-')
}

function buildPhases(ex) {
  return [
    { key: 'in', label: 'Einatmen', dur: num(ex.inS) || 0, instr: 'Atmen Sie durch die Nase ein – lassen Sie den Bauch sich dehnen' },
    { key: 'hold', label: 'Halten', dur: num(ex.holdS) || 0, instr: 'Atem halten' },
    { key: 'out', label: 'Ausatmen', dur: num(ex.outS) || 0, instr: 'Langsam durch die Nase ausatmen' },
    { key: 'pause', label: 'Pause', dur: num(ex.pauseS) || 0, instr: 'Kurz innehalten' }
  ].filter(p => p.dur > 0)
}

const PHASE_TONES = { in: 392, hold: 329.63, out: 293.66, pause: 261.63 }
const PHASE_CLIP = { in: 'inhale', hold: 'hold', out: 'exhale', pause: 'rest', done: 'done' }

/* Built-in background worlds. These are generative WebAudio pieces (no audio
 * files ship with the module), looped seamlessly by the player and previewable
 * in the Atem-Studio. Uploaded tracks are the user's own rows from the API. */
const BREATHING_MUSIC = [
  { key: 'dschungel', name: 'Dschungelgeflüster', icon: '🌿' },
  { key: 'meer', name: 'Meeresrauschen', icon: '🌊' },
  { key: 'regen', name: 'Sanfter Regen', icon: '🌧️' },
  { key: 'schalen', name: 'Tiefe Klangschalen', icon: '🔔' }
]

const BREATHING_PRESETS = [
  {
    id: 'preset-bauch', name: 'Bauchatmung', icon: 'leaf', rhythm: '4-6', short: 'Ruhig in den Bauch atmen – 4 ein, 6 aus',
    inS: 4, holdS: 0, outS: 6, pauseS: 0, defaultMinutes: 3,
    tint: '#0e2a3d', deep: '#1d3a5f', glow: '#6bb8ff',
    description: 'Eine ruhige Technik für den Alltag: Sie atmen bewusst langsam in den Bauch und verlangsamen so Herzschlag und Gedanken.',
    result: 'Kann Anspannung lösen und das Nervensystem beruhigen.',
    audience: 'Für Einsteiger und alle mit innerer Unruhe.',
    technique: 'Legen Sie eine Hand auf den Bauch. Atmen Sie 4 Sekunden durch die Nase ein und spüren Sie, wie sich der Bauch dehnt. Atmen Sie anschließend 6 Sekunden langsam aus.'
  },
  {
    id: 'preset-meditativ', name: 'Meditative Atmung', icon: 'wave', rhythm: '5-2-6', short: 'Einatmen, halten, länger ausatmen',
    inS: 5, holdS: 2, outS: 6, pauseS: 0, defaultMinutes: 3,
    tint: '#241d4d', deep: '#342a6e', glow: '#a79bff',
    description: 'Langsames Einatmen, kurzes Halten und langes Ausatmen – zur Vertiefung der Meditation.',
    result: 'Fördert Fokus und Ruhe, vor der Meditation oder dem Schlaf.',
    audience: 'Für Meditierende und alle, die abschalten möchten.',
    technique: '5 Sekunden einatmen, 2 Sekunden halten, 6 Sekunden ausatmen. Wiederholen Sie den Zyklus ohne Hast.'
  },
  {
    id: 'preset-478', name: '4-7-8-Atemtechnik', icon: 'moon', rhythm: '4-7-8', short: 'Die Einschlaf-Technik: 4 – 7 – 8',
    inS: 4, holdS: 7, outS: 8, pauseS: 0, defaultMinutes: 3,
    tint: '#3a2410', deep: '#6e3a12', glow: '#ffb26b',
    description: 'Die bekannte Einschlaf-Technik: einatmen, lange halten, doppelt so lange ausatmen.',
    result: 'Kann beim Einschlafen helfen und abendliche Unruhe senken.',
    audience: 'Für Menschen mit Einschlafschwierigkeiten.',
    technique: '4 Sekunden durch die Nase einatmen, 7 Sekunden halten und 8 Sekunden langsam durch den Mund ausatmen.'
  },
  {
    id: 'preset-box', name: 'Box-Atmung', icon: 'box', rhythm: '4-4-4-4', short: 'Vier gleiche Seiten: ein, halten, aus, halten',
    inS: 4, holdS: 4, outS: 4, pauseS: 4, defaultMinutes: 3,
    tint: '#0f2e1f', deep: '#14532d', glow: '#7fd6a8',
    description: 'Atmung in vier gleich langen Phasen, wie ein Quadrat – für Konzentration und innere Stabilität. Auch als dreidimensionale Atmung bekannt.',
    result: 'Kann Fokus und Gelassenheit vor anspruchsvollen Aufgaben stärken.',
    audience: 'Für Sportler, Vielbeschäftigte und alle unter Druck.',
    technique: '4 Sekunden einatmen, 4 Sekunden halten, 4 Sekunden ausatmen, 4 Sekunden halten – wie die vier Seiten einer Box.'
  },
  {
    id: 'preset-resonanz', name: 'Resonanzatmung', icon: 'pulse', rhythm: '5,5-5,5', short: 'Gleichmäßig wie ein Pendel: 5,5 – 5,5',
    inS: 5.5, holdS: 0, outS: 5.5, pauseS: 0, defaultMinutes: 3,
    tint: '#0b2f2c', deep: '#0f4f4a', glow: '#66d9d2',
    description: 'Ein- und Ausatmen gleich lang im Wohlfühl-Rhythmus von etwa fünfeinhalb Sekunden – ohne Pause dazwischen.',
    result: 'Kann die Herzratenvariabilität und das innere Gleichgewicht unterstützen.',
    audience: 'Für alle, die Stress abbauen und ruhig bleiben möchten.',
    technique: '5,5 Sekunden einatmen und 5,5 Sekunden ausatmen, weich und gleichmäßig, ganz ohne zu stoppen.'
  },
  {
    id: 'preset-tief', name: 'Tiefes Atmen', icon: 'wind', rhythm: '6-2-7', short: 'Tief ein, kurz halten, lang aus',
    inS: 6, holdS: 2, outS: 7, pauseS: 0, defaultMinutes: 3,
    tint: '#3d1226', deep: '#6e1f3d', glow: '#ff9dbd',
    description: 'Tiefes Atmen mit kurzem Halten – für mehr Ruhe und ein bewusstes Körpergefühl.',
    result: 'Kann die Körperwahrnehmung verbessern und Anspannung lösen.',
    audience: 'Für alle, die bewusst tief durchatmen möchten.',
    technique: '6 Sekunden tief einatmen, 2 Sekunden halten und 7 Sekunden langsam ausatmen.'
  }
]

/* Small stroke icons for the catalogue (the module ships no icon font). */
function BreathingIcon({ name, size = 26 }) {
  const paths = {
    leaf: 'M5 19C5 10 10 5 19 5c0 9-5 14-14 14Zm0 0c3-6 7-9 11-11',
    wave: 'M2 12c3-6 6-6 9 0s6 6 11 0',
    moon: 'M20 13.5A8.5 8.5 0 1 1 10.5 4a7 7 0 0 0 9.5 9.5Z',
    box: 'M4 4h16v16H4V4Zm0 5h16M9 4v16',
    pulse: 'M3 12h4l2.5-6 4 12 2.5-6H21',
    circle: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z',
    wind: 'M3 8h9a3 3 0 1 0-3-3M2 12h13a3 3 0 1 1-3 3M3 16h6a2.5 2.5 0 1 1-2.5 2.5',
    sparkles: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 15l.9 2.6 2.6.9-2.6.9L19 22l-.9-2.6-2.6-.9 2.6-.9L19 15Z'
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={paths[name] || paths.sparkles} />
  </svg>
}

const mediaUrlOf = (kind, id) => `${apiBase()}/health-hub/api/breathing-media/${kind}/${id}`

async function fileToPayload(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(new Error('could not read file'))
    reader.readAsDataURL(file)
  })
  const text = String(dataUrl)
  return { mime: file.type || 'audio/mpeg', dataBase64: text.slice(text.indexOf(',') + 1) }
}

const prefStr = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback } catch { return fallback } }
const prefNum = (key, fallback) => {
  try {
    const raw = localStorage.getItem(key)
    const n = Number(raw)
    return raw != null && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : fallback
  } catch { return fallback }
}
const storePref = (key, value) => { try { localStorage.setItem(key, String(value)) } catch {} }

function breathingNoiseBuffer(ctx) {
  const len = Math.floor(ctx.sampleRate * 2)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1
  return buf
}

/* Generative background worlds (no audio files): looped noise beds with slow
 * swells, birdsong, raindrops or singing bowls, all through one gain node the
 * player controls. Returns a stop function. */
function startBreathingMusic(key, ctx, out) {
  const timers = []
  const stops = []
  const gainNode = value => { const g = ctx.createGain(); g.gain.value = value; return g }
  const filter = (type, freq, q = 0.8) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; return f }
  const chain = nodes => {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1])
    if (nodes.length) nodes[nodes.length - 1].connect(out)
  }
  const noise = () => {
    const src = ctx.createBufferSource()
    src.buffer = breathingNoiseBuffer(ctx)
    src.loop = true
    src.start()
    stops.push(() => { try { src.stop() } catch {} })
    return src
  }
  const lfo = (freq, depth, param) => {
    const osc = ctx.createOscillator()
    osc.type = 'sine'
    osc.frequency.value = freq
    const g = gainNode(depth)
    osc.connect(g).connect(param)
    osc.start()
    stops.push(() => { try { osc.stop() } catch {} })
  }
  const every = (ms, fn) => timers.push(setInterval(fn, ms))
  try {
    if (key === 'meer') {
      const swell = gainNode(0.30)
      const tone = filter('lowpass', 420)
      chain([noise(), tone, swell])
      lfo(0.07, 0.16, swell.gain)
      lfo(0.045, 150, tone.frequency)
    } else if (key === 'regen') {
      chain([noise(), filter('lowpass', 1500, 0.5), gainNode(0.16)])
      every(650, () => {
        if (Math.random() < 0.45) return
        const t = ctx.currentTime
        const from = 1600 + Math.random() * 1700
        const osc = ctx.createOscillator()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(from, t)
        osc.frequency.exponentialRampToValueAtTime(from * 0.6, t + 0.09)
        const g = gainNode(0.045)
        osc.connect(g).connect(out)
        osc.start(t)
        osc.stop(t + 0.12)
      })
    } else if (key === 'dschungel') {
      const bed = gainNode(0.075)
      chain([noise(), filter('bandpass', 380, 1.1), bed])
      lfo(0.11, 0.035, bed.gain)
      chain([noise(), filter('highpass', 3200, 0.8), gainNode(0.014)])
      every(3400, () => {
        if (Math.random() < 0.3) return
        const t0 = ctx.currentTime
        for (const off of [0, 0.24]) {
          const base = 2200 + Math.random() * 700
          const t = t0 + off
          const osc = ctx.createOscillator()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(base, t)
          osc.frequency.exponentialRampToValueAtTime(base * 1.35, t + 0.09)
          osc.frequency.exponentialRampToValueAtTime(base * 1.08, t + 0.19)
          const g = gainNode(0.05)
          osc.connect(g).connect(out)
          osc.start(t)
          osc.stop(t + 0.22)
        }
      })
    } else {
      const freqs = [174, 220, 261.63, 349.23]
      let step = 0
      const bowl = () => {
        const f0 = freqs[step++ % freqs.length]
        const t = ctx.currentTime
        for (const [mult, amp] of [[1, 0.13], [2.74, 0.04], [5.4, 0.015]]) {
          const osc = ctx.createOscillator()
          osc.type = 'sine'
          osc.frequency.value = f0 * mult
          const g = ctx.createGain()
          g.gain.setValueAtTime(0.0001, t)
          g.gain.exponentialRampToValueAtTime(amp, t + 0.7)
          g.gain.exponentialRampToValueAtTime(0.0001, t + 8)
          osc.connect(g).connect(out)
          osc.start(t)
          osc.stop(t + 8.2)
        }
      }
      bowl()
      every(6800, bowl)
    }
  } catch {}
  return () => {
    for (const id of timers) clearInterval(id)
    for (const stop of stops) { try { stop() } catch {} }
  }
}

const breathingFromApi = row => {
  const ex = {
    id: 'custom-' + row.id, dbId: row.id, custom: true, name: row.name,
    description: row.description || '', technique: row.description || '',
    inS: row.in_s, holdS: row.hold_s, outS: row.out_s, pauseS: row.pause_s,
    defaultMinutes: row.default_minutes, icon: 'sparkles', short: '',
    tint: '#221d4d', deep: '#2e2a63', glow: '#9d8fff'
  }
  ex.rhythm = rhythmOf(ex)
  return ex
}

function DurationPicker({ value, onChange }) {
  return <div className="hh-bpills" role="group" aria-label="Duration">
    {[1, 3, 5, 10].map(m =>
      <button key={m} type="button" className={'hh-pill small' + (value === m ? ' on' : '')}
        onClick={() => onChange(m)}>{m} Min.</button>)}
  </div>
}

/* The four breath figures. All are driven by the same breathT (0 = fully out,
 * 1 = fully in) the player derives from the current phase, so switching design
 * mid-session never changes the rhythm, voice or music. */
const BREATH_DESIGNS = [
  { id: 'sphere', name: 'Atem-Sphäre (Klassik)', sub: 'Weicher Glas-Kreis', icon: 'circle' },
  { id: 'lotus', name: 'Lotus-Blüte', sub: 'Blätter öffnen & schließen', icon: 'leaf' },
  { id: 'rings', name: 'Klang-Wellen (Ringe)', sub: 'Pulsierende Lichtringe', icon: 'wave' },
  { id: 'aurora', name: 'Mond & Polarlicht', sub: 'Leuchtender Horizont', icon: 'moon' }
]

function BreathVisual({ design, breathT, exercise, children }) {
  if (design === 'lotus') {
    const open = 0.3 + 0.7 * breathT
    return <div className="hh-breath-visual">
      <svg viewBox="0 0 200 200" className="hh-breath-svg" aria-hidden="true">
        {[-52, -26, 0, 26, 52].map(a =>
          <path key={a} transform={`translate(100 160) rotate(${a * open})`}
            d="M0 0 C -24 -38 -22 -74 0 -98 C 22 -74 24 -38 0 0 Z"
            fill={exercise.glow} fillOpacity={a === 0 ? 0.75 : 0.45}
            stroke="rgba(255,255,255,.4)" strokeWidth="1.2" />)}
        <circle cx="100" cy="160" r="9" fill={exercise.glow} opacity="0.9" />
      </svg>
      <div className="hh-breath-overlay">{children}</div>
    </div>
  }
  if (design === 'rings') return <div className="hh-breath-visual">
    {[0, 1, 2, 3].map(i =>
      <span key={i} className="hh-ringwave" aria-hidden="true"
        style={{ borderColor: exercise.glow, opacity: 0.85 - i * 0.18, transform: `translate(-50%,-50%) scale(${(0.34 + 0.21 * i) * (0.82 + 0.42 * breathT)})` }} />)}
    <div className="hh-breath-overlay">{children}</div>
  </div>
  if (design === 'aurora') return <div className="hh-breath-visual">
    <svg viewBox="0 0 200 200" className="hh-breath-svg" aria-hidden="true">
      <defs>
        <linearGradient id="hh-aurora-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={exercise.glow} stopOpacity=".9" />
          <stop offset=".55" stopColor="#66d9d2" stopOpacity=".5" />
          <stop offset="1" stopColor="#a79bff" stopOpacity=".22" />
        </linearGradient>
        <radialGradient id="hh-moon-grad" cx=".38" cy=".35" r=".85">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor={exercise.glow} />
        </radialGradient>
      </defs>
      {[0, 1, 2].map(i =>
        <path key={i} transform={`translate(0 ${-3 + breathT * 5})`}
          d={`M-10 ${56 + i * 22} C 40 ${36 + i * 22}, 80 ${76 + i * 22}, 120 ${50 + i * 22} S 190 ${38 + i * 22}, 215 ${60 + i * 22} L 215 ${84 + i * 22} C 170 ${62 + i * 22}, 110 ${94 + i * 22}, 60 ${68 + i * 22} S 10 ${82 + i * 22}, -10 ${74 + i * 22} Z`}
          fill="url(#hh-aurora-grad)" opacity={0.28 + 0.16 * breathT + i * 0.07} />)}
      <circle cx="100" cy="122" r={32 + 9 * breathT} fill="url(#hh-moon-grad)" opacity="0.95" />
      <path d="M15 168 Q 100 138 185 168" stroke={exercise.glow} strokeWidth="2.5" fill="none" opacity="0.7" strokeLinecap="round" />
    </svg>
    <div className="hh-breath-overlay">{children}</div>
  </div>
  return <div className="hh-breath-bubble"
    style={{ transform: `scale(${1 + 0.45 * breathT})`, background: `radial-gradient(circle at 35% 30%, ${exercise.glow || '#8ab6ff'}, ${exercise.deep || '#33549e'})` }}>
    {children}
  </div>
}

function BreathDesignPicker({ value, onChange }) {
  return <div className="hh-designs" role="group" aria-label="Atem-Animation">
    {BREATH_DESIGNS.map(d =>
      <button key={d.id} type="button" aria-pressed={value === d.id}
        className={'hh-design' + (value === d.id ? ' on' : '')} onClick={() => onChange(d.id)}>
        <span className="hh-design-ic" aria-hidden="true"><BreathingIcon name={d.icon} size={22} /></span>
        <span className="hh-design-name">{d.name}</span>
        <span className="hh-design-sub">{d.sub}</span>
      </button>)}
  </div>
}

function BreathingPlayer({ exercise, minutes, initialDesign, onDesignChange, onClose, onFinish }) {
  const phases = useMemo(() => buildPhases(exercise), [exercise])
  const cycle = phases.reduce((sum, p) => sum + p.dur, 0)
  const target = minutes * 60
  const [stage, setStage] = useState('countdown')
  const [count, setCount] = useState(3)
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [voiceVol, setVoiceVol] = useState(() => prefNum('hh-breath-voice-vol', 0.9))
  const [musicVol, setMusicVol] = useState(() => prefNum('hh-breath-music-vol', 0.6))
  const [voiceSel, setVoiceSel] = useState(() => prefStr('hh-breath-voice-sel', 'browser'))
  const [musicSel, setMusicSel] = useState(() => prefStr('hh-breath-music-sel', 'builtin:meer'))
  const [packs, setPacks] = useState([])
  const [tracks, setTracks] = useState([])
  const [listsReady, setListsReady] = useState(false)
  const [confirmEnd, setConfirmEnd] = useState(false)
  const [design, setDesign] = useState(BREATH_DESIGNS.some(d => d.id === initialDesign) ? initialDesign : 'sphere')
  const elapsedRef = useRef(0)
  const startedAtRef = useRef(new Date().toISOString())
  const audioRef = useRef(null)
  const lastPhaseRef = useRef('')
  const finishedRef = useRef(false)
  const voiceVolRef = useRef(voiceVol)
  const musicVolRef = useRef(musicVol)
  const pausedRef = useRef(false)
  const musicGainRef = useRef(null)
  const musicStopRef = useRef(null)
  const trackRef = useRef(null)
  const voiceClipRef = useRef(null)

  const speak = useCallback(text => {
    const vol = voiceVolRef.current
    if (vol <= 0.01 || typeof window === 'undefined' || !('speechSynthesis' in window)) return
    try {
      window.speechSynthesis.cancel()
      const u = new SpeechSynthesisUtterance(text)
      u.lang = 'de-DE'
      u.rate = 0.92
      u.volume = Math.min(1, Math.max(0, vol))
      window.speechSynthesis.speak(u)
    } catch {}
  }, [])

  const tone = useCallback(freq => {
    const vol = voiceVolRef.current
    if (vol <= 0.01) return
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      if (!audioRef.current) audioRef.current = new Ctx()
      const ctx = audioRef.current
      if (ctx.state === 'suspended') ctx.resume()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.value = freq
      const t = ctx.currentTime
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.exponentialRampToValueAtTime(0.07 * vol, t + 0.15)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.9)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 1)
    } catch {}
  }, [])

  /* --- Mixer: voice (clip or browser speech) and music (generated or upload) --- */
  const ensureCtx = useCallback(() => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return null
      if (!audioRef.current) audioRef.current = new Ctx()
      const ctx = audioRef.current
      if (ctx.state === 'suspended') ctx.resume()
      if (!musicGainRef.current) {
        const gain = ctx.createGain()
        gain.gain.value = 0
        gain.connect(ctx.destination)
        musicGainRef.current = gain
      }
      return ctx
    } catch { return null }
  }, [])

  const stopVoiceClip = useCallback(() => {
    if (voiceClipRef.current) {
      try { voiceClipRef.current.pause() } catch {}
      voiceClipRef.current = null
    }
  }, [])

  const stopMusic = useCallback(() => {
    try { musicStopRef.current?.() } catch {}
    musicStopRef.current = null
    if (trackRef.current) {
      try { trackRef.current.pause() } catch {}
      trackRef.current = null
    }
  }, [])

  const applyMusicVol = useCallback(() => {
    const value = musicVolRef.current * (pausedRef.current ? 0.25 : 1)
    try {
      if (musicGainRef.current && audioRef.current) {
        musicGainRef.current.gain.setTargetAtTime(value, audioRef.current.currentTime, 0.25)
      }
    } catch {}
    if (trackRef.current) trackRef.current.volume = Math.min(1, value)
  }, [])

  const playPhaseVoice = useCallback((phaseKey, label) => {
    stopVoiceClip()
    const pack = voiceSel.startsWith('pack:')
      ? packs.find(p => 'pack:' + p.id === voiceSel) : null
    const clip = pack?.clips?.[PHASE_CLIP[phaseKey]]
    if (clip) {
      const audio = new Audio(mediaUrlOf('voice', clip.id))
      audio.volume = Math.min(1, Math.max(0, voiceVolRef.current))
      voiceClipRef.current = audio
      audio.play().catch(() => speak(label))
      return
    }
    speak(label)
  }, [packs, voiceSel, speak, stopVoiceClip])

  useEffect(() => {
    let alive = true
    Promise.all([getJson('breathing-voice-packs'), getJson('breathing-tracks')])
      .then(([p, t]) => {
        if (!alive) return
        setPacks(p.packs || [])
        setTracks(t.tracks || [])
        setListsReady(true)
      })
      .catch(() => { if (alive) setListsReady(true) })
    return () => { alive = false }
  }, [])

  useEffect(() => {
    if (!listsReady) return
    if (voiceSel.startsWith('pack:') && !packs.some(p => 'pack:' + p.id === voiceSel)) setVoiceSel('browser')
    if (musicSel.startsWith('track:') && !tracks.some(t => 'track:' + t.id === musicSel)) setMusicSel('none')
  }, [listsReady, packs, tracks, voiceSel, musicSel])

  useEffect(() => {
    if (!listsReady) return
    stopMusic()
    if (musicSel === 'none') return
    if (musicSel.startsWith('builtin:')) {
      const ctx = ensureCtx()
      if (ctx && musicGainRef.current) {
        try { musicStopRef.current = startBreathingMusic(musicSel.slice('builtin:'.length), ctx, musicGainRef.current) } catch {}
      }
    } else if (musicSel.startsWith('track:')) {
      const audio = new Audio(mediaUrlOf('tracks', musicSel.slice('track:'.length)))
      audio.loop = true
      audio.volume = Math.min(1, musicVolRef.current * (pausedRef.current ? 0.25 : 1))
      trackRef.current = audio
      audio.play().catch(() => {})
    }
    applyMusicVol()
  }, [listsReady, musicSel, ensureCtx, stopMusic, applyMusicVol])

  useEffect(() => {
    voiceVolRef.current = voiceVol
    storePref('hh-breath-voice-vol', voiceVol)
    if (voiceClipRef.current) voiceClipRef.current.volume = Math.min(1, Math.max(0, voiceVol))
  }, [voiceVol])
  useEffect(() => {
    musicVolRef.current = musicVol
    storePref('hh-breath-music-vol', musicVol)
    applyMusicVol()
  }, [musicVol, applyMusicVol])
  useEffect(() => { storePref('hh-breath-voice-sel', voiceSel) }, [voiceSel])
  useEffect(() => { storePref('hh-breath-music-sel', musicSel) }, [musicSel])
  useEffect(() => {
    pausedRef.current = paused
    applyMusicVol()
    if (trackRef.current) {
      if (paused) trackRef.current.pause()
      else trackRef.current.play().catch(() => {})
    }
  }, [paused, applyMusicVol])

  useEffect(() => {
    if (stage !== 'countdown') return
    if (count > 0) {
      speak(String(count))
      tone(440)
      const t = setTimeout(() => setCount(c => c - 1), 900)
      return () => clearTimeout(t)
    }
    setStage('active')
  }, [stage, count, speak, tone])

  useEffect(() => {
    if (stage !== 'active' || paused) return
    const iv = setInterval(() => {
      elapsedRef.current = Math.min(target, Math.round((elapsedRef.current + 0.1) * 10) / 10)
      setElapsed(elapsedRef.current)
      if (elapsedRef.current >= target) {
        clearInterval(iv)
        setStage('done')
      }
    }, 100)
    return () => clearInterval(iv)
  }, [stage, paused, target])

  const cyclePos = cycle > 0 ? elapsed % cycle : 0
  let phase = phases[0]
  let phaseElapsed = 0
  let acc = 0
  for (const p of phases) {
    if (cyclePos < acc + p.dur) { phase = p; phaseElapsed = cyclePos - acc; break }
    acc += p.dur
    phase = p
    phaseElapsed = p.dur
  }
  const ease = t => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2)
  const phaseProgress = phase && phase.dur > 0 ? Math.min(1, phaseElapsed / phase.dur) : 0
  const scale = !phase ? 1
    : phase.key === 'in' ? 1 + 0.45 * ease(phaseProgress)
    : phase.key === 'hold' ? 1.45
    : phase.key === 'out' ? 1.45 - 0.45 * ease(phaseProgress) : 1
  const breathT = Math.max(0, Math.min(1, (scale - 1) / 0.45))
  const breathNo = cycle > 0 ? Math.floor(elapsed / cycle) + 1 : 1
  const phaseKey = `${cycle > 0 ? Math.floor(elapsed / cycle) : 0}:${phase?.key || ''}`

  useEffect(() => {
    if (stage !== 'active' || paused || !phase) return
    if (lastPhaseRef.current === phaseKey) return
    lastPhaseRef.current = phaseKey
    playPhaseVoice(phase.key, phase.label)
  }, [stage, paused, phase, phaseKey, playPhaseVoice])

  const save = useCallback(completed => {
    if (finishedRef.current) return
    finishedRef.current = true
    stopVoiceClip()
    try { window.speechSynthesis?.cancel() } catch {}
    const breaths = elapsedRef.current <= 0 || cycle <= 0 ? 0 : Math.ceil(elapsedRef.current / cycle - 1e-9)
    onFinish({
      exerciseName: exercise.name, durationS: Math.round(elapsedRef.current),
      breaths, completed, startedAt: startedAtRef.current
    })
  }, [cycle, exercise.name, onFinish, stopVoiceClip])

  useEffect(() => {
    if (stage !== 'done') return
    playPhaseVoice('done', 'Übung abgeschlossen')
    const t = setTimeout(() => save(true), 1200)
    return () => clearTimeout(t)
  }, [stage, save, playPhaseVoice])

  useEffect(() => () => {
    stopMusic()
    stopVoiceClip()
    try { window.speechSynthesis?.cancel() } catch {}
    if (audioRef.current) { try { audioRef.current.close() } catch {} }
  }, [stopMusic, stopVoiceClip])

  const togglePause = () => {
    if (paused) {
      lastPhaseRef.current = ''
      setPaused(false)
    } else {
      setPaused(true)
      stopVoiceClip()
      try { window.speechSynthesis?.cancel() } catch {}
    }
  }
  const endNow = () => { if (stage === 'countdown') onClose(); else save(false) }

  return <div className="hh-player" data-phase={phase?.key || ''} role="dialog" aria-modal="true" aria-label={`${exercise.name} läuft`}
    style={{ backgroundImage: `radial-gradient(circle at 50% 42%, ${exercise.glow || '#8ab6ff'}55, transparent 62%), linear-gradient(160deg, ${exercise.deep || '#1d3a5f'} 0%, #0b0e14 78%)` }}>
    <div className="hh-player-top">
      <div className="hh-player-title">
        <h2>{exercise.name}</h2>
        <span>{fmtClock(target)} · Rhythmus {exercise.rhythm}</span>
      </div>
    </div>
    <div className="hh-mixer" aria-label="Stimme und Musik">
      <div className="hh-mixrow">
        <label className="hh-mixsel"><span>Stimme</span>
          <select value={voiceSel} onChange={e => setVoiceSel(e.target.value)} aria-label="Stimmen-Set">
            <option value="browser">Browser-Stimme (Deutsch)</option>
            {packs.map(p => <option key={p.id} value={'pack:' + p.id}>{p.name}</option>)}
          </select>
        </label>
        <input type="range" min="0" max="1" step="0.01" value={voiceVol} aria-label="Stimme Lautstärke"
          onChange={e => setVoiceVol(Number(e.target.value))} />
      </div>
      <div className="hh-mixrow">
        <label className="hh-mixsel"><span>Musik</span>
          <select value={musicSel} onChange={e => setMusicSel(e.target.value)} aria-label="Hintergrundmusik">
            <option value="none">Keine Musik</option>
            {BREATHING_MUSIC.map(m => <option key={m.key} value={'builtin:' + m.key}>{m.icon} {m.name}</option>)}
            {tracks.map(t => <option key={t.id} value={'track:' + t.id}>{t.title}</option>)}
          </select>
        </label>
        <input type="range" min="0" max="1" step="0.01" value={musicVol} aria-label="Musik Lautstärke"
          onChange={e => setMusicVol(Number(e.target.value))} />
      </div>
      <div className="hh-mixrow">
        <label className="hh-mixsel"><span>Animation</span>
          <select value={design} aria-label="Atem-Animation"
            onChange={e => { setDesign(e.target.value); onDesignChange?.(e.target.value) }}>
            {BREATH_DESIGNS.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        </label>
      </div>
    </div>

    {stage === 'countdown' && <div className="hh-countdown" aria-live="polite">{count}</div>}
    {stage === 'done' && <div className="hh-countdown" aria-live="polite">✓</div>}
    {stage === 'active' && <>
      <div className="hh-breath-wrap">
        <BreathVisual design={design} breathT={breathT} exercise={exercise}>
          <strong>{phase?.label}</strong>
          <span>{phase?.instr}</span>
          <em>{Math.max(0, Math.ceil((phase?.dur || 0) - phaseElapsed))}s</em>
        </BreathVisual>
      </div>
      <div className="hh-player-meta">
        <span>Atemzug {breathNo}</span>
        <span>{fmtClock(Math.max(0, target - elapsed))} übrig</span>
      </div>
      <Bar value={elapsed} max={target} color="#ffffff" />
    </>}

    <div className="hh-player-actions">
      {stage === 'active' && <button type="button" className="hh-btn primary" onClick={togglePause}>
        {paused ? 'Fortsetzen' : 'Pause'}
      </button>}
      {stage !== 'done' && <button type="button" className="hh-btn secondary hh-btn-end"
        onClick={() => (confirmEnd ? endNow() : setConfirmEnd(true))}>
        {confirmEnd ? 'Wirklich beenden?' : 'Beenden'}
      </button>}
    </div>
  </div>
}

/* Calm Dark Glass tile: the whole card is the tap target (detail page), with the
 * exercise's accent as a soft glow instead of button clutter. */
function ExerciseCard({ ex, onOpen }) {
  return <button type="button" className="hh-bcard" onClick={onOpen} aria-label={`${ex.name} Details`}
    style={{
      background: 'rgba(22, 27, 34, 0.88)',
      borderColor: `${ex.glow}38`,
      boxShadow: `inset 0 0 0 1px rgba(255,255,255,.06), 0 12px 34px -16px ${ex.glow}80`
    }}>
    <span className="hh-badge big" style={{ background: 'rgba(255,255,255,.08)', color: ex.glow }} aria-hidden="true">
      <BreathingIcon name={ex.icon} />
    </span>
    <span className="hh-bcard-name">{ex.name}</span>
    {ex.short && <span className="hh-bcard-short">{ex.short}</span>}
    <span className="hh-bcard-rhythm">{ex.rhythm}</span>
  </button>
}

function BreathingForm({ initial, onClose, onSaved }) {
  const editing = !!(initial && initial.dbId)
  const [name, setName] = useState(initial?.name || '')
  const [description, setDescription] = useState(initial?.description || '')
  const [inS, setInS] = useState(initial ? String(initial.inS) : '4')
  const [holdS, setHoldS] = useState(initial ? String(initial.holdS) : '0')
  const [outS, setOutS] = useState(initial ? String(initial.outS) : '6')
  const [pauseS, setPauseS] = useState(initial ? String(initial.pauseS) : '0')
  const [minutes, setMinutes] = useState(initial?.defaultMinutes || 3)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const parse = v => {
    const n = Number(String(v).trim().replace(',', '.'))
    return Number.isFinite(n) ? n : null
  }
  const submit = async () => {
    setMsg('')
    const body = { name: name.trim(), description: description.trim(), inS: parse(inS), holdS: parse(holdS), outS: parse(outS), pauseS: parse(pauseS), defaultMinutes: Number(minutes) }
    if (!body.name) { setMsg('Bitte einen Namen geben.'); return }
    if ([body.inS, body.holdS, body.outS, body.pauseS].some(v => v == null)) { setMsg('Bitte alle Dauer-Felder als Zahlen eintragen.'); return }
    setBusy(true)
    try {
      await sendJson(editing ? 'breathing-exercises/' + initial.dbId : 'breathing-exercises', editing ? 'PUT' : 'POST', body)
      onSaved()
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet" role="dialog" aria-modal="true" aria-label={editing ? 'Übung bearbeiten' : 'Eigene Übung'}
      onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>{editing ? 'Übung bearbeiten' : 'Eigene Übung'}</h2>
        <button type="button" className="hh-link" onClick={onClose}>Cancel</button>
      </div>
      <label className="hh-field"><span>Name</span>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="z. B. Abendruhe" />
      </label>
      <label className="hh-field"><span>Beschreibung / Technik</span>
        <textarea rows={3} value={description} onChange={e => setDescription(e.target.value)} placeholder="Was ist die Idee dieser Übung?" />
      </label>
      <div className="hh-form-row">
        <label className="hh-field"><span>Einatmen (Sekunden)</span>
          <input inputMode="decimal" value={inS} onChange={e => setInS(e.target.value)} />
        </label>
        <label className="hh-field"><span>Halten (Sekunden)</span>
          <input inputMode="decimal" value={holdS} onChange={e => setHoldS(e.target.value)} />
        </label>
      </div>
      <div className="hh-form-row">
        <label className="hh-field"><span>Ausatmen (Sekunden)</span>
          <input inputMode="decimal" value={outS} onChange={e => setOutS(e.target.value)} />
        </label>
        <label className="hh-field"><span>Pause nach Ausatmen (Sekunden)</span>
          <input inputMode="decimal" value={pauseS} onChange={e => setPauseS(e.target.value)} />
        </label>
      </div>
      <label className="hh-field"><span>Standard-Dauer</span>
        <select value={minutes} onChange={e => setMinutes(Number(e.target.value))}>
          {[1, 3, 5, 10].map(m => <option key={m} value={m}>{m} Min.</option>)}
        </select>
      </label>
      {msg && <div className="hh-error small" role="alert">{msg}</div>}
      <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
        {busy ? 'Saving…' : editing ? 'Änderungen speichern' : 'Übung speichern'}
      </button>
    </div>
  </div>
}

/* Atem-Studio (in the account view): voice packs with one uploaded clip per
 * breathing phase, built-in generative music worlds with preview, and the
 * user's own uploaded background tracks. Missing phase clips fall back to the
 * browser voice in the player. */
function AtemStudio({ design, onDesign }) {
  const [packs, setPacks] = useState([])
  const [tracks, setTracks] = useState([])
  const [err, setErr] = useState('')
  const [msg, setMsg] = useState('')
  const [newPack, setNewPack] = useState('')
  const [trackTitle, setTrackTitle] = useState('')
  const [trackFile, setTrackFile] = useState(null)
  const [previewKey, setPreviewKey] = useState(null)
  const prevRef = useRef({ ctx: null, gain: null, stop: null })
  const phases = [['inhale', 'Einatmen'], ['hold', 'Halten'], ['exhale', 'Ausatmen'], ['rest', 'Pause'], ['done', 'Abgeschlossen (optional)']]

  const load = useCallback(async () => {
    try {
      const [p, t] = await Promise.all([getJson('breathing-voice-packs'), getJson('breathing-tracks')])
      setPacks(p.packs || [])
      setTracks(t.tracks || [])
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }, [])
  useEffect(() => { load() }, [load])
  useEffect(() => () => {
    try { prevRef.current.stop?.() } catch {}
    if (prevRef.current.ctx) { try { prevRef.current.ctx.close() } catch {} }
  }, [])

  const togglePreview = key => {
    try { prevRef.current.stop?.() } catch {}
    prevRef.current.stop = null
    if (previewKey === key) { setPreviewKey(null); return }
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      if (!prevRef.current.ctx) prevRef.current.ctx = new Ctx()
      const ctx = prevRef.current.ctx
      ctx.resume()
      if (!prevRef.current.gain) {
        const g = ctx.createGain()
        g.gain.value = 0.5
        g.connect(ctx.destination)
        prevRef.current.gain = g
      }
      prevRef.current.stop = startBreathingMusic(key, ctx, prevRef.current.gain)
      setPreviewKey(key)
    } catch {}
  }

  const act = async fn => {
    setErr(''); setMsg('')
    try { await fn(); await load() } catch (e) { setErr(e.message) }
  }
  const createPack = () => {
    const name = newPack.trim()
    if (!name) return
    act(async () => { await sendJson('breathing-voice-packs', 'POST', { name }); setNewPack('') })
  }
  const uploadClip = (pack, phase, file) => {
    if (!file) return
    act(async () => {
      const payload = await fileToPayload(file)
      await sendJson(`breathing-voice-packs/${pack.id}/clips`, 'POST', { phase, ...payload })
      setMsg(`Clip gespeichert: ${pack.name} · ${phase}`)
    })
  }
  const deleteClip = clip => act(() => sendJson('breathing-voice-clips/' + clip.id, 'DELETE', {}))
  const deletePack = pack => {
    if (typeof window !== 'undefined' && !window.confirm(`Stimmen-Set „${pack.name}“ wirklich löschen?`)) return
    act(() => sendJson('breathing-voice-packs/' + pack.id, 'DELETE', {}))
  }
  const uploadTrack = () => {
    if (!trackFile) { setErr('Bitte eine Audiodatei wählen.'); return }
    act(async () => {
      const payload = await fileToPayload(trackFile)
      const title = trackTitle.trim() || trackFile.name.replace(/\.[^.]+$/, '')
      await sendJson('breathing-tracks', 'POST', { title, ...payload })
      setTrackTitle('')
      setTrackFile(null)
      setMsg(`Track gespeichert: ${title}`)
    })
  }
  const deleteTrackUi = track => {
    if (typeof window !== 'undefined' && !window.confirm(`Track „${track.title}“ wirklich löschen?`)) return
    act(() => sendJson('breathing-tracks/' + track.id, 'DELETE', {}))
  }

  return <>
    <Card title="Atem-Studio — Atem-Animation" sub="Das Design der Atem-Figur im Vollbild-Player. Gilt für alle Übungen und wird im Konto gespeichert.">
      <BreathDesignPicker value={design} onChange={onDesign} />
    </Card>

    <Card title="Atem-Studio — Stimmen-Sets" sub="Eigene Stimme pro Atemphase. Fehlende Phasen fallen weich auf die Browser-Stimme (Deutsch) zurück.">
      {err && <div className="hh-error small" role="alert">{err}</div>}
      {msg && <div className="hh-callout" role="status">{msg}</div>}
      <div className="hh-callout muted">Eingebaut: <b>Browser-Stimme (Deutsch)</b> — immer verfügbar, auch ganz ohne Uploads. Lege eigene Sets an, z. B. „Sanfte Frauenstimme“, „Ruhige Männerstimme“ oder „Meine eigene Stimme“, und lade für jede Phase eine Audiodatei hoch.</div>
      {packs.map(pack => <div key={pack.id} className="hh-pack">
        <div className="hh-pack-head">
          <b>{pack.name}</b>
          <button type="button" className="hh-link" onClick={() => deletePack(pack)}>Set löschen</button>
        </div>
        {phases.map(([phase, label]) => {
          const clip = pack.clips?.[phase]
          return <div key={phase} className="hh-cliprow">
            <span>{label}</span>
            {clip
              ? <>
                <audio controls preload="none" src={mediaUrlOf('voice', clip.id)} aria-label={`${pack.name} ${label}`} />
                <button type="button" className="hh-link" onClick={() => deleteClip(clip)}>Entfernen</button>
              </>
              : <label className="hh-btn secondary hh-linkbtn">Audio hochladen
                  <input type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" hidden
                    onChange={e => uploadClip(pack, phase, e.target.files?.[0])} />
                </label>}
          </div>
        })}
      </div>)}
      {packs.length === 0 && <p className="hh-note">Noch keine eigenen Stimmen-Sets. Lege oben eines an und lade die Phasen-Clips hoch — der Player spielt sie synchron zum Atemkreis.</p>}
      <div className="hh-actions">
        <input className="hh-inline-input" value={newPack} onChange={e => setNewPack(e.target.value)}
          placeholder="Name des neuen Stimmen-Sets" aria-label="Name des neuen Stimmen-Sets" />
        <button type="button" className="hh-btn primary" onClick={createPack}>Stimmen-Set anlegen</button>
      </div>
    </Card>

    <Card title="Atem-Studio — Hintergrundmusik" sub="Naturklänge laufen während der Übung im Loop. Eigene Tracks als MP3, M4A, OGG oder WAV hochladen.">
      <div className="hh-bgrid">
        {BREATHING_MUSIC.map(m => <div key={m.key} className="hh-bcard hh-musiccard">
          <span className="hh-badge big" style={{ background: 'rgba(255,255,255,.08)' }} aria-hidden="true">{m.icon}</span>
          <span className="hh-bcard-name">{m.name}</span>
          <span className="hh-bcard-rhythm">Eingebaut</span>
          <button type="button" className="hh-btn secondary" aria-pressed={previewKey === m.key}
            onClick={() => togglePreview(m.key)}>{previewKey === m.key ? '■ Stopp' : '▶ Vorhören'}</button>
        </div>)}
      </div>
      {tracks.map(track => <div key={track.id} className="hh-cliprow">
        <span>{track.title}</span>
        <audio controls preload="none" src={mediaUrlOf('tracks', track.id)} aria-label={track.title} />
        <button type="button" className="hh-link" onClick={() => deleteTrackUi(track)}>Löschen</button>
      </div>)}
      <div className="hh-trackform">
        <label className="hh-field"><span>Titel (optional, sonst Dateiname)</span>
          <input value={trackTitle} onChange={e => setTrackTitle(e.target.value)} placeholder="z. B. Mein Meeresrauschen" />
        </label>
        <label className="hh-field"><span>Audiodatei (.mp3, .m4a, .ogg, .wav)</span>
          <input type="file" accept="audio/*,.mp3,.m4a,.ogg,.wav" onChange={e => setTrackFile(e.target.files?.[0] || null)} />
        </label>
        <button type="button" className="hh-btn primary" onClick={uploadTrack}>Track hochladen</button>
      </div>
    </Card>
  </>
}

function BreathingHome({ refreshKey, breathDesign, onBreathDesign, onStart, onManual }) {
  const [customs, setCustoms] = useState([])
  const [sessions, setSessions] = useState(null)
  const [selId, setSelId] = useState(null)
  const [formFor, setFormFor] = useState(null)
  const [detailMinutes, setDetailMinutes] = useState(3)
  const [err, setErr] = useState('')
  const load = useCallback(async () => {
    try {
      const [e, s] = await Promise.all([getJson('breathing-exercises'), getJson('breathing-sessions?limit=20')])
      setCustoms((e.exercises || []).map(breathingFromApi))
      setSessions(s.sessions || [])
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }, [])
  useEffect(() => { load() }, [load, refreshKey])

  const all = [...BREATHING_PRESETS, ...customs]
  const sel = all.find(x => x.id === selId) || null
  const openDetail = ex => { setSelId(ex.id); setDetailMinutes([1, 3, 5, 10].includes(ex.defaultMinutes) ? ex.defaultMinutes : 3) }
  const remove = async ex => {
    if (typeof window !== 'undefined' && !window.confirm(`„${ex.name}“ wirklich löschen?`)) return
    try {
      await sendJson('breathing-exercises/' + ex.dbId, 'DELETE', {})
      setSelId(null)
      await load()
    } catch (e) {
      setErr(e.message)
    }
  }

  if (sel) return <Card title="Atemübungen" sub={sel.name}>
    <div className="hh-bdetail">
      <div className="hh-sheet-head">
        <h2>{sel.name}</h2>
        <button type="button" className="hh-link" onClick={() => setSelId(null)}>← Alle Übungen</button>
      </div>
      <div className="hh-bhero" style={{ background: 'rgba(22, 27, 34, 0.88)', boxShadow: `inset 0 0 0 1px rgba(255,255,255,.06), 0 12px 34px -16px ${sel.glow}80` }}>
        <span className="hh-badge big" style={{ background: 'rgba(255,255,255,.08)', color: sel.glow }} aria-hidden="true"><BreathingIcon name={sel.icon} /></span>
        <div>
          <strong>{sel.rhythm}</strong>
          <span>{fmtSec(sel.inS)}s ein · {fmtSec(sel.holdS)}s halten · {fmtSec(sel.outS)}s aus{num(sel.pauseS) > 0 ? ` · ${fmtSec(sel.pauseS)}s Pause` : ''}</span>
        </div>
      </div>
      {sel.description && <section className="hh-bsection"><h3>Einführung</h3><p>{sel.description}</p></section>}
      {sel.result && <section className="hh-bsection"><h3>Ergebnis</h3><p>{sel.result}</p></section>}
      {sel.audience && <section className="hh-bsection"><h3>Zielgruppe</h3><p>{sel.audience}</p></section>}
      {sel.technique && sel.technique !== sel.description && <section className="hh-bsection"><h3>Technik</h3><p>{sel.technique}</p></section>}
      <section className="hh-bsection"><h3>Animation</h3>
        <BreathDesignPicker value={breathDesign} onChange={onBreathDesign} />
      </section>
      <DurationPicker value={detailMinutes} onChange={setDetailMinutes} />
      <button type="button" className="hh-btn primary hh-sheet-save" onClick={() => onStart(sel, detailMinutes)}>
        ▶ Übung starten ({detailMinutes} Min.)
      </button>
      {sel.custom && <div className="hh-actions">
        <button type="button" className="hh-btn secondary" onClick={() => setFormFor(sel)}>Bearbeiten</button>
        <button type="button" className="hh-btn secondary" onClick={() => remove(sel)}>Löschen</button>
      </div>}
    </div>
    {formFor && <BreathingForm initial={formFor.dbId ? formFor : null}
      onClose={() => setFormFor(null)} onSaved={async () => { setFormFor(null); await load() }} />}
  </Card>

  return <>
    <Card title="Atemübungen" sub="Geführte Atmung mit Animation und deutscher Stimme"
      right={<button type="button" className="hh-btn secondary" onClick={() => onManual('respiration')}>+ Wert eintragen</button>}>
      {err && <div className="hh-error small" role="alert">{err}</div>}
      <div className="hh-bgrid">
        {all.map(ex => <ExerciseCard key={ex.id} ex={ex} onOpen={() => openDetail(ex)} />)}
        <button type="button" className="hh-bcard hh-badd" onClick={() => setFormFor({})}>
          <span className="hh-badd-plus" aria-hidden="true">+</span>
          <span className="hh-bcard-name">Eigene Übung</span>
          <span className="hh-tile-sub">Name, Rhythmus und Dauer selbst festlegen</span>
        </button>
      </div>
      <p className="hh-note">Die Atemfrequenz einer abgeschlossenen Übung erscheint danach auf der Respiration-Kachel. Einzelne Messwerte erfasst du weiterhin über „+ Wert eintragen“.</p>
    </Card>

    <Card title="Verlauf" sub="Deine letzten Atemübungen">
      {!sessions && <Empty>Laden…</Empty>}
      {sessions && sessions.length === 0 && <Empty>Noch keine Atemübung gemacht. Starte deine erste oben.</Empty>}
      {sessions && sessions.map(s => <div key={s.id} className="hh-row">
        <span>{s.exercise_name}
          <small className="hh-blocksub">{dayLabel(String(s.started_at).slice(0, 10))} · {fmtClock(s.duration_s)} · {s.breaths} Atemzüge</small>
        </span>
        <span>{s.rate_per_min == null ? '-' : `${fmt(s.rate_per_min, 1)}/min`} · {s.completed ? 'abgeschlossen' : 'beendet'}</span>
      </div>)}
    </Card>

    {formFor && <BreathingForm initial={formFor.dbId ? formFor : null}
      onClose={() => setFormFor(null)} onSaved={async () => { setFormFor(null); await load() }} />}
  </>
}

function Empty({ children }) {
  return <div className="hh-empty">{children}</div>
}

function ActivityDetail({ id, onClose }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    getJson('activities/' + id).then(d => { if (alive) setData(d) }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [id])
  const track = useMemo(() => {
    const pts = (data?.points || []).filter(p => p.lat != null && p.lon != null)
    if (pts.length < 2) return null
    const lats = pts.map(p => p.lat), lons = pts.map(p => p.lon)
    const minLat = Math.min(...lats), maxLat = Math.max(...lats)
    const minLon = Math.min(...lons), maxLon = Math.max(...lons)
    const dLat = maxLat - minLat || 1e-6, dLon = maxLon - minLon || 1e-6
    return pts.map(p => `${((p.lon - minLon) / dLon) * 100},${((maxLat - p.lat) / dLat) * 60}`).join(' ')
  }, [data])
  const a = data?.activity
  return <Card title={`Activity ${id}`} right={<button className="hh-link" type="button" onClick={onClose}>Close</button>}>
    {error && <Empty>{error}</Empty>}
    {!data && !error && <Empty>Loading…</Empty>}
    {a && <>
      <div className="hh-grid">
        <Stat label="Date" value={dayLabel(String(a.start_at).slice(0, 10))} />
        <Stat label="Duration" value={fmtClock(a.duration_s)} />
        <Stat label="Distance" value={a.distance_m == null ? '-' : fmt(a.distance_m / 1000, 2)} unit=" km" />
        <Stat label="Calories" value={fmt(a.calories)} unit=" kcal" />
        <Stat label="Avg HR" value={fmt(a.avg_hr)} unit=" bpm" />
        <Stat label="Max HR" value={fmt(a.max_hr)} unit=" bpm" />
        <Stat label="Pace" value={a.pace_s_per_km == null ? '-' : fmtClock(a.pace_s_per_km)} unit="/km" />
        <Stat label="Ascent" value={fmt(a.elevation_gain_m)} unit=" m" />
      </div>
      {track && <svg className="hh-track" viewBox="0 0 100 60" preserveAspectRatio="none" role="img" aria-label="Route">
        <polyline points={track} fill="none" stroke="var(--acc)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      </svg>}
      <div className="hh-note">{a.activity} · {a.file_format || a.source}</div>
    </>}
  </Card>
}

function ConnectionsPage({ status, busy, onSync }) {
  const drive = status?.sources?.find(s => s.kind === 'drive')
  const local = status?.sources?.find(s => s.kind === 'local')
  return <>
    <Card title="Google Drive sync" sub="Reads Huawei Health exports from your Drive folder">
      {drive?.configured
        ? <div className="hh-callout">Connected. New files are read on every sync.</div>
        : <div className="hh-callout muted">Not configured yet. Follow the steps below, then restart the health-hub container.</div>}
      <ol className="hh-notes">
        <li>Add <code>GDRIVE_FOLDER_ID</code> and <code>GDRIVE_SERVICE_ACCOUNT_FILE</code> to your <code>.env</code>.</li>
        <li>Save the Google service account JSON as <code>data/health-hub/secrets/gdrive.json</code> (chmod 700).</li>
        <li>Share the Drive folder with the service account email.</li>
        <li>Set <code>HEALTH_HUB_UID</code> to your openGym account id.</li>
        <li>Run <code>docker compose up -d health-hub</code> to restart with the new values.</li>
      </ol>
      <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={onSync}>
        {busy === 'sync' ? 'Syncing…' : 'Sync now'}
      </button>
    </Card>

    <Card title="Local folder" sub="Files dropped on the server">
      {local?.configured
        ? <div className="hh-callout">Configured. Files in <code>data/health-inbox</code> are read on every sync.</div>
        : <div className="hh-callout muted">Not configured. Put files in <code>data/health-inbox</code> and set <code>HEALTH_LOCAL_DIR=/inbox</code>.</div>}
    </Card>

    <Card title="Accepted files" sub="Huawei Health and Health Connect exports">
      <ul className="hh-notes">
        <li>Daily / periodic CSVs: steps, sleep, pulse, weight, blood pressure, glucose, SpO2, respiration, skin temperature, nutrition, water, stress.</li>
        <li>Activities: CSV, FIT, TCX, GPX, KML.</li>
        <li>Files are deduplicated by timestamp and workout id across devices.</li>
      </ul>
    </Card>
  </>
}

/* ---- Konto & Einstellungs-Center -------------------------------------------
 * Reached from the bottom TabBar's Konto tab (/health-hub/account). It is a
 * page of its own: no Health Hub header, no Health Hub tabs — just the title
 * "Konto" and three pill tabs. Profil carries the openGym profile (its picture
 * editor is the core AvatarSection, so photo/crop/remove behave exactly as in
 * the app settings) plus body data and goals in one layout; Health & Daten
 * bundles sync, connections and backup; Übungen & Studio manages exercises,
 * voice packs, music and shows the practice history. */

function BreathingExerciseManager({ today, onOpenBreathing }) {
  const [customs, setCustoms] = useState([])
  const [sessions, setSessions] = useState(null)
  const [activities, setActivities] = useState(null)
  const [err, setErr] = useState('')
  const [formFor, setFormFor] = useState(null)
  const load = useCallback(async () => {
    try {
      const [e, s, a] = await Promise.all([
        getJson('breathing-exercises'),
        getJson('breathing-sessions?limit=20'),
        getJson(`activities?from=${addDays(today, -89)}&to=${today}`)
      ])
      setCustoms((e.exercises || []).map(breathingFromApi))
      setSessions(s.sessions || [])
      setActivities(a.activities || [])
      setErr('')
    } catch (e2) {
      setErr(e2.message)
    }
  }, [today])
  useEffect(() => { load() }, [load])
  const remove = async ex => {
    if (typeof window !== 'undefined' && !window.confirm(`„${ex.name}“ wirklich löschen?`)) return
    try {
      await sendJson('breathing-exercises/' + ex.dbId, 'DELETE', {})
      await load()
    } catch (e) {
      setErr(e.message)
    }
  }
  return <>
    <Card title="Atemübungen verwalten" sub="Standard-Übungen und deine eigenen Übungen"
      right={<button type="button" className="hh-btn primary" onClick={() => setFormFor({})}>+ Neue Atemübung</button>}>
      {err && <div className="hh-error small" role="alert">{err}</div>}
      {BREATHING_PRESETS.map(ex => <div key={ex.id} className="hh-row">
        <span>{ex.name}<small className="hh-blocksub">{ex.rhythm} · {fmtSec(ex.inS)}s ein · {fmtSec(ex.outS)}s aus</small></span>
        <span>Standard</span>
      </div>)}
      {customs.map(ex => <div key={ex.id} className="hh-row">
        <span>{ex.name}<small className="hh-blocksub">{ex.rhythm} · {fmtSec(ex.inS)}s ein · {fmtSec(ex.outS)}s aus</small></span>
        <span>
          <button type="button" className="hh-link" onClick={() => setFormFor(ex)}>Bearbeiten</button>
          {' · '}
          <button type="button" className="hh-link" onClick={() => remove(ex)}>Löschen</button>
        </span>
      </div>)}
      <div className="hh-actions">
        <button type="button" className="hh-btn secondary" onClick={onOpenBreathing}>Zur Atemübungen-Übersicht</button>
      </div>
    </Card>

    <Card title="Übungs- & Atemhistorie" sub="Zuletzt absolvierte Atemübungen und Aktivitäten">
      {!sessions && <Empty>Laden…</Empty>}
      {sessions && sessions.length === 0 && <div className="hh-note">Noch keine Atemübung absolviert.</div>}
      {sessions && sessions.map(s => <div key={'s' + s.id} className="hh-row">
        <span>{s.exercise_name}
          <small className="hh-blocksub">{dayLabel(String(s.started_at).slice(0, 10))} · {fmtClock(s.duration_s)} · {s.breaths} Atemzüge</small>
        </span>
        <span>{s.rate_per_min == null ? '-' : `${fmt(s.rate_per_min, 1)}/min`} · {s.completed ? 'abgeschlossen' : 'beendet'}</span>
      </div>)}
      {activities && activities.length > 0 && <>
        <div className="hh-part-head">Aktivitäten (Health Sync)</div>
        {activities.slice(0, 10).map(a => <div key={a.id} className="hh-row">
          <span>{a.activity || 'Aktivität'}
            <small className="hh-blocksub">{dayLabel(String(a.start_at).slice(0, 10))} · {fmtClock(a.duration_s)}{a.distance_m != null ? ` · ${fmt(a.distance_m / 1000, 2)} km` : ''}</small>
          </span>
          <span>{a.calories ? `${fmt(a.calories)} kcal` : ''}</span>
        </div>)}
      </>}
    </Card>

    {formFor && <BreathingForm initial={formFor.dbId ? formFor : null}
      onClose={() => setFormFor(null)} onSaved={async () => { setFormFor(null); await load() }} />}
  </>
}

function KontoCenter({ overview, status, error, coreUser, coreLang, coreUnit, goalForm, setGoalForm, onSaveGoals, busy, onSync, onOpenManual, onExport, breathDesign, onBreathDesign, onOpenBreathing, onOpenData, today }) {
  const [sub, setSub] = useState('profil')
  const [showGuide, setShowGuide] = useState(false)
  const subtabs = [['profil', 'Profil'], ['daten', 'Health & Daten'], ['studio', 'Übungen & Studio']]
  const langLabel = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano', pt: 'Português' }[coreLang] || coreLang || '-'
  const target = overview?.target
  return <div className="hh-konto">
    <div className="hdr">
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>Konto</h1>
        <div className="sub">Profil, Health-Daten & Atem-Studio</div>
      </div>
    </div>
    <div className="hh-tabs" role="tablist" aria-label="Konto">
      {subtabs.map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={sub === id}
          className={'hh-tab' + (sub === id ? ' on' : '')} onClick={() => setSub(id)}>
          {label}
        </button>)}
    </div>

    {error && <div className="hh-error" role="alert">{error}</div>}
    {!overview || !goalForm ? <div className="hh-loading">Laden…</div> : <>
      {sub === 'profil' && <>
        <AvatarSection name={coreUser?.name || goalForm.displayName || null} signedIn={!!coreUser} />
        <Card title="Profil" sub="Dein openGym-Konto und dein Health-Profil">
          <div className="hh-row"><span>Name (openGym)</span><span>{coreUser?.name || '-'}</span></div>
          {coreUser?.email && <div className="hh-row"><span>E-Mail</span><span>{coreUser.email}</span></div>}
          <div className="hh-row"><span>Account-ID</span><code>{status?.account || coreUser?.id || '-'}</code></div>
          <div className="hh-row"><span>Zeitzone</span><span>{status?.tz || '-'}</span></div>
          <div className="hh-row"><span>Sprache (App)</span><span>{langLabel}</span></div>
          <div className="hh-row"><span>Gewichtseinheit (App)</span><span>{coreUnit || '-'}</span></div>
          <label className="hh-field"><span>Anzeigename (Health Hub)</span>
            <input value={goalForm.displayName ?? ''} placeholder="Dein Name"
              onChange={e => setGoalForm({ ...goalForm, displayName: e.target.value === '' ? null : e.target.value })} />
          </label>
          <div className="hh-actions">
            <a className="hh-btn secondary hh-linkbtn" href="#/settings">App-Einstellungen öffnen</a>
          </div>
          <p className="hh-note">Sprache, Einheiten, Passkeys und Sitzungen verwaltest du in den openGym-App-Einstellungen.</p>
        </Card>

        <Card title="Körperdaten & Ziele" sub="Für Kalorienziel, Makros und Erholung – ein Wert, den dein openGym-Profil schon hat, gewinnt.">
          <div className="hh-seg" role="group" aria-label="Geschlecht">
            {[['male', 'Männlich'], ['female', 'Weiblich'], ['other', 'Divers']].map(([id, label]) =>
              <button key={id} type="button" className={'hh-seg-btn' + (goalForm.sex === id ? ' on' : '')}
                onClick={() => setGoalForm({ ...goalForm, sex: id })}>{label}</button>)}
          </div>
          <label className="hh-field"><span>Geburtsjahr</span>
            <input type="number" step="1" value={goalForm.birthYear ?? ''} placeholder="z. B. 1995"
              onChange={e => setGoalForm({ ...goalForm, birthYear: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="hh-field"><span>Größe (cm)</span>
            <input type="number" step="0.5" value={goalForm.heightCm ?? ''} placeholder="z. B. 180"
              onChange={e => setGoalForm({ ...goalForm, heightCm: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <div className="hh-row"><span>Aktuelles Gewicht</span><span>{overview.weight ? `${fmt(overview.weight.kg, 1)} kg · ${dayLabel(overview.weight.day)}${overview.weight.source === 'opengym' ? ' · aus openGym' : ''}` : '-'}</span></div>
          <label className="hh-field"><span>Zielgewicht (kg)</span>
            <input type="number" step="0.1" value={goalForm.targetWeightKg ?? ''} placeholder="z. B. 110"
              onChange={e => setGoalForm({ ...goalForm, targetWeightKg: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <div className="hh-seg" role="group" aria-label="Fokus">
            {[['cut', 'Fett abbauen'], ['maintain', 'Erhalten'], ['bulk', 'Muskelaufbau']].map(([id, label]) =>
              <button key={id} type="button" className={'hh-seg-btn' + (goalForm.focus === id ? ' on' : '')}
                onClick={() => setGoalForm({ ...goalForm, focus: id })}>{label}</button>)}
          </div>
          <label className="hh-field"><span>Zielrate (kg pro Woche)</span>
            <input type="number" step="0.05" value={goalForm.targetRateKgWeek ?? ''} placeholder="z. B. -0,5"
              onChange={e => setGoalForm({ ...goalForm, targetRateKgWeek: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="hh-field"><span>Protein (g pro kg Körpergewicht)</span>
            <input type="number" step="0.1" value={goalForm.proteinPerKg ?? ''} placeholder="1,7"
              onChange={e => setGoalForm({ ...goalForm, proteinPerKg: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="hh-field"><span>TDEE-Override (kcal, optional)</span>
            <input type="number" step="10" value={goalForm.tdeeOverride ?? ''} placeholder="leer lassen zum Berechnen"
              onChange={e => setGoalForm({ ...goalForm, tdeeOverride: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <div className="hh-breakdown">
            <div><span>Kalorienziel heute</span><b>{fmt(target?.kcal)} kcal</b></div>
            <div><span>Protein / Kohlenhydrate / Fett</span><b>{fmt(target?.protein_g)} / {fmt(target?.carbs_g)} / {fmt(target?.fat_g)} g</b></div>
          </div>
          <div className="hh-actions">
            <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={onSaveGoals}>
              {busy === 'goals' ? 'Wird gespeichert…' : 'Speichern'}
            </button>
            <button type="button" className="hh-btn secondary" onClick={() => onOpenManual('weight')}>+ Wert eintragen</button>
          </div>
        </Card>
      </>}

      {sub === 'daten' && <Card title="Verbindungen, Daten & Backup" sub="Google Drive, lokale Dateien, Sync-Stand und Export">
        {status?.sources?.map(s => <div key={s.id} className="hh-row">
          <span>{s.name}</span>
          <span>{s.configured ? (s.lastSyncAt ? `letzter Sync ${timeLabel(s.lastSyncAt)}` : 'bereit, noch nicht synchronisiert') : 'nicht konfiguriert'}</span>
        </div>)}
        <div className="hh-row"><span>Letzter Sync</span><span>{status?.lastRun ? `${status.lastRun.status} · ${timeLabel(status.lastRun.finished_at)} · ${status.lastRun.rows_written} Zeilen` : '-'}</span></div>
        <div className="hh-row"><span>Gespeicherte Daten</span><span>{fmt(status?.counts?.samples)} Messwerte · {fmt(status?.counts?.workouts)} Aktivitäten · {fmt(status?.counts?.days)} Tage</span></div>
        <div className="hh-row"><span>Manuelle Werte</span><span>{fmt(status?.counts?.manualSamples)}</span></div>
        <div className="hh-row"><span>Dateien</span><span>{fmt(status?.counts?.files)} importiert</span></div>
        <div className="hh-row"><span>Atem-Sessions · Tracks · Stimmen-Sets</span><span>{fmt(status?.counts?.breathingSessions)} · {fmt(status?.counts?.breathingTracks)} · {fmt(status?.counts?.breathingPacks)}</span></div>
        <div className="hh-actions">
          <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={onSync}>
            {busy === 'sync' ? 'Synchronisiert…' : 'Jetzt synchronisieren'}
          </button>
          <button type="button" className="hh-btn secondary" onClick={() => onOpenManual('weight')}>+ Wert eintragen</button>
          <button type="button" className="hh-btn secondary" onClick={onOpenData}>Datenübersicht</button>
          <button type="button" className="hh-btn secondary" onClick={() => setShowGuide(v => !v)}>Drive-Setup</button>
          <button type="button" className="hh-btn secondary" onClick={onExport}>JSON exportieren</button>
        </div>
        {showGuide && <ConnectionsPage status={status} busy={busy} onSync={onSync} />}
      </Card>}

      {sub === 'studio' && <>
        <AtemStudio design={breathDesign} onDesign={onBreathDesign} />
        <BreathingExerciseManager today={today} onOpenBreathing={onOpenBreathing} />
      </>}
    </>}
  </div>
}

export default function HealthHub({ initialTab } = {}) {
  const [tab, setTab] = useState(initialTab === 'account' ? 'account'
    : TABS.some(([id]) => id === initialTab) ? initialTab : 'today')
  const [days, setDays] = useState(30)
  const [overview, setOverview] = useState(null)
  const [status, setStatus] = useState(null)
  const [activities, setActivities] = useState(null)
  const [runs, setRuns] = useState(null)
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [selActivity, setSelActivity] = useState(null)
  const [selMetric, setSelMetric] = useState(null)
  const [manualMetric, setManualMetric] = useState(null)
  const [player, setPlayer] = useState(null)
  const [breathKey, setBreathKey] = useState(0)
  const [breathDesign, setBreathDesign] = useState('sphere')
  const [savedMsg, setSavedMsg] = useState('')
  const [goalForm, setGoalForm] = useState(null)
  const [uploadMsg, setUploadMsg] = useState('')
  const fileRef = useRef(null)

  const coreUser = useStore(s => s.user)
  const coreLang = useStore(s => s.S.lang)
  const coreUnit = useStore(s => s.S.unit)

  const today = overview?.today || todayISO()
  const from = addDays(today, -(days - 1))

  const load = useCallback(async () => {
    setError('')
    try {
      const [ov, st] = await Promise.all([
        getJson(`overview?from=${from}&to=${today}`),
        getJson('status')
      ])
      setOverview(ov)
      setStatus(st)
      setGoalForm(g => g || ov.goals)
    } catch (e) {
      setError(e.message)
    }
  }, [from, today])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    if (tab === 'activities' && !activities) {
      getJson(`activities?from=${addDays(today, -89)}&to=${today}`)
        .then(d => setActivities(d.activities || [])).catch(e => setError(e.message))
    }
    if (tab === 'data' && (!runs || !files)) {
      Promise.all([getJson('sync-runs'), getJson('files')])
        .then(([r, f]) => { setRuns(r.runs || []); setFiles(f.files || []) })
        .catch(e => setError(e.message))
    }
  }, [tab, today, activities, runs, files])

  const syncNow = async () => {
    setBusy('sync'); setError('')
    try {
      await sendJson('sync', 'POST', {})
      await load()
      setRuns(null); setFiles(null); setActivities(null)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const saveGoals = async () => {
    setBusy('goals'); setError('')
    try {
      await sendJson('goals', 'PUT', goalForm)
      const ov = await getJson(`overview?from=${from}&to=${today}`)
      setOverview(ov)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const upload = async file => {
    if (!file) return
    setBusy('upload'); setError(''); setUploadMsg('')
    try {
      const buf = await file.arrayBuffer()
      const res = await fetch(`${apiBase()}/health-hub/api/upload?name=${encodeURIComponent(file.name)}`, {
        method: 'POST', credentials: 'include',
        headers: { 'content-type': 'application/octet-stream' }, body: buf
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
      setUploadMsg(body.imported === false ? 'File stored but not recognised.' : body.duplicate ? 'Already imported.' : 'Imported.')
      setFiles(null); setRuns(null); setActivities(null)
      await load()
    } catch (e) { setError(e.message) } finally { setBusy(''); if (fileRef.current) fileRef.current.value = '' }
  }

  const openManual = metric => { setSavedMsg(''); setManualMetric(metric || 'weight') }

  const manualSaved = async metric => {
    const label = MANUAL_OPTIONS.find(([id]) => id === metric)?.[1] || metric
    setManualMetric(null)
    setSavedMsg(`Saved: ${label}. It is on the tiles now and stays at later syncs.`)
    await load()
  }

  const exportData = () => {
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), overview }, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'health-hub-export.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  useEffect(() => {
    const stored = overview?.goals?.breathDesign
    if (stored && BREATH_DESIGNS.some(d => d.id === stored)) setBreathDesign(stored)
  }, [overview?.goals?.breathDesign])

  const changeBreathDesign = async design => {
    setBreathDesign(design)
    try { await sendJson('breathing-design', 'POST', { design }) }
    catch (e) { setError(e.message) }
  }

  const toggleSource = async (s) => {
    setError('')
    try {
      await sendJson('sources/' + s.id, 'PUT', { enabled: !s.enabled })
      const st = await getJson('status')
      setStatus(st)
    } catch (e) { setError(e.message) }
  }

  const todayRow = overview?.daily?.find(d => d.day === today) || {}
  const rec = overview?.recoveryToday
  const energy = overview?.energy
  const target = overview?.target
  const verdict = overview?.recoveryVerdict

  /* Tiny sparkline for a tile, only when the range actually has a shape to show. */
  const sparkOf = (col, color, n = 14) => {
    const pts = (overview?.daily || []).map(d => ({ day: d.day, value: d[col] })).filter(p => num(p.value) != null).slice(-n)
    return pts.length >= 2 ? <Spark points={pts} color={color} height={36} /> : null
  }
  const weightPts = (overview?.daily || []).filter(d => num(d.weight_kg) > 0).map(d => num(d.weight_kg))
  const weightDelta = weightPts.length >= 2 ? Math.round((weightPts[weightPts.length - 1] - weightPts[weightPts.length - 2]) * 10) / 10 : null

  const trendMetrics = [
    { key: 'weight_kg', label: 'Weight', unit: ' kg', digits: 1, color: 'var(--purple)' },
    { key: 'sleep_min', label: 'Sleep', unit: ' min', digits: 0, color: 'var(--blue)' },
    { key: 'resting_hr', label: 'Resting HR', unit: ' bpm', digits: 0, color: 'var(--red)' },
    { key: 'steps', label: 'Steps', unit: '', digits: 0, color: 'var(--green)' },
    { key: 'active_kcal', label: 'Active energy', unit: ' kcal', digits: 0, color: 'var(--orange)' },
    { key: 'spo2_avg', label: 'SpO2', unit: ' %', digits: 0, color: 'var(--teal)' }
  ]

  return <div className="health-hub">
    {tab === 'account' ? <KontoCenter overview={overview} status={status} error={error} coreUser={coreUser} coreLang={coreLang} coreUnit={coreUnit}
      goalForm={goalForm} setGoalForm={setGoalForm} onSaveGoals={saveGoals} busy={busy} onSync={syncNow}
      onOpenManual={openManual} onExport={exportData} breathDesign={breathDesign} onBreathDesign={changeBreathDesign}
      onOpenBreathing={() => setTab('breathing')} onOpenData={() => setTab('data')} today={today} /> : <>
    <div className="hdr">
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>Health Hub</h1>
        <div className="sub">{status ? `Last sync ${status.lastRun?.finished_at ? timeLabel(status.lastRun.finished_at) : 'never'}` : 'Loading…'}</div>
      </div>
      <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
        {busy === 'sync' ? 'Syncing…' : 'Sync now'}
      </button>
    </div>

    <Tabs value={tab} onChange={next => { setTab(next); setSelMetric(null) }} />
    {error && <div className="hh-error" role="alert">{error}</div>}
    {!overview && !error && <div className="hh-loading">Loading health data…</div>}

    {overview && tab === 'today' && <>
      {(status?.counts?.days || 0) === 0 && <Card title="Get started" sub="No health data imported yet">
        <p className="hh-note">Connect Google Drive or a local folder, then run a sync. Every tile below shows your latest values once a file has been imported.</p>
        <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
          {busy === 'sync' ? 'Syncing…' : 'Connect & sync now'}
        </button>
        <button type="button" className="hh-btn secondary" onClick={() => setTab('connections')} style={{ marginLeft: 8 }}>
          Setup guide
        </button>
      </Card>}
      <div className="hh-today-top">
        <Card title="Recovery" sub={verdict?.text} className="hh-recovery">
          <div className="hh-recovery-main">
            <Ring score={rec?.score} />
            <div className="hh-recovery-parts">
              {[['Sleep', rec?.sleepScore], ['Resting HR', rec?.rhrScore], ['Skin temp', rec?.tempScore], ['Load', rec?.loadScore]].map(([label, value]) =>
                <div key={label} className="hh-part">
                  <span>{label}</span>
                  <div className="hh-part-bar"><Bar value={value} color={value == null ? 'var(--label-3)' : 'var(--acc)'} /></div>
                  <span className="hh-part-num">{value == null ? '-' : value}</span>
                </div>)}
            </div>
          </div>
        </Card>

        <Card title="Calories" sub={energy?.model === 'measured' ? 'Measured from Huawei active energy' : energy?.model === 'estimated' ? 'Estimated from steps and workouts' : 'Not enough activity data today'}>
          <div className="hh-kcal-row">
            <div className="hh-kcal-big"><strong>{fmt(target?.kcal)}</strong><span>kcal target</span></div>
            <div className="hh-kcal-side">
              <div>TDEE <b>{fmt(energy?.tdee)}</b></div>
              <div>Deficit <b>{target?.deficit == null ? '-' : fmt(target.deficit)}</b></div>
              <div>Rate <b>{target?.rateKgWeek == null ? '-' : (target.rateKgWeek > 0 ? '+' : '') + target.rateKgWeek} kg/wk</b></div>
            </div>
          </div>
          <div className="hh-breakdown">
            <div><span>BMR base</span><b>{fmt(energy?.base)}</b></div>
            <div><span>Activity</span><b>{fmt(energy?.activeKcal)}</b></div>
            <div><span>Strength work</span><b>{fmt(energy?.strengthKcal)}</b></div>
          </div>
          <div className="hh-macros">
            {[['Protein', target?.protein_g, 'var(--blue)'], ['Carbs', target?.carbs_g, 'var(--orange)'], ['Fat', target?.fat_g, 'var(--purple)']].map(([label, value, color]) =>
              <div key={label} className="hh-macro">
                <div className="hh-macro-head"><span>{label}</span><b>{fmt(value)} g</b></div>
                <Bar value={value} max={Math.max(1, target?.protein_g || 0, target?.carbs_g || 0, target?.fat_g || 0)} color={color} />
              </div>)}
          </div>
          {target?.notes?.length > 0 && <ul className="hh-notes">{target.notes.map(n => <li key={n}>{n}</li>)}</ul>}
        </Card>
      </div>

      <Card title="Today" sub={dayLabel(today)} right={<button type="button" className="hh-btn primary" onClick={() => openManual('weight')}>+ Wert eintragen</button>}>
        {savedMsg && <div className="hh-callout" role="status">{savedMsg}</div>}
        {selMetric
          ? <MetricDetail metricKey={selMetric} overview={overview} today={today}
              onBack={() => setSelMetric(null)} onManual={openManual} />
          : <div className="hh-tiles">
            <Tile metaKey="sleep" onClick={() => setSelMetric('sleep')}
              value={todayRow.sleep_min == null ? '-' : fmtDur(todayRow.sleep_min)}
              sub={todayRow.sleep_deep == null ? 'no sleep file yet' : `${fmtDur(todayRow.sleep_deep)} deep · ${fmtDur(todayRow.sleep_rem)} REM`}>
              <SleepPhaseBar row={todayRow} />
            </Tile>
            <Tile metaKey="steps" onClick={() => setSelMetric('steps')}
              value={fmt(todayRow.steps)}
              sub={`${fmt(todayRow.steps)} / ${fmt(STEPS_GOAL)}${num(todayRow.steps) != null ? ` · ${Math.min(100, Math.round((num(todayRow.steps) / STEPS_GOAL) * 100))}%` : ''}`}>
              <Bar value={todayRow.steps || 0} max={STEPS_GOAL} color="var(--green)" />
            </Tile>
            <Tile metaKey="heart_rate" onClick={() => setSelMetric('heart_rate')}
              value={`${fmt(todayRow.hr_avg)} bpm`}
              sub={todayRow.resting_hr == null ? 'resting: -' : `resting ${fmt(todayRow.resting_hr)} bpm`}>
              {sparkOf('hr_avg', 'var(--red)')}
            </Tile>
            <Tile metaKey="spo2" onClick={() => setSelMetric('spo2')}
              value={`${fmt(todayRow.spo2_avg)} %`}
              sub="today average">
              <Bar value={todayRow.spo2_avg || 0} max={100} color="var(--teal)" />
            </Tile>
            <Tile metaKey="weight" onClick={() => setSelMetric('weight')}
              value={`${fmt(todayRow.weight_kg ?? overview.weight?.kg, 1)} kg`}
              sub={[overview.weight?.day ? dayLabel(overview.weight.day) : '', overview.weight?.source === 'opengym' ? 'from openGym' : '', weightDelta != null ? `${weightDelta > 0 ? '+' : ''}${fmt(weightDelta, 1)} kg` : ''].filter(Boolean).join(' · ') || 'no weigh-in yet'}
              >
              {sparkOf('weight_kg', 'var(--purple)')}
            </Tile>
            <Tile metaKey="bp" onClick={() => setSelMetric('bp')}
              value={todayRow.bp_sys == null ? '-' : `${fmt(todayRow.bp_sys)}/${fmt(todayRow.bp_dia)}`}
              sub={todayRow.bp_sys == null ? 'mmHg · not synced' : 'mmHg'}
              >
              {sparkOf('bp_sys', 'var(--orange)')}
            </Tile>
            <Tile metaKey="skin_temp" onClick={() => setSelMetric('skin_temp')}
              value={`${fmt(todayRow.skin_temp_c, 1)} °C`}
              sub={todayRow.skin_temp_c == null ? 'not synced yet' : 'today'}>
              {sparkOf('skin_temp_c', 'var(--teal)')}
            </Tile>
            <Tile metaKey="stress" onClick={() => setSelMetric('stress')}
              value={fmt(todayRow.stress_avg)}
              sub={todayRow.stress_avg == null ? 'score · not synced' : 'score'}>
              <Bar value={todayRow.stress_avg || 0} max={100} color="var(--orange)" />
            </Tile>
            <Tile metaKey="glucose" onClick={() => setSelMetric('glucose')}
              value={`${fmt(todayRow.glucose, 1)} mmol/L`}
              sub={todayRow.glucose == null ? 'not synced yet' : 'today'}>
              {sparkOf('glucose', 'var(--orange)')}
            </Tile>
            <Tile metaKey="respiration" onClick={() => setTab('breathing')}
              value={`${fmt(todayRow.respiration, 1)} /min`}
              sub={todayRow.respiration == null ? 'not synced yet' : 'today'}>
              {sparkOf('respiration', 'var(--teal)')}
            </Tile>
            <Tile metaKey="water" onClick={() => setSelMetric('water')}
              value={`${fmt(todayRow.water_ml)} ml`}
              sub={todayRow.water_ml == null ? 'not synced yet' : 'today'} />
            <Tile metaKey="resting_hr" onClick={() => setSelMetric('resting_hr')}
              value={`${fmt(todayRow.resting_hr)} bpm`}
              sub={todayRow.resting_hr == null ? 'not synced yet' : 'today'}>
              {sparkOf('resting_hr', 'var(--red)')}
            </Tile>
          </div>}
        {!selMetric && !todayRow.day && <div className="hh-note">No Health Sync file has covered today yet. The last import may be from {overview.daily?.at(-1)?.day ? dayLabel(overview.daily.at(-1).day) : 'an earlier day'}.</div>}
      </Card>

      {overview.strength?.filter(s => s.day === today).length > 0 &&
        <Card title="Strength today" sub="Read only, from openGym">
          {overview.strength.filter(s => s.day === today).map(s =>
            <div key={s.id} className="hh-row"><span>{s.name}</span><span>{fmtDur(s.durationMin)} · {s.sets} sets · {fmt(s.volumeKg)} kg volume</span></div>)}
        </Card>}
    </>}

    {overview && tab === 'trends' && <>
      <div className="hh-range" role="group" aria-label="Range">
        {[7, 30, 90].map(n => <button key={n} type="button" className={'hh-pill' + (days === n ? ' on' : '')} onClick={() => setDays(n)}>{n} days</button>)}
      </div>
      <div className="hh-trends">
        {trendMetrics.map(m => <Card key={m.key}>
          <TrendRow metric={m} daily={overview.daily}
            onSelect={() => {
              const target = { weight_kg: 'weight', sleep_min: 'sleep', spo2_avg: 'spo2' }[m.key] || m.key
              if (METRIC_META[target]) { setSelMetric(target); setTab('today') }
            }} />
        </Card>)}
        <Card title="Recovery" sub="Daily score">
          <Spark points={overview.recovery.map(r => ({ day: r.day, value: r.score }))} color="var(--green)" height={54} />
          <div className="hh-trend-foot">{overview.recovery.filter(r => r.score != null).length} scored days</div>
        </Card>
      </div>
    </>}

    {overview && tab === 'breathing' && <BreathingHome refreshKey={breathKey} breathDesign={breathDesign} onBreathDesign={changeBreathDesign} onManual={openManual}
      onStart={(exercise, minutes) => setPlayer({ exercise, minutes })} />}

    {overview && tab === 'goal' && goalForm && <>
      <Card title="Goal" sub="What the calorie target is built on">
        <div className="hh-seg" role="group" aria-label="Focus">
          {[['cut', 'Fat loss'], ['maintain', 'Maintain'], ['bulk', 'Muscle gain']].map(([id, label]) =>
            <button key={id} type="button" className={'hh-seg-btn' + (goalForm.focus === id ? ' on' : '')}
              onClick={() => setGoalForm({ ...goalForm, focus: id })}>{label}</button>)}
        </div>
        <label className="hh-field"><span>Target rate (kg per week)</span>
          <input type="number" step="0.05" value={goalForm.targetRateKgWeek ?? ''} placeholder="e.g. -0.5"
            onChange={e => setGoalForm({ ...goalForm, targetRateKgWeek: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label className="hh-field"><span>Protein (g per kg body weight)</span>
          <input type="number" step="0.1" value={goalForm.proteinPerKg ?? ''} placeholder="1.7"
            onChange={e => setGoalForm({ ...goalForm, proteinPerKg: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label className="hh-field"><span>TDEE override (kcal, optional)</span>
          <input type="number" step="10" value={goalForm.tdeeOverride ?? ''} placeholder="leave empty to calculate"
            onChange={e => setGoalForm({ ...goalForm, tdeeOverride: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={saveGoals}>
          {busy === 'goals' ? 'Saving…' : 'Save goal'}
        </button>
      </Card>

      <Card title="Body facts" sub="Mifflin-St Jeor needs these. A value your openGym profile already has wins.">
        <div className="hh-seg" role="group" aria-label="Sex">
          {[['male', 'Male'], ['female', 'Female'], ['other', 'Other']].map(([id, label]) =>
            <button key={id} type="button" className={'hh-seg-btn' + (goalForm.sex === id ? ' on' : '')}
              onClick={() => setGoalForm({ ...goalForm, sex: id })}>{label}</button>)}
        </div>
        <label className="hh-field"><span>Birth year</span>
          <input type="number" step="1" value={goalForm.birthYear ?? ''} placeholder="e.g. 1995"
            onChange={e => setGoalForm({ ...goalForm, birthYear: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label className="hh-field"><span>Height (cm)</span>
          <input type="number" step="0.5" value={goalForm.heightCm ?? ''} placeholder="e.g. 180"
            onChange={e => setGoalForm({ ...goalForm, heightCm: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={saveGoals}>
          {busy === 'goals' ? 'Saving…' : 'Save body facts'}
        </button>
      </Card>

      <Card title="Model" sub="Transparent, not a black box">
        <div className="hh-breakdown">
          <div><span>BMR</span><b>{fmt(energy?.bmr)} kcal</b></div>
          <div><span>BMR floor (TEF + NEAT)</span><b>{fmt(energy?.base)} kcal</b></div>
          <div><span>Active energy</span><b>{fmt(energy?.activeKcal)} kcal</b></div>
          <div><span>Strength work added</span><b>{fmt(energy?.strengthKcal)} kcal</b></div>
          <div><span>TDEE used</span><b>{fmt(energy?.tdee)} kcal</b></div>
        </div>
        {energy?.notes?.length > 0 && <ul className="hh-notes">{energy.notes.map(n => <li key={n}>{n}</li>)}</ul>}
        {overview.adaptive
          ? <div className="hh-callout">Measured TDEE from the last {overview.adaptive.days} days: <b>{fmt(overview.adaptive.tdee)} kcal</b> (avg intake {fmt(overview.adaptive.avgIntake)}, weight change {overview.adaptive.deltaKg > 0 ? '+' : ''}{overview.adaptive.deltaKg} kg).</div>
          : <div className="hh-callout muted">Adaptive TDEE needs at least 10 days of nutrition and 3 weigh-ins in two weeks. It will appear here once there is enough.</div>}
      </Card>

      <Card title="This week">
        <div className="hh-grid">
          <Stat label="Target" value={fmt(target?.kcal)} unit=" kcal" />
          <Stat label="Protein" value={fmt(target?.protein_g)} unit=" g" />
          <Stat label="Carbs" value={fmt(target?.carbs_g)} unit=" g" />
          <Stat label="Fat" value={fmt(target?.fat_g)} unit=" g" />
          <Stat label="Projected rate" value={target?.rateKgWeek == null ? '-' : (target.rateKgWeek > 0 ? '+' : '') + target.rateKgWeek} unit=" kg/wk" />
          <Stat label="Safety floor" value={fmt(target?.floor)} unit=" kcal" />
        </div>
      </Card>
    </>}

    {tab === 'activities' && <>
      {selActivity != null && <ActivityDetail id={selActivity} onClose={() => setSelActivity(null)} />}
      <Card title="Imported activities" sub="From Health Sync files">
        {!activities && <Empty>Loading…</Empty>}
        {activities && activities.length === 0 && <Empty>No activity files imported yet. Drop a CSV, FIT, GPX, TCX or KML in the sync folder.</Empty>}
        {activities && activities.map(a => <button key={a.id} type="button" className="hh-act" onClick={() => setSelActivity(a.id)}>
          <span className="hh-act-main">
            <b>{a.activity || 'activity'}</b>
            <small>{dayLabel(String(a.start_at).slice(0, 10))} {timeLabel(a.start_at)}</small>
          </span>
          <span className="hh-act-side">
            <b>{a.distance_m == null ? fmtClock(a.duration_s) : fmt(a.distance_m / 1000, 2) + ' km'}</b>
            <small>{a.distance_m == null ? '' : fmtClock(a.duration_s)}{a.calories ? ` · ${fmt(a.calories)} kcal` : ''}</small>
          </span>
        </button>)}
      </Card>
      <Card title="Strength training" sub="Read only, from openGym, last 90 days">
        {overview?.strength?.length ? overview.strength.slice(-20).reverse().map(s =>
          <div key={s.id} className="hh-row"><span>{dayLabel(s.day)} · {s.name}</span><span>{fmtDur(s.durationMin)} · {s.sets} sets</span></div>)
          : <Empty>No strength sessions in this range.</Empty>}
      </Card>
    </>}

    {tab === 'data' && <>
      <Card title="Sources" sub="Where files are read from">
        {status?.sources?.map(s => <div key={s.id} className="hh-source">
          <div>
            <b>{s.name}</b>
            <small>{s.configured ? (s.lastSyncAt ? `last sync ${timeLabel(s.lastSyncAt)}` : 'ready, not synced yet') : 'not configured'}</small>
          </div>
          <button type="button" className={'hh-toggle' + (s.enabled ? ' on' : '')} disabled={!s.configured}
            aria-pressed={s.enabled} onClick={() => toggleSource(s)}><span /></button>
        </div>)}
        {status && !status.canSync && <div className="hh-callout">Set HEALTH_HUB_UID and either HEALTH_LOCAL_DIR or the Google Drive values in .env, then restart the health-hub container.</div>}
      </Card>

      <Card title="Upload a file" sub="CSV, FIT, GPX, TCX or KML">
        <input ref={fileRef} type="file" accept=".csv,.fit,.gpx,.tcx,.kml" disabled={busy === 'upload'}
          onChange={e => upload(e.target.files?.[0])} />
        {uploadMsg && <div className="hh-note">{uploadMsg}</div>}
      </Card>

      <Card title="Sync history" right={<button type="button" className="hh-link" onClick={syncNow} disabled={!!busy || !status?.canSync}>Sync now</button>}>
        {!runs && <Empty>Loading…</Empty>}
        {runs && runs.length === 0 && <Empty>No sync has run yet.</Empty>}
        {runs && runs.map(r => <div key={r.id} className="hh-row">
          <span>{timeLabel(r.started_at)} · {r.trigger}</span>
          <span className={'hh-status ' + r.status}>{r.status} · {r.rows_written} rows · {r.files_new}/{r.files_seen} new</span>
        </div>)}
      </Card>

      <Card title="Files" sub="Newest first, with diagnostics for unknown formats">
        {!files && <Empty>Loading…</Empty>}
        {files && files.length === 0 && <Empty>No file read yet.</Empty>}
        {files && files.map(f => <details key={f.id} className="hh-file">
          <summary>
            <span>{f.name}</span>
            <span className={'hh-status ' + f.status}>{f.status}</span>
          </summary>
          <div className="hh-file-meta">{f.ext} · {f.size == null ? '-' : fmt(f.size / 1024, 1) + ' KB'} · {f.imported_at ? timeLabel(f.imported_at) : 'not imported'}</div>
          {f.error && <div className="hh-error small">{f.error}</div>}
          {f.preview && <pre className="hh-preview">{f.preview}</pre>}
        </details>)}
      </Card>

      <Card title="Account" sub="Data is stored under this openGym account">
        <div className="hh-row"><span>Account ID</span><code>{status?.account || '-'}</code></div>
        <div className="hh-row"><span>Timezone</span><span>{status?.tz}</span></div>
        <div className="hh-row"><span>Background sync</span><span>{status?.scheduler?.on ? `every ${status.scheduler.minutes} min` : 'off'}</span></div>
      </Card>
    </>}

    {tab === 'connections' && <ConnectionsPage status={status} busy={busy} onSync={syncNow} />}
    </>}
    {player && <BreathingPlayer exercise={player.exercise} minutes={player.minutes} initialDesign={breathDesign} onDesignChange={changeBreathDesign}
      onClose={() => setPlayer(null)}
      onFinish={async payload => {
        try {
          await sendJson('breathing-sessions', 'POST', payload)
          setSavedMsg(`Atemübung gespeichert: ${payload.exerciseName} · ${payload.breaths} Atemzüge${payload.completed ? '' : ' (vorzeitig beendet)'}.`)
        } catch (e) {
          setError(e.message)
        }
        setPlayer(null)
        setBreathKey(k => k + 1)
        await load()
      }} />}
    {manualMetric && <ManualEntry initialMetric={manualMetric} defaultDay={today} onClose={() => setManualMetric(null)} onSaved={manualSaved} />}
  </div>
}
