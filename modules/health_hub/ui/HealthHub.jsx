/* Health Hub: the screen behind /health-hub. It is a route in the existing openGym app on
 * purpose: the PWA's service worker, theme and session come for free, and on the phone a reload
 * is the whole update. The code itself stays in modules/health_hub so the core only carries one
 * lazy route and one menu row.
 *
 * All data comes from the module's own API under /health-hub/api. Nothing here writes to the
 * openGym store or the core document; strength workouts are shown read only. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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

const TABS = [
  ['today', 'Today'], ['trends', 'Trends'], ['goal', 'Goal'], ['activities', 'Activities'], ['data', 'Data'], ['connections', 'Connect'], ['account', 'Account']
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

export default function HealthHub({ initialTab } = {}) {
  const [tab, setTab] = useState(initialTab === 'account' ? 'account' : 'today')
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
  const [savedMsg, setSavedMsg] = useState('')
  const [goalForm, setGoalForm] = useState(null)
  const [uploadMsg, setUploadMsg] = useState('')
  const fileRef = useRef(null)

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
    <div className="hdr">
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>Health Hub</h1>
        <div className="sub">{status ? `Last sync ${status.lastRun?.finished_at ? timeLabel(status.lastRun.finished_at) : 'never'}` : 'Loading…'}</div>
      </div>
      <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
        {busy === 'sync' ? 'Syncing…' : 'Sync now'}
      </button>
      <button type="button" className="hh-btn secondary" onClick={() => setTab('account')} style={{ marginLeft: 8 }} aria-label="Account and settings">
        ⚙️
      </button>
    </div>

    <Tabs value={tab} onChange={next => { setTab(next); setSelMetric(null); setSavedMsg('') }} />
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
            <Tile metaKey="respiration" onClick={() => setSelMetric('respiration')}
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

    {overview && tab === 'account' && goalForm && <>
      <Card title="Account" sub="Health Hub profile for this openGym account">
        <div className="hh-row"><span>Account ID</span><code>{status?.account || '-'}</code></div>
        <div className="hh-row"><span>Timezone</span><span>{status?.tz}</span></div>
        <div className="hh-row"><span>Background sync</span><span>{status?.scheduler?.on ? `every ${status.scheduler.minutes} min` : 'off'}</span></div>
        <div className="hh-row"><span>Current weight</span><span>{overview.weight ? `${fmt(overview.weight.kg, 1)} kg · ${dayLabel(overview.weight.day)}${overview.weight.source === 'opengym' ? ' · from openGym' : ''}` : '-'}</span></div>
        <div className="hh-row"><span>Target weight</span><span>{goalForm.targetWeightKg == null ? '-' : `${fmt(goalForm.targetWeightKg, 1)} kg`}</span></div>
        <div className="hh-actions">
          <button type="button" className="hh-btn primary" onClick={() => openManual('weight')}>+ Wert eintragen</button>
          <button type="button" className="hh-btn secondary" onClick={exportData}>Export data (JSON)</button>
        </div>
      </Card>

      <Card title="Profile & body data" sub="Mifflin-St Jeor needs these. A value your openGym profile already has wins.">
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
        <label className="hh-field"><span>Target weight (kg)</span>
          <input type="number" step="0.1" value={goalForm.targetWeightKg ?? ''} placeholder="e.g. 110"
            onChange={e => setGoalForm({ ...goalForm, targetWeightKg: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={saveGoals}>
          {busy === 'goals' ? 'Saving…' : 'Save profile'}
        </button>
      </Card>

      <Card title="Calories & macros" sub="Activity level and targets behind the calorie card">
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
        <div className="hh-breakdown">
          <div><span>Calorie target today</span><b>{fmt(target?.kcal)} kcal</b></div>
          <div><span>Protein / Carbs / Fat</span><b>{fmt(target?.protein_g)} / {fmt(target?.carbs_g)} / {fmt(target?.fat_g)} g</b></div>
        </div>
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={saveGoals}>
          {busy === 'goals' ? 'Saving…' : 'Save goals'}
        </button>
      </Card>

      <Card title="Data & connections" sub="Google Drive, local folder and sync state">
        {status?.sources?.map(s => <div key={s.id} className="hh-row">
          <span>{s.name}</span>
          <span>{s.configured ? (s.lastSyncAt ? `last sync ${timeLabel(s.lastSyncAt)}` : 'ready, not synced yet') : 'not configured'}</span>
        </div>)}
        <div className="hh-row"><span>Stored</span><span>{fmt(status?.counts?.samples)} readings · {fmt(status?.counts?.workouts)} activities · {fmt(status?.counts?.days)} days</span></div>
        <div className="hh-row"><span>Last sync</span><span>{status?.lastRun ? `${status.lastRun.status} · ${status.lastRun.rows_written} rows` : '-'}</span></div>
        <div className="hh-actions">
          <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
            {busy === 'sync' ? 'Syncing…' : 'Sync now'}
          </button>
          <button type="button" className="hh-btn secondary" onClick={() => setTab('connections')}>Drive setup guide</button>
          <button type="button" className="hh-btn secondary" onClick={() => setTab('data')}>Data overview</button>
          <a className="hh-btn secondary hh-linkbtn" href="#/settings">openGym app settings</a>
        </div>
      </Card>
    </>}

    {tab === 'connections' && <ConnectionsPage status={status} busy={busy} onSync={syncNow} />}
    {manualMetric && <ManualEntry initialMetric={manualMetric} defaultDay={today} onClose={() => setManualMetric(null)} onSaved={manualSaved} />}
  </div>
}
