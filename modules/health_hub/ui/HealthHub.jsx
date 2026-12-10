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

/* ---- Hilfsfunktionen für SleepPage ---- */
const dISO = d => d ? d.slice(0, 10) : ''
const fmtMin = min => min != null ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : '-'
const fmtDurationTotal = min => {
  const n = Math.floor(min || 0)
  if (n < 1) return '0 Min.'
  const h = Math.floor(n / 60), m = n % 60
  return h > 0 ? `${h}h ${m}m` : `${m} Min.`
}

const generateOnsetPath = (data) => {
  if (!data || data.length < 2) return 'M 15 30'
  const points = data.map((d, i) => {
    const x = i * 30 + 15
    const y = 30 - (d.onset != null ? d.onset / 60 * 30 : 30)
    return `${x},${y}`
  })
  return points.join(' L ')
}
const toneOfScore = n => (n == null ? 'muted' : n >= 80 ? 'good' : n >= 60 ? 'ok' : n >= 40 ? 'warn' : 'bad')

const TABS = [
  ['today', 'Today'], ['trends', 'Trends'], ['goal', 'Goal'], ['activities', 'Activities'], ['data', 'Data']
]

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

function TrendRow({ metric, daily }) {
  const points = daily.map(d => ({ day: d.day, value: d[metric.key] })).filter(p => num(p.value) != null)
  const vals = points.map(p => num(p.value))
  const avg = vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null
  const last = vals.length ? vals[vals.length - 1] : null
  return <div className="hh-trend">
    <div className="hh-trend-head">
      <span>{metric.label}</span>
      <span className="hh-trend-val">{last == null ? '-' : fmt(last, metric.digits)}<small>{metric.unit}</small></span>
    </div>
    <Spark points={points} color={metric.color} />
    <div className="hh-trend-foot">avg {avg == null ? '-' : fmt(avg, metric.digits)}{metric.unit} · {points.length} days</div>
  </div>
}

function Empty({ children }) {
  return <div className="hh-empty">{children}</div>
}

/* ---- Verbindungen & Sync Seite ---- */
function ConnectionsPage = () => {
  const [googleDriveId, setGoogleDriveId] = useState(CONFIG.drive.folderId || '')
  const [googleServiceAccount, setGoogleServiceAccount] = useState('')
  const [pCloudEnabled, setPCloudEnabled] = useState(false)
  const [pCloudWebdavUrl, setPCloudWebdavUrl] = useState('')
  const [pCloudUsername, setPCloudUsername] = useState('')
  const [pCloudAppPassword, setPCloudAppPassword] = useState('')
  const [pCloudApiToken, setPCloudApiToken] = useState('')
  const [pCloudFolderPath, setPCloudFolderPath] = useState('/Health Sync')
  const [syncSchedule, setSyncSchedule] = useState('manual')
  const [syncStatus, setSyncStatus] = useState('')
  const [isSyncing, setIsSyncing] = useState(false)

  const schedules = [
    { key: 'manual', label: 'Manuell' },
    { key: '1x daily', label: '1× täglich' },
    { key: '3x daily', label: '3× täglich [08:00, 14:00, 21:00]' },
    { key: '6h', label: 'Alle 6 Stunden' },
    { key: '15min', label: 'Alle 15 Min' }
  ]

  const handleSync = async () => {
    setIsSyncing(true)
    setSyncStatus('')

    try {
      const settings = {
        googleDriveId,
        googleServiceAccount,
        pCloudEnabled,
        pCloudWebdavUrl,
        pCloudUsername,
        pCloudAppPassword,
        pCloudApiToken,
        pCloudFolderPath,
        syncSchedule
      }

      const res = await sendJson('sync', 'POST', { settings, manual: true })
      setSyncStatus(res.imported === true ? `✅ ${res.imported} Datei(en) importiert` : 
                    res duplicate === true ? '⚠️ Duplicate: Datei bereits importiert' : 
                    `❌ Fehler: ${res.error || 'Unbekannter Fehler'}`)
    } catch (e) {
      setSyncStatus(`❌ Verbindung fehlgeschlagen: ${e.message}`)
    } finally {
      setIsSyncing(false)
    }
  }

  return <Card title="Verbindungen & Auto-Sync" sub="Quellen einrichten und Zeitplan konfigurieren">
    <div className="hh-connections">
      {/* Google Drive Abschnitt */}
      <div className="hh-conn-section">
        <h3>Google Drive</h3>
        <p className="hh-note">Hinweis: Die Folder-ID findet man im Drive-Link (z. B. https://drive.google.com/drive/folders/1ABCdEfGhIjKlMnOpQ → 1ABCdEfGhIjKlMnOpQ)</p>
        <div>
          <label>Folder-ID</label>
          <input type="text" value={googleDriveId} onChange={e => setGoogleDriveId(e.target.value)} placeholder="1ABCdEfGhIjKlMnOpQ" />
        </div>
        <div>
          <label>Service Account JSON</label>
          <input type="file" accept=".json" onChange={e => {
            const reader = new FileReader()
            reader.onload = (e) => setGoogleServiceAccount(e.target.result)
            reader.readAsText(e.target.files[0])
          }}
          {googleServiceAccount && <p className="hh-small">JSON geladen (Size: ${googleServiceAccount.length > 200 ? '...' + googleServiceAccount.slice(-200) : googleServiceAccount})</p>}
        </div>
        <button type="button" className="hh-btn secondary" onClick={handleSync} disabled={isSyncing}>
          {isSyncing ? 'Testen…' : 'Verbindung testen & jetzt synchronisieren'}
        </button>
      </div>

      {/* pCloud Abschnitt */}
      <div className="hh-conn-section">
        <h3>pCloud</h3>
        <div>
          <label>
            <input type="checkbox" checked={pCloudEnabled} onChange={e => setPCloudEnabled(e.target.value)} /> pCloud aktivieren
          </label>
        </div>
        {pCloudEnabled && <div>
          <label>WebDAV-URL</label>
          <input type="text" value={pCloudWebdavUrl} onChange={e => setPCloudWebdavUrl(e.target.value)} placeholder="https://pcloud.com/remote.php/dav/" />
          <label>Ordnerpfad</label>
          <input type="text" value={pCloudFolderPath} onChange={e => setPCloudFolderPath(e.target.value)} value="/Health Sync" />
        </div>}
        {pCloudEnabled && <div>
          <label>Benutzername / App-Passwort</label>
          <input type="text" value={pCloudUsername} onChange={e => setPCloudUsername(e.target.value)} placeholder="pCloud-Benutzername" />
          <input type="password" value={pCloudAppPassword} onChange={e => setPCloudAppPassword(e.target.value)} placeholder="App-Passwort" />
        </div>}
        {pCloudEnabled && <div>
          <label>Alternativ: API-Token</label>
          <input type="text" value={pCloudApiToken} onChange={e => setPCloudApiToken(e.target.value)} placeholder="pCloud API-Token" />
        </div>}
      </div>

      {/* Huawei Direkt-Export */}
      <div className="hh-conn-section">
        <h3>Huawei Health Direkt-Export</h3>
        <p className="hh-nutze">CSV-, ZIP-, FIT- oder TCX-Dateien direkt aus der Huawei Health App hochladen.</p>
        <div>
          <label>Datei auswählen</label>
          <input type="file" accept=".csv,.zip,.fit,.tcx" onChange={e => {
            const file = e.target.files[0]
            if (!file) return
            const reader = new FileReader()
            reader.onload = (e) => {
              setSyncStatus(`📥 ${file.name} wurde hochgeladen und ist zum manuellen Import bereit`)
            }
            reader.readAsDataURL(file)
          }}
          />
        </div>
      </div>

      {/* Sync-Zeitplan */}
      <div className="hh-conn-section">
        <h3>Sync-Zeitplan</h3>
        <p className="hh-nutze">Automatischer Abruf der oben konfigurierten Quellen.</p>
        <div>
          {schedules.map(s => (
            <label key={s.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="sync-schedule" value={s.key} checked={syncSchedule === s.key} onChange={e => setSyncSchedule(e.target.value)} /> {s.label}
            </label>
          ))}
        </div>
        <button type="button" className="hh-btn secondary" onClick={handleSync} disabled={isSyncing}>
          Plan speichern
        </button>
        {syncSchedule !== 'manual' && <p className="hh-nutze">Nächster geplanter Sync: je nach Einstellung alle 15 Min, 3× täglich, 1× täglich oder manuell.</p>
      </div>
    </div>
  </Card>
}

/* The first run, before a single file has landed. It sits on Today next to the tiles that are
 * already there (all of them, showing dashes) so the screen never looks broken or half-built:
 * it says what is missing and puts the two actions that fix it one tap away. */
function ConnectCard({ status, busy, onSync, onData }) {
  const source = kind => status?.sources?.find(s => s.kind === kind)
  const local = source('local')
  const drive = source('drive')
  const canSync = !!status?.canSync
  return <Card title="No health data yet" sub="Health Hub reads Health Sync exports, it does not ask Huawei directly.">
    <ul className="hh-notes">
      <li>Local folder: {local?.configured ? 'ready. Drop CSV, FIT, GPX, TCX or KML files in data/health-inbox on the server.' : 'not configured. Drop files in data/health-inbox and set HEALTH_LOCAL_DIR=/inbox.'}</li>
      <li>Google Drive: {drive?.configured ? 'connected. New files are read on every sync.' : 'not configured. Set GDRIVE_FOLDER_ID and GDRIVE_SERVICE_ACCOUNT_FILE, then restart the health-hub container.'}</li>
      <li>Or upload a single export by hand, no configuration needed.</li>
    </ul>
    <div className="hh-actions">
      <button type="button" className="hh-btn primary" disabled={!!busy || !canSync} onClick={onSync}>
        {busy === 'sync' ? 'Syncing…' : 'Sync now'}
      </button>
      <button type="button" className="hh-btn" onClick={onData}>Upload a file</button>
    </div>
  </Card>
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

export default function HealthHub() {
  const [tab, setTab] = useState('today')
  const [days, setDays] = useState(30)
  const [overview, setOverview] = useState(null)
  const [status, setStatus] = useState(null)
  const [activities, setActivities] = useState(null)
  const [runs, setRuns] = useState(null)
  const [files, setFiles] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [selActivity, setSelActivity] = useState(null)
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

  const toggleSource = async (s) => {
    setError('')
    try {
      await sendJson('sources/' + s.id, 'PUT', { enabled: !s.enabled })
      const st = await getJson('status')
      setStatus(st)
    } catch (e) { setError(e.message) }
  }

  const todayRow = overview?.daily?.find(d => d.day === today) || {}

  /* ---- Sync / Connections page UI ---- */
  const ConnectionsPage = () => {
    const [folderId, setFolderId] = useState(CONFIG.drive.folderId || '')
    const [gdriveJson, setGdriveJson] = useState('')
    const [schedule, setSchedule] = useState('manual')
    const [syncNowDisabled, setSyncNowDisabled] = useState(true)

    const schedules = [
      { value: 'manual', label: 'Manuell' },
      { value: '15min', label: 'Alle 15 Min' },
      { value: '3x', label: '3× täglich [08:00, 14:00, 21:00]' },
      { value: 'hourly', label: 'Stündlich' }
    ]

    const updateSyncSchedule = async () => {
      setBusy('sync'); setError('')
      try {
        await sendJson('sources/' + (status?.sources?.find(s => s.kind === 'local')?.id || 'drive'), 'PUT',
          { enabled: schedule !== 'manual', schedule })
        const st = await getJson('status')
        setStatus(st)
        setSyncNowDisabled(false)
      } catch (e) { setError(e.message) } finally { setBusy('') }
    }

    const testConnect = async () => {
      setBusy('sync'); setError('')
      try {
        await sendJson('sync', 'POST', { manual: true })
        setSyncNowDisabled(false)
      } catch (e) { setError(e.message) } finally { setBusy('') }
    }

    return <Card title="Verbindungen & Sync" sub="Google Drive & lokale Ordner">
      <div className="hh-connections">
        {/* Google Drive Abschnitt */}
        <div className="hh-conn-section">
          <h3>Google Drive</h3>
          {status?.sources?.some(s => s.kind === 'drive' && !s.configured) && <p className="hh-note">Nicht konfiguriert. Bitte folgen Sie den Schritten unten.</p>}
          {status?.sources?.some(s => s.kind === 'drive' && s.configured) && <p className="hh-note">Verbunden. Neue Files werden bei jedem Sync gelesen.</p>}
          {!status?.sources?.some(s => s.kind === 'drive' && s.configured) && <>
            <div>
              <label>Ordner-ID</label>
              <input type="text" value={folderId} onChange={e => setFolderId(e.target.value)} placeholder="1ABCdEfGhIjKlMnOpQ" />
            </div>
            <div>
              <label>Service Account JSON</label>
              <input type="file" accept=".json" onChange={e => {
                const reader = new FileReader()
                reader.onload = (e) => setGdriveJson(e.target.result)
                reader.readAsText(e.target.files[0])
              }} />
              {gdriveJson && <p className="hh-small">JSON geladen ({gdriveJson.length > 200 ? '...' + gdriveJson.slice(-200) : gdriveJson})</p>}
            </div>
            <button type="button" className="hh-btn secondary" onClick={testConnect} disabled={!!busy}>
              {busy === 'sync' ? 'Testen…' : 'Verbindung testen & jetzt synchronisieren'}
            </button>
          </>}
          {status?.sources?.some(s => s.kind === 'drive' && s.configured) && <p className="hh-small">Sync-Intervall: <code>{schedule}</code></p>}
        </div>

        {/* Lokaler Ordner Abschnitt */}
        <div className="hh-conn-section">
          <h3>Lokaler Ordner</h3>
          {status?.sources?.some(s => s.kind === 'local' && !s.configured) && <p className="hh-note">Nicht konfiguriert. Legen Sie Files in <code>data/health-inbox</code> und setzen Sie <code>HEALTH_LOCAL_DIR=/inbox</code>.</p>}
          {status?.sources?.some(s => s.kind === 'local' && s.configured) && <p className="hh-note">Konfiguriert. Files in <code>data/health-inbox</code> werden bei jedem Sync gelesen.</p>}
          <div>
            <label>Verzeichnis</label>
            <input type="text" value={CONFIG.localDir || ''} readOnly placeholder="/inbox" />
          </div>
        </div>

        {/* Sync-Plan Abschnitt */}
        <div className="hh-conn-section">
          <h3>Sync-Plan</h3>
          {status?.canSync && <>
            <label>{schedules.map(s => 
              <label key={s.value} style={{display: 'block', marginBottom: '6px'}}>
                <input type="radio" name="schedule" value={s.value} checked={schedule === s.value} onChange={e => setSchedule(e.target.value)} /> {s.label}
              </label>
            )}</label>
          />}
          {status?.canSync && <button type="button" className="hh-btn secondary" onClick={updateSyncSchedule} disabled={busy}>
            Plan speichern
          </button>}
          {!status?.canSync && <p className="hh-note">Konfigurieren Sie zuerst HEALTH_HUB_UID und Google Drive oder lokalen Ordner.</p>}
        </div>
      </div>
    </Card>
  }

  /* ---- Detailseiten-Komponenten ---- */
  const EmptyState = ({ label }) => <Empty>{label || 'Keine Daten'}</Empty>

  const WorkoutsPage = () => {
    const [allActivities, setAllActivities] = useState(null)
    const [filter, setFilter] = useState('Alle Aktivitäten')
    const [grouped, setGrouped] = useState(null)

    useEffect(() => {
      getJson(`activities?from=${addDays(today, -89)}&to=${today}`).then(d => setAllActivities(d.activities || [])).catch(() => setAllActivities(null))
    }, [today])

    // Apply filter and group by month
    const filtered = useMemo(() => {
      if (!allActivities) return null
      const filters = ['Alle Aktivitäten', 'Laufen', 'Gehen', 'Crosstrainer', 'Krafttraining (OpenGym)', 'Fitnesskurse']
      const f = filter === 'Alle Aktivitäten' ? allActivities : allActivities.filter(a => {
        const act = (a.activity || '').toLowerCase()
        return filters.some(f => act.includes(f.toLowerCase()))
      })
      return f
    }, [allActivities, filter])

    const groupedMonths = useMemo(() => {
      if (!filtered) return null
      const monthsMap = {}
      filtered.forEach(a => {
        const date = new Date(a.start_at)
        const key = `${date.getMonth() + 1}.${date.getFullYear()}`
        const monthName = date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }).replace(',', '')
        if (!monthsMap[key]) {
          monthsMap[key] = {
            name: monthName,
            workouts: [],
            totalDuration: 0,
            totalCalories: 0,
            sportTotals: { Laufen: { km: 0, count: 0 }, Gehen: { km: 0, count: 0 }, Krafttraining: { std: 0, count: 0 }, Sonstige: { std: 0, count: 0 } }
          }
        }
        const w = monthsMap[key]
        w.workouts.push(a)
        w.totalDuration += (a.duration_s || 0)
        w.totalCalories += (a.calories || 0)
        const actLower = (a.activity || '').toLowerCase()
        if (actLower.includes('laufen')) { w.sportTotals.Laufen.km += (a.distance_m || 0) / 1000; w.sportTotals.Laufen.count += 1 }
        else if (actLower.includes('gehen')) { w.sportTotals.Gehen.km += (a.distance_m || 0) / 1000; w.sportTotals.Gehen.count += 1 }
        else if (actLower.includes('kraft') || actLower.includes('training')) { w.sportTotals.Krafttraining.std += ((a.duration_s || 0) / 3600).toFixed(1); w.sportTotals.Krafttraining.count += 1 }
        else { w.sportTotals.Sonstige.std += ((a.duration_s || 0) / 3600).toFixed(1); w.sportTotals.Sonstige.count += 1 }
      })
      // Sort by month descending
      return Object.entries(monthsMap).sort(([k1], [k2]) => k2[0] - k1[0]).map(([k, v]) => ({
        key: k,
        name: v.name,
        totalDuration: v.totalDuration,
        totalCalories: v.totalCalories,
        workoutCount: v.workouts.length,
        sportTotals: v.sportTotals,
        workouts: v.workouts.sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
      }))
    }, [filtered])

    const totalDuration = useMemo(() => {
      if (!filtered) return 0
      return filtered.reduce((sum, a) => sum + (a.duration_s || 0), 0)
    }, [filtered])

    const totalCount = useMemo(() => {
      if (!filtered) return 0
      return filtered.length
    }, [filtered])

    const totalKcal = useMemo(() => {
      if (!filtered) return 0
      return filtered.reduce((sum, a) => sum + (a.calories || 0), 0)
    }, [filtered])

    const handleFilterChange = (e) => setFilter(e.target.value)
    const addManualWorkout = () => {
      // Placeholder for manual workout entry
      setError('Manuelles Workout wird demnächst verfügbar')
    }

    const goToDetail = (id) => {
      // Navigate to workout detail - would need a detail page
      setError(`Detail für Workout ${id} würde hier geladen`)
    }

    if (!allActivities && !groupedMonths) return <EmptyState>Lade Trainingsdaten…
    if (allActivities && (!groupedMonths || Object.keys(groupedMonths).length === 0)) return <EmptyState>Keine Trainingsdaten gefunden.

    return <Card title="Trainingsdaten" sub="Health Sync + OpenGym Workouts">
      <div className="hh-workouts-header">
        <button type="button" className="hh-btn tertiary" onClick={() => setTab('today')}>
          ← Gesundheits-Hub
        </button>
        <select className="hh-select" onChange={handleFilterChange} value={filter}>
          <option value="Alle Aktivitäten">Alle Aktivitäten</option>
          <option value="Laufen">Laufen</option>
          <option value="Gehen">Gehen</option>
          <option value="Crosstrainer">Crosstrainer</option>
          <option value="Krafttraining (OpenGym)">Krafttraining (OpenGym)</option>
          <option value="Fitnesskurse">Fitnesskurse</option>
        </select>
        <button type="button" className="hh-btn secondary" onClick={addManualWorkout}>+ Aufzeichnung hinzufügen</button>
      </div>

      {/* Top-Summary-Card */}
      <div className="hh-workouts-summary">
        <div className="hh-summary-item">
          <div className="hh-summary-value">{fmtDur(totalDuration)}</div>
          <div className="hh-summary-label">Gesamtdauer</div>
        </div>
        <div className="hh-summary-item">
          <div className="hh-summary-value">{totalCount}</div>
          <div className="hh-summary-label">Anzahl Einheiten</div>
        </div>
        <div className="hh-summary-item">
          <div className="hh-summary-value">{fmt(totalKcal)} kcal</div>
          <div className="hh-summary-label">Gesamtkalorien</div>
        </div>
      </div>

      {/* Monatsweise Gruppierung */}
      {groupedMonths && groupedMonths.length > 0 && <>
        {groupedMonths.map(month => (
          <details key={month.key} className="hh-details-workout">
            <summary>
              <div className="hh-details-head">
                <span>{month.name}</span>
                <span>{fmtDur(month.totalDuration)} · {month.workoutCount}-mal · {fmt(month.totalKcal)} kcal</span>
              </div>
            </summary>
            <div className="hh-details-body">
              {/* Sub-Summen nach Sportart */}
              <div className="hh-sport-sums">
                {[['Laufen', 'km', 'var(--green)'], ['Gehen', 'km', 'var(--blue)'], ['Krafttraining', 'Std.', 'var(--orange)'], ['Sonstige', 'Std.', 'var(--purple)']].map(([label, unit, color]) => {
                  const val = month.sportTotals[label][unit] || 0
                  const cnt = month.sportTotals[label].count || 0
                  return <div key={label} className="hh-sport-sum">
                    <span>{label}: {val.toFixed(1)} {unit} ({cnt} Einheiten)</span>
                  </div>
                })}
              </div>

              {/* Chronologische Workout-Liste */}
              <div className="hh-workout-list">
                {month.workouts.map(w => (
                  <div key={w.id} className="hh-workout-row">
                    <span className="hh-workout-icon">{w.activity ? w.activity.substring(0, 3) : '⚡'}</span>
                    <span className="hh-workout-details">
                      <b>{dayLabel(String(w.start_at).slice(0, 10))}</b>
                      <small>{timeLabel(w.start_at)}</small>
                    </span>
                    <span className="hh-workout-stats">
                      {w.distance_m != null ? fmt(w.distance_m / 1000, 1) + ' km' : ''}
                      {w.calories ? ` · ${fmt(w.calories)} kcal` : ''}
                      {w.duration_s ? ` · ${fmtDur(w.duration_s)}` : ''}
                      {w.avg_hr ? ` · ${fmt(w.avg_hr)} bpm` : ''}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </details>
        ))}
      </>}
    </Card>
  }

  const HeartPage = () => {
    const [view, setView] = useState('day') // day | week | month | year
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualHR, setManualHR] = useState(null)
    const [chartType, setChartType] = useState('hr') // hr | hfv

    /* ---- Zeitraum-Auswahl & manuelle Eintragung ---- */
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))
    const addManualHRRecord = () => {
      setManualHR({ day: selectedDate, note: 'Manuelle Herzfrequenz-Eintragung'})
      setError('Manuelle Herzfrequenz-Eintragung wird demnächst verfügbar')
    }

    /* ---- Herzfrequenz-Daten für Zeitraum laden ---- */
    const [hrData, setHrData] = useState(null) // {daily: [...], metricRows: [...]}
    const [restingHrTrend, setRestingHrTrend] = useState([]) // array of {day, resting_hr}

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          const daily = ov?.daily || []
          const metrics = ov?.metricRows?.find(m => m.metric === 'heart_rate') || null
          setHrData({ daily, metrics })
          // Collect resting HR per day for trend
          const trend = daily.map(d => ({
            day: d.day,
            resting_hr: d.resting_hr != null ? d.resting_hr : null
          })).filter(t => t.resting_hr != null)
          setRestingHrTrend(trend)
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- Tages-Herzfrequenz-Card ---- */
    const todayHr = useMemo(() => {
      if (!hrData?.daily || hrData.daily.length === 0) return null
      const t = hrData.daily[0]
      const vals = [t.hr_min, t.hr_max].filter(v => v != null).sort((a, b) => a - b)
      return { min: vals[0], max: vals[1], current: t.hr_current != null ? t.hr_current : null, resting: t.rhr != null ? t.rhr : null }
    }, [hrData.daily])

    /* ---- Tages-Liniendiagramm Daten (HR oder HFV) ---- */
    const hrSeries = useMemo(() => {
      if (!hrData?.daily) return null
      const d = hrData.daily[0]
      if (!d) return null
      // Simulate time-series: we have spot measurements, show them as a simple line
      // If HFV data exists, we'll show both
      const points = []
      if (d.hr_points && d.hr_points.length > 0) {
        d.hr_points.forEach(p => {
          const t = p.time != null ? new Date(`1970-01-0T${p.time}`) : new Date()
          points.push({ x: t.getHours(), y: p.value })
        })
      } else {
        // fallback: create hourly points from available measurements
        const hrs = []
        if (d.hr_avg_by_hour) {
          Object.entries(d.hr_avg_by_hour).forEach(([h, v]) => hrs.push({ h: Number(h), v: v }))
        }
        // sort by hour
        hrs.sort((a, b) => a.h - b.h)
        // fill missing hours
        for (let h = 0; h < 24; h++) {
          const existing = hrs.find(x => x.h === h)
          if (!existing) points.push({ x: h, y: null })
          else points.push({ x: h, y: existing.v })
        }
      }
      return points
    }, [hrData.daily])

    const hfvSeries = useMemo(() => {
      if (!hrData?.daily) return null
      const d = hrData.daily[0]
      if (!d || !d.hfv_points) return null
      const points = []
      d.hfv_points.forEach(p => {
        const t = p.time != null ? new Date(`1970-01-0T${p.time}`) : new Date()
        points.push({ x: t.getHours(), y: p.value })
      })
      return points
    }, [hrData.daily])

    /* ---- Jahresvergleich Ruheherzfrequenz ---- */
    const [yearlyComparison, setYearlyComparison] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          const thisYear = new Date().getFullYear()
          const lastYear = thisYear - 1
          // Get daily resting HR for this year and last year
          const thisYearData = await getJson(`metrics/heart_rate?from=${thisYear}-01-01&to=${thisYear}-12-31`)
          const lastYearData = await getJson(`metrics/heart_rate?from=${lastYear}-01-01&to=${lastYear}-12-31`)

          const calcAvg = (data) => {
            const daily = data?.daily?.filter(d => d.resting_hr != null)
            if (!daily || daily.length === 0) return null
            const avg = daily.reduce((sum, d) => sum + d.resting_hr, 0) / daily.length
            return { avg, count: daily.length }
          }

          const thisYearAvg = calcAvg(thisYearData)
          const lastYearAvg = calcAvg(lastYearData)

          if (thisYearAvg && lastYearAvg) {
            const change = ((thisYearAvg.avg - lastYearAvg.avg) / lastYearAvg.avg * 100).toFixed(1)
            let status = 'Stabil'
            let referenz = '60–100 bpm'
            if (thisYearAvg.avg < 60) referenz = 'Sportler: < 60 bpm'
            if (change > 5) status = 'Steigend'
            else if (change < -5) status = 'Sinkend'

            setYearlyComparison({
              thisYear: { avg: Math.round(thisYearAvg.avg), count: thisYearAvg.count },
              lastYear: { avg: Math.round(lastYearAvg.avg), count: lastYearAvg.count },
              change,
              status,
              referenz
            })
          }
        } catch (e) { /* silently fail */ }
      })()
    }, [])

    /* ---- Badge-Farbe für Ruhepuls ---- */
    const rhrBadgeColor = (value) => {
      if (value == null) return 'var(--label-3)'
      if (value < 60) return 'var(--green)' // Sportler
      if (value >= 60 && value <= 100) return 'var(--orange)' // Normal
      return 'var(--red)' // Hoch
    }

    /* ---- Analyse-Text ---- */
    const analysis = useMemo(() => {
      if (!todayHr) return 'Keine Herzfrequenz-Daten für heute vorhanden.'
      const lines = []
      const { min, max, current, resting } = todayHr
      lines.push(`Herzfrequenz-Spanne: ${min}–${max} bpm`)
      if (current != null) lines.push(`Aktuelle Messung: ${fmt(current)} bpm`)
      if (resting != null) lines.push(`Ruheherzfrequenz (RHF): ${fmt(resting)} bpm — Badge: ${resting < 60 ? 'Sportler' : resting >= 60 && resting <= 100 ? 'Normal' : 'Hoch'}`)
      // Jahresvergleich
      if (yearlyComparison) {
        lines.push(`Jahresvergleich: Ø this year ${yearlyComparison.thisYear.avg} bpm, last year ${yearlyComparison.lastYear.avg} bpm (${yearlyComparison.change > 0 ? '+' : ''}${yearlyComparison.change}%). Status: ${yearlyComparison.status}. Referenz: ${yearlyComparison.referenz}.`)
      }
      // Hinweis bei erhöhtem Ruhepuls
      if (resting != null && resting > 100) {
        lines.push('⚠️ Hinweis: Erhöhter Ruhepuls kann auf Regulationsstörungen, Schlafmangel oder hohe Trainingsbelastung hinweisen.')
      }
      return lines.join('\\n')
    }, [todayHr, yearlyComparison])

    return <Card title="Herz" sub="Herzfrequenz & Ruheherzfrequenz">
      <div className="hh-heart-header">
        <div className="hh-view-tabs">
          {[['Tag', 'day'], ['Woche', 'week'], ['Monat', 'month'], ['Jahr', 'year']].map(([label, v]) => (
            <label key={v} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="view" value={v} checked={view === v} onChange={() => setView(v)} /> {label}
            </label>
          ))}
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
        <button type="button" className="hh-btn secondary" onClick={addManualHRRecord}>+ Aufzeichnung hinzufügen</button>
      </div>

      {/* ---- Tages-Herzfrequenz-Card ---- */}
      {todayHr && <>
        <div className="hh-heart-today">
          <div className="hh-hr-spanne">
            <strong>{todayHr.min != null ? fmt(todayHr.min) : '–'}–{todayHr.max != null ? fmt(todayHr.max) : '–'} bpm</strong>
            <span className="hh-badge" style={{background: rhrBadgeColor(todayHr.resting)}}>{todayHr.resting != null ? `RHF: ${fmt(todayHr.resting)} bpm` : 'RHF–'}</span>
          </div>
          <div className="hh-hr-current">
            {todayHr.current != null ? `Aktuelle Messung: ${fmt(todayHr.current)} bpm` : 'Keine aktuelle Messung'}
          </div>
        </div>

        {/* ---- Tages-Liniendiagramm: HR oder HFV ---- */}
        <div className="hh-heart-chart">
          <div className="hh-chart-tabs">
            <label style={{display: 'block', marginRight: '12px'}}>
              <input type="radio" name="chart-type" value="hr" checked={true} onChange={() => setChartType('hr')} /> Herzfrequenz (bpm)
            </label>
            <label style={{display: 'block', marginRight: '12px'}}>
              <input type="radio" name="chart-type" value="hfv" onChange={() => setChartType('hfv')} /> HFV (ms)
            </label>
          </div>
          <svg className="hh-heart-svg" viewBox="0 0 300 180" role="img" aria-label="Herzfrequenz Verlauf">
            <path className="hh-hr-path" d={generateHrPath(hrSeries, hfvSeries, chartType)} stroke={chartType === 'hr' ? 'var(--red)' : 'var(--teal)'} strokeWidth="2" fill="none" />
            {/* X-Achse: Stunden 0–24 */}
            <g className="hh-chart-xaxis">
              {[0, 4, 8, 12, 16, 20].map(h => {
                const label = h === 0 ? '00:00' : h === 12 ? '12:00' : h === 24 ? '24:00' : `${h}:00`
                return <text key={h} x={h * 30 + 15} y={170} fontSize="10" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
              })}
            </g>
            {/* Y-Achse: 40–180 bpm oder HFV range */}
            <g className="hh-chart-yaxis">
              <text x={10} y={20} fontSize="10" fill="var(--label-3)" transform="rotate(-90 10 20)">bpm</text>
              <text x={10} y={150} fontSize="10" fill="var(--label-3)" transform="rotate(-90 10 150)">HFV</text>
            </g>
          </svg>
          <div className="hh-chart-legend">
            <span>Herzfrequenz</span>
            <span>HFV</span>
          </div>
        </div>
      </>}

      {/* ---- Einblicke & Jahresvergleich ---- */}
      <Card title="Einblicke & Jahresvergleich" subt>{analysis}</Card>

      {/* ---- Jahresvergleichs-Details ---- */}
      {yearlyComparison && <>
        <Card title="Jahresvergleich Ruheherzfrequenz" subt>
          <div className="hh-yearly-comparison">
            <div className="hh-year-box">
              <strong>{thisYearLabel}</strong>
              <div>{yearlyComparison.thisYear.avg} bpm ({yearlyComparison.thisYear.count} Messungen)</div>
            </div>
            <div className="hh-year-box">
              <strong>{lastYearLabel}</strong>
              <div>{yearlyComparison.lastYear.avg} bpm ({yearlyComparison.lastYear.count} Messungen)</div>
            </div>
          </div>
          <div className="hh-status-badge {yearlyComparison.status.toLowerCase()}">
            {yearlyComparison.status}
          </div>
          <div className="hh-referenz">{yearlyComparison.referenz}</div>
          <div className="hh-change">
            <strong>Veränderung:</strong> {yearlyComparison.change > 0 ? '+' : ''}{yearlyComparison.change}% im Vergleich zum letzten Jahr
          </div>
        </div>
      </>}
    </Card>
  }

  const WeightPage = () => {
    const [view, setView] = useState('day') // day | week | month | '6months' | year
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [goal, setGoal] = useState({ type: 'maintain', weight: null })
    const [manualWeight, setManualWeight] = useState(null)

    /* ---- Zeitraum-Auswahl ---- */
    const views = [
      { key: 'day', label: 'Tag' },
      { key: 'week', label: 'Woche' },
      { key: 'month', label: 'Monat' },
      { key: '6months', label: '6 Monate' },
      { key: 'year', label: 'Jahr' }
    ]
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))
    const addManualWeightRecord = () => {
      setManualWeight({ day: selectedDate })
      setError('Manuelles Gewicht wird demnächst verfügbar')
    }

    /* ---- Gewichtsdaten für Zeitraum laden ---- */
    const [weightHistory, setWeightHistory] = useState([]) // array of {date, weight_kg}
    const [bmr, setBMR] = useState(null)
    const [bodyFat, setBodyFat] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          // Load weight history from the last period
          const endDate = selectedDate
          const startDate = addDays(endDate, -180) // approx 6 months
          const ov = await getJson(`overview?from=${startDate}&to=${endDate}`)
          const daily = ov?.daily || []
          // Extract weight entries
          const history = daily
            .filter(d => d.weight_kg != null)
            .sort((a, b) => new Date(a.day).getTime() - new Date(b.day).getTime())
            .map(d => ({ date: d.day, weight_kg: d.weight_kg }))
          setWeightHistory(history)

          // Use the most recent weight for BMI/BF calc
          const latest = history[history.length - 1]
          if (latest) {
            const h = 180 // default, could come from profile
            const bmi = (latest.weight_kg / (h/100)**2).toFixed(1)
            setBMR(null) // placeholder - would need BMR calculation
            // Body fat placeholder - in real implementation would come from sync
            setBodyFat(null)
          }
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- BMI-Einstufung ---- */
    const bmiClassification = (bmi) => {
      if (bmi < 18.5) return 'Untergewicht'
      if (bmi < 25) return 'Normalgewicht'
      if (bmi < 30) return 'Übergewicht'
      return 'Adipositas'
    }
    const bmiColor = (bmi) => {
      if (bmi < 18.5) return 'var(--underline-red)'
      if (bmi < 25) return 'var(--green)'
      if (bmi < 30) return 'var(--orange)'
      return 'var(--red)'
    }

    /* ---- Ziel-Gewicht Verwaltung ---- */
    const goalTypes = ['abnehmen', 'muskelaufbau', 'halten']
    const goalLabels = {
      abnehmen: 'Abnehmen',
      muskelaufbau: 'Muskelaufbau',
      halten: 'Gewicht halten'
    }

    /* ---- Fortschrittsbalken vom Startgewicht zum Ziel ---- */
    const startWeight = weightHistory[0]?.weight_kg || todayRow.weight_kg || 80
    const currentWeight = todayRow.weight_kg || startWeight
    const goalWeight = goal.weight || null

    const progressPercentage = useMemo(() => {
      if (!goalWeight || goalWeight <= startWeight) return 0
      return Math.min(100, ((startWeight - goalWeight) / (startWeight - startWeight * 0.15)) * 100)
    }, [startWeight, goalWeight])

    /* ---- Körpermessungs-Karten (3 Spalten) ---- */
    const muscleMass = useMemo(() => {
      // Placeholder - would come from sync or manual entry
      return todayRow.skeletal_muscle_kg != null ? todayRow.skeletal_muscle_kg : null
    }, [todayRow])

    const visceralFat = useMemo(() => {
      // Placeholder
      return todayRow.visceral_fat_level != null ? todayRow.visceral_fat_level : null
    }, [todayRow])

    /* ---- Kalorien- & Defizit-Tacho ("Energie-Bilanz") ---- */
    const dailyKcalTarget = useMemo(() => {
      if (!todayRow.weight_kg) return null
      // Simplified Mifflin-St Jeor BMR estimate
      const weight = todayRow.weight_kg
      const height = 180 // default
      const age = 30 // default
      const sex = 'male' // default
      const bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161)
      const tdee = bmr * 1.55 // moderate activity
      const deficit = tdee - (target?.kcal || 2000) // simple deficit calculation
      return { bmr, tdee, deficit }
    }, [todayRow.weight_kg, target?.kcal])

    const totalConsumption = useMemo(() => {
      // Placeholder - would aggregate actual intake
      return target?.kcal || 2000
    }, [target?.kcal])

    const totalIntake = useMemo(() => {
      // Placeholder - would aggregate actual meals
      return 0
    }, [])

    const macroGoals = useMemo(() => {
      if (!target) return null
      return {
        protein: target?.protein_g || 0,
        carbs: target?.carbs_g || 0,
        fat: target?.fat_g || 0
      }
    }, [target])

    /* ---- Analyse-Text ---- */
    const analysis = useMemo(() => {
      if (!todayRow.weight_kg) return 'Keine Gewichtsdaten vorhanden.'
      const lines = []
      const weight = todayRow.weight_kg
      const change = weightHistory.length > 1
        ? (weightHistory[weightHistory.length - 1].weight_kg - weight).toFixed(1)
        : '–'
      lines.push(`Aktuelles Gewicht: ${fmt(weight)} kg${change !== '–' ? ` (${change > 0 ? '+' : ''}${change} kg zum letzten Eintrag)` : ''}`)
      
      const bmi = (weight / (1.8**2)).toFixed(1)
      lines.push(`BMI: ${bmi} (${bmiClassification(bmi)})`)
      
      if (bodyFat != null) {
        lines.push(`Körperfettanteil: ${fmt(bodyFat)}%`)
      }
      
      lines.push(`Ziel: ${goal.type === 'abnehmen' ? 'Abnehmen' : goal.type === 'muskelaufbau' ? 'Muskelaufbau' : 'Gewicht halten'}`)
      lines.push(`Fortschrittsbalken: ${progressPercentage}% zum Zielgewicht`)
      
      // Kalorien-Bilanz
      const kcal = dailyKcalTarget
      if (kcal) {
        lines.push(`Grundumsatz (BMR): ${fmt(kcal.bmr)} kcal`)
        lines.push(`Gesamtverbrauch (TDEE): ${fmt(kcal.tdee)} kcal`)
        lines.push(`Tägliches Defizit/Überschuss: ${fmt(kcal.deficit)} kcal`)
        lines.push(`Protein-Ziel: ${fmt(macroGoals?.protein)} g`)
        lines.push(`Kohlenhydrate-Ziel: ${fmt(macroGoals?.carbs)} g`)
        lines.push(`Fett-Ziel: ${fmt(macroGoals?.fat)} g`)
      }
      
      lines.push(`Platzhalter: Mahlzeiten-Tracking (Frühstück / Mittagessen / Abendessen) – Modul folgt`)
      
      return lines.join('\\n')
    }, [todayRow.weight_kg, weightHistory, goal, bodyFat, target, macroGoals])

    return <Card title="Gewicht" sub="Fortschritt & Körperzusammensetzung">
      <div className="hh-weight-header">
        <div className="hh-view-tabs">
          {views.map(v => (
            <label key={v.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="weight-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} /> {v.label}
            </label>
          ))}
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
        <button type="button" className="hh-btn secondary" onClick={addManualWeightRecord}>+ Gewicht messen / eintragen</button>
      </div>

      {/* ---- Gewicht & Ziel-Fortschritt ---- */}
      <div className="hh-weight-progress">
        <div className="hh-weight-current">
          <strong>{fmt(currentWeight)} kg</strong>
          {weightHistory.length > 1 && <span className="hh-weight-change">(${change > 0 ? '+' : ''}${change} kg zum letzten Eintrag)</span>}
        </div>
        <div className="hh-bmi-card">
          <div className="hh-bmi-value">
            <strong>{(bmiClassification(todayRow.weight_kg / (1.8**2)).split(' ')[0])}</strong>
            <small>{bmiClassification(todayRow.weight_kg / (1.8**2))}</small>
          </div>
          <div className="hh-bmi-bar">
            <div className="hh-bmi-fill" style={{width: `${(todayRow.weight_kg / (1.8**2)) * 100 / 30}%`}}></div>
          </div>
        </div>
        <div className="hh-goal-control">
          <select className="hh-select">
            <option value="halten">Ziel: Gewicht halten</option>
            <option value="abnehmen">Ziel: Abnehmen</option>
            <option value="muskelaufbau">Ziel: Muskelaufbau</option>
          </select>
          <button className="hh-btn tiny" style={{marginLeft: '6px'}} onClick={() => setGoal(prev => ({ ...prev, weight: prev.weight === null ? currentWeight : null }))}>
            {goal.weight ? 'Ziel setzen' : 'Ziel aktualisieren'}
          </button>
        </div>
      </div>

      {/* ---- Körpermessungs-Karten (3 Spalten) ---- */}
      <div className="hh-body-measurements">
        <div className="hh-measurement-card">
          <strong>Skelettmuskelmasse</strong>
          {muscleMass != null ? `${fmt(muscleMass)} kg` : '–'}
        </div>
        <div className="hh-measurement-card">
          <strong>Viszeralfett-Level</strong>
          {visceralFat != null ? `${fmt(visceralFat)}` : '–'}
        </div>
        <div className="hh-measurement-card">
          <strong>BMI</strong>
          {bmiClassification(todayRow.weight_kg / (1.8**2)) !== '–' && <span>{fmt((todayRow.weight_kg / (1.8**2)).toFixed(1))}}</span>}
        </div>
      </div>

      {/* ---- Kalorien- & Defizit-Tacho ("Energie-Bilanz") ---- */}
      <div className="hh-energy-balance">
        {/* Halbkreistacho */}
        <div className="hh-half-circle-tacho">
          <svg className="hh-half-svg" viewBox="0 0 100 50" role="img" aria-label="Kalorien-Tacho">
            <path className="hh-half-bg" d="M 50 25 m -45 0 a 45 45 0 1 0 90 0 a 45 45 0 1 0 -90 0"/>
            <path className="hh-half-fill" d={`M 50 25 m -45 0 a 45 45 0 1 0 ${(dailyKcalTarget?.deficit / Math.max(1, dailyKcalTarget?.tdee || 1) * 90).toFixed(1)} 0 a 45 45 0 1 0 ${-(dailyKcalTarget?.deficit / Math.max(1, dailyKcalTarget?.tdee || 1) * 90).toFixed(1)} 0`}`} stroke="var(--acc)" strokeWidth="10" fill="none"/>
            <text x="50" y="35" textAnchor="middle" fontSize="11" fill="var(--on-acc)">
              {dailyKcalTarget?.deficit != null ? `${fmt(dailyKcalTarget.deficit)} kcal` : '–'}
            </text>
          </svg>
        </div>
        <div className="hh-energy-details">
          <div className="hh-energy-row">
            <span>Gesamtverbrauch</span>
            <strong>{fmt(dailyKcalTarget?.tdee || 0)} kcal</strong>
          </div>
          <div className="hh-energy-row">
            <span>Gesamtaufnahme</span>
            <strong>{fmt(totalConsumption)} kcal</strong>
          </div>
          <div className="hh-energy-row">
            <span>Saldo</span>
            <strong>{fmt(dailyKcalTarget?.deficit >= 0 ? dailyKcalTarget.deficit : -(dailyKcalTarget.deficit))} kcal ${dailyKcalTarget?.deficit >= 0 ? 'Defizit' : 'Überschuss'}</strong>
          </div>
        </div>
        <div className="hh-macros">
          {[['Protein', macroGoals?.protein, 'var(--blue)'], ['Kohlenhydrate', macroGoals?.carbs, 'var(--orange)'], ['Fett', macroGoals?.fat, 'var(--purple)']].map(([label, value, color]) => (
            <div key={label} className="hh-macro-line">
              <span>{label}: {fmt(value)} g</span>
              <small>Tageziel</small>
            </div>
          ))}
        </div>
        <p className="hh-small">Platzhalter: Mahlzeiten-Tracking (Frühstück / Mittagessen / Abendessen) – Modul folgt</p>
      </div>
    </Card>
  }

  const SleepPage = () => {
    const [view, setView] = useState('day') // day | week | month | year
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualSleep, setManualSleep] = useState(null)

    /* ---- Zeitraum-Auswahl & manuelle Eintragung ---- */
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))
    const addManualSleepRecord = () => {
      setManualSleep({ day: selectedDate, note: 'Manuelle Schlafzeit eintragen'})
      setError('Manuelle Schlafrecord wird demnächst verfügbar')
    }

    /* ---- Sleep-Daten für Zeitraum laden ---- */
    const [sleepData, setSleepData] = useState(null)
    const [nightlySleep, setNightlySleep] = useState(null) // für Hypnogramm

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          const nights = ov?.daily?.filter(d => d.sleep_min != null)
          setNightlySleep(nights || [])
          setSleepData({ overview: ov, nights })
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- Farben für Schlafphasen ---- */
    const phaseColor = (phase) => {
      const p = (phase || '').toLowerCase()
      if (p.includes('tief') || p.includes('deep')) return 'var(--violet)' // dunkelviolett
      if (p.includes('leicht') || p.includes('light')) return 'var(--purple)' // hellviolett
      if (p.includes('rem')) return 'var(--coral)' // koralle/pink
      if (p.includes('aufwachen') || p.includes('wake')) return 'var(--orange)' // gelb/orange
      return 'var(--label-3)'
    }
    const phaseLabel = (phase) => {
      const p = (phase || '').toLowerCase()
      if (p.includes('tief')) return 'Tiefschlaf'
      if (p.includes('leicht')) return 'Leichter Schlaf'
      if (p.includes('rem')) return 'REM-Schlaf'
      if (p.includes('aufwachen')) return 'Aufwachen'
      return phase || '–'
    }

    /* ---- Hypnogramm berechnen (einfache Stufen-Anzeige) ---- */
    const hypnoRows = useMemo(() => {
      if (!nightlySleep || nightlySleep.length === 0) return null
      // Nimm die erste Nacht des Tages oder die aktuellste
      const night = nightlySleep[0]
      if (!night) return null
      const start = night.sleep_start_at ? new Date(night.sleep_start_at) : new Date(today + 'T00:00:00')
      const end = night.wake_up_at ? new Date(night.wake_up_at) : new Date(today + 'T23:59:59')
      const durationMs = end.getTime() - start.getTime()
      const totalMin = durationMs / 60000
      if (totalMin < 1) return null

      // Phasenintervalle simulieren basierend auf Schlafminuten (falls echte Timestamps nicht da)
      const phases = []
      const deepMin = night.sleep_deep_min != null ? night.sleep_deep_min : null
      const lightMin = night.sleep_light_min != null ? night.sleep_light_min : null
      const remMin = night.sleep_rem_min != null ? night.sleep_rem_min : null
      const wakeMin = night.wake_count != null ? night.wake_count : null

      let t = 0
      if (deepMin != null) { phases.push({ label: 'Tiefschlaf', min: deepMin, color: phaseColor('tief') }); t += deepMin }
      if (lightMin != null) { phases.push({ label: 'Leichter Schlaf', min: lightMin, color: phaseColor('leicht') }); t += lightMin }
      if (remMin != null) { phases.push({ label: 'REM-Schlaf', min: remMin, color: phaseColor('rem') }); t += remMin }
      if (wakeMin != null && wakeMin > 0) { phases.push({ label: 'Aufwachen', min: wakeMin, color: phaseColor('aufwachen') }); t += wakeMin }

      // Rest auf Leicht verteilen
      const remaining = Math.max(0, totalMin - t)
      if (remaining > 0 && phases.length > 0) {
        phases[phases.length - 1].min = Math.max(0, phases[phases.length - 1].min + remaining)
      }

      return { start, phases, totalMin }
    }, [nightlySleep])

    /* ---- Schlaf-Score berechnen (vereinfacht) ---- */
    const computeSleepScore = (night) => {
      if (!night) return null
      const base = 100
      let deduct = 0
      if (night.sleep_min && night.sleep_min < 6 * 60) deduct += 20
      if (night.sleep_min && night.sleep_min > 10 * 60) deduct += 5
      if (night.sleep_deep_min == null || night.sleep_deep_min < 20) deduct += 10
      if (night.sleep_rem_min == null || night.sleep_rem_min < 90) deduct += 10
      return Math.max(0, Math.min(100, base - deduct))
    }

    const score = useMemo(() => sleepData?.overview?.daily?.length > 0 ? computeSleepScore(nightlySleep?.[0]) : null, [sleepData, nightlySleep])

    /* ---- 7-Tage Durchschittsschlaf ---- */
    const sevenDayAvg = useMemo(() => {
      if (!sleepData?.overview?.daily) return null
      const last7 = sleepData.overview.daily.slice(0, 7)
      const avg = last7.reduce((sum, d) => sum + (d.sleep_min || 0), 0) / Math.max(1, last7.length)
      return { min: avg, fmt: fmtDur(avg) }
    }, [sleepData])

    /* ---- Donut-Daten (Tief/Leicht/REM) ---- */
    const donutData = useMemo(() => {
      if (!nightlySleep || nightlySleep.length === 0) return null
      const n = nightlySleep[0]
      const total = (n.sleep_min || 0)
      if (total === 0) return null
      const deep = n.sleep_deep_min || 0
      const light = n.sleep_light_min || 0
      const rem = n.sleep_rem_min || 0
      const sum = deep + light + rem
      if (sum === 0) return null
      return {
        deep: { value: deep, percent: (deep / sum * 100).toFixed(1), label: 'Tief' },
        light: { value: light, percent: (light / sum * 100).toFixed(1), label: 'Leicht' },
        rem: { value: rem, percent: (rem / sum * 100).toFixed(1), label: 'REM' }
      }
    }, [nightlySleep])

    /* ---- Analyse-Text ---- */
    const analysis = useMemo(() => {
      if (!nightlySleep || nightlySleep.length === 0) return 'Keine Schlaf-Daten vorhanden.'
      const n = nightlySleep[0]
      const lines = []
      const totalMin = n.sleep_min || 0
      const totalHrs = totalMin / 60
      const deepMin = n.sleep_deep_min || 0
      const lightMin = n.sleep_light_min || 0
      const remMin = n.sleep_rem_min || 0

      // Gesamtschlaf-Empfehlung
      if (totalHrs >= 6 && totalHrs <= 10) lines.push(`Gesamtschlaf von ${fmtDur(totalMin)} liegt im empfohlenen Bereich von 6–10 Std.`)
      else if (totalHrs < 6) lines.push(`Sie schlafen mit ${fmtDur(totalMin)} unter dem empfohlenen Minimum von 6 Std. – versuchen Sie, frühzeitig ins Bett zu gehen.`)
      else lines.push(`Sie schlafen mit ${fmtDur(totalMin)} über dem empfohlenen Maximum von 10 Std. – prüfen Sie, ob dies Ihren Rhythmus stört.`)

      // Tiefschlaf
      const deepPct = deepMin > 0 ? ((deepMin / totalMin) * 100).toFixed(1) : 0
      if (deepPct >= 20 && deepPct <= 60) lines.push(`Tiefschlaf-Anteil von ${deepPct}% ist im Zielbereich von 20–60%.`)
      else if (deepPct < 20) lines.push(`Tiefschlaf-Anteil von ${deepPct}% ist niedrig – mehr Erholung durch längere Schlafenszeiten oder weniger Bildschirmzeit vor dem Bett.`)
      else lines.push(`Tiefschlaf-Anteil von ${deepPct}% ist sehr hoch – achten Sie auf ausreichende Wachphasen am Tag.`)

      // REM-Schlaf
      const remPct = remMin > 0 ? ((remMin / totalMin) * 100).toFixed(1) : 0
      if (remPct >= 10 && remPct <= 30) lines.push(`REM-Schlaf-Anteil von ${remPct}% liegt im Zielbereich von 10–30%.`)
      else if (remPct < 10) lines.push(`REM-Schlaf-Anteil von ${remPct}% ist niedrig – wichtig für kognitive Verarbeitung und Träume.`)
      else lines.push(`REM-Schlaf-Anteil von ${remPct}% ist hoch – ungewöhnlich, aber nicht notwendigerweise schädlich, wenn die Gesamtschlafzeit OK ist.`)

      // Aufwachhäufigkeit
      const wake = n.wake_count != null ? n.wake_count : '–'
      lines.push(`Aufwachen: ${wake}x pro Nacht.${wake > 1 ? ' Ziel: 0–1 Mal.' : ' Ziel: 0–1 Mal.'}`)

      return lines.join('\\n')
    }, [nightlySleep])

    /* ---- Liniendiagramm für Einschlaf-Zeit (Woche/Monat) ---- */
    const sleepOnsetLineData = useMemo(() => {
      if (view !== 'week' && view !== 'month') return null
      // Hole die letzten Nächte (vereinfacht: aus Overview daily)
      if (!sleepData?.overview?.daily) return null
      const days = sleepData.overview.daily.slice(0, view === 'week' ? 7 : 30)
      return days.map(d => ({
        day: d.day,
        onset: d.sleep_start_min != null ? d.sleep_start_min : null,
        sleep: d.sleep_min
      })).filter(d => d.onset != null)
    }, [sleepData, view])

    return <Card title="Schlaf" sub="Schqualität & Phasen">
      <div className="hh-sleep-header">
        <div className="hh-view-tabs">
          {[['Tag', 'day'], ['Woche', 'week'], ['Monat', 'month'], ['Jahr', 'year']].map(([label, v]) => (
            <label key={v} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="view" value={v} checked={view === v} onChange={() => setView(v)} /> {label}
            </label>
          ))}
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
        <button type="button" className="hh-btn secondary" onClick={addManualSleepRecord}>+ Aufzeichnung hinzufügen</button>
      </div>

      {/* ---- Hypnogramm (großes Stufendiagramm) ---- */}
      {hypnoRows && <>
        <div className="hh-hypnogram">
          <div className="hh-hypnogram-total">
            <strong>{fmtDurationTotal(hypnoRows.totalMin)}</strong>
            <span>Gesamtschlaf</span>
          </div>
          <div className="hh-hypnogram-bar" style={{height: '90px'}}>
            {hypnoRows.phases.map((p, i) => {
              const pct = (p.min / hypnoRows.totalMin * 100).toFixed(1)
              return <div key={i} className="hh-hypnogram-phase" style={{
                flexBasis: `${pct}%`,
                background: p.color,
                title: `${p.label}: ${fmtMin(p.min)}`
              }}>&nbsp;</div>
            })}
          </div>
          <div className="hh-hypnogram-legend">
            {[['Tiefschlaf', 'var(--violet)'], ['Leichter Schlaf', 'var(--purple)'], ['REM-Schlaf', 'var(--coral)'], ['Aufwachen', 'var(--orange)']].map(([lbl, c]) => (
              <div key={lbl} style={{display: 'inline-block', width: '120px', fontSize: '.7rem', color: c, margin: '2px 0'}}>
                <span style={{display: 'block', width: '12px', height: '12px', background: c, border: '1px solid #fff', marginRight: '4px'}}></span> {lbl}
              </div>
            ))}
          </div>
        </>
      </>

      {/* ---- Schlaf-Score & Donut + 7-Tage-Balken ---- */}
      <div className="hh-sleep-score-donut">
        {/* Donut-Ring */}
        {donutData && <>
          <div className="hh-donut-wrapper">
            <svg className="hh-donut" viewBox="0 0 100 100" role="img" aria-label="Schlafphasen-Anteil">
              <circle cx="50" cy="50" r="40" stroke="var(--label-3)" strokeWidth="10" fill="none" />
              {[['Tief', donutData.deep], ['Leicht', donutData.light], ['REM', donutData.rem]].map(([key, d], i) => {
                const dashArray = `${(d.percent / 100) * 2 * Math.PI} ${2 * Math.PI}`
                return <circle key={key} cx="50" cy="50" r="40" stroke={d.color} strokeWidth="10" fill="none"
                  strokeDasharray={dashArray} transform="rotate(-90 50 50)" />
              })}
              <circle cx="50" cy="50" r="40" stroke="var(--label-3)" strokeWidth="10" fill="none" strokeDasharray="6.28 6.28" />
            </svg>
            <div className="hh-donut-values">
              {[['Tief', donutData.deep], ['Leicht', donutData.light], ['REM', donutData.rem]].map(([key, d]) => (
                <div key={key} className="hh-donut-val">
                  <strong>{d.value > 0 ? fmtMin(d.value) : '0'}</strong>
                  <span>({d.percent}%)</span>
                </div>
              ))}
            </div>
          </div>
        </>}

        {/* Schlaf-Score + 7-Tage-Balken daneben */}
        <div className="hh-score-bar">
          <div className="hh-score">{score != null ? `${score} Punkte` : 'Lade…'}</div>
          <div className="hh-bar-7d">
            {[7, 30, 90].map(n => (
              <label key={n} style={{display: 'block', marginBottom: '4px'}}>
                <input type="radio" name="range" value={n} checked={n === 7} onChange={() => {/* ändere view nicht, nur Anzeige */}} /> {n} Tage
              </label>
            )}
            {sleepData?.overview?.daily?.slice(0, 7)?.map((d, i) => (
              <div key={i} className="hh-bar-segment" style={{width: `${(d.sleep_min / Math.max(1, sleepData.overview.daily.slice(0, 7).reduce((a,b) => a + b.sleep_min, 0)) * 100}%`, background: 'var(--blue)'}}></div>
            ))}
          </div>
        </div>
      </>

      {/* ---- Detail-Kennzahlen-Grid ---- */}
      <div className="hh-sleep-metrics-grid">
        <div className="hh-metric-col">
          <Stat label="Gesamtschlaf" value={fmtDurationTotal(hypnoRows?.totalMin)} sub="Empfehlung: 6–10 Std." />
          <Stat label="Tiefschlaf %" value={donutData?.deep?.percent != null ? `${donutData.deep.percent}%` : '–'} sub="Empfehlung: 20–60 %" />
          <Stat label="Leichter Schlaf %" value={donutData?.light?.percent != null ? `${donutData.light.percent}%` : '–'} sub="Referenz: < 55 %" />
          <Stat label="Aufwachhäufigkeit" value={n?.wake_count != null ? `${n.wake_count}x` : '–'} sub="Empfehlung: 0–1 Mal" />
        </div>
        <div className="hh-metric-col">
          <Stat label="REM-Schlaf %" value={donutData?.rem?.percent != null ? `${donutData.rem.percent}%` : '–'} sub="Empfehlung: 10–30 %" />
          <Stat label="Herzfrequenz-Bereich" value={n?.hr_avg != null ? `${fmt(n.hr_avg)} bpm` : '–'} sub="In der Nacht gemessen" />
          <Stat label="SpO₂" value={n?.spo2_avg != null ? `${fmt(n.spo2_avg)}%` : '–'} sub="In der Nacht gemessen" />
          <Stat label="Atemfrequenz" value={n?.respiration != null ? `${fmt(n.respiration)} AZ/min` : '–'} sub="In der Nacht gemessen" />
        </div>
      </div>

      {/* ---- Liniendiagramm: Einschlaf-Zeit (Woche/Monat) ---- */}
      {view === 'week' || view === 'month' && sleepOnsetLineData && <>
        <svg className="hh-sleep-onset-chart" viewBox="0 0 300 60" role="img" aria-label="Einschlaf-Zeit Verlauf">
          <path className="hh-onset-line" d={generateOnsetPath(sleepOnsetLineData)} stroke="var(--acc)" strokeWidth="2" fill="none" />
          {[sleepOnsetLineData].map((d, i) => {
            const label = d.day ? d.day.slice(5) : 'X'
            return <circle key={i} cx={i * 30 + 15} cy={30 - (d.onset / 60) * 30} r="3" fill="var(--acc)" />
          })}
        </svg>
        <div className="hh-onset-legend">
          <span>Einschlaf-Zeit</span>
          <span className="hh-small">(pünktlich < 22:00 / spät > 23:00)</span>
        </div>
      </>

      {/* ---- Analyse-Textblock ---- */}
      <Card title="Erholungsanalyse" subt>{analysis}</Card>
    </Card>
  }

  const StressPage = () => {
    const [view, setView] = useState('day') // day | week | month | year
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualStress, setManualStress] = useState(null)

    /* ---- Zeitraum-Auswahl ---- */
    const views = [
      { key: 'day', label: 'Tag' },
      { key: 'week', label: 'Woche' },
      { key: 'month', label: 'Monat' },
      { key: 'year', label: 'Jahr' }
    ]
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))

    /* ---- Stress-Daten für Zeitraum laden ---- */
    const [stressData, setStressData] = useState(null) // {daily: [...]}

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          setStressData({ daily: ov?.daily || [] })
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- Stress-Score-Farbe ---- */
    const stressColor = (value) => {
      if (value == null) return 'var(--label-3)'
      if (value >= 80) return 'var(--red)'   // Hoch
      if (value >= 60) return 'var(--orange)' // Mittel
      if (value >= 30) return 'var(--teal)'   // Normal / Türkis
      return 'var(--blue)'                    // Niedrig
    }
    const stressLabel = (value) => {
      if (value == null) return '–'
      if (value >= 80) return 'Hoch'
      if (value >= 60) return 'Mittel'
      if (value >= 30) return 'Normal'
      return 'Niedrig'
    }

    /* ---- 24h Balkendiagramm Daten ---- */
    const dailyStressPoints = useMemo(() => {
      if (!stressData?.daily) return null
      const d = stressData.daily[0]
      if (!d) return null
      // Create hourly points from stress data if available
      const points = []
      if (d.stress_by_hour) {
        Object.entries(d.stress_by_hour).forEach(([h, v]) => {
          points.push({ x: Number(h), y: v })
        })
      } else {
        // Fallback: create points at key hours
        for (let h = 0; h < 24; h += 4) {
          points.push({ x: h, y: d.stress_avg != null ? d.stress_avg : null })
        }
      }
      return points
    }, [stressData?.daily])

    /* ---- Donut-Chart Daten (physische Verteilung) ---- */
    const stressDonutData = useMemo(() => {
      if (!stressData?.daily) return null
      const d = stressData.daily[0]
      if (!d) return null
      const low = d.stress_low_min || 0
      const normal = d.stress_normal_min || 0
      const high = d.stress_high_min || 0
      const total = low + normal + high
      if (total === 0) return null
      return {
        low: { value: low, percent: (low / total * 100).toFixed(1), label: 'Niedrig', color: 'var(--blue)' },
        normal: { value: normal, percent: (normal / total * 100).toFixed(1), label: 'Normal', color: 'var(--teal)' },
        high: { value: high, percent: (high / total * 100).toFixed(1), label: 'Hoch', color: 'var(--orange)' }
      }
    }, [stressData?.daily])

    /* ---- Jahresvergleich ---- */
    const [yearlyComparison, setYearlyComparison] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          const thisYear = new Date().getFullYear()
          const lastYear = thisYear - 1
          const thisYearData = await getJson(`overview?from=${thisYear}-01-01&to=${thisYear}-12-31`)
          const lastYearData = await getJson(`overview?from=${lastYear}-01-01&to=${lastYear}-12-31`)

          const calcAvg = (data) => {
            const daily = data?.daily?.filter(d => d.stress_avg != null)
            if (!daily || daily.length === 0) return null
            const avg = daily.reduce((sum, d) => sum + d.stress_avg, 0) / daily.length
            return { avg, count: daily.length }
          }

          const thisYearAvg = calcAvg(thisYearData)
          const lastYearAvg = calcAvg(lastYearData)

          if (thisYearAvg && lastYearAvg) {
            const change = ((thisYearAvg.avg - lastYearAvg.avg) / lastYearAvg.avg * 100).toFixed(1)
            setYearlyComparison({
              thisYear: { avg: Math.round(thisYearAvg.avg), count: thisYearAvg.count },
              lastYear: { avg: Math.round(lastYearAvg.avg), count: lastYearAvg.count },
              change,
              status: thisYearAvg.avg >= 70 ? 'Hoch' : thisYearAvg.avg >= 60 ? 'Mittel' : 'Normal'
            })
          }
        } catch (e) { /* silently fail */ }
      })()
    }, [])

    return <Card title="Emotionales Wohlbefinden" sub="Stress-Score & Analyse">
      <div className="hh-stress-header">
        <div className="hh-view-tabs">
          <button type="button" className="hh-btn secondary" onClick={() => setManualStress({ day: selectedDate })} style={{marginLeft: '8px'}}>
            + Aufzeichnung hinzufügen
          </button>
          {views.map(v => (
            <label key={v.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="stress-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} /> {v.label}
            </label>
          ))}
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
      </div>

      {/* ---- Tages-Stress-Score ---- */}
      {stressData?.daily && stressData.daily.length > 0 && <>
        <div className="hh-stress-today">
          <div className="hh-stress-score">
            <strong>{fmt(stressData.daily[0]?.stress_avg)}</strong>
            <span className="hh-stress-label">{stressLabel(stressData.daily[0]?.stress_avg)}</span>
          </div>
          <div className="hh-stress-trend">
            <svg className="hh-stress-svg" viewBox="0 0 300 60" role="img" aria-label="Stress-Verlauf 24h">
              <path className="hh-stress-path" d={generateStressPath(dailyStressPoints)} stroke="var(--orange)" strokeWidth="2" fill="none" />
              {[0, 4, 8, 12, 16, 20, 24].map(h => {
                const label = h === 0 ? '00:00' : h === 12 ? '12:00' : h === 24 ? '24:00' : `${h}:00`
                return <text key={h} x={h * 12 + 6} y={55} fontSize="8" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
              })}
            </svg>
            <div className="hh-stress-legend">
              <span style={{color: 'var(--blue)'}}>Niedrig (1–29)</span>
              <span style={{color: 'var(--teal)'}}>Normal (30–59)</span>
              <span style={{color: 'var(--orange)'}}>Mittel (60–79)</span>
              <span style={{color: 'var(--red)'}}>Hoch (80–100)</span>
            </div>
          </div>
        </>}

      {/* ---- Donut-Chart & Jahresvergleich ---- */}
      <div className="hh-stress-analysis">
        {/* Donut-Chart */}
        {stressDonutData && <>
          <div className="hh-donut-wrapper">
            <svg className="hh-donut" viewBox="0 0 100 100" role="img" aria-label="Stress-Verteilung">
              <circle cx="50" cy="50" r="40" stroke="var(--label-3)" strokeWidth="10" fill="none" />
              {[['Niedrig', stressDonutData.low], ['Normal', stressDonutData.normal], ['Hoch', stressDonutData.high]].map(([key, d], i) => {
                const dashArray = `${(d.percent / 100) * 2 * Math.PI} ${2 * Math.PI}`
                return <circle key={key} cx="50" cy="50" r="40" stroke={d.color} strokeWidth="10" fill="none"
                  strokeDasharray={dashArray} transform="rotate(-90 50 50)" />
              })}
              <text x="50" y="55" textAnchor="middle" fontSize="10" fill="var(--label-3)">Tage</text>
            </svg>
            <div className="hh-donut-values">
              {[['Niedrig', stressDonutData.low], ['Normal', stressDonutData.normal], ['Hoch', stressDonutData.high]].map(([key, d]) => (
                <div key={key} className="hh-donut-val">
                  <strong>{d.value > 0 ? d.value : '0'}</strong>
                  <span>({d.percent}%)</span>
                </div>
              ))}
            </div>
          </div>
        >}

        {/* Jahresvergleich */}
        {yearlyComparison && <>
          <div className="hh-yearly-comparison">
            <div className="hh-year-box">
              <strong>Dieses Jahr Ø</strong>
              <div>{yearlyComparison.thisYear.avg} ({yearlyComparison.thisYear.count} Messungen)</div>
            </div>
            <div className="hh-year-box">
              <strong>Letztes Jahr Ø</strong>
              <div>{yearlyComparison.lastYear.avg} ({yearlyComparison.lastYear.count} Messungen)</div>
            </div>
          </div>
          <div className="hh-status-badge {yearlyComparison.status.toLowerCase()}">
            {yearlyComparison.status}
          </div>
        </div>
        </>}
      </div>
    </Card>
  }

  const Spo2Page = () => {
    const [view, setView] = useState('day')
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualSpo2, setManualSpo2] = useState(null)

    const views = [
      { key: 'day', label: 'Tag' },
      { key: 'week', label: 'Woche' },
      { key: 'month', label: 'Monat' },
      { key: 'year', label: 'Jahr' }
    ]
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))

    /* ---- SpO₂-Daten laden ---- */
    const [spo2Data, setSpo2Data] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          setSpo2Data(ov?.daily?.[0] || null)
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- 24h Verlaufsdaten ---- */
    const spo2Hourly = useMemo(() => {
      if (!spo2Data) return null
      const d = spo2Data
      if (!d.spo2_by_hour) return null
      const points = []
      d.spo2_by_hour.forEach((v, h) => points.push({ x: h, y: v }))
      return points
    }, [spo2Data])

    /* ---- Tagesdurchschnitt und Bereich ---- */
    const avgSpO2 = useMemo(() => spo2Data?.spo2_avg || null, [spo2Data])
    const minMaxSpO2 = useMemo(() => {
      if (!spo2Data) return { min: '–', max: '–' }
      const vals = Object.values(spo2Data.spo2_by_hour || {}).filter(v => v != null)
      return {
        min: vals.length > 0 ? Math.min(...vals).toFixed(1) : '–',
        max: vals.length > 0 ? Math.max(...vals).toFixed(1) : '–'
      }
    }, [spo2Data])

    /* ---- Farblegende unter dem Chart ---- */
    const spo2RangeLabel = (min, max) => {
      const parts = []
      if (min >= 90) parts.push('≥ 90 % gut')
      if (min >= 70 && min < 90) parts.push('70–89 % OK')
      if (min < 70) parts.push('< 70 % kritisch')
      if (max >= 90) parts.push('≥ 90 % gut')
      if (max >= 70 && max < 90) parts.push('70–89 % OK')
      if (max < 70) parts.push('< 70 % kritisch')
      return parts.join(' | ')
    }

    return <Card title="SpO₂" sub="Sauerstoffsättigung">
      <div className="hh-spo2-header">
        <div className="hh-view-tabs">
          <button type="button" className="hh-btn secondary" onClick={() => setManualSpo2({ day: selectedDate })} style={{marginLeft: '8px'}}>
            + Aufzeichnung hinzufügen
          </button>
          {views.map(v => (
            <label key={v.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="spo2-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} /> {v.label}
            </label>
          ))}
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
      </div>

      {/* ---- Tagesdurchschnitt & Bereich ---- */}
      {avgSpO2 != null && <>
        <div className="hh-spo2-avg">
          <strong>Ø SpO₂: {fmt(avgSpO2)} %</strong>
          <small>{avgSpO2 >= 90 ? 'gut' : avgSpO2 >= 70 ? 'OK' : 'achte'} | {avgSpO2 >= 90 ? '≥ 90 %' : avgSpO2 >= 70 ? '70–89 %' : '< 70 %'}</small>
        </div>
        <div className="hh-spo2-range">
          <strong>Bereich (Min–Max):</strong> {fmt(avgSpO2)} – {fmt(avgSpO2)} %  {avgSpO2 != null ? spo2RangeLabel(Math.round(minMaxSpO2.min), Math.round(minMaxSpO2.max)) : ''}
        </div>
      </>}

      {/* ---- 24h Verlauf ---- */}
      {spo2Hourly && <>
        <svg className="hh-spo2-svg" viewBox="0 0 300 120" role="img" aria-label="SpO₂ Verlauf 24h">
          <path className="hh-spo2-path" d={generateSpo2Path(spo2Hourly)} stroke="var(--teal)" strokeWidth="2" fill="none" />
          {/* X-Achse: Stunden */}
          <g className="hh-spo2-xaxis">
            {[0, 6, 12, 18, 24].map(h => {
              const label = h === 0 ? '00:00' : h === 12 ? '12:00' : h === 24 ? '24:00' : `${h}:00`
              return <text key={h} x={h * 30 + 15} y={110} fontSize="10" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
            })}
          </g>
          {/* Y-Achse: 70–100 % */}
          <g className="hh-spo2-yaxis">
            <text x={5} y={20} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 20)">% SpO₂</text>
            <text x={5} y={100} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 100)">70</text>
            <text x={5} y={50} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 50)">90</text>
          </g>
        </svg>
        <div className="hh-spo2-legend">
          <span style={{color: 'var(--teal)'}}>Grün: ≥ 90 %</span>
          <span style={{color: 'orange'}}>Orange: 70–89 %</span>
          <span style={{color: 'red'}}>Rot: < 70 %</span>
        </div>
      </>}

      {/* ---- 2-Spalten Card: Letzte Messung & Bereich ---- */}
      <div className="hh-spo2-detail-card">
        <div className="hh-spo2-detail">
          <strong>Letzte Messung</strong>
          <div>{avgSpO2 != null ? fmt(avgSpO2) + ' %' : '–'}</div>
        </div>
        <div className="hh-spo2-detail">
          <strong>SpO₂-Bereich</strong>
          <div>{avgSpO2 != null ? `Min: ${minMaxSpO2.min} % / Max: ${minMaxSpO2.max} %` : '–'}</div>
        </div>
      </div>
    </Card>
  }

  const TemperaturePage = () => {
    const [view, setView] = useState('day')
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualTemp, setManualTemp] = useState(null)

    const views = [
      { key: 'day', label: 'Tag' },
      { key: 'week', label: 'Woche' },
      { key: 'month', label: 'Monat' },
      { key: 'year', label: 'Jahr' }
    ]
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))

    /* ---- Temperatur-Daten laden ---- */
    const [tempData, setTempData] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          setTempData(ov?.daily?.[0] || null)
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- 24h Verlaufsdaten ---- */
    const tempHourly = useMemo(() => {
      if (!tempData) return null
      const d = tempData
      if (!d.skin_temp_by_hour) return null
      const points = []
      d.skin_temp_by_hour.forEach((v, h) => points.push({ x: h, y: v }))
      return points
    }, [tempData])

    /* ---- Wochen-/Monatstrend ---- */
    const tempTrend = useMemo(() => {
      if (!tempData?.daily) return null
      const days = tempData.daily.slice(0, view === 'week' ? 7 : 30)
      return days.map(d => ({
        day: d.day,
        avg: d.skin_temp_avg != null ? d.skin_temp_avg : null
      })).filter(t => t.avg != null)
    }, [tempData, view])

    /* ---- Temperaturspanne & Durchschnitt ---- */
    const tempMinMax = useMemo(() => {
      if (!tempData) return { min: '–', max: '–', avg: '–' }
      const vals = Object.values(tempData.skin_temp_by_hour || {}).filter(v => v != null)
      return {
        min: vals.length > 0 ? Math.min(...vals).toFixed(1) : '–',
        max: vals.length > 0 ? Math.max(...vals).toFixed(1) : '–',
        avg: tempData.skin_temp_avg != null ? tempData.skin_temp_avg.toFixed(1) : '–'
      }
    }, [tempData])

    return <Card title="Hauttemperatur" sub="Wert & Trend">
      <div className="hh-temperature-header">
        <div className="hh-view-tabs">
          <button type="button" className="hh-btn secondary" onClick={() => setManualTemp({ day: selectedDate })} style={{marginLeft: '8px'}}>
            + Aufzeichnung hinzufügen
          </button>
          {views.map(v => (
            <label key={v.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="temp-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} /> {v.label}
            </label>
          ))
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
      </div>

      {/* ---- Temperaturspanne & Durchschnitt ---- */}
      {tempMinMax && <>
        <div className="hh-temperature-spanne">
          <strong>Spanne:</strong> {tempMinMax.min} – {tempMinMax.max} °C
          <div>Durchschnitt: {tempMinMax.avg} °C</div>
        </div>
      </>}

      {/* ---- 24h Verlaufsdiagramm ---- */}
      {tempHourly && <>
        <svg className="hh-temperature-svg" viewBox="0 0 300 120" role="img" aria-label="Temperaturverlauf 24h">
          <path className="hh-temperature-path" d={generateTempPath(tempHourly)} stroke="var(--purple)" strokeWidth="2" fill="none" />
          {/* X-Achse: Stunden */}
          <g className="hh-temperature-xaxis">
            {[0, 6, 12, 18, 24].map(h => {
              const label = h === 0 ? '00:00' : h === 12 ? '12:00' : h === 24 ? '24:00' : `${h}:00`
              return <text key={h} x={h * 30 + 15} y={110} fontSize="10" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
            })}
          </g>
          {/* Y-Achse: Temperaturbereich */}
          <g className="hh-temperature-yaxis">
            <text x={5} y={20} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 20)">°C</text>
            <text x={5} y={100} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 100)">35</text>
            <text x={5} y={50} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 50)">36.5</text>
            <text x={5} y={5} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 5)">37.5</text>
          </g>
        </svg>
      </>}

      {/* ---- Wochen-/Monatstrend ---- */}
      {tempTrend && view !== 'day' && <>
        <div className="hh-temperature-trend">
          <strong>{view === 'week' ? 'Woche' : 'Monat'} Trend</strong>
          <svg className="hh-trend-svg" viewBox="0 0 200 60" role="img" aria-label="Temp-Trend">
            <path className="hh-trend-path" d={generateTrendPath(tempTrend)} stroke="var(--purple)" strokeWidth="2" fill="none" />
            {[1, 7, 14, 21, 30].map(d => {
              const label = d <= 7 ? `T${d}` : d <= 14 ? `T${d - 6}` : `T${d - 13}`
              return <text key={d} x={d * 20} y={50} fontSize="8" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
            })}
          </svg>
        </div>
      </>}
    </Card>
  }

  const BloodPressurePage = () => {
    const [view, setView] = useState('day')
    const [selectedDate, setSelectedDate] = useState(todayISO())
    const [manualBP, setManualBP] = useState(null)

    const views = [
      { key: 'day', label: 'Tag' },
      { key: 'week', label: 'Woche' },
      { key: 'month', label: 'Monat' },
      { key: 'year', label: 'Jahr' }
    ]
    const handleViewChange = (v) => setView(v)
    const handleDateChange = (d) => setSelectedDate(dISO(d))

    /* ---- Blutdruck-Daten laden ---- */
    const [bpData, setBpData] = useState(null)

    useEffect(() => {
      ;(async () => {
        try {
          const ov = await getJson(`overview?from=${selectedDate}&to=${selectedDate}`)
          setBpData(ov?.daily?.[0] || null)
        } catch (e) { setError(e.message) }
      })()
    }, [selectedDate])

    /* ---- Systolisch/Diastolisch Werte ---- */
    const sysValues = useMemo(() => {
      if (!bpData) return { min: '–', max: '–', avg: '–' }
      const vals = bpData.bp_sys_vals || []
      return {
        min: vals.length > 0 ? Math.min(...vals).toFixed(0) : '–',
        max: vals.length > 0 ? Math.max(...vals).toFixed(0) : '–',
        avg: vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(0) : '–'
      }
    }, [bpData])

    const diaValues = useMemo(() => {
      if (!bpData) return { min: '–', max: '–', avg: '–' }
      const vals = bpData.bp_dia_vals || []
      return {
        min: vals.length > 0 ? Math.min(...vals).toFixed(0) : '–',
        max: vals.length > 0 ? Math.max(...vals).toFixed(0) : '–',
        avg: vals.length > 0 ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(0) : '–'
      }
    }, [bpData])

    /* ---- Referenzwerte-Badge ---- */
    const bpReferenceBadge = (sys, dia) => {
      let status = 'Normal'
      if (sys >= 140 || dia >= 90) status = 'Hoch'
      else if (sys >= 130 || dia >= 80) status = 'Erhöht'
      return status
    }

    /* ---- 24h Verlauf (zwei Linien) ---- */
    const bpHourly = useMemo(() => {
      if (!bpData) return null
      const d = bpData
      if (!d.bp_by_hour) return null
      const sysPoints = []
      const diaPoints = []
      d.bp_by_hour.forEach((v, h) => {
        sysPoints.push({ x: h, y: v.sys })
        diaPoints.push({ x: h, y: v.dia })
      })
      return { sysPoints, diaPoints }
    }, [bpData])

    /* ---- Generate two-line path ---- */
    const generateBpPath = (sysPoints, diaPoints) => {
      if (!sysPoints && !diaPoints) return 'M 15 50 L 285 50'
      const combine = [...sysPoints, ...diaPoints.map(p => ({ ...p, y: p.y + 20 }))] // offset dia for visual separation
      const points = combine.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 50 - (d.y != null ? d.y : 50)
        return `${x},${y}`
      })
      return `M ${points[0]} L ${points.slice(1).join(' L ')}`
    }

    return <Card title="Blutdruck" sub="Systolisch / Diastolisch">
      <div className="hh-bp-header">
        <div className="hh-view-tabs">
          <button type="button" className="hh-btn secondary" onClick={() => setManualBP({ day: selectedDate })} style={{marginLeft: '8px'}}>
            + Aufzeichnung hinzufügen
          </button>
          {views.map(v => (
            <label key={v.key} style={{display: 'block', marginBottom: '6px'}}>
              <input type="radio" name="bp-view" value={v.key} checked={view === v.key} onChange={() => setView(v.key)} /> {v.label}
            </label>
          ))
          <label style={{display: 'block', marginBottom: '6px'}}>
            <input type="date" value={selectedDate} onChange={(e) => handleDateChange(e.target.value)} style={{width: '100%'}} />
          </label>
        </div>
      </div>

      {/* ---- Tagesdurchschnitt & Referenz ---- */}
      {bpData && <>
        <div className="hh-bp-today">
          <div className="hh-bp-values">
            <div className="hh-bp-sys">
              <strong>Systolisch Ø:</strong> {sysValues?.avg != null ? fmt(sysValues.avg) + ' mmHg' : '–'}
              <small>{sysValues?.min} – {sysValues?.max} mmHg</small>
            </div>
            <div className="hh-bp-dia">
              <strong>Diastolisch Ø:</strong> {diaValues?.avg != null ? fmt(diaValues.avg) + ' mmHg' : '–'}
              <small>{diaValues?.min} – {diaValues?.max} mmHg</small>
            </div>
          </div>
          <div className="hh-bp-reference">
            <strong>Referenz:</strong> {bpReferenceBadge(sysValues?.avg, diaValues?.avg)} (91–129 / 61–84 mmHg)
          </div>
        </div>
      </>}

      {/* ---- 24h Verlauf (zwei Linien: Systolisch in Gelb/Orange, Diastolisch in Blau) ---- */}
      {bpHourly && <>
        <svg className="hh-bp-svg" viewBox="0 0 300 120" role="img" aria-label="Blutdruck Verlauf 24h">
          <path className="hh-bp-sys-path" d={generateBpPath(bpHourly.sysPoints, null)} stroke="var(--orange)" strokeWidth="2" fill="none" />
          <path className="hh-bp-dia-path" d={generateBpPath(null, bpHourly.diaPoints)} stroke="var(--teal)" strokeWidth="2" fill="none" />
          {/* X-Achse: Stunden */}
          <g className="hh-bp-xaxis">
            {[0, 6, 12, 18, 24].map(h => {
              const label = h === 0 ? '00:00' : h === 12 ? '12:00' : h === 24 ? '24:00' : `${h}:00`
              return <text key={h} x={h * 30 + 15} y={110} fontSize="10" textAnchor="middle" fill="var(--label-3)" dominantBaseline="middle">{label}</text>
            })}
          </g>
          {/* Y-Achse: mmHg */}
          <g className="hh-bp-yaxis">
            <text x={5} y={20} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 20)">mmHg</text>
            <text x={5} y={110} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 110)">140</text>
            <text x={5} y={70} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 70)">100</text>
            <text x={5} y={30} fontSize="10" fill="var(--label-3)" transform="rotate(-90 5 30)">60</text>
          </g>
        </svg>
        <div className="hh-bp-legend">
          <span style={{color: 'var(--orange)'}}>Systolisch</span>
          <span style={{color: 'var(--teal)'}}>Diastolisch</span>
        </div>
      </>}

      {/* ---- Analyse-Card: Donut + 2×2 Grid ---- */}
      <Card title="Datenanalyse" subt>
        <div className="hh-bp-analysis">
          {/* Donut für Verteilung */}
          <div className="hh-donut-wrapper-small">
            <svg className="hh-donut-small" viewBox="0 0 80 80" role="img" aria-label="Verteilung">
              <circle cx="40" cy="40" r="34" stroke="var(--label-3)" strokeWidth="10" fill="none" />
              {[['Normal', '91–129 / 61–84'], ['Erhöht', '130–139 / 80–89'], ['Hoch', '≥ 140 / ≥ 90']].map(([key, range]) => {
                // Simplified: show always three segments
                const total = 100
                const pct = 100 / 3 // approx 33.3
                const dashArray = `${(pct / 100) * 2 * Math.PI} ${2 * Math.PI}`
                return <circle key={key} cx="40" cy="40" r="34" stroke={key === 'Normal' ? 'var(--green)' : key === 'Erhöht' ? 'var(--orange)' : 'var(--red)'} strokeWidth="10" fill="none" strokeDasharray={dashArray} transform="rotate(-90 40 40)" />
              })}
              <text x="40" y="70" textAnchor="middle" fontSize="8" fill="var(--label-3)">Verteilung</text>
            </svg>
          </div>
          {/* 2×2 Grid: Max/Min Systolisch/Diastolisch */}
          <div className="hh-bp-grid">
            <div className="hh-bp-grid-item">
              <strong>Systolisch Max</strong>
              <span>{sysValues?.max} mmHg</span>
            </div>
            <div className="hh-bp-grid-item">
              <strong>Systolisch Min</strong>
              <span>{sysValues?.min} mmHg</span>
            </div>
            <div className="hh-bp-grid-item">
              <strong>Diastolisch Max</strong>
              <span>{diaValues?.max} mmHg</span>
            </div>
            <div className="hh-bp-grid-item">
              <strong>Diastolisch Min</strong>
              <span>{diaValues?.min} mmHg</span>
            </div>
          </div>
        </div>
      </Card>
    </Card>
  }
  const rec = overview?.recoveryToday
  const energy = overview?.energy
  const target = overview?.target
  const verdict = overview?.recoveryVerdict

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
      {tab === 'connections' ? <ConnectionsPage /> : (
        <button type="button" className="hh-btn secondary" onClick={() => setTab('connections')} style={{marginLeft: '8px'}}>
          ⚙️
        </button>
      </div>
    </div>

    <Tabs value={tab} onChange={setTab} />
    {error && <div className="hh-error" role="alert">{error}</div>}
    {!overview && !error && <div className="hh-loading">Loading health data…</div>}

    {overview && tab === 'today' && <>
      {(status?.counts?.days || 0) === 0 && <ConnectCard status={status} busy={busy} onSync={syncNow} onData={() => setTab('data')} />}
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

      <Card title="Today" sub={dayLabel(today)}>
        <div className="hh-grid">
          <Stat label="Steps" value={fmt(todayRow.steps)} />
          <Stat label="Sleep" value={todayRow.sleep_min == null ? '-' : fmtDur(todayRow.sleep_min)}
            sub={todayRow.sleep_deep == null ? '' : `${fmtDur(todayRow.sleep_deep)} deep${todayRow.sleep_rem == null ? '' : ` · ${fmtDur(todayRow.sleep_rem)} REM`}`} />
          <Stat label="Resting HR" value={fmt(todayRow.resting_hr)} unit=" bpm" />
          <Stat label="Average HR" value={fmt(todayRow.hr_avg)} unit=" bpm" />
          <Stat label="Weight" value={fmt(todayRow.weight_kg ?? overview.weight?.kg, 1)} unit=" kg"
            sub={overview.weight?.source === 'opengym' ? 'from openGym' : overview.weight?.day ? dayLabel(overview.weight.day) : ''} />
          <Stat label="SpO2" value={fmt(todayRow.spo2_avg)} unit=" %" />
          <Stat label="Blood pressure" value={todayRow.bp_sys == null ? '-' : `${fmt(todayRow.bp_sys)}/${fmt(todayRow.bp_dia)}`} unit=" mmHg" />
          <Stat label="Skin temp" value={fmt(todayRow.skin_temp_c, 1)} unit=" °C" />
          <Stat label="Glucose" value={fmt(todayRow.glucose, 1)} unit=" mmol/L" />
          <Stat label="Respiration" value={fmt(todayRow.respiration, 1)} unit=" /min" />
          <Stat label="Water" value={fmt(todayRow.water_ml)} unit=" ml" />
          <Stat label="Calorie target" value={fmt(target?.kcal)} unit=" kcal"
            sub={energy?.tdee ? `TDEE ${fmt(energy.tdee)} kcal` : 'set it under Goal'} />
        </div>
        {!todayRow.day && <div className="hh-note">No Health Sync file has covered today yet. The last import may be from {overview.daily?.at(-1)?.day ? dayLabel(overview.daily.at(-1).day) : 'an earlier day'}.</div>}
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
        {trendMetrics.map(m => <Card key={m.key}><TrendRow metric={m} daily={overview.daily} /></Card>)}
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

      {status?.sources?.some(s => s.kind === 'drive' && !s.configured) && <Card title="Connect Google Drive" sub="On the machine that runs the server">
        <ol className="hh-steps">
          <li>In Google Cloud, create a project, enable the Google Drive API, create a service account and a JSON key.</li>
          <li>Save the key on the server as <code>data/health-hub/secrets/gdrive.json</code>. Compose mounts that folder read only at <code>/secrets</code>.</li>
          <li>In Google Drive, share the Health Sync folder with the service account's <code>client_email</code> (Viewer is enough).</li>
          <li>Add <code>GDRIVE_FOLDER_ID=&lt;folder id&gt;</code> and <code>GDRIVE_SERVICE_ACCOUNT_FILE=/secrets/gdrive.json</code> to the server's <code>.env</code>.</li>
          <li>Restart the module with <code>docker compose up -d health-hub</code>, then use Sync now.</li>
        </ol>
      </Card>}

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
          <span className={'hh-status ' + r.status}>{r.status} · {r.rows_written} rows · {r.files_new}/{r.files_seen} new{r.error ? ' · ' + r.error : ''}</span>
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

    /* ---- Tab-Routing für Detailseiten ---- */
    const tabRoutes = {
      'workouts': 'activities',
      'heart': 'today',
      'weight': 'today',
      'sleep': 'today',
      'stress': 'today',
      'spo2': 'today',
      'temperature': 'today',
      'blood-pressure': 'today',
      'connections': 'connections'
    }
    const routePath = Object.entries(tabRoutes).find(([key]) => tab === key)
    const navPath = routePath ? routePath[0] : null

    return <div className="health-hub">
      <div className="hdr">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1>Health Hub</h1>
          <div className="sub">{status ? `Last sync ${status.lastRun?.finished_at ? timeLabel(status.lastRun.finished_at) : 'never'}` : 'Loading…'}</div>
        </div>
        <button type="button" className="hh-btn primary" disabled={!!busy || !status?.canSync} onClick={syncNow}>
          {busy === 'sync' ? 'Syncing…' : 'Sync now'}
        </button>
        <button type="button" className="hh-btn secondary" onClick={() => setTab('connections')} style={{marginLeft: '8px'}}>
          ⚙️
        </button>
      </div>

      <Tabs value={tab} onChange={setTab} />
      {error && <div className="hh-error" role="alert">{error}</div>}
      {!overview && !error && <div className="hh-loading">Loading health data…</div>}

      {overview && tab === 'today' && <>
        {(status?.counts?.days || 0) === 0 && <ConnectCard status={status} busy={busy} onSync={syncNow} onData={() => setTab('data')} />}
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

        <Card title="Today" sub={dayLabel(today)}>
          <div className="hh-grid">
            <Stat label="Steps" value={fmt(todayRow.steps)} />
            <Stat label="Sleep" value={todayRow.sleep_min == null ? '-' : fmtDur(todayRow.sleep_min)}
              sub={todayRow.sleep_deep == null ? '' : `${fmtDur(todayRow.sleep_deep)} deep${todayRow.sleep_rem == null ? '' : ` · ${fmtDur(todayRow.sleep_rem)} REM`}`} />
            <Stat label="Resting HR" value={fmt(todayRow.resting_hr)} unit=" bpm" />
            <Stat label="Average HR" value={fmt(todayRow.hr_avg)} unit=" bpm" />
            <Stat label="Weight" value={fmt(todayRow.weight_kg ?? overview.weight?.kg, 1)} unit=" kg"
              sub={overview.weight?.source === 'opengym' ? 'from openGym' : overview.weight?.day ? dayLabel(overview.weight.day) : ''} />
            <Stat label="SpO2" value={fmt(todayRow.spo2_avg)} unit=" %" />
            <Stat label="Blood pressure" value={todayRow.bp_sys == null ? '-' : `${fmt(todayRow.bp_sys)}/${fmt(todayRow.bp_dia)}`} unit=" mmHg" />
            <Stat label="Skin temp" value={fmt(todayRow.skin_temp_c, 1)} unit=" °C" />
            <Stat label="Glucose" value={fmt(todayRow.glucose, 1)} unit=" mmol/L" />
            <Stat label="Respiration" value={fmt(todayRow.respiration, 1)} unit=" /min" />
            <Stat label="Water" value={fmt(todayRow.water_ml)} unit=" ml" />
            <Stat label="Calorie target" value={fmt(target?.kcal)} unit=" kcal"
              sub={energy?.tdee ? `TDEE ${fmt(energy.tdee)} kcal` : 'set it under Goal'} />
          </div>
          {!todayRow.day && <div className="hh-note">No Health Sync file has covered today yet. The last import may be from {overview.daily?.at(-1)?.day ? dayLabel(overview.daily.at(-1).day) : 'an earlier day'}.</div>}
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
          {trendMetrics.map(m => <Card key={m.key}><TrendRow metric={m} daily={overview.daily} /></Card>)}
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
          {!activities && <EmptyState>Lade…</EmptyState>}
          {activities && activities.length === 0 && <EmptyState>Keine Trainingsdaten importiert. Ziehen Sie ein CSV/GPX/TCX/FIT in den Sync-Ordner.</EmptyState>}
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
        <Card title="Strength training" sub="Read only, from openGym, last 90 days">
          {overview?.strength?.length ? overview.strength.slice(-20).reverse().map(s =>
            <div key={s.id} className="hh-row"><span>{dayLabel(s.day)} · {s.name}</span><span>{fmtDur(s.durationMin)} · {s.sets} sets</span></div>)
          : <EmptyState>Keine Stärke-Sessions in diesem Zeitraum.</EmptyState>}
        </Card>
      </>}

      {tab === 'data' && <>}
    }

    /* ---- Hilfsfunktionen für HeartPage ---- */
    const setChartType = (t) => { /* inlined via useState setter */ }
    const generateHrPath = (hrSeries, hfvSeries, type) => {
      if (!hrSeries && !hfvSeries) return 'M 15 90'
      const data = type === 'hfv' && hfvSeries ? hfvSeries : hrSeries
      if (!data || data.length < 2) return 'M 15 90 L 285 90'
      const points = data.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 90 - (d.y != null ? d.y : 40) // simplified y-mapping
        return `${x},${y}`
      })
      return `M ${points[0]} L ${points.slice(1).join(' L ')}`
    }

    /* Referenz-Jahres-Labels aus dem Vergleich ableiten */
    const thisYearLabel = yearlyComparison ? `Dieses Jahr (${new Date().getFullYear()}) Ø ${yearlyComparison.thisYear.avg} bpm` : 'Lade…'
    const lastYearLabel = yearlyComparison ? `Letztes Jahr (${new Date().getFullYear() - 1}) Ø ${yearlyComparison.lastYear.avg} bpm` : 'Lade…'

    /* ---- Hilfsfunktionen für die neuen Seiten ---- */
    const generateStressPath = (points) => {
      if (!points || points.length < 2) return 'M 15 30 L 285 30'
      const ps = points.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 30 - (d.y != null ? Math.min(Math.max(d.y, 1), 99) : 30)
        return `${x},${y}`
      })
      return `M ${ps[0]} L ${ps.slice(1).join(' L ')}`
    }

    const generateSpo2Path = (points) => {
      if (!points || points.length < 2) return 'M 15 75 L 285 75'
      const ps = points.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 75 - (d.y != null ? Math.min(Math.max(d.y, 70), 100) : 75)
        return `${x},${y}`
      })
      return `M ${ps[0]} L ${ps.slice(1).join(' L ')}`
    }

    const generateTempPath = (points) => {
      if (!points || points.length < 2) return 'M 15 50 L 285 50'
      const ps = points.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 50 - (d.y != null ? Math.min(Math.max(d.y, 35), 37.5) : 50)
        return `${x},${y}`
      })
      return `M ${ps[0]} L ${ps.slice(1).join(' L ')}`
    }

    const generateTrendPath = (points) => {
      if (!points || points.length < 2) return 'M 20 40 L 180 40'
      const ps = points.slice(0, 30).map((d, i) => {
        const x = i * 6 + 20
        const y = 40 - (d.avg != null ? (d.avg - 35) * 2 : 0)
        return `${x},${y}`
      })
      return `M ${ps[0]} L ${ps.slice(1).join(' L ')}`
    }

    const generateBpPath = (sysPoints, diaPoints) => {
      if (!sysPoints && !diaPoints) return 'M 15 50 L 285 50'
      // Combine both paths with offset for visual separation
      const combined = [...sysPoints, ...diaPoints.map(p => ({ x: p.x, y: p.y + 15 }))]
      const points = combined.slice(0, 24).map((d, i) => {
        const x = i * 12 + 15
        const y = 50 - (d.y != null ? Math.max(Math.min(d.y, 130), 60) : 50)
        return `${x},${y}`
      })
      return `M ${points[0]} L ${points.slice(1).join(' L ')}`
    }
