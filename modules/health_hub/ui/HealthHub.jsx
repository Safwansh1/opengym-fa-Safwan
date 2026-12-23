/* Health Hub: the screen behind /health-hub. It is a route in the existing openGym app on
 * purpose: the PWA's service worker, theme and session come for free, and on the phone a reload
 * is the whole update. The code itself stays in modules/health_hub so the core only carries one
 * lazy route and one menu row.
 *
 * All data comes from the module's own API under /health-hub/api. Nothing here writes to the
 * openGym store or the core document; strength workouts are shown read only. */
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useStore } from '../../../frontend/src/store/useStore.js'
import { AvatarSection } from '../../../frontend/src/components/Avatar.jsx'
import { effectiveRoutineIds, effectiveRoutines } from '../../../frontend/src/lib/history.js'
import { windowForDay, windowLabel, routinesWindow, planWindow } from '../../../frontend/src/lib/training-window.js'
import { addDaysIso, weekdayOf, calendarWindowFor, calendarNote } from '../../../frontend/src/lib/dayflow.js'
import Heatmap from '../../../frontend/src/components/Heatmap.jsx'
import { RuleOptions } from '../../../frontend/src/components/StreakRule.jsx'
import { currentRule, setStreakRule } from '../../../frontend/src/lib/streak-rule.js'
import { streakInfo } from '../../../frontend/src/lib/streak.js'
import { exportPlanIcs, GOOGLE_CALENDAR_IMPORT_URL } from '../../../frontend/src/lib/calendar-export.js'
import { startFlow } from '../../../frontend/src/sheets.jsx'
import ErrorBoundary from '../../../frontend/src/components/ErrorBoundary.jsx'
import WhoBmi from '../../../frontend/src/components/WhoBmi.jsx'
import { StayFitView, ShoppingList, AiSettingsPanel, NutritionSettingsPanel, loadStayFitLocalFile, saveStayFitLocalFile } from './StayFit.jsx'
import {
  upsertIllnessDay as upsertLocalIllness, upsertMedication as upsertLocalMedication,
  tombstoneEntry as tombstoneLocal, activeMedications as localActiveMedications,
  illnessInRange as localIllnessInRange, doctorSummaryFromLocal
} from '../../../frontend/src/lib/stayfit-local.js'
import { widgetActionOfHash, WIDGET_DEEP_LINKS, widgetFeedUrl, widgetPageUrl, extractWidgetToken } from '../../../frontend/src/lib/widget-links.js'
import { printDoctorSummary } from '../../../frontend/src/lib/doctor-print.js'
import { readHealthCache, writeHealthCache, cacheMatchesAccount } from '../../../frontend/src/lib/health-cache.js'
import { fmtAgo, isoOf } from '../../../frontend/src/lib/format.js'
import { healthHubGet, healthHubSend } from '../../../frontend/src/lib/healthhub-api.js'
import { registerOverlayBack } from '../../../frontend/src/lib/back.js'
import { GLASS_THEMES, glassThemeById, persistGlassTheme, storedGlassTheme } from '../../../frontend/src/lib/glass-theme.js'
import { setSystemBarsLight } from '../../../frontend/src/lib/system-bars.js'
import { buildLocalOverview, localDaySamples, localMetricPoints, mergeDailyRows, mergeMetricPoints, sleepDurationScore } from '../../../frontend/src/lib/health-local.js'
import { estimateStressSeries, stressBand } from '../../../frontend/src/lib/stress-estimate.js'
import { HEALTH_FILE, refreshLocalSamples, healthStatus, saveManualEntry, pushManualEntries, onHealthChange } from '../../../frontend/src/lib/health-sync.js'
import { readJsonFile } from '../../../frontend/src/lib/mobile.js'
import DayflowPanel from './Dayflow.jsx'
import WaterGlass from './WaterGlass.jsx'
import MedicationsSection from './Medications.jsx'
import TodayDash from './TodayDash.jsx'
import { TageszieleCard, TageszieleDetail } from './Tagesziele.jsx'
import { HeartEkgDetail, VitalDetail, WaterDetail, MeasureDaysPicker, requiredMeasureDays, saveMeasureDaysLocal } from './VitalDetail.jsx'
import { OnboardingWizard, PrognosisCard } from './Onboarding.jsx'
import './health-hub.css'

// Offline fallback data for the detail pages: the samples this phone itself read
// (health file localSamples), and day rows from the last server cache first.
async function loadLocalSamples() {
  try {
    const hf = await readJsonFile(HEALTH_FILE)
    return hf?.localSamples || {}
  } catch { return {} }
}
async function localDailyForRange(from, to) {
  // Local-first: the phone's own Health Connect rows sit on top of the server
  // cache per day when both exist (mergeDailyRows: local non-null wins).
  const samples = await loadLocalSamples()
  const localRows = buildLocalOverview(samples, { from, to }).daily
  const c = readHealthCache()
  if (c?.overview && cacheMatchesAccount(c, useStore.getState().user?.id)) {
    const cacheRows = (c.overview.daily || []).filter(r => r.day >= from && r.day <= to)
    return mergeDailyRows(cacheRows, localRows)
  }
  return localRows
}

function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}

// API calls go through lib/healthhub-api.js: paired, they target the paired server
// with its bearer; unpaired, they stay relative with cookies as before.
const getJson = path => healthHubGet(path, { apiBase: apiBase() })
const sendJson = (path, method, body) => healthHubSend(path, method, body, { apiBase: apiBase() })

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
  ['today', 'Heute'], ['stayfit', 'Stay Fit'], ['breathing', 'Atmen'], ['berichte', 'Berichte'], ['activities', 'Aktivitäten']
]

/* The daily-goal denominator for the steps tile. The module has no per-user steps
 * goal of its own, so the Huawei-style 10,000 default is shown as the reference. */
const STEPS_GOAL = 10000

function Tabs({ value, onChange }) {
  return <div className="hh-tabs" role="tablist" aria-label="Health Hub">
    {TABS.map(([id, label]) => (
      <button key={id} type="button" role="tab" aria-selected={value === id}
        className={'hh-tab' + (value === id ? ' on' : '')}
        onClick={e => { e.currentTarget.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); onChange(id) }}>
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
    <span className="hh-trend-foot">Ø {avg == null ? '-' : fmt(avg, metric.digits)}{metric.unit} · {points.length} Tage</span>
  </button>
}

/* Everything a tile and its detail view need about one metric: the daily_metrics
 * column, display shape, tile colour/icon, and which manual-entry metric (if any)
 * feeds it. `manual` is the key the manual sheet posts to /manual. */
const METRIC_META = {
  sleep: { label: 'Schlaf', col: 'sleep_min', unit: ' min', digits: 0, color: 'var(--blue)', icon: '🌙' },
  steps: { label: 'Schritte', col: 'steps', unit: '', digits: 0, color: 'var(--green)', icon: '👣' },
  heart_rate: { label: 'Puls', col: 'hr_avg', unit: ' bpm', digits: 0, color: 'var(--red)', icon: '❤️' },
  spo2: { label: 'SpO2', col: 'spo2_avg', unit: ' %', digits: 0, color: 'var(--teal)', icon: '🫁' },
  weight: { label: 'Gewicht', col: 'weight_kg', unit: ' kg', digits: 1, color: 'var(--purple)', icon: '⚖️', manual: 'weight' },
  bp: { label: 'Blutdruck', col: 'bp_sys', unit: ' mmHg', digits: 0, color: 'var(--orange)', icon: '🩺', manual: 'bp' },
  skin_temp: { label: 'Hauttemperatur', col: 'skin_temp_c', unit: ' °C', digits: 1, color: 'var(--teal)', icon: '🌡️', manual: 'skin_temp' },
  stress: { label: 'Stress', col: 'stress_avg', unit: '', digits: 0, color: 'var(--orange)', icon: '🧘', manual: 'stress' },
  glucose: { label: 'Blutzucker', col: 'glucose', unit: ' mmol/L', digits: 1, color: 'var(--orange)', icon: '🍬', manual: 'glucose' },
  respiration: { label: 'Atmung', col: 'respiration', unit: ' /min', digits: 0, color: 'var(--teal)', icon: '🌬️', manual: 'respiration' },
  water: { label: 'Wasser', col: 'water_ml', unit: ' ml', digits: 0, color: 'var(--blue)', icon: '💧', manual: 'water' },
  resting_hr: { label: 'Ruhepuls', col: 'resting_hr', unit: ' bpm', digits: 0, color: 'var(--red)', icon: '💓', manual: 'resting_hr' }
}

const MANUAL_OPTIONS = [
  ['weight', 'Gewicht (kg)'],
  ['kcal_in', 'Mahlzeit / Kalorien (kcal)'],
  ['bp', 'Blutdruck (mmHg)'],
  ['skin_temp', 'Hauttemperatur (°C)'],
  ['stress', 'Stress (0-100)'],
  ['glucose', 'Blutzucker (mmol/L)'],
  ['respiration', 'Atmung (/min)'],
  ['water', 'Wasser (ml)'],
  ['resting_hr', 'Ruhepuls (bpm)']
]

/* The sleep-phase strip: deep, light, REM and awake as shares of the night. */
function SleepPhaseBar({ row }) {
  const parts = [
    ['Tief', row?.sleep_deep, '#6366f1'],
    ['Leicht', row?.sleep_light, '#a855f7'],
    ['REM', row?.sleep_rem, '#22d3ee'],
    ['Wach', row?.sleep_awake, '#fb923c']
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

function Tile({ metaKey, glow, icon, label, value, sub, children, onClick }) {
  const meta = METRIC_META[metaKey]
  const accent = glow || meta?.color || 'var(--acc)'
  const style = { background: `color-mix(in srgb, ${accent} 18%, transparent)`, color: accent }
  return <button type="button" className="hh-tile" onClick={onClick} aria-label={`${label || meta?.label || ''} Details`}
    style={{ '--hh-glow': accent }}>
    <span className="hh-tile-head">
      <span className="hh-badge" style={style} aria-hidden="true">{icon || meta?.icon}</span>
      <span className="hh-tile-label">{label || meta?.label}</span>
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
/* "+ Wert eintragen": a reading the sync cannot deliver (weight scale, blood
 * pressure cuff, skin temperature, ...), stored through POST /manual as source
 * 'manual'. Numbers accept the comma decimal ("28,9") German keyboards produce.
 * ManualForm is the bare form; ManualEntry wraps it in the bottom sheet, and the
 * Eintragen modal reuses it as its Vitalwert tab. */
function ManualForm({ initialMetric = 'weight', defaultDay, onSaved }) {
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
    if (v == null) { setMsg('Bitte eine Zahl eingeben.'); return }
    let v2 = null
    if (metric === 'bp') {
      v2 = parseNum(value2)
      if (v2 == null) { setMsg('Bitte Systolisch und Diastolisch eingeben.'); return }
    }
    setBusy(true)
    try {
      // Local first: saved on this phone straight away (and shown from there),
      // the server push follows whenever it is reachable — never the other way round.
      const at = new Date(`${day}T${time}:00`).toISOString()
      await saveManualEntry({ metric, value: v, value2: v2, at })
      await pushManualEntries().catch(() => {})
      onSaved(metric)
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy(false)
    }
  }
  const placeholder = metric === 'weight' ? '116,2' : metric === 'skin_temp' ? '28,9' : metric === 'bp' ? '120' : metric === 'kcal_in' ? '650' : ''
  return <>
    <label className="hh-field"><span>Messwert</span>
      <select value={metric} onChange={e => setMetric(e.target.value)}>
        {MANUAL_OPTIONS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select>
    </label>
    {metric === 'bp' ? <>
      <label className="hh-field"><span>Systolisch (mmHg)</span>
        <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder="120" />
      </label>
      <label className="hh-field"><span>Diastolisch (mmHg)</span>
        <input inputMode="decimal" value={value2} onChange={e => setValue2(e.target.value)} placeholder="80" />
      </label>
    </> : <label className="hh-field"><span>Wert</span>
      <input inputMode="decimal" value={value} onChange={e => setValue(e.target.value)} placeholder={placeholder} />
    </label>}
    <div className="hh-form-row">
      <label className="hh-field"><span>Tag</span>
        <input type="date" value={day} onChange={e => setDay(e.target.value)} />
      </label>
      <label className="hh-field"><span>Uhrzeit</span>
        <input type="time" value={time} onChange={e => setTime(e.target.value)} />
      </label>
    </div>
    {msg && <div className="hh-error small" role="alert">{msg}</div>}
    <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
      {busy ? 'Wird gespeichert…' : 'Wert speichern'}
    </button>
  </>
}

function ManualEntry({ initialMetric = 'weight', defaultDay, onClose, onSaved }) {
  useEffect(() => registerOverlayBack(() => { onClose?.(); return true }, 20), [onClose])
  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet" role="dialog" aria-modal="true" aria-label="+ Wert eintragen" onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>+ Wert eintragen</h2>
        <button type="button" className="hh-link" onClick={onClose}>Abbrechen</button>
      </div>
      <p className="hh-note">Für Werte, die Health Sync nicht liefert. Manuelle Einträge bleiben bei späteren Syncs erhalten und erscheinen sofort auf den Kacheln.</p>
      <ManualForm initialMetric={initialMetric} defaultDay={defaultDay} onSaved={onSaved} />
    </div>
  </div>
}

const SYMPTOM_OPTIONS = ['Übelkeit / Erbrechen', 'Fieber', 'Kopfschmerzen', 'Halsschmerzen', 'Erschöpfung', 'Magen-Darm', 'Husten', 'Schnupfen', 'Gliederschmerzen']

function IllnessForm({ defaultDay, onSaved }) {
  const [day, setDay] = useState(defaultDay || todayISO())
  const [picked, setPicked] = useState([])
  const [cause, setCause] = useState('')
  const [meds, setMeds] = useState('')
  const [notes, setNotes] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const toggle = s => setPicked(p => (p.includes(s) ? p.filter(x => x !== s) : [...p, s]))
  const submit = async () => {
    setBusy(true); setMsg('')
    try {
      await sendJson('illness-days', 'POST', { day, symptoms: picked, cause, meds, notes })
      onSaved()
    } catch (e) {
      // Offline: keep the sick day on this phone; Phase 4 pushes it up.
      try {
        const store = await loadStayFitLocalFile()
        await saveStayFitLocalFile(upsertLocalIllness(store, { day, symptoms: picked, cause, meds, notes }))
        onSaved()
      } catch { setMsg(e.message) }
    } finally { setBusy(false) }
  }
  return <>
    <label className="hh-field"><span>Tag</span>
      <input type="date" value={day} onChange={e => setDay(e.target.value)} />
    </label>
    <div className="hh-field"><span>Symptome</span>
      <div className="hh-chips">
        {SYMPTOM_OPTIONS.map(s =>
          <button key={s} type="button" aria-pressed={picked.includes(s)}
            className={'hh-chip' + (picked.includes(s) ? ' on' : '')} onClick={() => toggle(s)}>{s}</button>)}
      </div>
    </div>
    <label className="hh-field"><span>Vermuteter Auslöser / Ursache</span>
      <input value={cause} onChange={e => setCause(e.target.value)} placeholder="z. B. Erkältung, verdorbene Mahlzeit" />
    </label>
    <label className="hh-field"><span>Medikamente & Maßnahmen</span>
      <textarea rows={2} value={meds} onChange={e => setMeds(e.target.value)} placeholder="z. B. Ibuprofen 400 mg, viel Tee" />
    </label>
    <label className="hh-field"><span>Notizen (optional)</span>
      <textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} />
    </label>
    {msg && <div className="hh-error small" role="alert">{msg}</div>}
    <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
      {busy ? 'Wird gespeichert…' : 'Krankentag speichern'}
    </button>
  </>
}

function DoctorForm({ defaultDay, onSaved }) {
  const [day, setDay] = useState(defaultDay || todayISO())
  const [doctor, setDoctor] = useState('')
  const [specialty, setSpecialty] = useState('')
  const [findings, setFindings] = useState('')
  const [recommendation, setRecommendation] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!doctor.trim()) { setMsg('Bitte Arzt/Fachrichtung angeben.'); return }
    setBusy(true); setMsg('')
    try {
      await sendJson('doctor-reports', 'POST', { day, doctor, specialty, findings, recommendation })
      onSaved()
    } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }
  return <>
    <label className="hh-field"><span>Tag</span>
      <input type="date" value={day} onChange={e => setDay(e.target.value)} />
    </label>
    <label className="hh-field"><span>Arzt</span>
      <input value={doctor} onChange={e => setDoctor(e.target.value)} placeholder="Name der Praxis / des Arztes" />
    </label>
    <label className="hh-field"><span>Fachrichtung</span>
      <input value={specialty} onChange={e => setSpecialty(e.target.value)} placeholder="z. B. Allgemeinmedizin" />
    </label>
    <label className="hh-field"><span>Befund</span>
      <textarea rows={3} value={findings} onChange={e => setFindings(e.target.value)} placeholder="Was wurde festgestellt?" />
    </label>
    <label className="hh-field"><span>Empfehlung</span>
      <textarea rows={2} value={recommendation} onChange={e => setRecommendation(e.target.value)} placeholder="Was wurde empfohlen?" />
    </label>
    {msg && <div className="hh-error small" role="alert">{msg}</div>}
    <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
      {busy ? 'Wird gespeichert…' : 'Arztbericht speichern'}
    </button>
  </>
}

/* The "+ Eintragen" modal: vital sign, sick day, doctor report in one sheet. */
function EintragenModal({ initialTab = 'vital', defaultDay, onClose, onSaved }) {
  useEffect(() => registerOverlayBack(() => { onClose?.(); return true }, 20), [onClose])
  const [tab, setTab] = useState(initialTab)
  const done = () => onSaved(tab)
  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet" role="dialog" aria-modal="true" aria-label="+ Eintragen" onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>+ Eintragen</h2>
        <button type="button" className="hh-link" onClick={onClose}>Abbrechen</button>
      </div>
      <div className="hh-tabs" role="tablist" aria-label="Eintragart">
        {[['vital', 'Vitalwert'], ['krank', 'Krankentag'], ['arzt', 'Arztbericht']].map(([id, label]) =>
          <button key={id} type="button" role="tab" aria-selected={tab === id}
            className={'hh-tab' + (tab === id ? ' on' : '')} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'vital' && <ManualForm initialMetric="weight" defaultDay={defaultDay} onSaved={() => onSaved('vital')} />}
      {tab === 'krank' && <IllnessForm defaultDay={defaultDay} onSaved={done} />}
      {tab === 'arzt' && <DoctorForm defaultDay={defaultDay} onSaved={done} />}
    </div>
  </div>
}

/* Krankentagebuch + Arztberichte list, shared by the illness detail page and
 * the Konto data tab. */
function IllnessLists({ refreshKey, onAdd }) {
  const [days, setDays] = useState(null)
  const [reports, setReports] = useState(null)
  const [err, setErr] = useState('')
  const [localMode, setLocalMode] = useState(false)
  const loadLocal = useCallback(async () => {
    const store = await loadStayFitLocalFile()
    const local = illnessInRange(store, '0000-01-01', '9999-12-31')
    setDays(local.map(d => ({ ...d, id: d.clientId })))
    setReports([])
    setLocalMode(true)
    setErr('')
  }, [])
  const load = useCallback(async () => {
    try {
      const [d, r] = await Promise.all([getJson('illness-days'), getJson('doctor-reports')])
      setDays(d.days || [])
      setReports(r.reports || [])
      setErr('')
      setLocalMode(false)
    } catch (e) {
      // Offline: the illness diary kept on this phone (doctor reports stay server-only).
      try { await loadLocal() } catch { setErr(e.message) }
    }
  }, [loadLocal])
  useEffect(() => { load() }, [load, refreshKey])
  const del = async (path, id) => {
    try { await sendJson(path + '/' + id, 'DELETE', {}); await load() }
    catch (e) {
      if (path !== 'illness-days') { setErr(e.message); return }
      try {
        const entry = (days || []).find(d => String(d.id) === String(id))
        const store = await loadStayFitLocalFile()
        const key = entry?.clientId || `srv-${id}`
        await saveStayFitLocalFile(tombstoneLocal(store, 'illnessDays', key, Date.now(),
          entry ? { day: entry.day, symptoms: entry.symptoms || [] } : {}))
        await loadLocal()
      } catch { setErr(e.message) }
    }
  }
  return <>
    {err && <div className="hh-error small" role="alert">{err}</div>}
    {localMode && <div className="hh-note" role="status">Offline · lokale Handy-Daten, kein Server nötig — der Sync folgt automatisch.</div>}
    <div className="hh-actions">
      <button type="button" className="hh-btn secondary" onClick={() => onAdd('krank')}>+ Krankentag</button>
      <button type="button" className="hh-btn secondary" onClick={() => onAdd('arzt')}>+ Arztbericht</button>
    </div>
    {days && days.length === 0 && reports && reports.length === 0 && <Empty>Keine Krankentage oder Arztberichte eingetragen.</Empty>}
    {days && days.map(d => <div key={d.id} className="hh-row">
      <span>{dayLabel(d.day)}
        <small className="hh-blocksub">{(d.symptoms || []).join(' · ')}{d.cause ? ` · Ursache: ${d.cause}` : ''}{d.meds ? ` · ${d.meds}` : ''}</small>
      </span>
      <button type="button" className="hh-link" onClick={() => del('illness-days', d.id)}>Löschen</button>
    </div>)}
    {reports && reports.map(r => <div key={r.id} className="hh-row">
      <span>{r.doctor}{r.specialty ? ` (${r.specialty})` : ''}
        <small className="hh-blocksub">{dayLabel(r.day)}{r.findings ? ` · ${r.findings}` : ''}{r.recommendation ? ` · Empfehlung: ${r.recommendation}` : ''}</small>
      </span>
      <button type="button" className="hh-link" onClick={() => del('doctor-reports', r.id)}>Löschen</button>
    </div>)}
  </>
}


/* One-page doctor printout (frontend/src/lib/doctor-print.js over print-doc): the last
 * 7/14/30 days of illness, active medications and vital averages, via the browser print
 * dialog or the phone print sheet. */
function DoctorExportButtons() {
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(0)
  const print = async days => {
    setBusy(days); setErr('')
    try {
      const summary = await getJson('doctor-summary?days=' + days)
      await printDoctorSummary(summary)
    } catch (e) {
      // Offline: build the same one-page summary from this phone's own data.
      try {
        const [hf, store] = await Promise.all([
          readJsonFile(HEALTH_FILE).catch(() => null),
          loadStayFitLocalFile()
        ])
        const to = todayISO()
        const from = addDays(to, -(days - 1))
        const ov = buildLocalOverview(hf?.localSamples || {}, { from, to })
        await printDoctorSummary(doctorSummaryFromLocal(store, ov.daily, days, to))
      } catch { setErr(e.message) }
    } finally { setBusy(0) }
  }
  return <div style={{ marginTop: 22 }}>
    <h3>Zusammenfassung für den Arzttermin</h3>
    <div className="hh-actions">
      {[7, 14, 30].map(days =>
        <button key={days} type="button" className="hh-btn secondary" disabled={!!busy} onClick={() => print(days)}>
          {busy === days ? 'Wird erstellt…' : `Letzte ${days} Tage drucken`}
        </button>)}
    </div>
    <small className="hh-blocksub">Eine Seite: Krankheitstage und Symptome, aktive Medikamente, Schlaf/Puls/SpO2/Schritte im Durchschnitt.</small>
    {err && <div className="hh-error small" role="alert">{err}</div>}
  </div>
}

/* Interactive bar chart shared by every detail page: fixed time slots
 * (24 hours / 7 weekdays / a calendar month / 12 months), empty slots stay
 * visible as gaps, and hovering or tapping a bar shows a crosshair, a floating
 * tooltip right above the bar and drives the headline value via onSelect. */
function BarChart({ points, color, colorFor, formatValue, onSelect, goalLine, dense, emptyText = 'Keine Daten in diesem Zeitraum' }) {
  const [active, setActive] = useState(null)
  const filled = (points || []).filter(p => num(p.value) != null)
  if (!filled.length) return <div className="hh-empty-chart">{emptyText}</div>
  const max = Math.max(1, ...filled.map(p => Math.abs(p.value) || 0), goalLine?.value || 0)
  const current = active != null ? points[active] : null
  const choose = i => {
    const next = active === i ? null : i
    setActive(next)
    onSelect?.(next == null ? null : points[next])
  }
  const hover = i => { if (num(points[i].value) == null) return; setActive(i); onSelect?.(points[i]) }
  const pctOf = v => Math.max(0, Math.min(100, (Math.abs(v) / max) * 100))
  return <div className="hh-chartwrap">
    <div className={'hh-chart' + (dense ? ' dense' : '')} role="img" aria-label={`${filled.length} Werte`}>
      {points.map((p, i) => num(p.value) == null
        ? <span key={i} className="hh-barempty" aria-hidden="true" />
        : <button key={i} type="button" className={'hh-barcol' + (active === i ? ' on' : '')}
            style={{ height: `${Math.max(3, pctOf(p.value))}%`, background: colorFor ? colorFor(p.value, p) : color }}
            aria-label={`${p.label}: ${formatValue(p.value)}${p.sub ? ', ' + p.sub : ''}`}
            onMouseEnter={() => hover(i)} onFocus={() => hover(i)} onClick={() => choose(i)} />)}
      {goalLine && num(goalLine.value) != null && <span className="hh-goalline" style={{ bottom: `${pctOf(goalLine.value)}%` }} aria-hidden="true">
        <em>{goalLine.label}</em>
      </span>}
      {current && num(current.value) != null && <>
        <span className="hh-crosshair" style={{ left: `${((active + 0.5) / points.length) * 100}%` }} aria-hidden="true" />
        <span className="hh-floatingtip" role="status"
          style={{ left: `${Math.max(14, Math.min(86, ((active + 0.5) / points.length) * 100))}%`, bottom: `calc(${pctOf(current.value)}% + 12px)` }}>
          {current.label} · {formatValue(current.value)}{current.sub ? ` · ${current.sub}` : ''}
        </span>
      </>}
    </div>
    <div className="hh-charttip" aria-hidden="true">{current && num(current.value) != null
      ? `${current.label} · ${formatValue(current.value)}`
      : (dense ? 'Stunde ohne Messung bleibt leer' : 'Tippe oder fahre über einen Balken für den genauen Wert')}</div>
  </div>
}

/* Min-max range bars (heart rate spans, SpO2-style capsules turned vertical):
 * each slot shows the segment between the day's low and high. */
function RangeBarChart({ points, color, scaleMin, scaleMax, formatValue, onSelect, emptyText = 'Keine Daten in diesem Zeitraum' }) {
  const [active, setActive] = useState(null)
  const filled = (points || []).filter(p => num(p.min) != null && num(p.max) != null)
  if (!filled.length) return <div className="hh-empty-chart">{emptyText}</div>
  const lo = scaleMin ?? Math.min(...filled.map(p => p.min))
  const hi = scaleMax ?? Math.max(...filled.map(p => p.max)) * 1.05
  const span = Math.max(1, hi - lo)
  const current = active != null ? points[active] : null
  const choose = i => {
    const next = active === i ? null : i
    setActive(next)
    onSelect?.(next == null ? null : points[next])
  }
  return <div className="hh-chartwrap">
    <div className="hh-chart" role="img" aria-label={`${filled.length} Spannen`}>
      {points.map((p, i) => num(p.min) == null
        ? <span key={i} className="hh-barempty" aria-hidden="true" />
        : <span key={i} className="hh-rangebar">
            <span className="hh-rangeseg" style={{
              bottom: `${Math.max(0, ((p.min - lo) / span) * 100)}%`,
              height: `${Math.max(3, ((p.max - p.min) / span) * 100)}%`,
              background: color, opacity: active === i ? 1 : 0.75
            }} />
            <button type="button" className="hh-rangehit"
              aria-label={`${p.label}: ${formatValue(p.min)} bis ${formatValue(p.max)}`}
              onMouseEnter={() => { setActive(i); onSelect?.(p) }}
              onFocus={() => { setActive(i); onSelect?.(p) }}
              onClick={() => choose(i)} />
          </span>)}
      {current && num(current.min) != null && <>
        <span className="hh-crosshair" style={{ left: `${((active + 0.5) / points.length) * 100}%` }} aria-hidden="true" />
        <span className="hh-floatingtip" role="status"
          style={{ left: `${Math.max(14, Math.min(86, ((active + 0.5) / points.length) * 100))}%`, bottom: `${Math.max(6, ((current.max - lo) / span) * 100)}%` }}>
          {current.label} · {formatValue(current.min)}–{formatValue(current.max)}
        </span>
      </>}
    </div>
    <div className="hh-charttip" aria-hidden="true">{current && num(current.min) != null
      ? `${current.label} · ${formatValue(current.min)}–${formatValue(current.max)}`
      : 'Tippe oder fahre über eine Spanne für den genauen Wert'}</div>
  </div>
}

/* Semicircle gauge (Stay-Fit calorie deficit): filled arc = progress to target. */
function GaugeArc({ pct, label, valueText, color = '#a3e635' }) {
  const clamped = Math.max(0, Math.min(1, num(pct) || 0))
  const len = Math.PI * 60
  return <div className="hh-gauge">
    <svg viewBox="0 0 140 82" role="img" aria-label={`${label}: ${valueText}`}>
      <path d="M10 78 A 60 60 0 0 1 130 78" className="hh-ring-track" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="11" strokeLinecap="round" />
      <path d="M10 78 A 60 60 0 0 1 130 78" fill="none" stroke={color} strokeWidth="11" strokeLinecap="round"
        strokeDasharray={`${len * clamped} ${len}`} />
    </svg>
    <div className="hh-gauge-text"><strong>{valueText}</strong><span>{label}</span></div>
  </div>
}

/* Fixed time-axis slots. Tag = 24 hour buckets (passed in as samples by the
 * caller); Woche = Mon-Sun of the anchor week; Monat = every calendar day of
 * the anchor month; Jahr = Jan-Dec of the anchor year. Empty slots keep
 * value null so the chart shows a gap instead of stretching. */
const mondayOf = day => {
  const d = new Date(day + 'T12:00:00Z')
  const wd = (d.getUTCDay() + 6) % 7
  return addDays(day, -wd)
}
const monthFirstOf = (day, shiftMonths = 0) => {
  const [y, m] = day.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + shiftMonths, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`
}
const daysInMonth = monthFirst => {
  const [y, m] = monthFirst.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}
const WEEKDAY_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

function fixedDayPoints(dayVals, mode, period) {
  const byDay = new Map(dayVals.filter(v => v.value != null).map(v => [v.day, v.value]))
  if (mode === 'woche') {
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(period.from, i)
      return { label: WEEKDAY_SHORT[i], day, value: byDay.get(day) ?? null }
    })
  }
  if (mode === 'monat') {
    const dim = daysInMonth(period.from)
    return Array.from({ length: dim }, (_, i) => {
      const day = `${period.from.slice(0, 8)}${String(i + 1).padStart(2, '0')}`
      return { label: `${i + 1}.`, day, value: byDay.get(day) ?? null }
    })
  }
  // jahr: 12 fixed month slots with the monthly average
  return MONTH_SHORT.map((label, i) => {
    const mk = `${period.from.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
    const vals = dayVals.filter(v => v.day.startsWith(mk) && v.value != null).map(v => v.value)
    return { label, value: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null }
  })
}

function fixedRangePoints(ranges, mode, period) {
  const byDay = new Map(ranges.map(r => [r.day, r]))
  if (mode === 'woche') {
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(period.from, i)
      const r = byDay.get(day)
      return r ? { label: WEEKDAY_SHORT[i], day, min: r.min, max: r.max, value: r.avg } : { label: WEEKDAY_SHORT[i], day, value: null }
    })
  }
  if (mode === 'monat') {
    const dim = daysInMonth(period.from)
    return Array.from({ length: dim }, (_, i) => {
      const day = `${period.from.slice(0, 8)}${String(i + 1).padStart(2, '0')}`
      const r = byDay.get(day)
      return r ? { label: `${i + 1}.`, day, min: r.min, max: r.max, value: r.avg } : { label: `${i + 1}.`, day, value: null }
    })
  }
  return MONTH_SHORT.map((label, i) => {
    const mk = `${period.from.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`
    const ms = ranges.filter(r => r.day.startsWith(mk))
    if (!ms.length) return { label, value: null }
    return {
      label,
      min: Math.min(...ms.map(r => r.min)), max: Math.max(...ms.map(r => r.max)),
      value: ms.reduce((a, r) => a + r.avg, 0) / ms.length
    }
  })
}

function hourlyPoints(samples, isSum) {
  const buckets = new Map()
  for (const s of samples || []) {
    const v = num(s.value)
    if (v == null) continue
    const h = new Date(s.at).getHours()
    if (!buckets.has(h)) buckets.set(h, [])
    buckets.get(h).push(v)
  }
  return Array.from({ length: 24 }, (_, h) => {
    const vals = buckets.get(h)
    if (!vals?.length) return { label: `${String(h).padStart(2, '0')}:00`, value: null }
    const value = isSum ? vals.reduce((a, b) => a + b, 0) : vals.reduce((a, b) => a + b, 0) / vals.length
    return { label: `${String(h).padStart(2, '0')}:00`, value }
  })
}


function DonutChart({ parts, centerValue, centerLabel }) {
  const clean = parts.filter(p => num(p.value) > 0)
  const total = clean.reduce((a, p) => a + num(p.value), 0) || 1
  let acc = 0
  return <div className="hh-donutwrap">
    <svg viewBox="0 0 120 120" className="hh-donut" role="img" aria-label={centerLabel}>
      <circle cx="60" cy="60" r="52" fill="none" stroke="var(--surface-2)" strokeWidth="14" />
      {clean.map(p => {
        const frac = num(p.value) / total
        const dash = `${Math.max(0, frac * 326.7 - 2)} 326.7`
        const off = -acc * 326.7
        acc += frac
        return <circle key={p.label} cx="60" cy="60" r="52" fill="none" stroke={p.color} strokeWidth="14"
          strokeDasharray={dash} strokeDashoffset={off} transform="rotate(-90 60 60)" />
      })}
    </svg>
    <div className="hh-donut-center"><strong>{centerValue}</strong><span>{centerLabel}</span></div>
    <div className="hh-donut-legend">
      {clean.map(p => <span key={p.label}><i style={{ background: p.color }} />{p.label} · {fmt(p.value, 1)}</span>)}
    </div>
  </div>
}

/* Sleep hypnogram: coloured stage blocks on a timeline with a scrub slider
 * that reports the exact clock time and phase under the finger. */
function Hypnogram({ segments }) {
  const [scrub, setScrub] = useState(0)
  if (!segments?.length) return null
  const start = Date.parse(segments[0].at)
  const last = segments[segments.length - 1]
  const end = Date.parse(last.at) + (num(last.value2) || 0) * 60000
  const span = Math.max(1, end - start)
  const t = start + (scrub / 1000) * span
  const seg = segments.find(s => {
    const st = Date.parse(s.at)
    return t >= st && t < st + (num(s.value2) || 0) * 60000
  }) || last
  const names = { 3: 'Tiefer Schlaf', 2: 'REM-Schlaf', 1: 'Leichter Schlaf', 0: 'Aufwachen' }
  const colors = { 3: '#6366f1', 2: '#22d3ee', 1: '#a855f7', 0: '#fb923c' }
  return <div className="hh-hypno">
    <div className="hh-hypno-track" role="img" aria-label="Schlafphasen über die Nacht">
      {segments.map((s, i) =>
        <span key={i} style={{ width: `${((num(s.value2) || 0) * 60000 / span) * 100}%`, background: colors[s.value] || colors[1] }}
          title={`${names[s.value] || 'Schlaf'} ${fmt(s.value2)} Min.`} />)}
    </div>
    <input type="range" min="0" max="1000" value={scrub} aria-label="Uhrzeit in der Nacht auswählen"
      onChange={e => setScrub(Number(e.target.value))} />
    <div className="hh-hypno-read">
      <strong>{new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</strong>
      <span style={{ color: colors[seg.value] || colors[1] }}>{names[seg.value] || 'Schlaf'} · {fmt(seg.value2)} Min.</span>
    </div>
  </div>
}

/* Blood pressure: systolic (yellow) and diastolic (blue) lines with tappable
 * points sharing one tooltip. */
function TwoLineChart({ points }) {
  const [active, setActive] = useState(null)
  if (!points?.length) return <div className="hh-empty-chart">Keine Blutdruckwerte in diesem Zeitraum</div>
  const W = 600, H = 190, PAD = 26
  const max = Math.max(160, ...points.flatMap(p => [p.sys || 0, p.dia || 0])) * 1.05
  const X = i => PAD + (i * (W - 2 * PAD)) / Math.max(1, points.length - 1)
  const Y = v => H - PAD - ((v / max) * (H - 2 * PAD))
  const line = key => points.map((p, i) => `${X(i)},${Y(p[key])}`).join(' ')
  const a = active != null ? points[active] : null
  return <div className="hh-chartwrap">
    <svg viewBox={`0 0 ${W} ${H}`} className="hh-twochart" role="img" aria-label="Blutdruck Systolisch und Diastolisch">
      <polyline points={line('sys')} fill="none" stroke="#f5c542" strokeWidth="3" strokeLinejoin="round" />
      <polyline points={line('dia')} fill="none" stroke="#4dabf7" strokeWidth="3" strokeLinejoin="round" />
      {points.map((p, i) => <g key={i} className="hh-twopoint"
        onMouseEnter={() => setActive(i)} onClick={() => setActive(active === i ? null : i)}>
        <circle cx={X(i)} cy={Y(p.sys)} r={active === i ? 7 : 4.5} fill="#f5c542" />
        <circle cx={X(i)} cy={Y(p.dia)} r={active === i ? 7 : 4.5} fill="#4dabf7" />
        <circle cx={X(i)} cy={H / 2} r="16" fill="transparent" />
      </g>)}
    </svg>
    <div className="hh-charttip" role="status">
      {a ? `${a.label} · Systolisch ${fmt(a.sys)} · Diastolisch ${fmt(a.dia)} mmHg` : 'Tippe oder fahre über einen Messpunkt'}
      {' · '}<span className="hh-legend-sys">■ Systolisch</span> <span className="hh-legend-dia">■ Diastolisch</span>
    </div>
  </div>
}

/* SpO2 daily range capsules on a 70-100 % track (orange below 90, green above). */
function Spo2Ranges({ rows }) {
  if (!rows?.length) return <div className="hh-empty-chart">Keine SpO₂-Daten in diesem Zeitraum</div>
  return <div className="hh-spo2ranges">
    {rows.map(r => {
      const left = Math.max(0, Math.min(97, ((r.min - 70) / 30) * 100))
      const width = Math.max(3, Math.min(100 - left, ((r.max - r.min) / 30) * 100))
      return <div key={r.day} className="hh-spo2row">
        <span className="hh-spo2day">{dayLabel(r.day)}</span>
        <span className="hh-spo2track"><span className="hh-spo2seg" style={{ left: `${left}%`, width: `${width}%` }} /></span>
        <span className="hh-spo2val">{fmt(r.min, 0)}–{fmt(r.max, 0)} %</span>
      </div>
    })}
    <div className="hh-spo2scale"><span>70 %</span><span>≥ 90 %</span><span>100 %</span></div>
  </div>
}

/* Sleep monitoring: a calm generative sound bed runs until the wake time. */
function SleepMusicPlayer({ soundKey, wakeAt, onClose }) {
  const [left, setLeft] = useState(() => Math.max(0, Math.round((wakeAt - Date.now()) / 1000)))
  const ctxRef = useRef(null)
  const stopRef = useRef(null)
  useEffect(() => {
    const iv = setInterval(() => setLeft(Math.max(0, Math.round((wakeAt - Date.now()) / 1000))), 1000)
    return () => clearInterval(iv)
  }, [wakeAt])
  useEffect(() => {
    if (!soundKey || soundKey === 'none') return
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      const ctx = new Ctx()
      ctxRef.current = ctx
      const gain = ctx.createGain()
      gain.gain.value = 0
      gain.connect(ctx.destination)
      stopRef.current = startBreathingMusic(soundKey, ctx, gain)
      gain.gain.setTargetAtTime(0.55, ctx.currentTime, 0.8)
    } catch {}
    return () => {
      try { stopRef.current?.() } catch {}
      if (ctxRef.current) { try { ctxRef.current.close() } catch {} }
    }
  }, [soundKey])
  return <div className="hh-player" role="dialog" aria-modal="true" aria-label="Schlafüberwachung"
    style={{ backgroundImage: 'radial-gradient(circle at 50% 42%, rgba(116,192,252,.28), transparent 62%), linear-gradient(160deg, #14213d 0%, #0b0e14 78%)' }}>
    <div className="hh-player-top">
      <div className="hh-player-title"><h2>Schlafüberwachung</h2><span>Klanglandschaft läuft bis zur Weckzeit</span></div>
    </div>
    <div className="hh-countdown hh-sleep-left">{fmtClock(left)}</div>
    <div className="hh-player-meta">
      <span>Weckzeit {new Date(wakeAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
      <span>{BREATHING_MUSIC.find(m => m.key === soundKey)?.name || 'Stille'}</span>
    </div>
    <div className="hh-player-actions">
      <button type="button" className="hh-btn primary" onClick={onClose}>Beenden</button>
    </div>
  </div>
}

const pearson = (xs, ys) => {
  const n = Math.min(xs.length, ys.length)
  if (n < 4) return null
  const mx = xs.slice(0, n).reduce((a, b) => a + b, 0) / n
  const my = ys.slice(0, n).reduce((a, b) => a + b, 0) / n
  let num2 = 0, dx = 0, dy = 0
  for (let i = 0; i < n; i++) {
    num2 += (xs[i] - mx) * (ys[i] - my)
    dx += (xs[i] - mx) ** 2
    dy += (ys[i] - my) ** 2
  }
  const den = Math.sqrt(dx * dy)
  return den > 0 ? num2 / den : null
}

/* One metric in full: Tag/Woche/Monat/Jahr switcher with period navigation,
 * an interactive chart whose bars drive the headline value, and the metric's
 * own insight sections (hypnogram, body composition, stress bands, SpO2
 * ranges, blood-pressure lines, skin-temperature deviation, heart insights). */
/* Heart rate -> Tag: a fine red pulse line on a fixed 20-220 bpm scale, one
 * short pulse per measurement at its exact clock time. Every peak lands on its
 * bpm and the trace never dips below the X axis, so a lone reading is a single
 * pulse with a glowing dot instead of a row of empty zero-hours. The area under
 * the trace fades from red to transparent; ticks sit on the right and the
 * 00:00 / 06:00 / 12:00 / 18:00 / 23:59 labels on the bottom. */
const clockOf = at => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const dayFraction = at => {
  const d = new Date(at)
  return (d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60) / 1440
}

function PulseChart({ samples, onSelect }) {
  const [active, setActive] = useState(null)
  const gradientId = 'hh-pulse-' + useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const clean = (samples || [])
    .map(s => ({ at: s.at, value: num(s.value) }))
    .filter(s => s.value != null && s.at)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
  if (!clean.length) return <div className="hh-empty-chart">Keine Herzfrequenz-Messwerte an diesem Tag</div>
  const W = 640, H = 220, PADL = 10, PADR = 38, PADT = 14, PADB = 30
  const plotW = W - PADL - PADR
  const plotH = H - PADT - PADB
  const MINV = 20, MAXV = 220
  const Y = v => PADT + (1 - (Math.max(MINV, Math.min(MAXV, v)) - MINV) / (MAXV - MINV)) * plotH
  const X = at => PADL + dayFraction(at) * plotW
  const base = Y(MINV)
  let minGap = plotW
  for (let i = 1; i < clean.length; i++) minGap = Math.min(minGap, X(clean[i].at) - X(clean[i - 1].at))
  const w = clean.length === 1 ? plotW * 0.032 : Math.max(2.4, Math.min(plotW * 0.02, minGap * 0.34))
  const pts = []
  clean.forEach(s => {
    const x = X(s.at)
    const py = Y(s.value)
    const shoulder = base - (base - py) * 0.32
    pts.push([x - w, base], [x - w * 0.55, base], [x - w * 0.22, shoulder],
      [x, py], [x + w * 0.22, shoulder], [x + w * 0.55, base], [x + w, base])
  })
  const line = pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ')
  const area = `M ${PADL},${base.toFixed(1)} L ${line} L ${(PADL + plotW).toFixed(1)},${base.toFixed(1)} Z`
  const cur = active != null ? clean[active] : null
  const hover = i => { setActive(i); onSelect?.({ label: clockOf(clean[i].at), value: clean[i].value, at: clean[i].at }) }
  const choose = i => {
    const next = active === i ? null : i
    setActive(next)
    onSelect?.(next == null ? null : { label: clockOf(clean[next].at), value: clean[next].value, at: clean[next].at })
  }
  const hit = Math.max(18, Math.min(44, minGap || 32))
  const yTicks = [220, 170, 120, 70, 20]
  const xTicks = [[0, '00:00'], [0.25, '06:00'], [0.5, '12:00'], [0.75, '18:00'], [1, '23:59']]
  const showDot = clean.length === 1 || cur
  const dot = showDot ? (cur || clean[0]) : null
  return <div className="hh-chartwrap">
    <div className="hh-pulsewrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="hh-pulse" role="img"
        aria-label="Herzfrequenz-Tageskurve, 20 bis 220 bpm">
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FB7185" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#FB7185" stopOpacity="0" />
          </linearGradient>
        </defs>
        {yTicks.map(v => <g key={v}>
          <line x1={PADL} x2={PADL + plotW} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,.08)" strokeDasharray="3 5" />
          <text x={W - PADR + 6} y={Y(v) + 3.5} fill="#8b98ad" fontSize="10"
            textAnchor="start" style={{ fontVariantNumeric: 'tabular-nums' }}>{v}</text>
        </g>)}
        <path d={area} fill={`url(#${gradientId})`} />
        <polyline points={line} fill="none" stroke="#FB7185" strokeWidth="2"
          strokeLinejoin="round" strokeLinecap="round" />
        <line x1={PADL} x2={PADL + plotW} y1={base} y2={base} stroke="rgba(251,113,133,.35)" strokeWidth="1" />
        {cur && <>
          <line x1={X(cur.at)} x2={X(cur.at)} y1={PADT} y2={base} stroke="rgba(251,113,133,.5)" strokeDasharray="4 3" />
        </>}
        {dot && <g>
          <circle cx={X(dot.at)} cy={Y(dot.value)} r="10" fill="#FB7185" opacity="0.22" />
          <circle cx={X(dot.at)} cy={Y(dot.value)} r="5" fill="#FB7185" stroke="#fff" strokeWidth="1.6"
            style={{ filter: 'drop-shadow(0 0 6px rgba(251,113,133,.9))' }} />
        </g>}
        {xTicks.map(([frac, label]) => <text key={label} x={PADL + frac * plotW} y={H - 8}
          textAnchor={frac === 0 ? 'start' : frac === 1 ? 'end' : 'middle'}
          fill="#8b98ad" fontSize="10" style={{ fontVariantNumeric: 'tabular-nums' }}>{label}</text>)}
        {clean.map((s, i) => <rect key={'h' + i} x={X(s.at) - hit / 2} y={PADT} width={hit} height={plotH}
          fill="transparent" onMouseEnter={() => hover(i)} onFocus={() => hover(i)}
          onClick={() => choose(i)} style={{ cursor: 'pointer' }}>
          <title>{`${clockOf(s.at)} · ${fmt(s.value, 0)} bpm`}</title>
        </rect>)}
      </svg>
      {showDot && dot &&
        <span className="hh-floatingtip" role="status"
          style={{ left: `${Math.max(12, Math.min(88, (X(dot.at) / W) * 100))}%`, bottom: `calc(${((H - Y(dot.value)) / H) * 100}% + 6px)` }}>
          {clockOf(dot.at)} · {fmt(dot.value, 0)} bpm
        </span>}
    </div>
    <div className="hh-charttip" aria-hidden="true">{cur
      ? `${clockOf(cur.at)} · ${fmt(cur.value, 0)} bpm`
      : 'Tippe oder fahre über einen Messpunkt'}</div>
  </div>
}

/* Krankentagebuch / Chronik: month and year totals with the average pain on top,
 * the entry form behind '+ Hinzufügen' (kind incl. a custom name, short
 * description, pain 1-10, duration in days) and the entries as cards. One entry
 * per day (the server's unique day), saved local-first like the old form. */
const CHRONIC_KINDS = ['Kopfschmerzen', 'Migräne', 'Erkältung / Grippe', 'Magen-Darm', 'Fieber', 'Halsschmerzen', 'Rückenschmerzen', 'Allergie', 'Schwindel']

function ChronicleView({ onBack, onOpenEntry, refreshKey }) {
  const [days, setDays] = useState(null)
  const [reports, setReports] = useState(null)
  const [err, setErr] = useState('')
  const [localMode, setLocalMode] = useState(false)
  const [showForm, setShowForm] = useState(false)
  const [kindSel, setKindSel] = useState('Kopfschmerzen')
  const [customName, setCustomName] = useState('')
  const [desc, setDesc] = useState('')
  const [pain, setPain] = useState(5)
  const [duration, setDuration] = useState(1)
  const [busy, setBusy] = useState(false)
  const todayStr = isoOf(new Date())

  const loadLocal = useCallback(async () => {
    const store = await loadStayFitLocalFile()
    const local = localIllnessInRange(store, '0000-01-01', '9999-12-31')
    setDays(local.map(d => ({ ...d, id: d.clientId })))
    setReports([])
    setLocalMode(true)
    setErr('')
  }, [])
  const load = useCallback(async () => {
    try {
      const [d, r] = await Promise.all([getJson('illness-days'), getJson('doctor-reports')])
      setDays(d.days || [])
      setReports(r.reports || [])
      setErr('')
      setLocalMode(false)
    } catch (e) {
      try { await loadLocal() } catch { setErr(e.message) }
    }
  }, [loadLocal])
  useEffect(() => { load() }, [load, refreshKey])
  // Hardware back closes the open form first, then the chronicle page itself
  // (the page-level layer is registered by HealthHub at lower priority).
  useEffect(() => {
    if (!showForm) return undefined
    return registerOverlayBack(() => { setShowForm(false); return true }, 20)
  }, [showForm])

  const del = async (path, id) => {
    try { await sendJson(path + '/' + id, 'DELETE', {}); await load() }
    catch (e) {
      if (path !== 'illness-days') { setErr(e.message); return }
      try {
        const entry = (days || []).find(d => String(d.id) === String(id))
        const store = await loadStayFitLocalFile()
        const key = entry?.clientId || `srv-${id}`
        await saveStayFitLocalFile(tombstoneLocal(store, 'illnessDays', key, Date.now(),
          entry ? { day: entry.day, symptoms: entry.symptoms || [] } : {}))
        await loadLocal()
      } catch { setErr(e.message) }
    }
  }

  const durOf = d => {
    const v = num(d.durationDays ?? d.duration_days)
    return v != null && v >= 1 ? Math.round(v) : 1
  }
  const monthKey = todayStr.slice(0, 7), yearKey = todayStr.slice(0, 4)
  const monthT = (days || []).filter(d => String(d.day).startsWith(monthKey)).reduce((a, d) => a + durOf(d), 0)
  const yearT = (days || []).filter(d => String(d.day).startsWith(yearKey)).reduce((a, d) => a + durOf(d), 0)
  const yearPains = (days || []).filter(d => String(d.day).startsWith(yearKey) && num(d.pain) != null).map(d => num(d.pain))
  const avgPain = yearPains.length ? (yearPains.reduce((a, b) => a + b, 0) / yearPains.length).toFixed(1).replace('.', ',') : '-'

  const save = async () => {
    const kind = kindSel === '__custom__' ? customName.trim() : kindSel
    if (kindSel === '__custom__' && !kind) { setErr('Bitte eigenen Krankheitsnamen angeben.'); return }
    setBusy(true); setErr('')
    const body = {
      day: todayStr, kind, symptoms: [kind], cause: '', meds: '', notes: desc.trim(),
      pain, durationDays: Math.max(1, Math.round(Number(duration) || 1))
    }
    try {
      await sendJson('illness-days', 'POST', body)
      setDesc(''); setCustomName(''); setPain(5); setDuration(1); setShowForm(false)
      await load()
    } catch (e) {
      try {
        const store = await loadStayFitLocalFile()
        await saveStayFitLocalFile(upsertLocalIllness(store, body))
        setDesc(''); setCustomName(''); setPain(5); setDuration(1); setShowForm(false)
        await loadLocal()
      } catch { setErr(e.message) }
    } finally { setBusy(false) }
  }

  return <div className="hh-detail hh-chronic">
    <div className="hh-chronic-head">
      <button type="button" className="hh-backpill" onClick={onBack}>‹ Zurück</button>
      <h2>📋 Krankentagebuch / Chronik</h2>
      <button type="button" className="hh-btn primary hh-entry-btn" onClick={() => setShowForm(v => !v)}>+ Hinzufügen</button>
    </div>

    {err && <div className="hh-error small" role="alert">{err}</div>}
    {localMode && <div className="hh-note" role="status">Offline · lokale Handy-Daten, kein Server nötig — der Sync folgt automatisch.</div>}

    <div className="hh-chronic-stats">
      <div className="hh-chronic-stat"><span>Dieser Monat</span><b>{monthT} T</b></div>
      <div className="hh-chronic-stat"><span>Jahr {yearKey}</span><b className="pink">{yearT} T</b></div>
      <div className="hh-chronic-stat"><span>Ø Schmerz</span><b className="yellow">{avgPain} / 10</b></div>
    </div>

    {showForm && <div className="hh-card hh-chronic-form">
      <h3>Neuer Krankheitseintrag</h3>
      <label className="hh-field"><span className="hh-sronly">Krankheitsart</span>
        <select value={kindSel} onChange={e => setKindSel(e.target.value)} aria-label="Krankheitsart">
          {CHRONIC_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
          <option value="__custom__">Benutzerdefiniert…</option>
        </select>
      </label>
      {kindSel === '__custom__' && <label className="hh-field"><span className="hh-sronly">Eigener Krankheitsname</span>
        <input value={customName} onChange={e => setCustomName(e.target.value)} placeholder="Eigener Krankheitsname" aria-label="Eigener Krankheitsname" />
      </label>}
      <label className="hh-field"><span className="hh-sronly">Kurzbeschreibung</span>
        <textarea rows={3} value={desc} onChange={e => setDesc(e.target.value)} placeholder="Kurz beschreiben, was genau ist..." aria-label="Kurzbeschreibung" />
      </label>
      <div className="hh-painrow">
        <span>Schmerzskala</span>
        <b>{pain} / 10</b>
      </div>
      <input type="range" min="1" max="10" step="1" value={pain} aria-label="Schmerzskala"
        className="hh-painrange"
        style={{ background: `linear-gradient(to right, #f43f5e 0%, #f43f5e ${(pain - 1) / 9 * 100}%, rgba(255,255,255,.18) ${(pain - 1) / 9 * 100}%)` }}
        onChange={e => setPain(Number(e.target.value))} />
      <div className="hh-painrow">
        <label htmlFor="hh-chronic-dur">Dauer (Tage)</label>
        <input id="hh-chronic-dur" type="number" min="1" max="365" value={duration}
          className="hh-chronic-dur" onChange={e => setDuration(e.target.value)} aria-label="Dauer in Tagen" />
      </div>
      <button type="button" className="hh-btn primary hh-entry-btn hh-chronic-save" disabled={busy} onClick={save}>
        {busy ? 'Wird gespeichert…' : 'Eintrag speichern'}
      </button>
    </div>}

    {days && days.length === 0 && <Empty>Keine Krankheitseinträge vorhanden.</Empty>}
    {days && days.map(d => {
      const dur = durOf(d)
      const title = d.kind || (d.symptoms || [])[0] || 'Krankheit'
      const sub = d.notes || [d.cause ? `Ursache: ${d.cause}` : '', d.meds || ''].filter(Boolean).join(' · ')
      return <div key={d.id} className="hh-chronic-entry">
        <div className="hh-chronic-entrytop">
          <b>{title}</b>
          {num(d.pain) != null && <span className="hh-painbadge">Schmerz {num(d.pain)}/10</span>}
        </div>
        {sub && <p>{sub}</p>}
        <div className="hh-chronic-entryfoot">
          <span>{new Date(d.day + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
          <span>{dur} Tag{dur > 1 ? 'e' : ''}</span>
          <button type="button" className="hh-link" onClick={() => del('illness-days', d.id)}>Löschen</button>
        </div>
      </div>
    })}

    {reports && reports.length > 0 && <>
      <h3 className="hh-chronic-subhead">Arztberichte</h3>
      {reports.map(r => <div key={r.id} className="hh-row">
        <span>{r.doctor}{r.specialty ? ` (${r.specialty})` : ''}
          <small className="hh-blocksub">{dayLabel(r.day)}{r.findings ? ` · ${r.findings}` : ''}{r.recommendation ? ` · Empfehlung: ${r.recommendation}` : ''}</small>
        </span>
        <button type="button" className="hh-link" onClick={() => del('doctor-reports', r.id)}>Löschen</button>
      </div>)}
    </>}
    <button type="button" className="hh-btn secondary" onClick={() => onOpenEntry('arzt')}>+ Arztbericht</button>
  </div>
}

function MetricDetailPro({ metricKey, overview, today, refreshKey, onBack, onManual, onOpenEntry, onStartPreset, onReload, healthGoals, heightCm, onSaveMeasureDays, initialMode = 'tag', hidePeriodBar = false }) {
  const [mode, setMode] = useState(initialMode)
  const [offset, setOffset] = useState(0)
  const [sub, setSub] = useState('hr')
  const [wSub, setWSub] = useState('weight_kg')
  const [picked, setPicked] = useState(null)
  const [fetchedDaily, setFetchedDaily] = useState(null)
  const [daySamples, setDaySamples] = useState(null)
  const [seriesPoints, setSeriesPoints] = useState(null)
  const [spo2Daily, setSpo2Daily] = useState(null)
  const [estimatedStress, setEstimatedStress] = useState([])
  const [manualStress, setManualStress] = useState([])
  const [heartRange, setHeartRange] = useState(null)
  const [bodyComp, setBodyComp] = useState(null)
  const [showAllSleep, setShowAllSleep] = useState(false)
  const [insights, setInsights] = useState(false)
  const [tendenz, setTendenz] = useState(null)
  const [tendenzDaily, setTendenzDaily] = useState(null)
  const [wakeTime, setWakeTime] = useState('07:00')
  const [sleepSound, setSleepSound] = useState('meer')
  const [sleepPlaying, setSleepPlaying] = useState(null)
  const [mealKcal, setMealKcal] = useState('')

  useEffect(() => { setPicked(null); setOffset(0) }, [metricKey])

  const period = useMemo(() => {
    if (mode === 'tag') {
      const d = addDays(today, offset)
      return { from: d, to: d, label: dayLabel(d) }
    }
    if (mode === 'woche') {
      const from = mondayOf(addDays(today, offset * 7))
      return { from, to: addDays(from, 6), label: `${dayLabel(from)} – ${dayLabel(addDays(from, 6))}` }
    }
    if (mode === 'monat') {
      const from = monthFirstOf(today, offset)
      const [y, m] = from.split('-').map(Number)
      const label = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString([], { month: 'long', year: 'numeric' })
      return { from, to: addDays(from, daysInMonth(from) - 1), label }
    }
    const yr = Number(today.slice(0, 4)) + offset
    return { from: `${yr}-01-01`, to: `${yr}-12-31`, label: String(yr) }
  }, [mode, offset, today])
  const canNext = offset < 0

  const baseSampleMetric = {
    steps: 'steps', heart_rate: 'heart_rate', spo2: 'spo2', stress: 'stress',
    skin_temp: 'skin_temp', glucose: 'glucose', respiration: 'respiration',
    water: 'water', resting_hr: 'resting_hr'
  }[metricKey]
  const sampleMetric = metricKey === 'sleep' ? 'sleep_segment'
    : metricKey === 'heart_rate' ? (sub === 'hrv' ? 'hrv' : 'heart_rate')
    : metricKey === 'weight' ? wSub
    : metricKey === 'bp' ? 'bp_sys'
    : baseSampleMetric
  const seriesMetric = metricKey === 'heart_rate' && sub === 'hrv' ? 'hrv'
    : metricKey === 'weight' && wSub !== 'weight_kg' ? wSub : null

  useEffect(() => {
    let alive = true
    setPicked(null)
    if (mode === 'tag') {
      // Local-first: this day's own Health Connect samples render immediately;
      // the server answer merges underneath when it arrives (local wins per stamp).
      const localP = loadLocalSamples()
      if (metricKey !== 'bp') {
        localP.then(samples => {
          if (!alive) return
          if (metricKey === 'sleep') {
            const segs = localDaySamples(samples, period.to, 'sleep_segment')
            const sl = localDaySamples(samples, period.to, 'sleep')
            if (segs.length || sl.length) setDaySamples({ segments: segs, sleep: sl })
          } else {
            const pts = localDaySamples(samples, period.to, sampleMetric)
            if (pts.length) setDaySamples(pts)
          }
        }).catch(() => {})
      }
      const reqs = metricKey === 'bp'
        ? [['bp_sys'], ['bp_dia']].map(([m]) => getJson(`day-samples?day=${period.to}&metric=${m}`).catch(() => ({ samples: [] })))
        : [getJson(`day-samples?day=${period.to}&metric=${sampleMetric}`).catch(() => ({ samples: [] }))]
      if (metricKey === 'sleep') {
        reqs.push(getJson(`day-samples?day=${period.to}&metric=sleep`).catch(() => ({ samples: [] })))
      }
      Promise.all(reqs).then(async rs => {
        if (!alive) return
        if (metricKey === 'bp') { setDaySamples({ sys: rs[0].samples || [], dia: rs[1].samples || [] }); return }
        const samples = await localP.catch(() => ({}))
        if (!alive) return
        if (metricKey === 'sleep') {
          const localSegs = localDaySamples(samples, period.to, 'sleep_segment')
          const localSleep = localDaySamples(samples, period.to, 'sleep')
          setDaySamples({
            segments: localSegs.length ? localSegs : (rs[0].samples || []),
            sleep: mergeMetricPoints(rs[1]?.samples || [], localSleep)
          })
        } else {
          setDaySamples(mergeMetricPoints(rs[0].samples || [], localDaySamples(samples, period.to, sampleMetric)))
        }
      }).catch(async () => {
        if (!alive) return
        if (metricKey === 'bp') { setDaySamples({ sys: [], dia: [] }); return }
        const samples = await localP.catch(() => ({}))
        if (!alive) return
        if (metricKey === 'sleep') setDaySamples({ segments: localDaySamples(samples, period.to, 'sleep_segment'), sleep: localDaySamples(samples, period.to, 'sleep') })
        else setDaySamples(localDaySamples(samples, period.to, sampleMetric))
      })
      return () => { alive = false }
    }
    if (seriesMetric) {
      const group = points => {
        const byDay = new Map()
        for (const p of points || []) {
          if (!byDay.has(p.day)) byDay.set(p.day, [])
          byDay.get(p.day).push(num(p.value))
        }
        const pts = [...byDay.entries()].sort().map(([day, vals]) => ({
          day, label: mode === 'jahr' ? day.slice(0, 7) : dayLabel(day), value: vals.reduce((a, b) => a + b, 0) / vals.length
        }))
        return mode === 'jahr'
          ? [...new Map(pts.map(p => [p.label, [...(pts.filter(x => x.label === p.label).map(x => x.value))]]).entries())]
              .map(([label, vals]) => ({ label, value: vals.reduce((a, b) => a + b, 0) / vals.length }))
          : pts
      }
      const localP = loadLocalSamples()
      localP.then(samples => {
        if (!alive) return
        const pts = localMetricPoints(samples, seriesMetric, { from: period.from, to: period.to })
        if (pts.length) setSeriesPoints(group(pts))
      }).catch(() => {})
      getJson(`metrics/${seriesMetric}?from=${period.from}&to=${period.to}`)
        .catch(() => ({ points: [] }))
        .then(async d => {
          if (!alive) return
          const samples = await localP.catch(() => ({}))
          if (!alive) return
          setSeriesPoints(group(mergeMetricPoints(d.points || [], localMetricPoints(samples, seriesMetric, { from: period.from, to: period.to }))))
        })
      return () => { alive = false }
    }
    // Local rows first (this phone's own readings), server rows merge underneath.
    loadLocalSamples().then(async samples => {
      if (!alive) return
      const localRows = buildLocalOverview(samples, { from: period.from, to: period.to }).daily
      if (localRows.length) setFetchedDaily(await localDailyForRange(period.from, period.to))
    }).catch(() => {})
    getJson(`overview?from=${period.from}&to=${period.to}`)
      .then(async d => {
        if (!alive) return
        const localRows = buildLocalOverview(await loadLocalSamples().catch(() => ({})), { from: period.from, to: period.to }).daily
        setFetchedDaily(mergeDailyRows(d.daily || [], localRows))
      })
      .catch(async () => { if (alive) setFetchedDaily(await localDailyForRange(period.from, period.to)) })
    return () => { alive = false }
  }, [mode, period.from, period.to, metricKey, sub, wSub, sampleMetric, seriesMetric])

  useEffect(() => {
    if (metricKey !== 'spo2' || mode === 'tag') return
    let alive = true
    const groupRange = points => {
      const byDay = new Map()
      for (const p of points || []) {
        if (!byDay.has(p.day)) byDay.set(p.day, [])
        byDay.get(p.day).push(num(p.value))
      }
      return [...byDay.entries()].sort().map(([day, vals]) =>
        ({ day, min: Math.min(...vals), max: Math.max(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length }))
    }
    const localP = loadLocalSamples()
    localP.then(samples => {
      if (!alive) return
      const pts = localMetricPoints(samples, 'spo2', { from: period.from, to: period.to })
      if (pts.length) setSpo2Daily(groupRange(pts))
    }).catch(() => {})
    getJson(`metrics/spo2?samples=1&from=${period.from}&to=${period.to}`)
      .catch(() => ({ points: [] }))
      .then(async d => {
        if (!alive) return
        const samples = await localP.catch(() => ({}))
        if (!alive) return
        setSpo2Daily(groupRange(mergeMetricPoints(d.points || [], localMetricPoints(samples, 'spo2', { from: period.from, to: period.to }))))
      })
    return () => { alive = false }
  }, [metricKey, mode, period.from, period.to])

  useEffect(() => {
    if (metricKey !== 'heart_rate' || sub !== 'hr' || mode === 'tag') return
    let alive = true
    const groupRange = points => {
      const byDay = new Map()
      for (const p of points || []) {
        if (!byDay.has(p.day)) byDay.set(p.day, [])
        byDay.get(p.day).push(num(p.value))
      }
      return [...byDay.entries()].sort().map(([day, vals]) =>
        ({ day, min: Math.min(...vals), max: Math.max(...vals), avg: vals.reduce((a, b) => a + b, 0) / vals.length }))
    }
    const localP = loadLocalSamples()
    localP.then(samples => {
      if (!alive) return
      const pts = localMetricPoints(samples, 'heart_rate', { from: period.from, to: period.to })
      if (pts.length) setHeartRange(groupRange(pts))
    }).catch(() => {})
    getJson(`metrics/heart_rate?samples=1&from=${period.from}&to=${period.to}`)
      .catch(() => ({ points: [] }))
      .then(async d => {
        if (!alive) return
        const samples = await localP.catch(() => ({}))
        if (!alive) return
        setHeartRange(groupRange(mergeMetricPoints(d.points || [], localMetricPoints(samples, 'heart_rate', { from: period.from, to: period.to }))))
      })
    return () => { alive = false }
  }, [metricKey, sub, mode, period.from, period.to])

  // The estimated stress series (source 'estimated'): computed on this phone from
  // its own HRV/resting/average pulse against the trailing 14-day baseline. It is
  // derived display data only — never written over the imported stress values.
  useEffect(() => {
    if (metricKey !== 'stress') return
    let alive = true
    ;(async () => {
      try {
        const [samples, hf] = await Promise.all([
          loadLocalSamples(),
          readJsonFile(HEALTH_FILE).catch(() => null)
        ])
        if (!alive) return
        const fromB = addDays(period.from, -14)
        const byDay = new Map()
        for (const r of buildLocalOverview(samples, { from: fromB, to: period.to }).daily) {
          byDay.set(r.day, { day: r.day, hrv: null, restingHr: r.resting_hr ?? null, hrAvg: r.hr_avg ?? null })
        }
        for (const [day, v] of Object.entries(hf?.vitals?.days || {})) {
          if (day < fromB || day > period.to) continue
          const cur = byDay.get(day) || { day, hrv: null, restingHr: null, hrAvg: null }
          cur.hrv = v?.hrv ?? cur.hrv
          cur.restingHr = v?.rhr ?? cur.restingHr
          byDay.set(day, cur)
        }
        if (alive) setEstimatedStress(estimateStressSeries([...byDay.values()]))
        if (alive) {
          setManualStress((hf?.manualEntries || [])
            .filter(e => e.metric === 'stress')
            .map(e => ({ day: isoOf(new Date(Date.parse(e.at))), value: Number(e.value) }))
            .filter(e => Number.isFinite(e.value)))
        }
      } catch { /* the comparison cards simply show no estimate */ }
    })()
    return () => { alive = false }
  }, [metricKey, period.from, period.to])

  useEffect(() => {
    if (metricKey !== 'weight') return
    let alive = true
    const mets = ['body_fat', 'fat_free_mass', 'skeletal_muscle', 'muscle_mass', 'bone_mass', 'body_water', 'basal_metabolism']
    Promise.all(mets.map(m => getJson(`metrics/${m}?from=${addDays(today, -365)}&to=${today}`)
      .then(d => ({ m, v: d.points?.length ? num(d.points[d.points.length - 1].value) : null }))
      .catch(() => ({ m, v: null }))))
      .then(rs => { if (alive) setBodyComp(Object.fromEntries(rs.map(r => [r.m, r.v]))) })
    return () => { alive = false }
  }, [metricKey, today])

  useEffect(() => {
    if (!tendenz) return
    let alive = true
    const days = tendenz === '30d' ? 30 : 180
    localDailyForRange(addDays(today, -(days - 1)), today)
      .then(rows => { if (alive && rows.length) setTendenzDaily(rows) }).catch(() => {})
    getJson(`overview?from=${addDays(today, -(days - 1))}&to=${today}`)
      .then(async d => {
        if (!alive) return
        const localRows = buildLocalOverview(await loadLocalSamples().catch(() => ({})), { from: addDays(today, -(days - 1)), to: today }).daily
        setTendenzDaily(mergeDailyRows(d.daily || [], localRows))
      })
      .catch(async () => { if (alive) setTendenzDaily(await localDailyForRange(addDays(today, -(days - 1)), today)) })
    return () => { alive = false }
  }, [tendenz, today])

  useEffect(() => {
    if (metricKey !== 'sleep' || !sleepPlaying) return undefined
    return registerOverlayBack(() => { setSleepPlaying(null); return true }, 20)
  }, [metricKey, sleepPlaying])

  if (metricKey === 'illness') {
    return <>
      <ChronicleView onBack={onBack} onOpenEntry={onOpenEntry} refreshKey={refreshKey || 0} />
      <MedicationsSection refreshKey={refreshKey || 0} />
      <DoctorExportButtons />
    </>
  }

  const meta = METRIC_META[metricKey]
  if (!meta) return null
  const daily = fetchedDaily || overview?.daily || []
  const col = metricKey === 'weight' ? wSub : metricKey === 'heart_rate' && sub === 'hrv' ? null : meta.col
  const periodRow = daily.find(d => d.day === period.to) || {}
  const latestRow = [...daily].reverse().find(d => num(d[col || meta.col]) != null) || {}
  const style = { background: `color-mix(in srgb, ${meta.color} 16%, transparent)` }

  const fmtVal = (v, mkey = metricKey) => {
    if (mkey === 'sleep') return fmtDur(v)
    if (mkey === 'weight') return wSub === 'body_fat' ? `${fmt(v, 1)} %` : wSub === 'weight_kg' ? `${fmt(v, 1)} kg` : `${fmt(v, 1)} kg`
    if (mkey === 'heart_rate' && sub === 'hrv') return `${fmt(v, 0)} ms`
    const digits = mkey === 'skin_temp' || mkey === 'glucose' ? 1 : 0
    const unit = mkey === 'skin_temp' ? ' °C' : mkey === 'glucose' ? ' mmol/L' : (METRIC_META[mkey]?.unit || '')
    return `${fmt(v, digits)}${unit}`
  }

  let points = []
  let rangePoints = null
  if (mode === 'tag') {
    if (metricKey === 'sleep') {
      points = []
    } else if (Array.isArray(daySamples)) {
      points = hourlyPoints(daySamples, metricKey === 'steps')
      if (metricKey === 'heart_rate' && sub === 'hr') {
        const byHour = new Map()
        for (const s of daySamples) {
          const v = num(s.value)
          if (v == null) continue
          const h = new Date(s.at).getHours()
          if (!byHour.has(h)) byHour.set(h, [])
          byHour.get(h).push(v)
        }
        rangePoints = Array.from({ length: 24 }, (_, h) => {
          const v = byHour.get(h)
          const label = `${String(h).padStart(2, '0')}:00`
          return v?.length
            ? { label, day: period.to, min: Math.min(...v), max: Math.max(...v), value: v.reduce((a, b) => a + b, 0) / v.length }
            : { label, value: null }
        })
      }
    }
  } else if (metricKey === 'heart_rate' && sub === 'hr' && heartRange) {
    rangePoints = fixedRangePoints(heartRange, mode, period)
    points = rangePoints.map(p => ({ label: p.label, day: p.day, value: p.value }))
  } else if (seriesPoints) {
    points = fixedDayPoints(seriesPoints.map(p => ({ day: p.day, value: p.value })), mode, period)
  } else if (col) {
    points = fixedDayPoints(daily.map(d => ({ day: d.day, value: num(d[col]) })), mode, period)
  }
  const skinBaseline = metricKey === 'skin_temp'
    ? (() => {
        const prior = daily.filter(d => d.day < period.to && num(d.skin_temp_c) != null).slice(-14)
        return prior.length ? prior.reduce((a, d) => a + num(d.skin_temp_c), 0) / prior.length : null
      })()
    : null
  const goalLineForChart = metricKey === 'weight' && wSub === 'weight_kg' && num(overview?.goals?.targetWeightKg) != null
    ? { value: num(overview.goals.targetWeightKg), label: `Ziel ${fmt(overview.goals.targetWeightKg, 1)} kg` }
    : metricKey === 'skin_temp' && skinBaseline != null
      ? { value: skinBaseline, label: `Basis ${fmt(skinBaseline, 1)} °C` }
      : null
  const stepsTargetLocal = healthGoals?.stepsMonthly ? Math.round(healthGoals.stepsMonthly / 30) : (healthGoals?.stepsDaily || STEPS_GOAL)
  const pickedSub = picked ? (() => {
    if (metricKey === 'heart_rate' && picked.day) {
      const r = daily.find(d => d.day === picked.day)
      return `📍 Ausgewählt: ${picked.label}${r && num(r.resting_hr) != null ? ` · Ruhepuls ${fmt(r.resting_hr)} bpm` : ''}`
    }
    if (metricKey === 'heart_rate') return `📍 Ausgewählt: ${picked.label} · ${fmt(picked.value, 0)} bpm`
    if (metricKey === 'steps') return `📍 Ausgewählt: ${picked.label} · ${Math.min(100, Math.round((num(picked.value) || 0) / stepsTargetLocal * 100))} % vom Tagesziel`
    if (metricKey === 'skin_temp' && skinBaseline != null) {
      const dev = Math.round((num(picked.value) - skinBaseline) * 10) / 10
      return `📍 Ausgewählt: ${picked.label} · ${dev > 0 ? '+' : ''}${fmt(dev, 1)} °C zur Basis`
    }
    return `📍 Ausgewählt: ${picked.label}`
  })() : null
  const vals = points.map(p => p.value)
  const statVals = vals.filter(v => num(v) != null && num(v) > 0)
  const avg = statVals.length ? statVals.reduce((a, b) => a + b, 0) / statVals.length : null
  const bpPoints = mode === 'tag' && daySamples && !Array.isArray(daySamples)
    ? (daySamples.sys || []).map((s, i) => ({
        label: new Date(s.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        sys: num(s.value), dia: num((daySamples.dia || [])[i]?.value)
      })).filter(p => p.sys != null && p.dia != null)
    : daily.map(d => ({ label: dayLabel(d.day), sys: num(d.bp_sys), dia: num(d.bp_dia) })).filter(p => p.sys != null && p.dia != null)

  const bigText = metricKey === 'bp'
    ? (num(periodRow.bp_sys) != null ? `${fmt(periodRow.bp_sys)}/${fmt(periodRow.bp_dia)} mmHg` : bpPoints.length ? `${fmt(bpPoints[bpPoints.length - 1].sys)}/${fmt(bpPoints[bpPoints.length - 1].dia)} mmHg` : '-')
    : metricKey === 'sleep'
      ? (picked ? fmtVal(picked.value) : num(periodRow.sleep_min) != null ? fmtDur(periodRow.sleep_min) : '-')
      : picked ? fmtVal(picked.value) : statVals.length ? fmtVal(statVals[statVals.length - 1]) : '-'
  const bigSub = picked ? pickedSub
    : mode === 'tag' ? dayLabel(period.to)
    : mode === 'jahr' ? `${period.label} · Monatsdurchschnitt`
    : period.label

  const sleepSegs = metricKey === 'sleep' && mode === 'tag' && daySamples && !Array.isArray(daySamples) ? (daySamples.segments || []) : []
  const recRow = (overview?.recovery || []).find(r => r.day === period.to) || overview?.recoveryToday
  // The sleep score of the day actually shown, from its own duration — the recovery row
  // is a multi-signal score and its stale "today" fallback once lent a short night the
  // previous night's 96. Only a same-day server sleepScore may stand in for it.
  const sleepScoreVal = num(periodRow.sleep_min) != null
    ? sleepDurationScore(num(periodRow.sleep_min))
    : (recRow?.day === period.to ? recRow.sleepScore : null)
  const startSleepPlayer = () => {
    const [h, m] = wakeTime.split(':').map(Number)
    const wake = new Date()
    wake.setHours(h || 7, m || 0, 0, 0)
    if (wake.getTime() <= Date.now()) wake.setDate(wake.getDate() + 1)
    setSleepPlaying({ soundKey: sleepSound, wakeAt: wake.getTime() })
  }

  return <div className="hh-detail">
    <div className="hh-detail-head">
      <button type="button" className="hh-backpill" onClick={onBack}>‹ Zurück</button>
      <h2>{meta.label}</h2>
    </div>

    {metricKey === 'heart_rate' && <div className="hh-seg" role="group" aria-label="Herz-Ansicht">
      {[['hr', 'Herzfrequenz'], ['hrv', 'HFV']].map(([id, label]) =>
        <button key={id} type="button" className={'hh-seg-btn' + (sub === id ? ' on' : '')} onClick={() => setSub(id)}>{label}</button>)}
    </div>}
    {metricKey === 'weight' && <div className="hh-seg" role="group" aria-label="Körper-Ansicht">
      {[['weight_kg', 'Gewicht'], ['body_fat', 'Körperfett'], ['skeletal_muscle', 'Skelettmuskelmasse']].map(([id, label]) =>
        <button key={id} type="button" className={'hh-seg-btn' + (wSub === id ? ' on' : '')} onClick={() => setWSub(id)}>{label}</button>)}
    </div>}

    <div className="hh-detail-big">
      <span className="hh-badge big" style={style} aria-hidden="true">{meta.icon}</span>
      <strong>{bigText}</strong>
      <span className="hh-stat-sub">{bigSub}</span>
    </div>

    <div className="hh-periodbar">
      {!hidePeriodBar && <div className="hh-range" role="group" aria-label="Zeitraum">
        {[['tag', 'Tag'], ['woche', 'Woche'], ['monat', 'Monat'], ['jahr', 'Jahr']].map(([id, label]) =>
          <button key={id} type="button" className={'hh-pill' + (mode === id ? ' on' : '')}
            onClick={() => { setMode(id); setOffset(0) }}>{label}</button>)}
      </div>}
      <div className="hh-periodnav">
        <button type="button" className="hh-btn secondary hh-navbtn" aria-label="Zurück" onClick={() => setOffset(o => o - 1)}>‹</button>
        <span>{period.label}</span>
        <button type="button" className="hh-btn secondary hh-navbtn" aria-label="Weiter" disabled={!canNext} onClick={() => setOffset(o => o + 1)}>›</button>
      </div>
    </div>

    {metricKey === 'heart_rate' && sub === 'hr' && mode === 'tag' && Array.isArray(daySamples) && (() => {
      const hr = daySamples.map(s => ({ at: s.at, value: num(s.value) })).filter(s => s.value != null && s.at)
      if (!hr.length) return null
      const lo = Math.min(...hr.map(s => s.value))
      const hi = Math.max(...hr.map(s => s.value))
      const sel = picked && num(picked.value) != null ? picked : null
      const last = hr[hr.length - 1]
      const shown = sel || { label: clockOf(last.at), value: last.value }
      return <div className="hh-hrhead">
        <div className="hh-hrhead-zone">
          <span className="hh-hrhead-label">Herzfrequenz-Zone</span>
          <strong>{fmt(lo, 0)}–{fmt(hi, 0)} bpm</strong>
          <span className="hh-pill hh-rhrpill">Ruheherzfrequenz{num(periodRow.resting_hr) != null ? ` · ${fmt(periodRow.resting_hr)} bpm` : ''}</span>
        </div>
        <div className="hh-hrhead-val">
          <strong>{fmt(shown.value, 0)} bpm</strong>
          <span>{shown.label}</span>
        </div>
      </div>
    })()}

    {metricKey === 'bp'
      ? <TwoLineChart points={bpPoints} />
      : metricKey === 'sleep' && mode === 'tag' && sleepSegs.length > 0
        ? <Hypnogram segments={sleepSegs} />
        : metricKey === 'heart_rate' && sub === 'hr' && mode === 'tag'
          ? <PulseChart samples={Array.isArray(daySamples) ? daySamples : []} onSelect={setPicked} />
          : metricKey === 'heart_rate' && sub === 'hr' && rangePoints
            ? <RangeBarChart points={rangePoints} color="var(--red)" formatValue={v => `${fmt(v, 0)} bpm`} onSelect={setPicked} />
          : <BarChart points={points} color={meta.color} formatValue={v => fmtVal(v)}
              onSelect={setPicked} dense={mode === 'tag'} goalLine={goalLineForChart}
              colorFor={metricKey === 'stress' ? v => (v < 25 ? '#4dabf7' : v < 50 ? '#2DD4BF' : v < 75 ? '#f5c542' : '#FB923C') : null} />}

    {metricKey === 'heart_rate' && sub === 'hr' && mode === 'tag' && Array.isArray(daySamples) && daySamples.length > 0 && (() => {
      const hr = daySamples.map(s => ({ at: s.at, value: num(s.value) })).filter(s => s.value != null)
      if (!hr.length) return null
      const sel = picked && num(picked.value) != null ? picked : null
      const lo = sel ? sel.value : Math.min(...hr.map(s => s.value))
      const hi = sel ? sel.value : Math.max(...hr.map(s => s.value))
      return <p className="hh-note">Herzfrequenz{sel ? ` um ${sel.label}` : ' heute'}: {fmt(lo, 0)}{sel ? '' : `–${fmt(hi, 0)}`} bpm · Ruhepuls {num(periodRow.resting_hr) != null ? `${fmt(periodRow.resting_hr)} bpm` : '-'}</p>
    })()}

    <div className="hh-breakdown">
      <div><span>Durchschnitt</span><b>{avg == null ? '-' : (metricKey === 'bp' ? '-' : fmtVal(avg))}</b></div>
      <div><span>Werte im Zeitraum</span><b>{metricKey === 'bp' ? bpPoints.length : statVals.length}</b></div>
      {statVals.length > 0 && metricKey !== 'bp' && <>
        <div><span>Niedrigster</span><b>{fmtVal(Math.min(...statVals))}</b></div>
        <div><span>Höchster</span><b>{fmtVal(Math.max(...statVals))}</b></div>
      </>}
    </div>

    {metricKey === 'heart_rate' && <>
      <div className="hh-actions">
        <button type="button" className={'hh-pill' + (insights ? ' on' : '')} onClick={() => setInsights(v => !v)}>Herz-Einblicke</button>
        {insights && <>
          <button type="button" className={'hh-pill' + (tendenz === '30d' ? ' on' : '')} onClick={() => setTendenz(tendenz === '30d' ? null : '30d')}>Tendenzen · 30 Tage</button>
          <button type="button" className={'hh-pill' + (tendenz === '6m' ? ' on' : '')} onClick={() => setTendenz(tendenz === '6m' ? null : '6m')}>Tendenzen · 6 Monate</button>
        </>}
      </div>
      {insights && !tendenz && (() => {
        const rows = (fetchedDaily || overview?.daily || []).filter(d => num(d.resting_hr) != null)
        const half = Math.floor(rows.length / 2) || 1
        const a1 = rows.slice(0, half).reduce((s, d) => s + num(d.resting_hr), 0) / half
        const a2 = rows.slice(-half).reduce((s, d) => s + num(d.resting_hr), 0) / half
        const pairs = rows.filter(d => num(d.sleep_min) != null)
        const r = pearson(pairs.map(d => num(d.sleep_min)), pairs.map(d => num(d.resting_hr)))
        const word = r == null ? 'liegen keine Paare vor' : Math.abs(r) >= 0.5 ? 'stark' : Math.abs(r) >= 0.25 ? 'mäßig' : 'kaum'
        return <ul className="hh-notes">
          <li>Ruhepuls: erste Hälfte Ø {fmt(a1, 0)} bpm, letzte Hälfte Ø {fmt(a2, 0)} bpm ({a2 > a1 ? 'steigend' : a2 < a1 ? 'sinkend' : 'stabil'}).</li>
          <li>Schlaf ↔ Ruhepuls am selben Tag: Zusammenhang {word}{r != null ? ` (r = ${r.toFixed(2)})` : ''} — mehr Schlaf geht hier mit {r != null && r < 0 ? 'niedrigerem' : 'höherem'} Ruhepuls einher.</li>
          <li>HFV {sub === 'hrv' ? 'wird gerade angezeigt' : 'siehst du über den Umschalter HFV oben'} — höhere Werte sprechen für gute Erholung.</li>
        </ul>
      })()}
      {insights && tendenz && <BarChart
        points={(tendenzDaily || []).map(d => ({ label: dayLabel(d.day), value: num(d.resting_hr) })).filter(p => p.value != null)}
        color="var(--red)" formatValue={v => `${fmt(v, 0)} bpm`} />}
    </>}

    {metricKey === 'sleep' && <>
      {mode !== 'tag' && <SleepPhaseBar row={periodRow.day ? periodRow : latestRow} />}
      <div className="hh-breakdown">
        <div><span>Schlaf-Score</span><b>{sleepScoreVal == null ? '-' : `${sleepScoreVal} Punkte`}</b></div>
        <div><span>Tiefschlaf</span><b>{fmtDur(periodRow.sleep_deep)}</b></div>
        <div><span>Leichtschlaf</span><b>{fmtDur(periodRow.sleep_light)}</b></div>
        <div><span>REM-Schlaf</span><b>{fmtDur(periodRow.sleep_rem)}</b></div>
        <div><span>Aufwachen</span><b>{fmtDur(periodRow.sleep_awake)}</b></div>
      </div>
      <DonutChart
        parts={[
          { label: 'Tiefschlaf', value: num(periodRow.sleep_deep) || 0, color: '#6366f1' },
          { label: 'Leichtschlaf', value: num(periodRow.sleep_light) || 0, color: '#a855f7' },
          { label: 'REM', value: num(periodRow.sleep_rem) || 0, color: '#22d3ee' },
          { label: 'Wach', value: num(periodRow.sleep_awake) || 0, color: '#fb923c' }
        ]}
        centerValue={num(periodRow.sleep_min) != null ? fmtDur(periodRow.sleep_min) : '-'} centerLabel="Gesamtschlaf" />
      <button type="button" className="hh-btn secondary hh-sheet-save" onClick={() => setShowAllSleep(v => !v)}>
        {showAllSleep ? 'Metriken weniger anzeigen' : 'Alle Schlaf-Metriken anzeigen'}
      </button>
      {showAllSleep && (() => {
        const r0 = periodRow.day ? periodRow : latestRow
        const tot = num(r0.sleep_min) || 0
        const segs = sleepSegs
        const awakeCount = segs.filter(s => s.value === 0).length
        const items = [
          ['Tiefschlafkontinuität', tot ? `${Math.round((num(r0.sleep_deep) || 0) / tot * 100)} %` : null],
          ['REM-Anteil', tot ? `${Math.round((num(r0.sleep_rem) || 0) / tot * 100)} %` : null],
          ['Aufwachhäufigkeit', num(r0.sleep_awake) != null ? `${fmtDur(r0.sleep_awake)}${awakeCount ? ` · ${awakeCount}×` : ''}` : null],
          ['Schlafeffizienz', tot + (num(r0.sleep_awake) || 0) > 0 ? `${Math.round(tot / (tot + (num(r0.sleep_awake) || 0)) * 100)} %` : null],
          ['SpO₂ Ø', num(r0.spo2_avg) != null ? `${fmt(r0.spo2_avg, 1)} %` : null],
          ['Atemfrequenz', num(r0.respiration) != null ? `${fmt(r0.respiration, 1)} /min` : null],
          ['Ruhepuls', num(r0.resting_hr) != null ? `${fmt(r0.resting_hr)} bpm` : null],
          ['Hauttemperatur', num(r0.skin_temp_c) != null ? `${fmt(r0.skin_temp_c, 1)} °C` : null],
          ['Bettzeit', segs.length ? new Date(segs[0].at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null],
          ['Weckzeit', segs.length ? new Date(Date.parse(segs[segs.length - 1].at) + (num(segs[segs.length - 1].value2) || 0) * 60000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null]
        ].filter(([, v]) => v != null)
        return <div className="hh-grid hh-sleepmetrics">
          {items.map(([label, v]) => <Stat key={label} label={label} value={v} />)}
        </div>
      })()}
      {num(periodRow.sleep_min) != null && num(periodRow.sleep_deep) != null && periodRow.sleep_min > 0 && (num(periodRow.sleep_deep) / num(periodRow.sleep_min)) < 0.18 && <>
        <div className="hh-insight">⚠ Tiefschlafkontinuität ist niedrig ({Math.round((num(periodRow.sleep_deep) / num(periodRow.sleep_min)) * 100)} % Tiefschlaf). Eine ruhige 4-7-8-Atemübung kann das Einschlafen erleichtern.</div>
        <button type="button" className="hh-btn primary hh-sheet-save" onClick={() => onStartPreset('preset-478', 3)}>4-7-8-Atemübung starten</button>
      </>}
      <div className="hh-bsection">
        <h3>Schlafüberwachung & Schlafmusik</h3>
        <div className="hh-form-row">
          <label className="hh-field"><span>Weckzeit</span>
            <input type="time" value={wakeTime} onChange={e => setWakeTime(e.target.value)} />
          </label>
          <label className="hh-field"><span>Klanglandschaft</span>
            <select value={sleepSound} onChange={e => setSleepSound(e.target.value)}>
              <option value="none">Stille</option>
              {BREATHING_MUSIC.map(m => <option key={m.key} value={m.key}>{m.name}</option>)}
            </select>
          </label>
        </div>
        <button type="button" className="hh-btn secondary hh-sheet-save" onClick={startSleepPlayer}>▶ Schlafmusik starten</button>
      </div>
      {sleepPlaying && <SleepMusicPlayer soundKey={sleepPlaying.soundKey} wakeAt={sleepPlaying.wakeAt} onClose={() => setSleepPlaying(null)} />}
    </>}

    {metricKey === 'weight' && <>
      {bodyComp && <div className="hh-bsection">
        <h3>Daten zur Körpermessung</h3>
        <div className="hh-grid">
          <Stat label="Gewicht" value={fmt(periodRow.weight_kg ?? overview.weight?.kg, 1)} unit=" kg" />
          <Stat label="Körperfett" value={fmt(bodyComp.body_fat, 1)} unit=" %" />
          <Stat label="Fettfreie Masse" value={fmt(bodyComp.fat_free_mass, 1)} unit=" kg" />
          <Stat label="Skelettmuskelmasse" value={fmt(bodyComp.skeletal_muscle, 1)} unit=" kg" />
          <Stat label="Muskelmasse" value={fmt(bodyComp.muscle_mass, 1)} unit=" kg" />
          <Stat label="Knochenmasse" value={fmt(bodyComp.bone_mass, 1)} unit=" kg" />
          <Stat label="Körperwasser" value={fmt(bodyComp.body_water, 1)} unit=" %" />
          <Stat label="Grundumsatz" value={fmt(bodyComp.basal_metabolism)} unit=" kcal" />
          <Stat label="BMI" value={heightCm && overview.weight?.kg ? fmt(overview.weight.kg / ((heightCm / 100) ** 2), 1) : '-'} />
        </div>
        <DonutChart
          parts={[
            { label: 'Fettmasse', value: bodyComp.body_fat != null && bodyComp.fat_free_mass != null ? (overview.weight?.kg || 0) * num(bodyComp.body_fat) / 100 : 0, color: '#ffa94d' },
            { label: 'Fettfreie Masse', value: num(bodyComp.fat_free_mass) || 0, color: '#66d9d2' }
          ]}
          centerValue={bodyComp.body_fat != null ? `${fmt(bodyComp.body_fat, 1)} %` : '-'} centerLabel="Körperzusammensetzung" />
      </div>}
      <div className="hh-bsection">
        <h3>WHO BMI-Rechner &amp; Tabelle</h3>
        <WhoBmi heightCm={heightCm || ''} weightKg={periodRow.weight_kg ?? overview.weight?.kg ?? ''} />
      </div>
      <div className="hh-bsection">
        <h3>Stay Fit · Kaloriendefizit</h3>
        <div className="hh-breakdown">
          <div><span>Ziel heute</span><b>{fmt(overview?.target?.kcal)} kcal</b></div>
          <div><span>Aufgenommen</span><b>{fmt(periodRow.kcal_in)} kcal</b></div>
          <div><span>Defizit-Ziel</span><b>{overview?.target?.deficit == null ? '-' : `${fmt(overview.target.deficit)} kcal`}</b></div>
        </div>
        <GaugeArc pct={(num(periodRow.kcal_in) || 0) / Math.max(1, overview?.target?.kcal || 2000)}
          label="Kalorienziel heute erreicht" valueText={`${fmt(periodRow.kcal_in)} kcal`} color="#FB923C" />
        <div className="hh-form-row hh-mealrow">
          <label className="hh-field"><span>Mahlzeit (kcal)</span>
            <input inputMode="decimal" value={mealKcal} onChange={e => setMealKcal(e.target.value)} placeholder="z. B. 650" />
          </label>
          <button type="button" className="hh-btn secondary" disabled={!mealKcal} onClick={async () => {
            const v = Number(String(mealKcal).replace(',', '.'))
            if (!Number.isFinite(v) || v <= 0) return
            try { await sendJson('manual', 'POST', { metric: 'kcal_in', value: v, day: period.to }); setMealKcal(''); onReload?.() } catch {}
          }}>+ Mahlzeit eintragen</button>
        </div>
      </div>
    </>}

    {metricKey === 'stress' && <>
      {(() => {
        const byDay = new Map()
        for (const d of daily) { const v = num(d.stress_avg); if (v != null) byDay.set(d.day, v) }
        for (const m of manualStress) {
          if (m.day >= period.from && m.day <= period.to) byDay.set(m.day, m.value)
        }
        const hwVals = [...byDay.values()]
        const hwAvg = hwVals.length ? Math.round(hwVals.reduce((a, b) => a + b, 0) / hwVals.length) : null
        const estVals = estimatedStress.filter(e => e.value != null && e.day >= period.from && e.day <= period.to).map(e => e.value)
        const estAvg = estVals.length ? Math.round(estVals.reduce((a, b) => a + b, 0) / estVals.length) : null
        const delta = hwAvg != null && estAvg != null ? estAvg - hwAvg : null
        return <div className="hh-grid">
          <Stat label="Huawei (Import/Export) / Manuell" value={hwAvg ?? '-'} sub={hwAvg != null ? stressBand(hwAvg) : 'kein Export vorhanden'} />
          <Stat label="Berechnet (HRV + Puls)" value={estAvg ?? '-'} sub={estAvg != null ? stressBand(estAvg) : 'nicht genug Daten'} />
          {delta != null && <div className="hh-note">Abweichung berechnet vs. Huawei: {delta > 0 ? '+' : ''}{delta} Punkte</div>}
        </div>
      })()}
      <DonutChart
        parts={[
          { label: 'Niedrig', value: daily.filter(d => num(d.stress_avg) != null && num(d.stress_avg) < 25).length, color: '#4dabf7' },
          { label: 'Normal', value: daily.filter(d => num(d.stress_avg) >= 25 && num(d.stress_avg) < 50).length, color: '#2DD4BF' },
          { label: 'Mittel', value: daily.filter(d => num(d.stress_avg) >= 50 && num(d.stress_avg) < 75).length, color: '#f5c542' },
          { label: 'Hoch', value: daily.filter(d => num(d.stress_avg) >= 75).length, color: '#FB923C' }
        ]}
        centerValue={num(periodRow.stress_avg) != null ? fmt(periodRow.stress_avg) : '-'} centerLabel="Stress heute" />
      <button type="button" className="hh-btn secondary hh-sheet-save" onClick={() => onManual('stress')}>Stress kalibrieren (+ Wert eintragen)</button>
    </>}

    {metricKey === 'spo2' && <>
      <Spo2Ranges rows={mode === 'tag'
        ? (Array.isArray(daySamples) && daySamples.length ? [{ day: period.to, min: Math.min(...daySamples.map(s => num(s.value))), max: Math.max(...daySamples.map(s => num(s.value))) }] : [])
        : (spo2Daily || [])} />
      {(() => {
        const lows = (Array.isArray(daySamples) ? daySamples : []).filter(s => num(s.value) != null && num(s.value) < 90).slice(-8)
        if (!lows.length) return <p className="hh-note">Keine Werte unter 90 % in diesem Zeitraum.</p>
        return <div className="hh-bsection"><h3>Niedrige SpO₂-Werte (&lt; 90 %)</h3>
          {lows.map((s, i) => <div key={i} className="hh-row"><span>{new Date(s.at).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span><span>{fmt(s.value, 1)} %</span></div>)}
        </div>
      })()}
    </>}

    {metricKey === 'bp' && <>
      <DonutChart
        parts={[
          { label: 'Optimal', value: daily.filter(d => num(d.bp_sys) != null && num(d.bp_sys) < 120 && num(d.bp_dia) < 80).length, color: 'var(--green)' },
          { label: 'Normal', value: daily.filter(d => num(d.bp_sys) >= 120 && num(d.bp_sys) < 140).length, color: 'var(--teal)' },
          { label: 'Hoch', value: daily.filter(d => num(d.bp_sys) >= 140 || num(d.bp_dia) >= 90).length, color: 'var(--red)' }
        ]}
        centerValue={num(periodRow.bp_sys) != null ? `${fmt(periodRow.bp_sys)}/${fmt(periodRow.bp_dia)}` : '-'} centerLabel="mmHg" />
      <div className="hh-grid">
        <Stat label="Systolisch max" value={bpPoints.length ? fmt(Math.max(...bpPoints.map(p => p.sys))) : '-'} unit=" mmHg" />
        <Stat label="Systolisch min" value={bpPoints.length ? fmt(Math.min(...bpPoints.map(p => p.sys))) : '-'} unit=" mmHg" />
        <Stat label="Diastolisch max" value={bpPoints.length ? fmt(Math.max(...bpPoints.map(p => p.dia))) : '-'} unit=" mmHg" />
        <Stat label="Diastolisch min" value={bpPoints.length ? fmt(Math.min(...bpPoints.map(p => p.dia))) : '-'} unit=" mmHg" />
      </div>
      <p className="hh-note">Referenz: optimal &lt; 120/80, normal &lt; 140/90 mmHg. ABPM (24-h-Blutdruckmessung) erfasst Werte über Tag und Nacht — vergleiche hier Tag- und Nachtmittel über die Tagesansicht.</p>
    </>}

    {metricKey === 'skin_temp' && (() => {
      const prior = daily.filter(d => d.day < period.to && num(d.skin_temp_c) != null).slice(-14)
      const base = prior.length ? prior.reduce((a, d) => a + num(d.skin_temp_c), 0) / prior.length : null
      const cur = num(periodRow.skin_temp_c)
      const dev = base != null && cur != null ? Math.round((cur - base) * 10) / 10 : null
      return <div className="hh-breakdown">
        <div><span>Basislinie (14 Tage)</span><b>{base == null ? '-' : `${fmt(base, 1)} °C`}</b></div>
        <div><span>Abweichung</span><b>{dev == null ? '-' : `${dev > 0 ? '+' : ''}${fmt(dev, 1)} °C`}</b></div>
        <div><span>Hinweis</span><b>{dev == null ? '-' : Math.abs(dev) > 0.5 ? 'Deutlich über/unter der Basislinie – Erholung, Schlaf oder beginnender Infekt können das erklären.' : 'Im üblichen Bereich.'}</b></div>
      </div>
    })()}

    {metricKey === 'weight' && <>
      <MeasureDaysPicker title="Wieg-Tage" value={requiredMeasureDays('weight', healthGoals?.weightDays)}
        onSave={days => onSaveMeasureDays?.('weightDays', days)} />
      <div className="hh-card hh-verlauf-card">
        <h3>Verlauf / Einträge</h3>
        {daily.filter(r => r.day >= period.from && r.day <= period.to && num(r.weight_kg) != null).slice().reverse().map(r => <div key={r.day} className="hh-verlauf-row">
          <span className="hh-verlauf-label">{new Date(r.day + 'T12:00:00').toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
          <b>{fmt(r.weight_kg, 1)} kg</b>
        </div>)}
        {!daily.some(r => r.day >= period.from && r.day <= period.to && num(r.weight_kg) != null) && <p className="hh-note">Noch keine Wiegungen in diesem Zeitraum.</p>}
      </div>
    </>}

    {metricKey === 'steps' && <p className="hh-note">
      {healthGoals?.stepsMonthly ? `Monatsziel: ${fmt(healthGoals.stepsMonthly)} ÷ 30 = ${fmt(Math.round(healthGoals.stepsMonthly / 30))} Schritte/Tag` : `Tagesziel: ${fmt(healthGoals?.stepsDaily || STEPS_GOAL)} Schritte`}
    </p>}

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
  const phases = [
    { key: 'in', label: 'Einatmen', dur: num(ex?.inS) || 0, instr: 'Atmen Sie durch die Nase ein – lassen Sie den Bauch sich dehnen' },
    { key: 'hold', label: 'Halten', dur: num(ex?.holdS) || 0, instr: 'Atem halten' },
    { key: 'out', label: 'Ausatmen', dur: num(ex?.outS) || 0, instr: 'Langsam durch die Nase ausatmen' },
    { key: 'pause', label: 'Pause', dur: num(ex?.pauseS) || 0, instr: 'Kurz innehalten' }
  ].filter(p => p.dur > 0)
  // A saved exercise with no usable durations used to give an empty cycle and an undefined
  // phase; the player divides by the cycle. Fall back to a calm 4-6 breath.
  return phases.length ? phases : [
    { key: 'in', label: 'Einatmen', dur: 4, instr: 'Ruhig durch die Nase einatmen' },
    { key: 'out', label: 'Ausatmen', dur: 6, instr: 'Langsam ausatmen' }
  ]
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
      try {
        const audio = new Audio(mediaUrlOf('tracks', musicSel.slice('track:'.length)))
        audio.loop = true
        audio.volume = Math.min(1, musicVolRef.current * (pausedRef.current ? 0.25 : 1))
        trackRef.current = audio
        audio.play().catch(() => {})
      } catch { trackRef.current = null }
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
  useEffect(() => registerOverlayBack(() => {
    if (stage === 'done') { onClose(); return true }
    if (!confirmEnd) { setConfirmEnd(true); return true }
    endNow(); return true
  }, 30), [stage, confirmEnd])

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
  const glow = ex?.glow || '#9d8fff'
  return <button type="button" className="hh-bcard" onClick={onOpen} aria-label={`${ex?.name || 'Übung'} Details`}
    style={{
      background: 'var(--glass-card, rgba(22,27,34,.88))',
      borderColor: `${glow}38`,
      boxShadow: `inset 0 0 0 1px rgba(255,255,255,.06), 0 12px 34px -16px ${glow}80`
    }}>
    <span className="hh-badge big" style={{ background: 'rgba(255,255,255,.08)', color: glow }} aria-hidden="true">
      <BreathingIcon name={ex?.icon} />
    </span>
    <span className="hh-bcard-name">{ex?.name || 'Übung'}</span>
    {ex?.short && <span className="hh-bcard-short">{ex.short}</span>}
    <span className="hh-bcard-rhythm">{ex?.rhythm || ''}</span>
  </button>
}

function BreathingForm({ initial, onClose, onSaved }) {
  useEffect(() => registerOverlayBack(() => { onClose?.(); return true }, 20), [onClose])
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
        <button type="button" className="hh-link" onClick={onClose}>Abbrechen</button>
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
        {busy ? 'Wird gespeichert…' : editing ? 'Änderungen speichern' : 'Übung speichern'}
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

  // A widget quick action can also land while Stay Fit is already mounted
  // (the app was open): re-read the hash and jump to the asked panel.
  useEffect(() => {
    const onHash = () => {
      const action = widgetActionOfHash(typeof location !== 'undefined' ? location.hash : '')
      if (action) { setWidgetAction(action); setTab('stayfit') }
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Auto-refresh: when the Health Hub tab becomes visible again (the phone was
  // closed and reopened, or another view took over), ask again so the newest
  // imported data shows without a manual reload.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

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
  useEffect(() => {
    if (formFor) return registerOverlayBack(() => { setFormFor(null); return true }, 20)
    if (selId != null) return registerOverlayBack(() => { setSelId(null); return true }, 10)
    return undefined
  }, [formFor, selId])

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
        <button type="button" className="hh-backpill" onClick={() => setSelId(null)}>‹ Zurück</button>
        <h2>{sel.name}</h2>
      </div>
      <div className="hh-bhero" style={{ background: 'var(--glass-card, rgba(22,27,34,.88))', boxShadow: `inset 0 0 0 1px rgba(255,255,255,.06), 0 12px 34px -16px ${sel.glow || '#9d8fff'}80` }}>
        <span className="hh-badge big" style={{ background: 'rgba(255,255,255,.08)', color: sel.glow || '#9d8fff' }} aria-hidden="true"><BreathingIcon name={sel.icon} /></span>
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
          <small className="hh-blocksub">{[s.started_at ? dayLabel(String(s.started_at).slice(0, 10)) : '', fmtClock(s.duration_s), `${s.breaths ?? 0} Atemzüge`].filter(Boolean).join(' · ')}</small>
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
  return <>
    <div className="hh-detail-head"><button type="button" className="hh-backpill" onClick={onClose}>‹ Zurück</button></div>
    <Card title={`Aktivität ${id}`}>
    {error && <Empty>{error}</Empty>}
    {!data && !error && <Empty>Lädt…</Empty>}
    {a && <>
      <div className="hh-grid">
        <Stat label="Datum" value={dayLabel(String(a.start_at).slice(0, 10))} />
        <Stat label="Dauer" value={fmtClock(a.duration_s)} />
        <Stat label="Distanz" value={a.distance_m == null ? '-' : fmt(a.distance_m / 1000, 2)} unit=" km" />
        <Stat label="Kalorien" value={fmt(a.calories)} unit=" kcal" />
        <Stat label="Ø Puls" value={fmt(a.avg_hr)} unit=" bpm" />
        <Stat label="Max. Puls" value={fmt(a.max_hr)} unit=" bpm" />
        <Stat label="Tempo" value={a.pace_s_per_km == null ? '-' : fmtClock(a.pace_s_per_km)} unit="/km" />
        <Stat label="Anstieg" value={fmt(a.elevation_gain_m)} unit=" m" />
      </div>
      {track && <svg className="hh-track" viewBox="0 0 100 60" preserveAspectRatio="none" role="img" aria-label="Route">
        <polyline points={track} fill="none" stroke="var(--acc)" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      </svg>}
      <div className="hh-note">{a.activity} · {a.file_format || a.source}</div>
    </>}
    </Card>
  </>
}

function ConnectionsPage({ status, busy, onSync }) {
  const drive = status?.sources?.find(s => s.kind === 'drive')
  const local = status?.sources?.find(s => s.kind === 'local')
  return <>
    <Card title="Google-Drive-Sync" sub="Liest Huawei-Health-Exporte aus deinem Drive-Ordner">
      {drive?.configured
        ? <div className="hh-callout">Verbunden. Neue Dateien werden bei jedem Sync gelesen.</div>
        : <div className="hh-callout muted">Noch nicht eingerichtet. Folge den Schritten unten und starte den health-hub-Container neu.</div>}
      <ol className="hh-notes">
        <li>Füge <code>GDRIVE_FOLDER_ID</code> und <code>GDRIVE_SERVICE_ACCOUNT_FILE</code> zu deiner <code>.env</code> hinzu.</li>
        <li>Speichere die Google-Service-Account-JSON als <code>data/health-hub/secrets/gdrive.json</code> (chmod 700).</li>
        <li>Teile den Drive-Ordner mit der E-Mail des Service-Accounts.</li>
        <li>Setze <code>HEALTH_HUB_UID</code> auf deine openGym-Account-ID.</li>
        <li>Führe <code>docker compose up -d health-hub</code> aus, um mit den neuen Werten neu zu starten.</li>
      </ol>
      <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={onSync}>
        {busy === 'sync' ? 'Synchronisiert…' : 'Jetzt synchronisieren'}
      </button>
    </Card>

    <Card title="Lokaler Ordner" sub="Dateien auf dem Server abgelegt">
      {local?.configured
        ? <div className="hh-callout">Eingerichtet. Dateien in <code>data/health-inbox</code> werden bei jedem Sync gelesen.</div>
        : <div className="hh-callout muted">Nicht eingerichtet. Lege Dateien in <code>data/health-inbox</code> und setze <code>HEALTH_LOCAL_DIR=/inbox</code>.</div>}
    </Card>

    <Card title="Akzeptierte Dateien" sub="Exporte von Huawei Health und Health Connect">
      <ul className="hh-notes">
        <li>Tages-/periodische CSVs: Schritte, Schlaf, Puls, Gewicht, Blutdruck, Glukose, SpO₂, Atmung, Hauttemperatur, Ernährung, Wasser, Stress.</li>
        <li>Aktivitäten: CSV, FIT, TCX, GPX, KML.</li>
        <li>Dateien werden geräteübergreifend per Zeitstempel und Workout-ID dedupliziert.</li>
      </ul>
    </Card>

    <Card title="Health-Sync-Android-App" sub="Damit das Handy in die Cloud pusht und openGym es abholt">
      <ol className="hh-notes">
        <li>Health Sync App: Automatisch synchronisieren auf 1 Stunde stellen.</li>
        <li>Im Schritt-Beleg nur Schritte, Schlaf, Herzfrequenz und Gewicht aktivieren.</li>
        <li>Unterwegs am Handy openGym öffnen (Tailscale-URL /health-hub); die Sync-Daten landen auf dem Server.</li>
      </ol>
      <div className="hh-callout">
        <b>Schritte: {fmt(status?.steps?.steps ?? 0)} · Quelle {status?.steps?.source || 'noch kein Sync'}</b>
        <div className="hh-sub">zuletzt importiert am {timeLabel(status?.steps?.updatedAt || status?.steps?.sampleAt) || '-'}.</div>
      </div>
    </Card>
  </>
}

/* ---- Health hero: date, steps goal, clover calendar & rings/free-leaf hero -- */

/* ---- Health hero: centred clover / activity rings ---------------------------
 * One dark-glass card: header row (label + steps progress), the big figure in
 * the middle (190px, tap to switch), and four sub-tiles below that open the
 * matching detail page. The calendar button in the page header (and the
 * calendar itself) is lifted to the parent so both share the same state. */

function HeroHealth({ effDay, todayReal, row, healthGoals, trainingMin, caloriesTarget, onOpenTagesziele, onOpenStayFit, calOpen, setCalOpen, onSelectDay, onOpenMetric, onOpenActivities, onOpenBreathing }) {
  const [calMonth, setCalMonth] = useState(effDay.slice(0, 7))
  const [summary, setSummary] = useState({})
  const [breathMinutes, setBreathMinutes] = useState(0)
  useEffect(() => { setCalMonth(effDay.slice(0, 7)) }, [effDay])
  useEffect(() => {
    let alive = true
    getJson(`month-summary?month=${calMonth}`).then(d => { if (alive) setSummary(d.days || {}) }).catch(() => {})
    return () => { alive = false }
  }, [calMonth])
  useEffect(() => {
    let alive = true
    getJson('breathing-sessions?limit=60')
      .then(d => {
        if (!alive) return
        const todaySessions = (d.sessions || []).filter(s => String(s.started_at).slice(0, 10) === effDay || new Date(s.started_at).toLocaleDateString('en-CA') === effDay)
        setBreathMinutes(todaySessions.reduce((a, s) => a + (num(s.duration_s) != null ? num(s.duration_s) / 60 : num(s.durationMin) || 0), 0))
      }).catch(() => {})
    return () => { alive = false }
  }, [effDay])

  return <section className="hh-hero hh-card">
    <TageszieleCard row={row} achtsamMin={breathMinutes}
      waterGoal={num(healthGoals?.waterMl) || 2000} kcalTarget={caloriesTarget}
      onOpenRing={onOpenTagesziele}
      onOpenGoal={key => key === 'sleep' ? onOpenMetric('sleep')
        : key === 'water' ? onOpenMetric('water')
        : key === 'mindful' ? onOpenBreathing()
        : onOpenStayFit?.()} />
    {calOpen && <CalendarModal month={calMonth} selected={effDay} summary={summary}
      onMonth={setCalMonth} onClose={() => setCalOpen(false)}
      onSelect={d => { onSelectDay(d); setCalOpen(false) }} />}
  </section>
}


/* ---- Tasks, goals & templates ---------------------------------------------- */

function taskSlotsForDay(task, day) {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  const wd = date.getUTCDay()
  if (task.rhythm === 'weekly' && !(task.weekdays || []).includes(wd)) return []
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

const TASK_TEMPLATES = [
  { label: 'Medikament 5× täglich', kind: 'medication', title: 'Medikament', rhythm: 'daily', perDay: 5, startTime: '08:00', endTime: '22:00' },
  { label: 'Supplemente', kind: 'medication', title: 'Supplemente', rhythm: 'daily', perDay: 2, startTime: '08:00', endTime: '20:00' },
  { label: 'Blutdruck 3× täglich', kind: 'bp', title: 'Blutdruck messen', rhythm: 'daily', perDay: 3, startTime: '07:00', endTime: '21:00' },
  { label: 'Trinkwasser 8×250 ml', kind: 'water', title: 'Wasser trinken', rhythm: 'daily', perDay: 8, startTime: '08:00', endTime: '22:00', amount: 250, unit: 'ml' },
  { label: 'Cardio 45 Min.', kind: 'training', title: 'Cardio', rhythm: 'weekly', weekdays: [1, 3, 5], perDay: 1, startTime: '17:00', endTime: '18:00' },
  { label: 'Mobility & Dehnen', kind: 'training', title: 'Mobility & Dehnen', rhythm: 'daily', perDay: 1, startTime: '08:00', endTime: '08:30' },
  { label: 'Aktive Stehpause', kind: 'training', title: 'Stehpause', rhythm: 'daily', perDay: 4, startTime: '09:00', endTime: '17:00', intervalHours: 2 },
  { label: 'Bildschirm-Detox', kind: 'relax', title: 'Bildschirm-Detox', rhythm: 'daily', perDay: 1, startTime: '21:00', endTime: '21:30' }
]

const TASK_KIND_LABELS = {
  medication: '💊 Medikament / Supplement', water: '💧 Wasser / Flüssigkeit',
  bp: '🩺 Blutdruckmessung', training: '🏋️ Training & Bewegung', relax: '🌙 Schlaf & Entspannung'
}

function TaskForm({ initial, onClose, onSaved }) {
  useEffect(() => registerOverlayBack(() => { onClose?.(); return true }, 20), [onClose])
  const editing = !!(initial && initial.id)
  const [kind, setKind] = useState(initial?.kind || 'medication')
  const [title, setTitle] = useState(initial?.title || '')
  const [details, setDetails] = useState(initial?.details || '')
  const [rhythm, setRhythm] = useState(initial?.rhythm || 'daily')
  const [perDay, setPerDay] = useState(initial?.per_day || 1)
  const [weekdays, setWeekdays] = useState(initial?.weekdays || [1, 3, 5])
  const [perMonth, setPerMonth] = useState(initial?.per_month || 1)
  const [startTime, setStartTime] = useState(initial?.start_time || '08:00')
  const [endTime, setEndTime] = useState(initial?.end_time || '22:00')
  const [intervalHours, setIntervalHours] = useState(initial?.interval_hours || 0)
  const [amount, setAmount] = useState(initial?.amount != null ? String(initial.amount) : '')
  const [unit, setUnit] = useState(initial?.unit || '')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const toggleDay = d => setWeekdays(w => (w.includes(d) ? w.filter(x => x !== d) : [...w, d].sort((a, b) => a - b)))
  const submit = async () => {
    if (!title.trim()) { setMsg('Bitte einen Titel geben.'); return }
    const amt = Number(String(amount).replace(',', '.'))
    const body = {
      kind, title: title.trim(), details, rhythm, perDay: Number(perDay), weekdays,
      perMonth: Number(perMonth), startTime, endTime, intervalHours: Number(intervalHours),
      amount: String(amount).trim() === '' || !Number.isFinite(amt) ? null : amt, unit
    }
    setBusy(true); setMsg('')
    try {
      await sendJson(editing ? 'health-tasks/' + initial.id : 'health-tasks', editing ? 'PUT' : 'POST', body)
      onSaved()
    } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }
  const remove = async () => {
    if (typeof window !== 'undefined' && !window.confirm(`„${initial.title}“ wirklich löschen?`)) return
    try { await sendJson('health-tasks/' + initial.id, 'DELETE', {}); onSaved() }
    catch (e) { setMsg(e.message) }
  }
  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet" role="dialog" aria-modal="true" aria-label={editing ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}
      onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>{editing ? 'Aufgabe bearbeiten' : 'Neue Aufgabe'}</h2>
        <button type="button" className="hh-link" onClick={onClose}>Abbrechen</button>
      </div>
      <label className="hh-field"><span>Typ</span>
        <select value={kind} onChange={e => setKind(e.target.value)}>
          {Object.entries(TASK_KIND_LABELS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </label>
      <label className="hh-field"><span>Titel</span>
        <input value={title} onChange={e => setTitle(e.target.value)} placeholder="z. B. Vitamin D" />
      </label>
      <label className="hh-field"><span>Details (optional)</span>
        <input value={details} onChange={e => setDetails(e.target.value)} placeholder="z. B. 1000 IE, nach dem Essen" />
      </label>
      <label className="hh-field"><span>Rhythmus</span>
        <select value={rhythm} onChange={e => setRhythm(e.target.value)}>
          <option value="daily">Täglich</option>
          <option value="weekly">Mehrmals pro Woche</option>
          <option value="monthly">Monatlich</option>
        </select>
      </label>
      {rhythm === 'daily' && <label className="hh-field"><span>Wie oft pro Tag</span>
        <select value={perDay} onChange={e => setPerDay(Number(e.target.value))}>
          {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}× pro Tag</option>)}
        </select>
      </label>}
      {rhythm === 'weekly' && <div className="hh-field"><span>Wochentage</span>
        <div className="hh-chips">
          {[[1, 'Mo'], [2, 'Di'], [3, 'Mi'], [4, 'Do'], [5, 'Fr'], [6, 'Sa'], [0, 'So']].map(([v, label]) =>
            <button key={v} type="button" aria-pressed={weekdays.includes(v)}
              className={'hh-chip' + (weekdays.includes(v) ? ' on' : '')} onClick={() => toggleDay(v)}>{label}</button>)}
        </div>
        <label className="hh-field"><span>Zeiten pro ausgewähltem Tag</span>
          <select value={perDay} onChange={e => setPerDay(Number(e.target.value))}>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}×</option>)}
          </select>
        </label>
      </div>}
      {rhythm === 'monthly' && <label className="hh-field"><span>Wie oft pro Monat</span>
        <select value={perMonth} onChange={e => setPerMonth(Number(e.target.value))}>
          {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}× pro Monat</option>)}
        </select>
      </label>}
      <div className="hh-form-row">
        <label className="hh-field"><span>Startzeit</span>
          <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} />
        </label>
        <label className="hh-field"><span>Endzeit</span>
          <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} />
        </label>
      </div>
      <label className="hh-field"><span>Zeitabstand</span>
        <select value={intervalHours} onChange={e => setIntervalHours(Number(e.target.value))}>
          <option value={0}>Automatisch gleichverteilt</option>
          {[2, 3, 4, 5, 6].map(n => <option key={n} value={n}>Alle {n} Std.</option>)}
        </select>
      </label>
      <div className="hh-form-row">
        <label className="hh-field"><span>Menge (optional)</span>
          <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="z. B. 250" />
        </label>
        <label className="hh-field"><span>Einheit</span>
          <input value={unit} onChange={e => setUnit(e.target.value)} placeholder="ml, mg, Stück …" />
        </label>
      </div>
      {msg && <div className="hh-error small" role="alert">{msg}</div>}
      <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={submit}>
        {busy ? 'Wird gespeichert…' : editing ? 'Änderungen speichern' : 'Aufgabe speichern'}
      </button>
      {editing && <button type="button" className="hh-btn secondary hh-sheet-save danger" onClick={remove}>Aufgabe löschen</button>}
    </div>
  </div>
}

function TasksCard({ day, healthGoals, onGoalsSaved, onDataChanged }) {
  const [tasks, setTasks] = useState(null)
  const [err, setErr] = useState('')
  const [formFor, setFormFor] = useState(null)
  const [showCatalog, setShowCatalog] = useState(false)
  const [gForm, setGForm] = useState(null)
  useEffect(() => { setGForm(healthGoals) }, [healthGoals])
  // The openGym plan is the same plan Start and Plan show (effectiveRoutineIds +
  // lib/training-window.js): today's routines appear above the module's own tasks, and a
  // finished session ticks its row through the logged workouts, not a second list.
  const coreS = useStore(s => s.S)
  const todayReal = todayISO()
  const planRow = useMemo(() => {
    const ids = effectiveRoutineIds(coreS, day, day)
    const routines = ids.map(id => (coreS.routines || []).find(r => r.id === id)).filter(Boolean)
    if (!routines.length) return null
    return {
      routines,
      win: windowForDay(coreS, day, day),
      logged: (coreS.workouts || []).some(w => w?.d === day),
    }
  }, [coreS, day])
  const weekPlan = useMemo(() => {
    const week = coreS.week || {}
    return [1, 2, 3, 4, 5, 6, 0].flatMap(d => {
      const ids = [].concat(week[d] || [])
      const routines = ids.map(id => (coreS.routines || []).find(r => r.id === id)).filter(Boolean)
      if (!routines.length) return []
      // The same calendar check the day row does: a busy evening shows where the session moved.
      const iso = addDaysIso(day, (d - weekdayOf(day) + 7) % 7)
      const base = routinesWindow(routines, planWindow(coreS, iso))
      const win = base ? calendarWindowFor(coreS.schedule, coreS.calendar?.events, iso, base) : null
      return [{ d, iso, routines, win }]
    })
  }, [coreS, day])
  const load = useCallback(async () => {
    try {
      const d = await getJson(`health-tasks?day=${day}`)
      setTasks(d.tasks || [])
      setErr('')
    } catch (e) {
      if (e.code === 'offline') {
        // Still on the road: show today's local medications as due tasks instead
        // of an error banner (checks stay local-only until the push in Phase 4).
        try {
          const store = await loadStayFitLocalFile()
          const meds = localActiveMedications(store, day)
          if (meds.length) {
            setTasks(prev => (prev && prev.length ? prev : meds.map(m => ({
              id: m.clientId, clientId: m.clientId, kind: 'medication',
              title: m.name, details: m.dose, schedule: m.schedule, checks: {}, local: true
            }))))
          }
          setErr('')
        } catch { setErr('') }
        return
      }
      setErr(e.message)
    }
  }, [day])
  useEffect(() => { load() }, [load])

  // A widget quick action can also land while Stay Fit is already mounted
  // (the app was open): re-read the hash and jump to the asked panel.
  useEffect(() => {
    const onHash = () => {
      const action = widgetActionOfHash(typeof location !== 'undefined' ? location.hash : '')
      if (action) { setWidgetAction(action); setTab('stayfit') }
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Auto-refresh: when the Health Hub tab becomes visible again (the phone was
  // closed and reopened, or another view took over), ask again so the newest
  // imported data shows without a manual reload.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  const toggle = async (task, slot) => {
    const done = !(task.checks || {})[slot]
    setTasks(ts => (ts || []).map(t => t.id === task.id
      ? { ...t, checks: { ...(t.checks || {}), [slot]: done ? 'x' : undefined } } : t))
    try {
      await sendJson(`health-tasks/${task.id}/check`, 'POST', { day, slot, done })
    } catch (e) {
      if (e.code === 'offline') { setErr(''); return }
      setErr(e.message)
      load()
    }
  }
  const quickWater = async task => {
    const slots = taskSlotsForDay(task, day)
    const slot = slots.find(s => !(task.checks || {})[s]) || (() => {
      const d = new Date()
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    })()
    try {
      await sendJson('manual', 'POST', { metric: 'water', value: task.amount || 250, day, time: slot })
      if (slots.includes(slot)) await sendJson(`health-tasks/${task.id}/check`, 'POST', { day, slot, done: true })
      await load()
      onDataChanged?.()
    } catch (e) {
      setErr(e.message)
    }
  }
  const applyTemplate = async tpl => {
    try {
      await sendJson('health-tasks', 'POST', tpl)
      await load()
    } catch (e) {
      setErr(e.message)
    }
  }
  const saveGoals = async () => {
    try {
      const out = await sendJson('health-goals', 'PUT', {
        stepsDaily: gForm?.stepsDaily || null, stepsMonthly: gForm?.stepsMonthly || null,
        trainingMinutes: gForm?.trainingMinutes || null, waterMl: gForm?.waterMl || null,
        caloriesKcal: gForm?.caloriesKcal || null, standingHours: gForm?.standingHours || null
      })
      onGoalsSaved?.(out.goals)
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }

  return <>
    <Card title="Aufgaben, Medikamente & Ziele" sub={`Deine Routinen am ${dayLabel(day)} – tippe eine Uhrzeit zum Abhaken`}
      right={<div className="hh-hero-btns">
        <button type="button" className="hh-btn secondary" onClick={() => setFormFor({})}>+ Aufgabe</button>
        <button type="button" className="hh-btn secondary" aria-expanded={showCatalog} onClick={() => setShowCatalog(v => !v)}>Ziele & Katalog ›</button>
      </div>}>
      {err && <div className="hh-error small" role="alert">{err}</div>}
      {planRow && <div className={'hh-task hh-task-plan' + (planRow.logged ? ' is-done' : '')}>
        <div className="hh-task-head">
          <span className="hh-task-kind">🏋️ Training · openGym</span>
          {planRow.win && <span className="hh-pill">{windowLabel(planRow.win)}</span>}
        </div>
        <div className="hh-task-title">{planRow.routines.map(r => r.name).join(' + ')}</div>
        <div className="hh-task-sub">{planRow.logged ? 'Heute abgeschlossen ✓' : 'Aus deinem openGym-Plan – erscheint hier automatisch'}</div>
        {planRow.win?.conflict && <div className="hh-note" style={{ color: 'var(--orange-ink)' }}>{calendarNote(planRow.win, day)}</div>}
        <div className="hh-timepills">
          {planRow.win && <span className="hh-timepill on">{windowLabel(planRow.win)}</span>}
          {!planRow.logged && day === todayReal && <button type="button" className="hh-timepill add"
            onClick={() => startFlow(planRow.routines.map(r => r.id))}>▶ Los</button>}
          {planRow.logged && <span className="hh-timepill on">Erledigt ✓</span>}
        </div>
      </div>}
      {!tasks && <Empty>Laden…</Empty>}
      {tasks && tasks.length === 0 && <Empty>Noch keine Aufgaben. Lege oben deine erste Routine an oder nutze einen Katalog‑Eintrag.</Empty>}
      {(tasks || []).map(task => {
        const slots = taskSlotsForDay(task, day)
        const rhythmText = task.rhythm === 'weekly'
          ? `Wöchentlich · ${['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'].filter((_, i) => (task.weekdays || []).includes(i)).join(' ')}`
          : task.rhythm === 'monthly' ? `Monatlich ${task.per_month || 1}×` : `Täglich ${task.per_day || 1}× · ${task.start_time}–${task.end_time}`
        return <div key={task.id} className="hh-task">
          <div className="hh-task-head">
            <span className="hh-task-kind">{TASK_KIND_LABELS[task.kind] || task.kind}</span>
            <button type="button" className="hh-iconbtn small" aria-label={`${task.title} bearbeiten`} onClick={() => setFormFor(task)}>⚙️</button>
          </div>
          <div className="hh-task-title">{task.title}{task.details ? <small> · {task.details}</small> : ''}</div>
          <div className="hh-task-sub">{rhythmText}{task.interval_hours ? ` · alle ${task.interval_hours} Std.` : ''}</div>
          {task.rhythm === 'weekly' && slots.length === 0 && <div className="hh-note">Heute ist kein ausgewählter Wochentag.</div>}
          {task.rhythm === 'monthly' && slots.length === 0 && <div className="hh-note">Dieser Monatstermin ist an einem anderen Tag fällig.</div>}
          <div className="hh-timepills">
            {slots.map(slot => {
              const done = !!(task.checks || {})[slot]
              return <button key={slot} type="button" aria-pressed={done}
                className={'hh-timepill' + (done ? ' on' : '')} onClick={() => toggle(task, slot)}>
                {slot}{done ? ' ✓' : ''}
              </button>
            })}
            {task.kind === 'water' && <button type="button" className="hh-timepill add" onClick={() => quickWater(task)}>
              +{fmt(task.amount || 250)} ml
            </button>}
          </div>
        </div>
      })}

      {weekPlan.length > 0 && <div className="hh-weekplan">
        <h3 className="hh-subhead">Geplante Trainings dieser Woche</h3>
        {weekPlan.map(row => <div className="hh-row" key={'w' + row.d}>
          <span>{['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'][row.d]} · {row.routines.map(r => r.name).join(' + ')}
            <small className="hh-blocksub">{row.win ? `Zeitfenster ${windowLabel(row.win)}` : 'Ohne Zeitfenster'}</small>
            {row.win?.conflict && <small className="hh-blocksub" style={{ color: 'var(--orange-ink)' }}>{calendarNote(row.win, row.iso)}</small>}
          </span>
          <span className="hh-pill">{row.routines.length}</span>
        </div>)}
        <p className="hh-note">Diese Routinen kommen aus deinem openGym-Plan. Abgeschlossene Einheiten zählen automatisch als Training, füllen die Ringe und erscheinen in der Statistik.</p>
      </div>}

      {showCatalog && <div className="hh-catalog">
        <h3>Persönliche Ziele</h3>
        {gForm && <>
          <div className="hh-form-row">
            <label className="hh-field"><span>Schritte Tagesziel</span>
              <input type="number" step="500" value={gForm.stepsDaily ?? ''} placeholder="10.000"
                onChange={e => setGForm({ ...gForm, stepsDaily: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
            <label className="hh-field"><span>Schritte Monatsziel (÷ 30)</span>
              <input type="number" step="10000" value={gForm.stepsMonthly ?? ''} placeholder="300.000"
                onChange={e => setGForm({ ...gForm, stepsMonthly: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
          </div>
          <div className="hh-form-row">
            <label className="hh-field"><span>Trainingsminuten / Tag</span>
              <input type="number" step="5" value={gForm.trainingMinutes ?? ''} placeholder="60"
                onChange={e => setGForm({ ...gForm, trainingMinutes: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
            <label className="hh-field"><span>Wasser (ml / Tag)</span>
              <input type="number" step="100" value={gForm.waterMl ?? ''} placeholder="2.500"
                onChange={e => setGForm({ ...gForm, waterMl: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
          </div>
          <div className="hh-form-row">
            <label className="hh-field"><span>Kalorien (kcal / Tag)</span>
              <input type="number" step="50" value={gForm.caloriesKcal ?? ''} placeholder="2.250"
                onChange={e => setGForm({ ...gForm, caloriesKcal: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
            <label className="hh-field"><span>Stehstunden / Tag</span>
              <input type="number" step="1" min="0" max="24" value={gForm.standingHours ?? ''} placeholder="12"
                onChange={e => setGForm({ ...gForm, standingHours: e.target.value === '' ? null : Number(e.target.value) })} />
            </label>
          </div>
          <button type="button" className="hh-btn primary" onClick={saveGoals}>Ziele speichern</button>
        </>}
        <h3>Vorlagen-Katalog</h3>
        <div className="hh-templates">
          {TASK_TEMPLATES.map(tpl =>
            <button key={tpl.label} type="button" className="hh-template" onClick={() => applyTemplate(tpl)}>
              <span>{tpl.label}</span><b>+</b>
            </button>)}
        </div>
      </div>}
    </Card>
    {formFor && <TaskForm initial={formFor.id ? formFor : null}
      onClose={() => setFormFor(null)} onSaved={async () => { setFormFor(null); await load() }} />}
  </>
}

/* ---- Statistik (reine Auswertung) ------------------------------------------ */

const BERICHTE_PANEL_TITLES = {
  kiplan: 'KI-Plan / KI-Auswertungen', daten: 'Daten & Sync-Verlauf',
  shopping: 'Einkaufsliste', stats: 'Health-Statistiken', week: 'Ziele · Diese Woche'
}

/* The Berichte tab: one calm card grid over everything that used to be spread
   across KI-Plan, Statistik, Ziel and Daten. Panel cards open their existing
   panels 1:1; report cards open the metric detail page for that area. */
function BerichteView({ onOpenPanel, onOpenReport }) {
  const panels = [
    ['shopping', '🛒', 'Einkaufsliste', 'Wöchentlich oder täglich abhaken, exportieren'],
    ['kiplan', '🤖', 'KI-Plan / KI-Auswertungen', 'Dein KI-Plan und die Auswertung dazu'],
    ['daten', '🔄', 'Daten & Sync-Verlauf', 'Quellen, Sync-Verlauf und Datei-Diagnose'],
    ['stats', '📈', 'Health-Statistiken', '2024 bis 2027 · Woche, Monat, Jahr'],
    ['week', '🎯', 'Ziele · Diese Woche', 'Kalorienziel und Wochenwerte']
  ]
  const reports = [
    ['heart_rate', '❤️', 'Herzfrequenz & HRV-Bericht', 'Ruhepuls, Belastung und HRV im Verlauf'],
    ['sleep', '🌙', 'Schlafbericht', 'Dauer, Phasen und Erholung'],
    ['spo2', '🫁', 'SpO₂-Bericht', 'Sauerstoffwerte im Verlauf'],
    ['bp', '🩺', 'Blutdruck-Bericht', 'Systole, Diastole und Puls'],
    ['skin_temp', '🌡️', 'Hauttemperatur-Bericht', 'Deine Werte gegen die 14-Tage-Basis'],
    ['stress', '🧘', 'Stress & Emotion-Bericht', 'Belastung aus HRV und Ruhepuls'],
    ['weight', '⚖️', 'Gewicht & Körpermessung', 'Verlauf, BMI und Körperwerte'],
    ['illness', '📋', 'Krankentagebuch- / Arzt-Bericht', 'Symptome, Schmerz und Arztberichte'],
    ['water', '💧', 'Wasser- & Stay-Fit-Ernährungsbericht', 'Hydration und Ernährung im Zeitraum']
  ]
  const card = (icon, title, sub, onClick) => <button key={title} type="button" className="hh-berichtcard" onClick={onClick}>
    <span className="hh-berichtcard-ic" aria-hidden="true">{icon}</span>
    <span className="hh-berichtcard-main"><b>{title}</b><small>{sub}</small></span>
    <span className="hh-berichtcard-chev" aria-hidden="true">›</span>
  </button>
  return <>
    <div className="hh-card-head">
      <div className="hh-card-title"><h2>Berichte & Auswertungen</h2>
        <div className="hh-sub">Alles an einem Ort: Einkaufsliste, KI-Plan, Sync-Protokoll und ein eigener Bericht je Gesundheitsbereich — mit Zeitraum, Kennzahlen und Einordnung.</div></div>
    </div>
    <div className="hh-berichte-grid">
      {panels.map(([view, icon, title, sub]) => card(icon, title, sub, () => onOpenPanel(view)))}
    </div>
    <h3 className="hh-berichte-h">Gesundheits-Berichte</h3>
    <div className="hh-berichte-grid">
      {reports.map(([metric, icon, title, sub]) => card(icon, title, sub, () => onOpenReport(metric)))}
    </div>
  </>
}

/* The plain-language read on a report's numbers (Berichte detail): average with
   a verdict band, trend between the period halves, span, and one practical tip.
   Rule-based and offline-safe — it only ever reads the aggregated day rows. */
function ReportAnalysis({ metricKey, overview, mode, today }) {
  const meta = METRIC_META[metricKey]
  if (!meta) return null
  const range = mode === 'tag' ? { from: today, to: today }
    : mode === 'monat' ? { from: `${today.slice(0, 7)}-01`, to: today }
    : { from: `${today.slice(0, 4)}-01-01`, to: today }
  const rows = (overview?.daily || []).filter(r => r.day >= range.from && r.day <= range.to)
  let vals = rows.map(r => num(r[meta.col])).filter(v => v != null)
  if (metricKey === 'stress' && !vals.length) {
    vals = estimateStressSeries(rows.map(r => ({ day: r.day, hrv: r.hrv_avg ?? r.hrv, restingHr: r.resting_hr, hrAvg: r.hr_avg })))
      .map(r => r.value).filter(v => v != null)
  }
  const fmtV = v => `${fmt(v, meta.digits || 0)}${meta.unit || ''}`
  const tips = {
    heart_rate: 'Ruhepuls und HRV reagieren am stärksten auf Schlaf und Erholungstage — plane harte Einheiten eher nach ruhigen Nächten.',
    sleep: 'Feste Schlafenszeiten stabilisieren die Phasen am meisten; ein früheres Zubettgehen bringt meist sofort mehr Tiefschlaf.',
    spo2: 'Kurze Bewegungspausen und freies Atmen halten den Wert stabil; bleibende tiefe Werte gehören ärztlich abgeklärt.',
    bp: 'Miss möglichst immer zur gleichen Tageszeit und nach Ruhe, dann sind die Werte am besten vergleichbar.',
    skin_temp: 'Entscheidend ist die Abweichung zu deiner eigenen 14-Tage-Basis, nicht der absolute Wert — Abweichungen kündigen oft Erkältungen an.',
    stress: 'Pausen, Bewegung und Schlaf senken den Wert am zuverlässigsten; kleine Erholungseinheiten zwischendurch helfen mehr als ein freier Tag aus dem Nichts.',
    weight: 'Der Wochentrend zählt, nicht der einzelne Tag: Schwankungen von einem Kilo sind meist Wasser und völlig normal.',
    water: 'Trinke lieber gleichmäßig über den Tag verteilt, statt die Menge auf einmal nachzuholen.'
  }
  const lines = []
  if (!vals.length) {
    lines.push('Für diesen Zeitraum liegen noch keine Werte vor.')
  } else {
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length
    const verdicts = {
      heart_rate: avg <= 60 ? 'ruhig und entspannt' : avg <= 78 ? 'im gesunden Mittelfeld' : avg <= 85 ? 'eher erhöht' : 'deutlich erhöht',
      sleep: avg >= 420 ? 'im empfohlenen Bereich von 7 bis 9 Stunden' : avg >= 360 ? 'knapp unter der Empfehlung' : 'zu kurz für gute Erholung',
      spo2: avg >= 95 ? 'optimal' : avg >= 90 ? 'normal' : 'niedrig, bitte weiter beobachten',
      bp: avg < 120 ? 'optimal' : avg < 140 ? 'normal' : 'erhöht',
      water: avg >= 2000 ? 'dein Tagesziel ist klar erreicht' : avg >= 1500 ? 'guter Bereich, knapp am üblichen Ziel' : 'unter der üblichen Empfehlung'
    }
    lines.push(`Dein Durchschnitt liegt bei ${fmtV(avg)}${verdicts[metricKey] ? ` — ${verdicts[metricKey]}` : ''}.`)
    if (vals.length >= 6) {
      const half = Math.floor(vals.length / 2) || 1
      const first = vals.slice(0, half).reduce((a, b) => a + b, 0) / half
      const second = vals.slice(half).reduce((a, b) => a + b, 0) / Math.max(1, vals.length - half)
      const d = second - first
      lines.push(Math.abs(d) < (meta.digits ? 0.6 : 2)
        ? 'Der Verlauf bleibt über den Zeitraum stabil.'
        : d > 0 ? `Zum Zeitraumende steigt der Wert um rund ${fmt(Math.abs(d), meta.digits || 0)}${meta.unit || ''} an.`
        : `Zum Zeitraumende sinkt der Wert um rund ${fmt(Math.abs(d), meta.digits || 0)}${meta.unit || ''}.`)
    }
    lines.push(`Die Spanne reicht von ${fmtV(Math.min(...vals))} bis ${fmtV(Math.max(...vals))}.`)
  }
  if (tips[metricKey]) lines.push(tips[metricKey])
  return <div className="hh-card hh-reportanalysis">
    <h3>KI-Analyse & Bewertung</h3>
    {lines.map((l, i) => <p key={i}>{l}</p>)}
    <p className="hh-note">Automatische Einordnung deiner Werte — offline verfügbar, deine Rohdaten verlassen dafür das Gerät nicht.</p>
  </div>
}

export function StatistikView({ today, onOpenMetric, onOpenOnboarding }) {
  const curYear = Number(today.slice(0, 4))
  const [year, setYear] = useState(curYear)
  const [period, setPeriod] = useState('jahr')
  const [data, setData] = useState(null)
  const [picked, setPicked] = useState(null)
  const [heat, setHeat] = useState(null)
  const [widgetData, setWidgetData] = useState(null)
  const coreS = useStore(s => s.S)
  const update = useStore(s => s.update)
  const rule = currentRule(coreS)
  const streak = useMemo(() => {
    try { return streakInfo(coreS, today).current } catch { return 0 }
  }, [coreS, today])
  const range = useMemo(() => {
    const yearEnd = `${year}-12-31`
    const anchor = today < yearEnd ? today : yearEnd
    if (period === 'woche') {
      const from = mondayOf(anchor)
      return { from, to: addDays(from, 6) }
    }
    if (period === 'monat') {
      const from = monthFirstOf(anchor)
      return { from, to: addDays(from, daysInMonth(from) - 1) }
    }
    return { from: `${year}-01-01`, to: yearEnd }
  }, [year, period, today])
  useEffect(() => {
    let alive = true
    setPicked(null)
    getJson(`overview?from=${range.from}&to=${range.to}`)
      .then(d => { if (alive) setData(d) })
      .catch(() => { if (alive) setData(null) })
    return () => { alive = false }
  }, [range.from, range.to])

  useEffect(() => {
    let alive = true
    getJson(`widget-summary?day=${today}`)
      .then(d => { if (alive) setWidgetData(d) })
      .catch(() => { if (alive) setWidgetData(null) })
    return () => { alive = false }
  }, [today])

  // The heatmap always ends on this week, so it spans two calendar years; both are fetched
  // once and merged.
  useEffect(() => {
    let alive = true
    Promise.all([getJson(`activity-heatmap?year=${curYear}`), getJson(`activity-heatmap?year=${curYear - 1}`)])
      .then(([a, b]) => { if (alive) setHeat({ ...(b.counts || {}), ...(a.counts || {}) }) })
      .catch(() => { if (alive) setHeat(null) })
    return () => { alive = false }
  }, [curYear])

  const daily = data?.daily || []
  const strength = data?.strength || []
  const avgOf = col => {
    const vals = daily.map(d => num(d[col])).filter(v => v != null)
    return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  }
  const byPeriod = col => fixedDayPoints(daily.map(d => ({ day: d.day, value: num(d[col]) })), period, range)
  const volumeByDay = new Map()
  for (const s of strength) volumeByDay.set(s.day, (volumeByDay.get(s.day) || 0) + (s.volumeKg || 0))
  const sleepVol = daily.filter(d => num(d.sleep_min) != null && volumeByDay.has(d.day))
  const rVol = pearson(sleepVol.map(d => num(d.sleep_min)), sleepVol.map(d => volumeByDay.get(d.day)))
  const byDay = new Map(daily.map(d => [d.day, d]))
  const sleepPairs = daily.filter(d => num(d.sleep_min) != null && num(byDay.get(addDays(d.day, 1))?.resting_hr) != null)
  const rRest = pearson(sleepPairs.map(d => num(d.sleep_min)), sleepPairs.map(d => num(byDay.get(addDays(d.day, 1)).resting_hr)))
  const word = r => (r == null ? 'keine Daten' : Math.abs(r) >= 0.5 ? 'stark' : Math.abs(r) >= 0.25 ? 'mäßig' : 'kaum')
  const volT = strength.reduce((a, s) => a + (s.volumeKg || 0), 0) / 1000
  const best1rm = strength.reduce((a, s) => Math.max(a, s.bestE1rmKg || 0), 0) || null
  const trainMin = strength.reduce((a, s) => a + (s.durationMin || 0), 0)

  return <div className="hh-statistik">
    <div className="hh-range" role="group" aria-label="Jahr">
      {[curYear - 2, curYear - 1, curYear, curYear + 1].map(y =>
        <button key={y} type="button" className={'hh-pill' + (year === y ? ' on' : '')} onClick={() => setYear(y)}>{y}</button>)}
    </div>
    <div className="hh-range" role="group" aria-label="Zeitraum">
      {[['woche', 'Woche · 7 Tage'], ['monat', 'Monat · 30 Tage'], ['jahr', 'Jahr · 12 Monate']].map(([id, label]) =>
        <button key={id} type="button" className={'hh-pill' + (period === id ? ' on' : '')} onClick={() => setPeriod(id)}>{label}</button>)}
    </div>
    {!data && <div className="hh-loading">Laden…</div>}
    {data && <>
      <Card title="Health & Körper" sub={`${range.from} bis ${range.to}`}>
        <div className="hh-grid">
          <Stat label="Schlaf Ø" value={avgOf('sleep_min') == null ? '-' : fmtDur(avgOf('sleep_min'))} />
          <Stat label="Ruhepuls Ø" value={fmt(avgOf('resting_hr'))} unit=" bpm" />
          <Stat label="Schritte Ø" value={fmt(avgOf('steps'))} />
          <Stat label="SpO₂ Ø" value={fmt(avgOf('spo2_avg'), 1)} unit=" %" />
        </div>
        <h3 className="hh-subhead">Schlafdauer</h3>
        <BarChart points={byPeriod('sleep_min')} color="var(--blue)" formatValue={v => fmtDur(v)} onSelect={setPicked} />
        <h3 className="hh-subhead">Ruheherzfrequenz</h3>
        <BarChart points={byPeriod('resting_hr')} color="var(--red)" formatValue={v => `${fmt(v, 0)} bpm`} onSelect={setPicked} />
        <div className="hh-actions">
          <button type="button" className="hh-btn secondary" onClick={() => onOpenMetric('sleep')}>Schlaf-Details</button>
          <button type="button" className="hh-btn secondary" onClick={() => onOpenMetric('heart_rate')}>Herz-Details</button>
        </div>
      </Card>

      <Card title="openGym Training" sub={`${range.from} bis ${range.to}`}>
        <div className="hh-grid">
          <Stat label="Gesamtvolumen" value={fmt(volT, 1)} unit=" t" />
          <Stat label="Workouts" value={fmt(strength.length)} />
          <Stat label="Trainingsminuten" value={fmt(trainMin)} />
          <Stat label="Bestes 1RM (geschätzt)" value={best1rm == null ? '-' : fmt(best1rm)} unit=" kg" />
        </div>
        <h3 className="hh-subhead">Trainingsvolumen pro Tag</h3>
        <BarChart
          points={fixedDayPoints([...volumeByDay.entries()].map(([day, v]) => ({ day, value: num(v) })), period, range)}
          color="var(--green)" formatValue={v => `${fmt(v / 1000, 1)} t`} onSelect={setPicked}
          emptyText="Keine Trainingssessions in diesem Zeitraum" />
      </Card>

      <PrognosisCard onOpen={onOpenOnboarding} />

      <Card title="Kombi-Analyse · Health × Training" sub="Wie Schlaf und Ruhepuls mit deiner Kraftleistung zusammenhängen">
        <ul className="hh-notes">
          <li><b>Schlaf → Volumen am selben Tag:</b> {rVol == null ? 'noch zu wenig gemeinsame Tage' : `${word(rVol)}er Zusammenhang (r = ${rVol.toFixed(2)}, ${sleepVol.length} Tage mit Training).`} {rVol != null && rVol > 0.25 ? 'An Tagen mit mehr Schlaf bewegst du tendenziell mehr Volumen.' : rVol != null && rVol < -0.25 ? 'An Tagen mit mehr Schlaf bewegst du weniger Volumen – viele Faktoren spielen mit, nimm es als Tendenz, nicht als Regel.' : ''}</li>
          <li><b>Schlaf → Ruhepuls am Folgetag:</b> {rRest == null ? 'noch zu wenig Paare' : `${word(rRest)}er Zusammenhang (r = ${rRest.toFixed(2)}, ${sleepPairs.length} Nächte).`} {rRest != null && rRest < -0.25 ? 'Nach längerer Nacht ist dein Ruhepuls am nächsten Tag tendenziell niedriger – ein Zeichen für bessere Erholung.' : ''}</li>
          <li><b>Regeneration heute:</b> {data.recoveryVerdict?.text || 'Noch kein klares Bild aus den letzten Tagen.'}</li>
        </ul>
        <p className="hh-note">Korrelationen beschreiben Muster in deinen Daten, keine medizinischen Diagnosen. Bei anhaltenden Auffälligkeiten sprich bitte eine Ärztin oder einen Arzt an.</p>
      </Card>

      <Card title="Aktivität · letzte 52 Wochen" sub="Jedes abgeschlossene Training und jede erledigte Aufgabe zählt einen grünen Schritt">
        {heat
          ? <Heatmap S={coreS} counts={heat} legend={['Weniger', 'Mehr']} countLabel={n => `${n} erledigt`} />
          : <div className="hh-loading">Laden…</div>}
        <p className="hh-note">Wie bei GitHub: je mehr an einem Tag erledigt wurde, desto kräftiger das Grün. Trainings aus openGym erscheinen hier automatisch.</p>
      </Card>

      <Card title="Wochen-Serie" sub="Jede Woche mit mindestens einem Training zählt">
        <div className="hh-streakline"><b>{streak}</b> <span>{streak === 1 ? 'Woche' : 'Wochen'} in Folge</span></div>
        <RuleOptions value={rule} onChange={r => update(s => { setStreakRule(s, r) })} name="hh-streak-rule" />
        <p className="hh-note">Keine Freezes: jede Woche zählt. Sanft und Großzügig erlauben ein oder zwei ausgelassene Wochen. Eine Änderung gilt ab jetzt, bereits gezählte Wochen bleiben.</p>
      </Card>

      <Card title="Home-Screen-Widgets" sub="Woche · 7 Tage und Monat · 30 Tage">
        <div className="hh-widgets">
          {[['Woche · 7 Tage', widgetData?.week], ['Monat · 30 Tage', widgetData?.month]].map(([label, w]) => {
            const days = w?.days || []
            const avgSleep = w?.average?.sleepMin
            return <div className="hh-widget" key={label}>
              <div className="hh-widget-head">{label}</div>
              <div className="hh-widget-big">{w ? `${w.totals.trainings} ${w.totals.trainings === 1 ? 'Training' : 'Trainings'}` : '–'}</div>
              <div className="hh-widget-row">
                <span><b>{w ? fmt(w.totals.steps) : '–'}</b> Schritte</span>
                <span><b>{avgSleep == null ? '–' : fmtDur(avgSleep)}</b> Schlaf Ø</span>
                <span><b>{w ? w.totals.tasksDone : '–'}</b> Aufgaben</span>
              </div>
              <div className="hh-widget-meta">{w ? `${w.activeDays} von ${days.length} Tagen aktiv` : 'Laden…'}</div>
            </div>
          })}
        </div>
        <p className="hh-note">Dieselben Zahlen liefert das Widget auf dem Homescreen (Endpoint widget-summary). Die Werte aktualisieren sich mit jedem Sync.</p>
      </Card>
    </>}
    {picked && <div className="hh-chartpick">Ausgewählt: {picked.label} · {fmt(picked.value, 1)}</div>}
  </div>
}


/* ---- Handy-Widgets (KontoCenter sub-tab 'widgets') ------------------------
 * The three home-screen widgets: each can be switched on or off, the heatmap
 * range is the week (7) or the month (30), and every widget shows a live
 * phone-format preview fed by GET /widgets/summary. The feed URL (with the
 * feed token) is what a KWGT/Scriptable widget or a shortcut fetches; the deep
 * links open the matching app view (lib/widget-links.js). Settings persist in
 * the widget_settings table and mirror to localStorage. */

const WIDGET_LEVEL_COLORS = ['#23262d', '#3f6212', '#65a30d', '#A3E635']

function readWidgetSettingsLocal() {
  try { return JSON.parse(localStorage.getItem('gym_widget_settings_v1') || 'null') } catch { return null }
}

function WidgetToggle({ on, onToggle, label }) {
  return <button type="button" className={'hh-toggle' + (on ? ' on' : '')} aria-pressed={!!on}
    aria-label={label} onClick={onToggle}><span /></button>
}

const DEFAULT_WIDGET_SERVER = 'https://pop-os.tail94eb9d.ts.net'
const readWidgetLocal = (key, fallback) => {
  try { return localStorage.getItem(key) ?? fallback } catch { return fallback }
}

export function PhoneWidgetsPanel() {
  const [settings, setSettings] = useState(() => ({
    trainings: true, stayFit: true, health: true, range: 'week', extraWeight: false, extraStress: false,
    ...(readWidgetSettingsLocal() || {})
  }))
  const [data, setData] = useState(null)
  const [feedUrl, setFeedUrl] = useState('')
  const [feedToken, setFeedToken] = useState('')
  const [msg, setMsg] = useState('')
  const [err, setErr] = useState('')
  // The manually entered feed (Konto -> Handy-Widgets card below): stored on this
  // device and handed to the native widgets, so they also work in guest mode,
  // where no signed-in session loads the feed link from the server.
  const [serverUrlInput, setServerUrlInput] = useState(() => readWidgetLocal('gym_widget_server_url', DEFAULT_WIDGET_SERVER))
  const [tokenInput, setTokenInput] = useState(() => readWidgetLocal('gym_widget_token', ''))

  useEffect(() => {
    let alive = true
    getJson('widgets/settings')
      .then(d => { if (alive && d.settings) setSettings(s => ({ ...s, ...d.settings })) })
      .catch(() => {})
    return () => { alive = false }
  }, [])

  const fetchDirect = async (server, token, range) => {
    const base = String(server || DEFAULT_WIDGET_SERVER).replace(/\/+$/, '')
    const res = await fetch(`${base}/health-hub/api/widgets/summary?range=${range}&token=${encodeURIComponent(token)}`, { headers: { accept: 'application/json' } })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
    return body
  }

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const savedToken = readWidgetLocal('gym_widget_token', '')
        if (savedToken) {
          const savedServer = readWidgetLocal('gym_widget_server_url', DEFAULT_WIDGET_SERVER)
          const sum = await fetchDirect(savedServer, savedToken, settings.range)
          if (!alive) return
          setData(sum); setFeedToken(savedToken)
          setFeedUrl(widgetFeedUrl(savedServer, settings.range, savedToken))
          return
        }
        const [sum, link] = await Promise.all([getJson(`widgets/summary?range=${settings.range}`), getJson('widgets/feed-link')])
        if (!alive) return
        setData(sum)
        if (link.token) { setFeedToken(link.token); setFeedUrl(widgetFeedUrl(typeof location !== 'undefined' ? location.origin : '', settings.range, link.token)) }
      } catch (e) { if (alive) setErr(e.message) }
    })()
    return () => { alive = false }
  }, [settings.range])

  // A signed-in session's feed token pre-fills the token field (once).
  useEffect(() => { if (feedToken && !tokenInput) setTokenInput(feedToken) }, [feedToken]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!feedToken || typeof window === 'undefined') return
    const origin = typeof location !== 'undefined' ? location.origin : ''
    const serverUrl = /^https?:\/\//.test(origin) && !/localhost|capacitor|file:/.test(origin) ? origin : undefined
    try {
      const bridge = window.Capacitor?.Plugins?.WidgetBridge
      bridge?.setWidgetFeed?.({ serverUrl, token: feedToken, range: settings.range })?.catch?.(() => {})
    } catch { /* no native bridge: the widgets keep their stored feed */ }
  }, [feedToken, settings.range])

  const save = patch => {
    const next = { ...settings, ...patch }
    setSettings(next)
    try { localStorage.setItem('gym_widget_settings_v1', JSON.stringify(next)) } catch { /* private mode */ }
    sendJson('widgets/settings', 'PUT', patch).catch(e => setErr(e.message))
  }

  const saveFeedSettings = async () => {
    const server = (serverUrlInput || DEFAULT_WIDGET_SERVER).trim().replace(/\/+$/, '')
    // A pasted whole summary/widget link gives up its pure token here.
    const token = extractWidgetToken(tokenInput)
    setTokenInput(token)
    setServerUrlInput(server)
    try {
      localStorage.setItem('gym_widget_server_url', server)
      localStorage.setItem('gym_widget_token', token)
    } catch { /* private mode: the values still go to the widgets now */ }
    sendJson('widgets/settings', 'PUT', { range: settings.range }).catch(() => {})
    let note = 'Gespeichert. '
    try {
      const bridge = typeof window !== 'undefined' ? window.Capacitor?.Plugins?.WidgetBridge : null
      if (bridge?.setWidgetFeed) {
        await bridge.setWidgetFeed({ serverUrl: server, token, range: settings.range })
        note += 'Die nativen Android-Widgets werden jetzt aktualisiert.'
      } else {
        note += 'In der Android-App werden die Widgets mit diesen Werten versorgt.'
      }
    } catch {
      note += 'Die Übergabe an die nativen Widgets war nicht möglich (keine Android-App oder kein Bridge-Plugin).'
    }
    setMsg(note)
    if (token) {
      setFeedToken(token)
      setFeedUrl(widgetFeedUrl(server, settings.range, token))
      try { setData(await fetchDirect(server, token, settings.range)); setErr('') }
      catch (e) { setErr(e.message) }
    }
  }

  const copyFeed = async () => {
    setMsg('')
    try {
      await navigator.clipboard.writeText(feedUrl)
      setMsg('Widget-Link kopiert. Füge ihn im Widget (KWGT, Scriptable oder Shortcut) als HTTP-GET-Adresse ein.')
    } catch {
      setMsg('Kopieren war nicht möglich. Markiere den Link oben und kopiere ihn von Hand.')
    }
  }

  const heat = data?.heatmap || []
  const sf = data?.stayFit || {}
  const health = data?.health || {}
  const arcLen = Math.PI * 34
  const arcPct = sf.burnKcal > 0 ? Math.min(1, Math.max(0, (sf.intakeKcal || 0) / sf.burnKcal)) : 0
  const rangeLabel = settings.range === 'month' ? 'letzte 30 Tage' : 'letzte 7 Tage'
  const tile = (icon, label, value) => <div key={label} className="hh-phone-tile">
    <div className="hh-phone-tile-top" title={label}>{icon} {label}</div><b>{value}</b>
  </div>

  return <>
    <Card title="Server &amp; Feed-Token" sub="Einmal hinterlegen – die 3 nativen Android-Widgets holen ihre Daten damit">
      <label className="hh-field"><span>Server-URL</span>
        <input value={serverUrlInput} onChange={e => setServerUrlInput(e.target.value)} placeholder={DEFAULT_WIDGET_SERVER} inputMode="url" />
      </label>
      <label className="hh-field"><span>Feed-Token</span>
        <input value={tokenInput} onChange={e => setTokenInput(e.target.value)} placeholder="Token aus dem Feed-Link unten" />
      </label>
      <div className="hh-actions">
        <button type="button" className="hh-btn primary" onClick={saveFeedSettings}>Speichern &amp; Widgets aktualisieren</button>
      </div>
      {msg && <p className="hh-note" role="status">{msg}</p>}
      <p className="hh-note">Standard-Server: {DEFAULT_WIDGET_SERVER}. Der Token steht im Feed-Link in der Karte darunter und wird nur für die Widget-Daten gebraucht. Auch im Gastmodus speicherbar – die Werte bleiben auf diesem Gerät und werden an die nativen Widgets übergeben.</p>
      <p className="hh-note">Login-Code für die Android-App: im eingelogten Browser unter <a className="hh-link" href="#/settings">Einstellungen → Account → Anderes Gerät hinzufügen</a> einen Code erstellen und in der App auf der Login-Seite über „Mit Feed-Token / Code anmelden“ eingeben.</p>
    </Card>

    <Card title="📱 Handy-Widgets" sub="Drei Widgets für den Homescreen: einschalten, Zeitraum wählen, Link kopieren">
      <div className="hh-row"><span>Ansicht</span>
        <span className="hh-seg">
          <button type="button" className={'hh-seg-btn' + (settings.range === 'week' ? ' on' : '')} onClick={() => save({ range: 'week' })}>Woche (7 Tage)</button>
          <button type="button" className={'hh-seg-btn' + (settings.range === 'month' ? ' on' : '')} onClick={() => save({ range: 'month' })}>Monat (30 Tage)</button>
        </span>
      </div>
      {err && <div className="hh-error small" role="alert">{err}</div>}
      <div className="hh-callout" style={{ wordBreak: 'break-all' }}><code>{feedUrl || 'Feed-Link wird geladen…'}</code></div>
      <div className="hh-actions">
        <button type="button" className="hh-btn primary" onClick={copyFeed} disabled={!feedUrl}>🔗 Widget-Link / Feed kopieren</button>
      </div>
      {msg && <p className="hh-note" role="status">{msg}</p>}
      <p className="hh-note">PWA: Im Browser-Menü „Zum Startbildschirm hinzufügen" wählen. KWGT/Android: Widget mit HTTP-GET auf den Feed-Link oben. iOS: Scriptable-Widget mit derselben Adresse.</p>
      {feedUrl && <div className="hh-actions">
        <a className="hh-btn secondary hh-linkbtn" href={widgetPageUrl(typeof location !== 'undefined' ? location.origin : '', settings.range, feedToken)} target="_blank" rel="noreferrer">Widget-Ansicht im Browser öffnen</a>
      </div>}
    </Card>

    <Card title="🟩 Trainings-Aktivitäten (GitHub-Heatmap)" sub={`Streak und Trainings der ${rangeLabel}`}
      right={<WidgetToggle on={settings.trainings} label="Trainings-Widget ein- oder ausschalten" onToggle={() => save({ trainings: !settings.trainings })} />}>
      {settings.trainings ? <>
        <div className="hh-phone-widget">
          <div className="hh-phone-head">
            <span>🔥 {data?.streakWeeks ?? 0} Wochen Serie</span>
            <span>{data?.trainings ?? 0} Trainings</span>
          </div>
          <div className="hh-heat-row">
            {heat.map(d => <span key={d.date} className="hh-heat-cell" style={{ background: WIDGET_LEVEL_COLORS[d.level] || WIDGET_LEVEL_COLORS[0] }}
              title={`${d.date} · ${d.trainings} ${d.trainings === 1 ? 'Training' : 'Trainings'}`} />)}
            {!heat.length && <span className="hh-sub">Noch keine Daten.</span>}
          </div>
          <div className="hh-sub">{settings.range === 'month' ? 'Monat (30 Tage)' : 'Woche (7 Tage)'} · dunkel bis Limettengrün nach Trainingsintensität</div>
        </div>
        <a className="hh-link" href={WIDGET_DEEP_LINKS.trainings}>#/statistik?tab=gym öffnen</a>
      </> : <p className="hh-note">Widget ist ausgeschaltet.</p>}
    </Card>

    <Card title="🥗 Stay Fit · Ernährung (Runder Tacho + Schnell-Aktionen)" sub="Kaloriendefizit, Aufnahme und Verbrauch heute"
      right={<WidgetToggle on={settings.stayFit} label="Stay-Fit-Widget ein- oder ausschalten" onToggle={() => save({ stayFit: !settings.stayFit })} />}>
      {settings.stayFit ? <>
        <div className="hh-phone-widget">
          <svg viewBox="0 0 84 50" className="hh-phone-gauge" role="img" aria-label={`Defizit ${fmt(sf.deficitKcal)} kcal`}>
            <path d="M8 46 A34 34 0 0 1 76 46" className="hh-ring-track" fill="none" stroke="#23262d" strokeWidth="7" strokeLinecap="round" />
            <path d="M8 46 A34 34 0 0 1 76 46" fill="none" stroke="#A3E635" strokeWidth="7" strokeLinecap="round"
              strokeDasharray={`${arcLen * arcPct} ${arcLen}`} />
            <text x="42" y="40" textAnchor="middle" className="hh-phone-gauge-t">{fmt(sf.deficitKcal)}</text>
          </svg>
          <div className="hh-sub">Defizit (kcal) · Aufnahme {fmt(sf.intakeKcal)} kcal · Verbrauch {fmt(sf.burnKcal)} kcal{sf.targetKcal != null ? ` · Ziel ${fmt(sf.targetKcal)} kcal` : ''}</div>
          <div className="hh-actions">
            <a className="hh-btn secondary hh-linkbtn" href={WIDGET_DEEP_LINKS.addFood}>+ Essen</a>
            <a className="hh-btn secondary hh-linkbtn" href={WIDGET_DEEP_LINKS.photoScan}>📷 Foto-Scan</a>
          </div>
        </div>
      </> : <p className="hh-note">Widget ist ausgeschaltet.</p>}
    </Card>

    <Card title="❤️ Health Kompakt-Box (4 Werte nebeneinander)" sub="Herzfrequenz, Schlaf, SpO₂ und Hauttemperatur"
      right={<WidgetToggle on={settings.health} label="Health-Widget ein- oder ausschalten" onToggle={() => save({ health: !settings.health })} />}>
      {settings.health ? <>
        <div className="hh-phone-widget">
          <div className="hh-phone-tiles">
            {tile('❤️', 'Herz', health.heartRateBpm == null ? '-' : `${fmt(health.heartRateBpm)} bpm`)}
            {tile('🌙', 'Schlaf', health.sleepMinutes == null ? '-' : fmtDur(health.sleepMinutes))}
            {tile('🫧', 'SpO₂', health.spo2Pct == null ? '-' : `${fmt(health.spo2Pct)} %`)}
            {tile('🌡️', 'Hauttemp.', health.skinTempC == null ? '-' : `${fmt(health.skinTempC, 1).replace('.', ',')} °C`)}
            {settings.extraWeight && tile('⚖️', 'Gewicht', health.weightKg == null ? '-' : `${fmt(health.weightKg, 1)} kg`)}
            {settings.extraStress && tile('😌', 'Stress', health.stressScore == null ? '-' : `${fmt(health.stressScore)}`)}
          </div>
        </div>
        <div className="hh-row"><span>Gewicht zusätzlich anzeigen</span>
          <WidgetToggle on={settings.extraWeight} label="Gewicht anzeigen" onToggle={() => save({ extraWeight: !settings.extraWeight })} /></div>
        <div className="hh-row"><span>Stress zusätzlich anzeigen</span>
          <WidgetToggle on={settings.extraStress} label="Stress anzeigen" onToggle={() => save({ extraStress: !settings.extraStress })} /></div>
        <a className="hh-link" href={WIDGET_DEEP_LINKS.health}>#/health-hub öffnen</a>
      </> : <p className="hh-note">Widget ist ausgeschaltet.</p>}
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

  // A widget quick action can also land while Stay Fit is already mounted
  // (the app was open): re-read the hash and jump to the asked panel.
  useEffect(() => {
    const onHash = () => {
      const action = widgetActionOfHash(typeof location !== 'undefined' ? location.hash : '')
      if (action) { setWidgetAction(action); setTab('stayfit') }
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Auto-refresh: when the Health Hub tab becomes visible again (the phone was
  // closed and reopened, or another view took over), ask again so the newest
  // imported data shows without a manual reload.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])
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
          <small className="hh-blocksub">{[s.started_at ? dayLabel(String(s.started_at).slice(0, 10)) : '', fmtClock(s.duration_s), `${s.breaths ?? 0} Atemzüge`].filter(Boolean).join(' · ')}</small>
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

function KontoCenter({ overview, status, error, refreshKey, coreUser, coreLang, coreUnit, goalForm, setGoalForm, onSaveGoals, busy, onSync, onOpenManual, onOpenEntry, onExport, breathDesign, onBreathDesign, onOpenBreathing, onOpenData, today, energy, initialSub }) {
  // A link from Settings can name the section: #/health-hub/account?sub=ki
  // (the four main tabs below; the old nine ids keep working as aliases).
  const [sub, setSub] = useState(() => {
    const m = /[?&]sub=([a-z]+)/.exec(typeof location !== 'undefined' ? location.hash : '')
    const id = m ? m[1] : ''
    const legacy = { ki: 'app', widgets: 'app', ernaehrung: 'health', einkauf: 'health', daten: 'health', studio: 'health', tagesablauf: 'aktivitaeten' }
    if (initialSub && ['profil', 'app', 'health', 'aktivitaeten'].includes(initialSub)) return initialSub
    return ['profil', 'app', 'health', 'aktivitaeten'].includes(id) ? id : legacy[id] || 'profil'
  })
  const [showGuide, setShowGuide] = useState(false)
  const [calMsg, setCalMsg] = useState('')
  const [glassTheme, setGlassTheme] = useState(() => storedGlassTheme() || 'standard')
  const pickGlassTheme = id => {
    setGlassTheme(id)
    const applied = persistGlassTheme(id)
    const t = glassThemeById(id)
    setSystemBarsLight(t ? t.base === 'light' : document.documentElement.dataset.theme === 'light')
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.content = applied ? applied.meta : (document.documentElement.dataset.theme === 'light' ? '#f2f2f7' : '#000000')
  }
  const coreS = useStore(s => s.S)
  const subtabs = [['profil', 'Profil & Körperdaten'], ['app', 'App-Einstellungen'], ['health', '🥗 Health-Einstellungen'], ['aktivitaeten', '🏃 Aktivitäten-Einstellungen']]
  const langLabel = { de: 'Deutsch', en: 'English', fr: 'Français', es: 'Español', it: 'Italiano', pt: 'Português' }[coreLang] || coreLang || '-'
  const target = overview?.target
  return <div className="hh-konto">
    <div className="hdr">
      <div style={{ flex: 1, minWidth: 0 }}>
        <h1>Konto</h1>
        <div className="sub">Profil, Health-Daten & Atem-Studio</div>
      </div>
    </div>

    {/* The one way between the four Konto sections. It scrolls sideways on a phone: every tab
        stays reachable, nothing is hidden behind the first two. */}
    <div className="hh-tabs hh-konto-tabs" role="tablist" aria-label="Konto & Einstellungen">
      {subtabs.map(([id, label]) => <button key={id} type="button" role="tab" aria-selected={sub === id}
        className={'hh-tab' + (sub === id ? ' on' : '')} onClick={() => setSub(id)}>{label}</button>)}
    </div>

    {error && <div className="hh-error" role="alert">{error}</div>}
    {!overview || !goalForm ? <div className="hh-loading">Laden…</div> : <>
      {sub === 'profil' && <>
        <AvatarSection name={coreUser?.name || goalForm.displayName || null} signedIn={!!coreUser} />
        <div className="hh-konto-grid">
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
        </div>
      </>}

      {sub === 'app' && <>
        <Card title="Design" sub="Glas-Themes für die ganze App. Standard behält dein aktuelles Design.">
          <div className="hh-glassthemes" role="group" aria-label="Design-Theme wählen">
            {GLASS_THEMES.map(t => <button key={t.id} type="button"
              className={'hh-glasstheme-card' + (glassTheme === t.id ? ' on' : '')}
              data-base={t.base} data-theme-id={t.id} style={{ background: t.gradient }}
              aria-pressed={glassTheme === t.id} onClick={() => pickGlassTheme(t.id)}>
              <b>{t.label}</b>
              <small>{t.hint}</small>
              {glassTheme === t.id && <span className="hh-glasstheme-check">Aktiv</span>}
            </button>)}
          </div>
          <p className="hh-note">Das Theme gilt sofort für die ganze App und wird auf diesem Gerät gespeichert.</p>
        </Card>
        <Card title="App-Einstellungen" sub="Alles aus ⚙️ Einstellungen. Der Pfeil oben rechts führt zurück zu Konto.">
        {[
          ['workout', 'Training', 'dumbbell'],
          ['units', 'Einheiten & Sprache', 'ruler'],
          ['watches', 'Geräte', 'watch'],
          ['zepp', 'Zepp-OS-Uhr', 'watch'],
          ['integrations', 'Integrationen', 'plug'],
          ['data', 'Daten & Backup', 'folder']
        ].map(([page, label, icon]) => <div key={page} className="hh-row">
          <span>{label}</span>
          <a className="hh-link" href={`#/settings/${page}`}>Öffnen</a>
        </div>)}
        <div className="hh-row"><span>Health Hub &amp; Synchronisierung</span><a className="hh-link" href="#/health-hub">Öffnen</a></div>
        <div className="hh-row"><span>Timer-Hinweise, Erinnerungen, Plan &amp; Zeitplan, Aussehen &amp; Module</span>
          <a className="hh-link" href="#/settings">Alle</a></div>
        <div className="hh-actions"><a className="hh-btn secondary hh-linkbtn" href="#/settings">Alle Einstellungen öffnen</a></div>
        <p className="hh-note">Die Einstellungen gelten für die ganze App. Mit dem Zurück-Pfeil oben landest du wieder hier.</p>
        </Card>
        <AiSettingsPanel />
      </>}

      {sub === 'health' && <>
        <NutritionSettingsPanel day={today} />
      <Card title="Kalender" sub="Dein Trainingsplan als .ics – für Apple Kalender, Outlook oder Google.">
        <div className="hh-row"><span>Trainingsfenster</span><span>{windowLabel(planWindow(coreS)) || '-'}</span></div>
        <div className="hh-actions">
          <button type="button" className="hh-btn primary" onClick={() => {
            exportPlanIcs(coreS)
            setCalMsg('Kalenderdatei gespeichert.')
          }}>Kalenderdatei (.ics) exportieren</button>
          <button type="button" className="hh-btn secondary" onClick={() => {
            exportPlanIcs(coreS)
            if (typeof window !== 'undefined') window.open(GOOGLE_CALENDAR_IMPORT_URL, '_blank', 'noopener')
            setCalMsg('Datei gespeichert. Wähle sie auf der geöffneten Google-Kalender-Seite aus.')
          }}>In Google Kalender importieren</button>
        </div>
        {calMsg && <p className="hh-note" role="status">{calMsg}</p>}
        <p className="hh-note">Jeder geplante Trainingstag wird mit seinem Zeitfenster eingetragen. Das Zeitfenster änderst du jederzeit im Plan.</p>
      </Card>

      <Card title="Benachrichtigungen & Push" sub="Pausen-Timer, Erinnerungen und Push">
        <div className="hh-row"><span>Push-Benachrichtigungen</span>
          <a className="hh-link" href="#/settings">App-Einstellungen öffnen</a></div>
        <div className="hh-row"><span>Pausen- und Trainings-Erinnerungen</span><span>über die openGym-App</span></div>
        <p className="hh-note">Push-Abos, Erinnerungszeiten und Ton/Vibration verwaltet die openGym-App selbst – dort gelten sie für Health Hub und Training gemeinsam.</p>
      </Card>

      <Card title="Verbindungen, Daten & Backup" sub="Google Drive, lokale Dateien, Sync-Stand und Export">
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
      </Card>

      <Card title="Krankentagebuch & Arztberichte" sub="Chronik deiner Krankentage und Arztbesuche">
        <IllnessLists refreshKey={refreshKey || 0} onAdd={onOpenEntry} />
      </Card>
        <AtemStudio design={breathDesign} onDesign={onBreathDesign} />
        <BreathingExerciseManager today={today} onOpenBreathing={onOpenBreathing} />
<Card title="Ziel" sub="Worauf das Kalorienziel aufbaut">
        <div className="hh-seg" role="group" aria-label="Schwerpunkt">
          {[['cut', 'Fett abbauen'], ['maintain', 'Erhalten'], ['bulk', 'Muskelaufbau']].map(([id, label]) =>
            <button key={id} type="button" className={'hh-seg-btn' + (goalForm.focus === id ? ' on' : '')}
              onClick={() => setGoalForm({ ...goalForm, focus: id })}>{label}</button>)}
        </div>
        <label className="hh-field"><span>Zielrate (kg pro Woche)</span>
          <input type="number" step="0.05" value={goalForm.targetRateKgWeek ?? ''} placeholder="z. B. -0.5"
            onChange={e => setGoalForm({ ...goalForm, targetRateKgWeek: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label className="hh-field"><span>Eiweiß (g pro kg Körpergewicht)</span>
          <input type="number" step="0.1" value={goalForm.proteinPerKg ?? ''} placeholder="1.7"
            onChange={e => setGoalForm({ ...goalForm, proteinPerKg: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <label className="hh-field"><span>TDEE-Überschreibung (kcal, optional)</span>
          <input type="number" step="10" value={goalForm.tdeeOverride ?? ''} placeholder="leer lassen zum Berechnen"
            onChange={e => setGoalForm({ ...goalForm, tdeeOverride: e.target.value === '' ? null : Number(e.target.value) })} />
        </label>
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={onSaveGoals}>
          {busy === 'goals' ? 'Wird gespeichert…' : 'Ziel speichern'}
        </button>
      </Card>

      <Card title="Körperdaten" sub="Die Mifflin-St-Jeor-Formel braucht sie. Ein Wert aus deinem openGym-Profil gewinnt.">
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
        <button type="button" className="hh-btn primary" disabled={busy === 'goals'} onClick={onSaveGoals}>
          {busy === 'goals' ? 'Wird gespeichert…' : 'Körperdaten speichern'}
        </button>
      </Card>

      <Card title="Modell" sub="Transparent statt Blackbox">
        <div className="hh-breakdown">
          <div><span>BMR</span><b>{fmt(energy?.bmr)} kcal</b></div>
          <div><span>BMR-Untergrenze (TEF + NEAT)</span><b>{fmt(energy?.base)} kcal</b></div>
          <div><span>Aktive Energie</span><b>{fmt(energy?.activeKcal)} kcal</b></div>
          <div><span>Krafttraining dazu</span><b>{fmt(energy?.strengthKcal)} kcal</b></div>
          <div><span>Genutzter TDEE</span><b>{fmt(energy?.tdee)} kcal</b></div>
        </div>
        {energy?.notes?.length > 0 && <ul className="hh-notes">{energy.notes.map(n => <li key={n}>{n}</li>)}</ul>}
        {overview.adaptive
          ? <div className="hh-callout">Gemessener TDEE aus den letzten {overview.adaptive.days} Tagen: <b>{fmt(overview.adaptive.tdee)} kcal</b> (Ø Aufnahme {fmt(overview.adaptive.avgIntake)}, Gewichtsänderung {overview.adaptive.deltaKg > 0 ? '+' : ''}{overview.adaptive.deltaKg} kg).</div>
          : <div className="hh-callout muted">Der adaptive TDEE braucht mindestens 10 Tage Ernährung und 3 Wiegen in zwei Wochen. Er erscheint hier, sobald genug vorhanden ist.</div>}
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

      {sub === 'aktivitaeten' && <DayflowPanel today={today} />}
    </>}
    {sub === 'app' && <PhoneWidgetsPanel />}
  </div>
}

export default function HealthHub({ initialTab, initialMetric, initialManual } = {}) {
  // A widget quick action (?action=add|scan) lands on Stay Fit, not on Today.
  const [widgetAction, setWidgetAction] = useState(() => widgetActionOfHash(typeof location !== 'undefined' ? location.hash : ''))
  const [tab, setTab] = useState(initialTab === 'account' ? 'account'
    : initialTab === 'goal' ? 'account'
    : widgetAction ? 'stayfit'
    : TABS.some(([id]) => id === initialTab) ? initialTab
    : (initialTab === 'kiplan' || initialTab === 'data' || initialTab === 'trends') ? 'berichte' : 'today')
  const [berichteView, setBerichteView] = useState(
    initialTab === 'kiplan' ? 'kiplan' : initialTab === 'data' ? 'daten' : initialTab === 'trends' ? 'stats' : null)
  const [reportMode, setReportMode] = useState('tag')
  const [days, setDays] = useState(30)
  // Synchronously seeded from the last successful stand: opening the tab in a
  // dead zone shows values at once instead of "loading" until the fetch times out.
  const [overview, setOverview] = useState(() => {
    const c = readHealthCache()
    return c?.overview && cacheMatchesAccount(c, useStore.getState().user?.id) ? c.overview : null
  })
  const [status, setStatus] = useState(() => {
    const c = readHealthCache()
    return c?.status && cacheMatchesAccount(c, useStore.getState().user?.id) ? c.status : null
  })
  const [activities, setActivities] = useState(null)
  const [runs, setRuns] = useState(null)
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [offlineEmpty, setOfflineEmpty] = useState(false)
  const [cacheInfo, setCacheInfo] = useState(() => {
    const c = readHealthCache()
    return c?.overview && cacheMatchesAccount(c, useStore.getState().user?.id) ? { savedAt: c.savedAt } : null
  })
  const [busy, setBusy] = useState('')
  const [selActivity, setSelActivity] = useState(null)
  const [selMetric, setSelMetric] = useState(initialMetric || null)
  const [manualMetric, setManualMetric] = useState(initialManual || null)
  const [player, setPlayer] = useState(null)
  const [breathKey, setBreathKey] = useState(0)
  const [breathDesign, setBreathDesign] = useState('sphere')
  const [selDay, setSelDay] = useState(null)
  const [waterAdd, setWaterAdd] = useState({ day: null, amount: 0 })
  // The device's real today (local time), re-checked below. The overview's own
  // `today` is the day the server/cache snapshot was generated on, so trusting
  // it froze this tab on yesterday after midnight while the phone's local store
  // already held today's rows.
  const [todayStr, setTodayStr] = useState(() => isoOf(new Date()))
  const todayRef = useRef(todayStr)
  const [entryTab, setEntryTab] = useState(null)
  const [healthGoals, setHealthGoals] = useState(null)
  const [tageszieleOpen, setTageszieleOpen] = useState(false)
  const [vitalView, setVitalView] = useState(null)
  const [calOpen, setCalOpen] = useState(false)
  const [savedMsg, setSavedMsg] = useState('')
  const [goalForm, setGoalForm] = useState(null)
  const [stayBuffer, setStayBuffer] = useState(null)
  const [uploadMsg, setUploadMsg] = useState('')
  const fileRef = useRef(null)

  const coreUser = useStore(s => s.user)
  const coreLang = useStore(s => s.S.lang)
  const coreUnit = useStore(s => s.S.unit)

  const today = todayStr
  const effDay = selDay || today
  useEffect(() => { setWaterAdd({ day: null, amount: 0 }) }, [effDay])
  const coreS = useStore(s => s.S)
  const routinesToday = useMemo(() => { try { return effectiveRoutines(coreS, effDay) } catch { return [] } }, [coreS, effDay])
  const routinesTodayIds = useMemo(() => { try { return effectiveRoutineIds(coreS, effDay) } catch { return [] } }, [coreS, effDay])
  const from = addDays(effDay, -(days - 1))

  const userId = coreUser?.id
  const load = useCallback(async () => {
    setError('')
    setOfflineEmpty(false)
    // First move, always: read Health Connect into the local store. The phone's own
    // newest readings must win over a minutes-old server cache (6547 cached vs
    // 6735 real steps was exactly that ordering bug).
    let local = null
    try {
      const samples = await refreshLocalSamples(() => useStore.getState().S)
      if (samples && Object.keys(samples).length) {
        const built = buildLocalOverview(samples, { from, to: effDay })
        if (built.daily.length) local = built
      }
    } catch { /* local read is best-effort; the server fetch below still runs */ }
    try {
      const [ov, st] = await Promise.all([
        getJson(`overview?from=${from}&to=${effDay}`),
        getJson('status')
      ])
      // Bundled-assets origin answers API paths with index.html (200, no fields):
      // that is unreachable dressed as success, treat it like a failed fetch.
      if (!ov || !Array.isArray(ov.daily)) throw Object.assign(new Error('server unreachable'), { code: 'offline' })
      // Local-first even on success: the phone's fresher Health Connect rows sit
      // on top of the server's per day; the server fills everything else.
      setOverview(local?.daily?.length ? { ...ov, daily: mergeDailyRows(ov.daily || [], local.daily) } : ov)
      setStatus(st)
      setGoalForm(g => g || ov.goals)
      setCacheInfo(null)
      writeHealthCache({ account: st?.account, overview: ov, status: st })
    } catch (e) {
      // Offline (laptop away): local rows layered over the last server stand …
      const cached = readHealthCache()
      const cacheOk = cached?.overview && cacheMatchesAccount(cached, userId)
      if (local?.daily?.length) {
        const cacheRows = cacheOk ? (cached.overview.daily || []).filter(r => r.day >= from && r.day <= effDay) : []
        setOverview(cacheOk ? { ...cached.overview, daily: mergeDailyRows(cacheRows, local.daily) } : local)
        if (cacheOk) setStatus(cached.status)
        const localNewer = (local.localLatestAt || 0) > (cached?.savedAt || 0)
        setCacheInfo(localNewer ? { savedAt: local.localLatestAt, local: true } : { savedAt: cached.savedAt })
        if (cacheOk) setGoalForm(g => g || cached.overview.goals)
        return
      }
      // … then the cache alone …
      if (cacheOk) {
        setOverview(cached.overview)
        setStatus(cached.status)
        setCacheInfo({ savedAt: cached.savedAt })
        setGoalForm(g => g || cached.overview.goals)
        return
      }
      // … and with nothing to show, a quiet offline note instead of a red error box.
      if (e.code === 'offline') { setOfflineEmpty(true); return }
      setError(e.message)
    }
  }, [from, effDay, userId])

  useEffect(() => { load() }, [load])

  // No cache yet but local samples on disk: fill the tab from them right away
  // (the server fetch in load() may still be timing out in the background).
  useEffect(() => {
    let alive = true
    ;(async () => {
      const samples = await loadLocalSamples()
      if (!alive || !Object.keys(samples).length) return
      const local = buildLocalOverview(samples, { from, to: effDay })
      if (!local.daily.length) return
      setOverview(prev => prev ?? local)
      setCacheInfo(prev => prev ?? { savedAt: local.localLatestAt, local: true })
    })()
    return () => { alive = false }
    // Once at mount only: later range changes go through load()'s own fallback chain.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A widget quick action can also land while Stay Fit is already mounted
  // (the app was open): re-read the hash and jump to the asked panel.
  useEffect(() => {
    const onHash = () => {
      const action = widgetActionOfHash(typeof location !== 'undefined' ? location.hash : '')
      if (action) { setWidgetAction(action); setTab('stayfit') }
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Auto-refresh: when the Health Hub tab becomes visible again (the phone was
  // closed and reopened, or another view took over), ask again so the newest
  // imported data shows without a manual reload.
  useEffect(() => {
    const onVis = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [load])

  // Day rollover while this tab stays mounted (the app open over midnight, or
  // the phone asleep and reopened next morning): re-check the device date every
  // minute and on every return to the foreground. If the day changed and the
  // person was looking at the old "today" — implicitly or picked as that day —
  // jump to the new today; a day picked deliberately stays put.
  useEffect(() => {
    const checkDayRollover = () => {
      const nowDay = isoOf(new Date())
      if (nowDay === todayRef.current) return
      const wasToday = todayRef.current
      todayRef.current = nowDay
      setTodayStr(nowDay)
      setSelDay(sel => (sel === wasToday ? null : sel))
    }
    const iv = setInterval(checkDayRollover, 60000)
    const onVis = () => { if (document.visibilityState === 'visible') checkDayRollover() }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', checkDayRollover)
    return () => {
      clearInterval(iv)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', checkDayRollover)
    }
  }, [])

  // The Stay Fit tile's numbers: the same buffer Start shows, refreshed when the day changes.
  useEffect(() => {
    let alive = true
    getJson(`nutrition/buffer?day=${effDay}`).then(d => { if (alive) setStayBuffer(d) }).catch(() => { if (alive) setStayBuffer(null) })
    return () => { alive = false }
  }, [effDay, breathKey])

  useEffect(() => {
    if (tab === 'activities' && !activities) {
      getJson(`activities?from=${addDays(today, -89)}&to=${today}`)
        .then(d => setActivities(d.activities || [])).catch(e => setError(e.message))
    }
    if (tab === 'berichte' && berichteView === 'daten' && (!runs || !files)) {
      Promise.all([getJson('sync-runs'), getJson('files')])
        .then(([r, f]) => { setRuns(r.runs || []); setFiles(f.files || []) })
        .catch(e => setError(e.message))
    }
  }, [tab, berichteView, today, activities, runs, files])

  const syncNow = async () => {
    setBusy('sync'); setError(''); setOfflineEmpty(false)
    // Local Health Connect first (works with the laptop off), then the server sync.
    await refreshLocalSamples(() => useStore.getState().S).catch(() => {})
    try {
      await sendJson('sync', 'POST', {})
      setRuns(null); setFiles(null); setActivities(null)
    } catch (e) {
      if (e.code !== 'offline') setError(e.message)
    }
    await load()
    setBusy('')
  }

  const saveMeasureDays = (keyName, days) => {
    saveMeasureDaysLocal(keyName === 'bpDays' ? 'bp' : 'weight', days)
    sendJson('health-goals', 'PUT', { [keyName]: days })
      .then(d => setHealthGoals(d.goals))
      .catch(() => {})
  }
  const saveGoals = async () => {
    setBusy('goals'); setError('')
    try {
      await sendJson('goals', 'PUT', goalForm)
      const ov = await getJson(`overview?from=${from}&to=${effDay}`)
      setOverview(ov)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  useEffect(() => {
    getJson('health-goals').then(d => setHealthGoals(d.goals)).catch(() => {})
  }, [])

  const openEntry = tabId => setEntryTab(tabId || 'vital')
  const entrySaved = async () => {
    setEntryTab(null)
    setBreathKey(k => k + 1)
    setSavedMsg('Eintrag gespeichert.')
    await load()
  }
  const startPreset = (presetId, minutes = 3) => {
    const ex = BREATHING_PRESETS.find(p => p.id === presetId)
    if (ex) setPlayer({ exercise: ex, minutes })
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

  const todayRow = overview?.daily?.find(d => d.day === effDay) || {}
  // Water tapped today as a signed delta (undo writes a compensating entry):
  // shown optimistically until the pushed entries land in the day row, then the
  // delta resets and the row itself carries the total.
  const waterGoalMl = num(healthGoals?.waterMl) || 2000
  const waterDelta = waterAdd.day === effDay ? waterAdd.amount : 0
  const waterMlShown = waterDelta < 0
    ? Math.max(0, (num(todayRow.water_ml) || 0) + waterDelta)
    : Math.max(num(todayRow.water_ml) || 0, waterDelta)
  const stampWater = (signedAmount, day = effDay) => {
    if (day === effDay) setWaterAdd(prev => ({ day, amount: (prev.day === day ? prev.amount : 0) + signedAmount }))
    const n = new Date()
    const p2 = v => String(v).padStart(2, '0')
    saveManualEntry({ metric: 'water', value: signedAmount, at: `${day}T${p2(n.getHours())}:${p2(n.getMinutes())}:${p2(n.getSeconds())}` })
      .then(() => pushManualEntries()).catch(() => {})
      .then(() => load()).catch(() => {})
      // A landed undo is already inside the reloaded row; drop its delta so it
      // does not subtract twice. Positive taps keep their running total (the
      // max() above stays correct whether or not the row has caught up).
      .finally(() => { if (signedAmount < 0 && day === effDay) setWaterAdd(prev => (prev.day === day ? { day: null, amount: 0 } : prev)) })
  }
  const addWater = (amount, day = effDay) => stampWater(amount, day)
  const removeWater = (amount, day = effDay) => stampWater(-amount, day)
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

  const stepsDailyTarget = healthGoals?.stepsMonthly ? Math.round(healthGoals.stepsMonthly / 30) : (healthGoals?.stepsDaily || STEPS_GOAL)
  const effTrainingMin = Math.round(
    (overview?.importedWorkouts || [])
      .filter(w => new Date(w.start_at).toLocaleDateString('en-CA') === effDay)
      .reduce((a, w) => a + (num(w.duration_s) || 0) / 60, 0)
    + (overview?.strength || []).filter(s => s.day === effDay).reduce((a, s) => a + (s.durationMin || 0), 0))
  const insightHints = []
  if (num(todayRow.sleep_min) && num(todayRow.sleep_deep) != null && num(todayRow.sleep_min) > 0
    && num(todayRow.sleep_deep) / num(todayRow.sleep_min) < 0.18) {
    insightHints.push({
      id: 'deep',
      text: `Tiefschlafkontinuität niedrig: nur ${Math.round((num(todayRow.sleep_deep) / num(todayRow.sleep_min)) * 100)} % Tiefschlaf in dieser Nacht.`,
      action: 'preset-478'
    })
  }
  if (num(todayRow.spo2_avg) != null && num(todayRow.spo2_avg) < 95) {
    insightHints.push({ id: 'spo2', text: `SpO₂ heute nur ${fmt(todayRow.spo2_avg, 1)} % im Mittel – wirf einen Blick in die Details.`, metric: 'spo2' })
  }
  {
    const rhr = (overview?.daily || []).filter(d => num(d.resting_hr) != null && d.day < effDay).slice(-7).map(d => num(d.resting_hr))
    if (rhr.length >= 5 && num(todayRow.resting_hr) != null) {
      const avg7 = rhr.reduce((a, b) => a + b, 0) / rhr.length
      if (num(todayRow.resting_hr) > avg7 + 5) {
        insightHints.push({ id: 'rhr', text: `Ruhepuls heute ${fmt(todayRow.resting_hr)} bpm – über deinem 7‑Tage‑Schnitt (${fmt(avg7, 0)} bpm). Erholung heute besonders wichtig.`, metric: 'heart_rate' })
      }
    }
  }

  const trendMetrics = [
    { key: 'weight_kg', label: 'Gewicht', unit: ' kg', digits: 1, color: 'var(--purple)' },
    { key: 'sleep_min', label: 'Schlaf', unit: ' min', digits: 0, color: 'var(--blue)' },
    { key: 'resting_hr', label: 'Ruhepuls', unit: ' bpm', digits: 0, color: 'var(--red)' },
    { key: 'steps', label: 'Schritte', unit: '', digits: 0, color: 'var(--green)' },
    { key: 'active_kcal', label: 'Aktive Energie', unit: ' kcal', digits: 0, color: 'var(--orange)' },
    { key: 'spo2_avg', label: 'SpO2', unit: ' %', digits: 0, color: 'var(--teal)' }
  ]

  // A detail page is a full page of its own: the hub header, tabs and status
  // line step aside completely while one is open.
  const detailOpen = tageszieleOpen || !!vitalView || !!selMetric || (tab === 'berichte' && !!berichteView) || !!selActivity || !!entryTab || !!manualMetric
  // Android/web back closes exactly one open layer at a time (topmost first):
  // entry forms, the breathing player, vital/Tagesziele details, metric pages,
  // then the activity detail. With nothing open the platform default applies
  // (press-again-to-exit on Android, history walk on web). Nested inners (a
  // form inside a detail page) register with higher priority in the overlay
  // stack (lib/back.js) and are asked first on the native back button.
  const backOpen = detailOpen || !!player
  const detailCloseRef = useRef(null)
  useEffect(() => {
    detailCloseRef.current = () => {
      // [open?, closer] topmost first; remaining counts layers still open after
      // this close so the web-history entry can be re-pushed for the next back.
      const layers = [
        [!!manualMetric, () => setManualMetric(null)],
        [!!entryTab, () => setEntryTab(null)],
        [!!player, () => setPlayer(null)],
        [!!vitalView, () => setVitalView(null)],
        [!!tageszieleOpen, () => setTageszieleOpen(false)],
        [!!selMetric, () => setSelMetric(null)],
        [tab === 'berichte' && !!berichteView, () => setBerichteView(null)],
        [selActivity != null, () => setSelActivity(null)]
      ]
      const hit = layers.find(([open]) => open)
      if (!hit) return { closed: false, remaining: 0 }
      hit[1]()
      return { closed: true, remaining: layers.filter(([open]) => open).length - 1 }
    }
  })
  useEffect(() => {
    if (!backOpen) return undefined
    return registerOverlayBack(() => detailCloseRef.current?.().closed === true, 0)
  }, [backOpen])
  const detailPushedRef = useRef(false)
  const suppressPopRef = useRef(false)
  useEffect(() => {
    if (!backOpen) return undefined
    suppressPopRef.current = false
    window.history.pushState({ hhDetail: true }, '')
    detailPushedRef.current = true
    const onPop = () => {
      if (suppressPopRef.current) { suppressPopRef.current = false; return }
      detailPushedRef.current = false
      const res = detailCloseRef.current?.() || { closed: false, remaining: 0 }
      // A layer below is still open (e.g. manual entry over a detail page):
      // re-arms one history entry so the next back closes that layer too.
      if (res.closed && res.remaining > 0) {
        window.history.pushState({ hhDetail: true }, '')
        detailPushedRef.current = true
      }
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      if (detailPushedRef.current) {
        detailPushedRef.current = false
        suppressPopRef.current = true
        window.history.back()
      }
    }
  }, [backOpen])
  return <div className="health-hub">
    {tab === 'account' ? <KontoCenter overview={overview} status={status} error={error} refreshKey={breathKey} coreUser={coreUser} coreLang={coreLang} coreUnit={coreUnit}
      goalForm={goalForm} setGoalForm={setGoalForm} onSaveGoals={saveGoals} busy={busy} onSync={syncNow}
      onOpenManual={openManual} onOpenEntry={openEntry} onExport={exportData} breathDesign={breathDesign} onBreathDesign={changeBreathDesign}
      onOpenBreathing={() => setTab('breathing')} onOpenData={() => { setTab('berichte'); setBerichteView('daten') }} today={today} energy={energy} initialSub={initialTab === 'goal' ? 'health' : undefined} /> : <>
    {!detailOpen && <>
    <div className="hh-health-head">
      <div className="hh-titleblock">
        <div className="hh-titleline">
          <h1>Health Hub</h1>
          <span className="hh-live-dot" aria-hidden="true" />
        </div>
        <div className="hh-statusline">
          {new Date(effDay + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })} · {effDay === today ? 'Heute' : 'Ausgewählter Tag'}
        </div>
      </div>
      <div className="hh-head-actions">
        <button type="button" className="hh-syncpill" onClick={syncNow}
          disabled={!!busy}
          title="Sync jetzt ausführen">↻ Sync</button>
      </div>
    </div>
    <Tabs value={tab} onChange={id => { setTab(id); if (id !== 'berichte') setBerichteView(null) }} />
    </>}

    {/* A section-level boundary: a bad render in one tab shows the fallback instead of
        blanking the whole Health Hub, and switching tabs mounts a fresh one (key). */}
    <ErrorBoundary key={tab}>

    {error && <div className="hh-error" role="alert">{error}</div>}
    {!detailOpen && <div className="hh-statuspill" role="status">
      <span className={'hh-statusdot' + (cacheInfo || offlineEmpty ? ' warn' : '')} aria-hidden="true" />
      <span className="hh-statustext">{cacheInfo
        ? cacheInfo.local
          ? `Offline · lokale Handy-Daten · Stand ${fmtAgo(cacheInfo.savedAt)}`
          : `Offline · zuletzt synchronisiert ${fmtAgo(cacheInfo.savedAt)}`
        : offlineEmpty && !overview
          ? 'Offline · keine lokalen Daten vorhanden'
          : 'Verbunden · Server aktuell'}</span>
      <button type="button" className="hh-statussync" onClick={syncNow} disabled={!!busy}>{busy ? '…' : 'Sync'}</button>
    </div>}
    {!overview && !detailOpen && !error && <div className="hh-loading">Gesundheitsdaten werden geladen…</div>}

    {overview && tab === 'today' && (vitalView === 'heart' ? <HeartEkgDetail effDay={effDay} today={today} daily={overview.daily || []} onClose={() => setVitalView(null)} />
      : vitalView === 'water' ? <WaterDetail effDay={effDay} today={today} daily={overview.daily || []} waterGoal={num(healthGoals?.waterMl) || 2000} onClose={() => setVitalView(null)} />
      : vitalView ? <VitalDetail metricKey={vitalView} effDay={effDay} today={today} daily={overview.daily || []} healthGoals={healthGoals} onSaveMeasureDays={saveMeasureDays} onSavedData={() => load()} onClose={() => setVitalView(null)} />
      : tageszieleOpen ? <TageszieleDetail
        today={today} initialDay={effDay} daily={overview.daily || []}
        waterGoal={num(healthGoals?.waterMl) || 2000}
        kcalTarget={overview?.nutritionTargetKcal ?? overview?.target?.kcal}
        onClose={() => setTageszieleOpen(false)}
        onOpenGoal={k => {
          setTageszieleOpen(false)
          if (k === 'breathing') setTab('breathing')
          else if (k === 'stayfit') setTab('stayfit')
          else setSelMetric(k)
        }} /> : <>
      {(status?.counts?.days || 0) === 0 && <Card title="Los geht’s" sub="Noch keine Gesundheitsdaten importiert">
        <p className="hh-note">Verbinde Google Drive oder einen lokalen Ordner und starte dann einen Sync. Jede Kachel unten zeigt ihre neuesten Werte, sobald eine Datei importiert ist.</p>
        <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
          {busy === 'sync' ? 'Synchronisiert…' : 'Server verbinden & jetzt synchronisieren'}
        </button>
        <button type="button" className="hh-btn secondary" onClick={() => setTab('connections')} style={{ marginLeft: 8 }}>
          Einrichtungs-Anleitung
        </button>
      </Card>}
      {!selMetric && <HeroHealth effDay={effDay} todayReal={today} row={todayRow} healthGoals={healthGoals}
        trainingMin={effTrainingMin} caloriesTarget={overview?.nutritionTargetKcal ?? overview?.target?.kcal}
        onOpenTagesziele={() => setTageszieleOpen(true)} onOpenStayFit={() => setTab('stayfit')}
        calOpen={calOpen} setCalOpen={setCalOpen}
        onSelectDay={d => { setSelDay(d); setSelMetric(null) }} onOpenEntry={openEntry}
        onOpenMetric={m => setSelMetric(m)} onOpenActivities={() => setTab('activities')} onOpenBreathing={() => setTab('breathing')} />}

      {insightHints.length > 0 && <Card title="Einblicke" sub="Auffälligkeiten am ausgewählten Tag">
        {insightHints.map(h => <div key={h.id} className="hh-insight">
          <span>{h.text}</span>
          {h.action && <button type="button" className="hh-btn primary" onClick={() => startPreset(h.action, 3)}>4-7-8-Atemübung starten</button>}
          {h.metric && <button type="button" className="hh-btn secondary" onClick={() => setSelMetric(h.metric)}>Details ansehen</button>}
        </div>)}
      </Card>}

      {routinesToday.length > 0 && <Card title="openGym Plan heute" sub="Deine Routinen aus dem Plan">
        {routinesToday.map(r => <div key={r.id} className="hh-row">
          <span>{r.name || r.title || 'Routine'}</span>
          <button type="button" className="hh-btn primary" onClick={() => startFlow(routinesTodayIds)}>▶ Los</button>
        </div>)}
      </Card>}

      {savedMsg && <div className="hh-callout" role="status">{savedMsg}</div>}
      {selMetric
        ? <MetricDetailPro metricKey={selMetric} overview={overview} today={effDay} refreshKey={breathKey}
            onBack={() => setSelMetric(null)} onSaveMeasureDays={saveMeasureDays} onManual={openManual} onOpenEntry={openEntry}
            onStartPreset={startPreset} onReload={load} healthGoals={healthGoals} heightCm={goalForm?.heightCm} />
        : <>
          <TodayDash row={todayRow} daily={overview.daily || []} effDay={effDay} today={today}
            weightNow={todayRow.weight_kg ?? overview.weight?.kg} weightGoal={goalForm?.targetWeightKg}
            onOpenMetric={m => setSelMetric(m)} onOpenHeart={() => setVitalView('heart')} onOpenVital={k => setVitalView(k)} onOpenChronicle={() => setSelMetric('illness')}
            waterMl={waterMlShown} waterGoalMl={waterGoalMl} onAddWater={addWater} onRemoveWater={removeWater}
            bpRequiredDays={requiredMeasureDays('bp', healthGoals?.bpDays)} weightRequiredDays={requiredMeasureDays('weight', healthGoals?.weightDays)}
            onOpenWaterDetail={() => setVitalView('water')} />
          {!todayRow.day && <div className="hh-note">Noch keine Health-Daten für den {dayLabel(effDay)}. Wähle oben ein anderes Datum oder synchronisiere deine Daten.</div>}
        </>}


      {overview.strength?.filter(s => s.day === today).length > 0 &&
        <Card title="Strength today" sub="Read only, from openGym">
          {overview.strength.filter(s => s.day === today).map(s =>
            <div key={s.id} className="hh-row"><span>{s.name}</span><span>{fmtDur(s.durationMin)} · {s.sets} sets · {fmt(s.volumeKg)} kg volume</span></div>)}
        </Card>}
    </>)}

    {/* Stay Fit loads its own day model (with cache/local fallbacks), so it renders
        even before/without an overview — offline it must never wait on the shell. */}
    {tab === 'stayfit' && <StayFitView day={effDay} onDay={d => setSelDay(d)} action={widgetAction} />}

{overview && tab === 'breathing' && <BreathingHome refreshKey={breathKey} breathDesign={breathDesign} onBreathDesign={changeBreathDesign} onManual={openManual}
      onStart={(exercise, minutes) => setPlayer({ exercise, minutes })} />}

    {tab === 'berichte' && <>
      {selMetric ? (overview ? <>
        <div className="hh-reportbar" role="group" aria-label="Berichtszeitraum">
          {[['tag', 'Täglich'], ['monat', 'Monatlich'], ['jahr', 'Jährlich']].map(([id, label]) =>
            <button key={id} type="button" className={'hh-pill' + (reportMode === id ? ' on' : '')}
              aria-pressed={reportMode === id} onClick={() => setReportMode(id)}>{label}</button>)}
        </div>
        <MetricDetailPro key={selMetric + '-' + reportMode} metricKey={selMetric} overview={overview} today={effDay} refreshKey={breathKey}
          initialMode={reportMode} hidePeriodBar
          onBack={() => setSelMetric(null)} onSaveMeasureDays={saveMeasureDays} onManual={openManual} onOpenEntry={openEntry}
          onStartPreset={startPreset} onReload={load} healthGoals={healthGoals} heightCm={goalForm?.heightCm} />
        {selMetric !== 'illness' && <ReportAnalysis metricKey={selMetric} overview={overview} mode={reportMode} today={effDay} />}
        {selMetric === 'water' && <StayFitView day={effDay} onDay={d => setSelDay(d)} action={widgetAction} />}
      </> : <div className="hh-loading">Laden…</div>)
        : berichteView ? <>
          <div className="hh-detail-head">
            <button type="button" className="hh-backpill" onClick={() => setBerichteView(null)}>‹ Zurück</button>
            <h2>{BERICHTE_PANEL_TITLES[berichteView] || 'Berichte'}</h2>
          </div>
          {berichteView === 'kiplan' && overview && <OnboardingWizard onDone={load} />}
          {berichteView === 'shopping' && <ShoppingList day={effDay} />}
          {berichteView === 'stats' && <StatistikView today={today} onOpenMetric={m => setSelMetric(m)} onOpenOnboarding={() => setBerichteView('kiplan')} />}
          {berichteView === 'week' && <Card title="This week">
            <div className="hh-grid">
              <Stat label="Target" value={fmt(target?.kcal)} unit=" kcal" />
              <Stat label="Protein" value={fmt(target?.protein_g)} unit=" g" />
              <Stat label="Carbs" value={fmt(target?.carbs_g)} unit=" g" />
              <Stat label="Fat" value={fmt(target?.fat_g)} unit=" g" />
              <Stat label="Projected rate" value={target?.rateKgWeek == null ? '-' : (target.rateKgWeek > 0 ? '+' : '') + target.rateKgWeek} unit=" kg/wk" />
              <Stat label="Safety floor" value={fmt(target?.floor)} unit=" kcal" />
            </div>
          </Card>}
          {berichteView === 'daten' && <>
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

      <Card title="Datei hochladen" sub="CSV, FIT, GPX, TCX oder KML">
        <input ref={fileRef} type="file" accept=".csv,.fit,.gpx,.tcx,.kml" disabled={busy === 'upload'}
          onChange={e => upload(e.target.files?.[0])} />
        {uploadMsg && <div className="hh-note">{uploadMsg}</div>}
      </Card>

      <Card title="Sync-Verlauf" right={<button type="button" className="hh-link" onClick={syncNow} disabled={!!busy || !status?.canSync}>Jetzt synchronisieren</button>}>
        {!runs && <Empty>Lädt…</Empty>}
        {runs && runs.length === 0 && <Empty>Noch kein Sync gelaufen.</Empty>}
        {runs && runs.map(r => <div key={r.id} className="hh-row">
          <span>{timeLabel(r.started_at)} · {r.trigger}</span>
          <span className={'hh-status ' + r.status}>{r.status} · {r.rows_written} Zeilen · {r.files_new}/{r.files_seen} neu</span>
        </div>)}
      </Card>

      <Card title="Dateien" sub="Neueste zuerst, mit Diagnose für unbekannte Formate">
        {!files && <Empty>Lädt…</Empty>}
        {files && files.length === 0 && <Empty>Noch keine Datei gelesen.</Empty>}
        {files && files.map(f => <details key={f.id} className="hh-file">
          <summary>
            <span>{f.name}</span>
            <span className={'hh-status ' + f.status}>{f.status}</span>
          </summary>
          <div className="hh-file-meta">{f.ext} · {f.size == null ? '-' : fmt(f.size / 1024, 1) + ' KB'} · {f.imported_at ? timeLabel(f.imported_at) : 'nicht importiert'}</div>
          {f.error && <div className="hh-error small">{f.error}</div>}
          {f.preview && <pre className="hh-preview">{f.preview}</pre>}
        </details>)}
      </Card>

      <Card title="Account" sub="Data is stored under this openGym account">
        <div className="hh-row"><span>Account ID</span><code>{status?.account || '-'}</code></div>
        <div className="hh-row"><span>Timezone</span><span>{status?.tz}</span></div>
        <div className="hh-row"><span>Background sync</span><span>{status?.scheduler?.on ? `every ${status.scheduler.minutes} min` : 'off'}</span></div>
        {status?.steps && <div className="hh-row"><span>Letzte Schritte</span><span>{fmt(status.steps.steps)} · {status.steps.source} · {timeLabel(status.steps.updatedAt || status.steps.sampleAt)}</span></div>}
      </Card>
          </>}
        </> : <BerichteView onOpenPanel={setBerichteView} onOpenReport={k => { setReportMode('tag'); setSelMetric(k) }} />}
    </>}

{tab === 'activities' && <>
      {selActivity != null && <ActivityDetail id={selActivity} onClose={() => setSelActivity(null)} />}
      <Card title="Importierte Aktivitäten" sub="Aus Health-Sync-Dateien">
        {!activities && <Empty>Lädt…</Empty>}
        {activities && activities.length === 0 && <Empty>Noch keine Aktivitätsdateien importiert. Lege eine CSV-, FIT-, GPX-, TCX- oder KML-Datei in den Sync-Ordner.</Empty>}
        {activities && activities.map(a => <button key={a.id} type="button" className="hh-act" onClick={() => setSelActivity(a.id)}>
          <span className="hh-act-main">
            <b>{a.activity || 'Aktivität'}</b>
            <small>{dayLabel(String(a.start_at).slice(0, 10))} {timeLabel(a.start_at)}</small>
          </span>
          <span className="hh-act-side">
            <b>{a.distance_m == null ? fmtClock(a.duration_s) : fmt(a.distance_m / 1000, 2) + ' km'}</b>
            <small>{a.distance_m == null ? '' : fmtClock(a.duration_s)}{a.calories ? ` · ${fmt(a.calories)} kcal` : ''}</small>
          </span>
        </button>)}
      </Card>
      <Card title="Krafttraining" sub="Nur lesend, aus openGym, letzte 90 Tage">
        {overview?.strength?.length ? overview.strength.slice(-20).reverse().map(s =>
          <div key={s.id} className="hh-row"><span>{dayLabel(s.day)} · {s.name}</span><span>{fmtDur(s.durationMin)} · {s.sets} Sätze</span></div>)
          : <Empty>Keine Krafttrainings-Einheiten in diesem Zeitraum.</Empty>}
      </Card>
    </>}

    {tab === 'connections' && <ConnectionsPage status={status} busy={busy} onSync={syncNow} />}
    </ErrorBoundary>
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
    {entryTab && <EintragenModal initialTab={entryTab} defaultDay={effDay} onClose={() => setEntryTab(null)} onSaved={entrySaved} />}
    {manualMetric && <ManualEntry initialMetric={manualMetric} defaultDay={effDay} onClose={() => setManualMetric(null)} onSaved={manualSaved} />}
  </div>
}
