/* Medications & supplements (Step 3 chronicle, now also in Stay Fit under the
 * meals): name, kind, dose, duration (ongoing or a date range), frequency and
 * intake times — either day parts (Morgens/Mittags/Abends) or exact clock times,
 * kept in the one schedule string the server already stores. Today's checks are
 * ticked off per medication on this phone. Never part of any AI payload. */
import { useCallback, useEffect, useState } from 'react'
import { healthHubGet, healthHubSend } from '../../../frontend/src/lib/healthhub-api.js'
import { loadStayFitLocalFile, saveStayFitLocalFile } from './StayFit.jsx'
import { upsertMedication as upsertLocalMedication, tombstoneEntry as tombstoneLocal } from '../../../frontend/src/lib/stayfit-local.js'
import { isoOf } from '../../../frontend/src/lib/format.js'

function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}
const getJson = path => healthHubGet(path, { apiBase: apiBase() })
const sendJson = (path, method, body) => healthHubSend(path, method, body, { apiBase: apiBase() })
const dayLabel = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const Empty = ({ children }) => <div className="hh-empty">{children}</div>

const MED_KINDS = [
  ['standard', 'Standardmedikament'],
  ['supplement', 'Supplement'],
  ['important', 'Wichtiges Medikament'],
  ['once', 'Einmalig / Krankheitsmedikament']
]
const MED_FREQUENCIES = [
  ['1x', '1x täglich'], ['2x', '2x täglich'], ['3x', '3x täglich'], ['6x', '6x täglich'],
  ['daily', 'täglich'], ['weekly', 'wöchentlich'], ['monthly', 'monatlich'], ['as_needed', 'bei Bedarf']
]
const DAYPARTS = ['Morgens', 'Mittags', 'Abends']
const kindLabel = k => (MED_KINDS.find(([v]) => v === k) || [])[1] || (k ? k : 'Standardmedikament')
const freqLabel = f => (MED_FREQUENCIES.find(([v]) => v === f) || [])[1] || f

const parseSchedule = s => {
  const parts = String(s || '').split(',').map(x => x.trim()).filter(Boolean)
  if (parts.length && parts.every(p => /^\d{2}:\d{2}$/.test(p))) {
    return { timeMode: 'times', times: parts, dayparts: [], custom: '' }
  }
  return {
    timeMode: 'dayparts',
    dayparts: parts.filter(p => DAYPARTS.includes(p)),
    times: ['08:00'],
    custom: parts.filter(p => !DAYPARTS.includes(p)).join(', ')
  }
}

export default function MedicationsSection({ refreshKey }) {
  const [meds, setMeds] = useState(null)
  const [err, setErr] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [dose, setDose] = useState('')
  const [kind, setKind] = useState('standard')
  const [durationMode, setDurationMode] = useState('ongoing')
  const [startDay, setStartDay] = useState('')
  const [endDay, setEndDay] = useState('')
  const [frequency, setFrequency] = useState('1x')
  const [zeit, setZeit] = useState('Morgens') // a day part, or '__times__' for exact clock times
  const [timesText, setTimesText] = useState('08:00')
  const [customSchedule, setCustomSchedule] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [localMode, setLocalMode] = useState(false)
  const todayStr = isoOf(new Date())
  const [checks, setChecks] = useState(() => {
    try { return JSON.parse(localStorage.getItem(`hh_med_checks_${todayStr}`) || '{}') } catch { return {} }
  })
  const toggleCheck = key => {
    setChecks(prev => {
      const next = { ...prev, [key]: !prev[key] }
      try { localStorage.setItem(`hh_med_checks_${todayStr}`, JSON.stringify(next)) } catch { /* in-memory only */ }
      return next
    })
  }

  const toDisplay = m => ({ ...m, id: m.clientId || m.id, start_day: m.startDay ?? m.start_day ?? '', end_day: m.endDay ?? m.end_day ?? '' })
  const loadLocal = useCallback(async () => {
    const store = await loadStayFitLocalFile()
    const local = (store.medications || []).filter(m => !m.deletedAt)
      .sort((a, b) => (b.active !== false) - (a.active !== false) || String(a.name).localeCompare(String(b.name)))
    setMeds(local.map(toDisplay))
    setLocalMode(true)
    setErr('')
  }, [])
  const load = useCallback(async () => {
    try {
      setMeds((await getJson('medications')).medications || [])
      setErr(''); setLocalMode(false)
    } catch (e) {
      try { await loadLocal() } catch { setErr(e.message) }
    }
  }, [loadLocal])
  useEffect(() => { load() }, [load, refreshKey])

  const clearForm = () => {
    setName(''); setDose(''); setKind('standard'); setDurationMode('ongoing')
    setStartDay(''); setEndDay(''); setFrequency('1x'); setZeit('Morgens')
    setTimesText('08:00'); setCustomSchedule(''); setNotes(''); setEditingId(null); setShowForm(false)
  }
  const persistLocalMed = async fields => {
    const store = await loadStayFitLocalFile()
    await saveStayFitLocalFile(upsertLocalMedication(store, fields))
  }
  const composeSchedule = () => zeit === '__times__'
    ? timesText.split(',').map(t => t.trim()).filter(t => /^\d{2}:\d{2}$/.test(t)).join(', ')
    : [zeit, ...(customSchedule.trim() ? [customSchedule.trim()] : [])].join(', ')

  const submit = async () => {
    if (!name.trim()) { setErr('Bitte Medikamentennamen angeben.'); return }
    const ranged = durationMode === 'range'
    if (ranged && !startDay) { setErr('Bitte ein Von-Datum angeben oder „Auf Dauer“ wählen.'); return }
    if (ranged && endDay && endDay < startDay) { setErr('Das Bis-Datum liegt vor dem Von-Datum.'); return }
    const schedule = composeSchedule()
    if (zeit === '__times__' && !schedule) { setErr('Bitte mindestens eine Uhrzeit angeben, z. B. 08:00.'); return }
    setBusy(true); setErr('')
    const body = {
      name: name.trim(), kind, dose, schedule, frequency,
      startDay: ranged ? startDay : '', endDay: ranged ? endDay : '', notes, active: true
    }
    const localEdit = typeof editingId === 'string'
    try {
      if (localEdit) await persistLocalMed({ ...body, clientId: editingId })
      else if (editingId) await sendJson('medications/' + editingId, 'PUT', body)
      else await sendJson('medications', 'POST', body)
      clearForm()
      await load()
    } catch (e) {
      // Offline: keep the entry on this phone (the sync pushes it up later).
      try {
        await persistLocalMed({ ...body, clientId: localEdit ? editingId : undefined })
        clearForm()
        await loadLocal()
      } catch { setErr(e.message) }
    } finally { setBusy(false) }
  }
  const edit = m => {
    setEditingId(m.clientId || m.id); setName(m.name || ''); setDose(m.dose || '')
    setKind(m.kind || 'standard')
    const ranged = !!(m.startDay ?? m.start_day ?? '') || !!(m.endDay ?? m.end_day ?? '')
    setDurationMode(ranged ? 'range' : 'ongoing')
    setStartDay(m.startDay ?? m.start_day ?? ''); setEndDay(m.endDay ?? m.end_day ?? '')
    setFrequency(m.frequency || '1x')
    const parsed = parseSchedule(m.schedule)
    if (parsed.timeMode === 'times') { setZeit('__times__'); setTimesText(parsed.times.join(', ')); setCustomSchedule('') }
    else { setZeit(parsed.dayparts[0] || 'Morgens'); setTimesText('08:00'); setCustomSchedule(parsed.custom) }
    setNotes(m.notes || '')
    setShowForm(true)
    setErr('')
  }
  const del = async m => {
    try {
      if (typeof m.id !== 'string') await sendJson('medications/' + m.id, 'DELETE', {})
      else throw new Error('local entry')
      if (editingId === m.id || editingId === m.clientId) clearForm()
      await load()
    } catch (e) {
      try {
        const store = await loadStayFitLocalFile()
        const key = m.clientId || `srv-${m.id}`
        await saveStayFitLocalFile(tombstoneLocal(store, 'medications', key, Date.now(), { name: m.name || '' }))
        if (editingId === m.id || editingId === m.clientId) clearForm()
        await loadLocal()
      } catch { setErr(e.message) }
    }
  }

  return <div className="hh-card hh-meds">
    <div className="hh-card-head">
      <div className="hh-card-title"><h2>💊 Medikamente &amp; Supplements</h2>
        <div className="hh-sub">Deine Dauer- und Kurmedikation auf einen Blick</div></div>
      {!showForm && <div className="hh-card-right">
        <button type="button" className="hh-btn primary hh-entry-btn" onClick={() => setShowForm(true)}>+ Neu hinzufügen</button>
      </div>}
    </div>
    {err && <div className="hh-error small" role="alert">{err}</div>}
    {localMode && <div className="hh-note" role="status">Offline · lokale Handy-Daten, kein Server nötig — der Sync folgt automatisch.</div>}
    {meds && meds.length === 0 && <Empty>Keine Medikamente eingetragen.</Empty>}
    {meds && meds.map(m => {
      const key = String(m.clientId || m.id)
      const done = !!checks[key]
      return <div key={key} className="hh-row hh-medrow">
        <button type="button" className={'hh-medcheck' + (done ? ' on' : '')} aria-pressed={done}
          aria-label={`${m.name} heute ${done ? 'als nicht genommen markieren' : 'als genommen abhaken'}`}
          onClick={() => toggleCheck(key)}>{done ? '✓' : ''}</button>
        <span className="hh-medmain"><b>{m.name}</b>{m.dose ? ` ${m.dose}` : ''}
          <small className="hh-blocksub">{[kindLabel(m.kind), m.start_day || m.end_day ? `${m.start_day ? dayLabel(m.start_day) : ''}${m.start_day && m.end_day ? ' – ' : ''}${m.end_day ? dayLabel(m.end_day) : ''}` : 'Auf Dauer', freqLabel(m.frequency), m.active === false ? 'pausiert' : '', m.notes].filter(Boolean).join(' · ')}</small>
        </span>
        {m.schedule && <span className="hh-medbadge">{String(m.schedule).split(',')[0].trim()}</span>}
        <span>
          <button type="button" className="hh-link" onClick={() => edit(m)}>Bearbeiten</button>{' '}
          <button type="button" className="hh-link" onClick={() => del(m)}>Löschen</button>
        </span>
      </div>
    })}

    {showForm && <div className="hh-medform">
      <label className="hh-field"><span className="hh-sronly">Medikamentenname</span>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Medikamentenname" aria-label="Medikamentenname" />
      </label>
      <div className="hh-medform-grid">
        <label className="hh-field"><span className="hh-sronly">Art / Wichtigkeit</span>
          <select value={kind} onChange={e => setKind(e.target.value)} aria-label="Art / Wichtigkeit">
            {MED_KINDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label className="hh-field"><span className="hh-sronly">Dauer</span>
          <select value={durationMode} onChange={e => setDurationMode(e.target.value)} aria-label="Dauer">
            <option value="ongoing">Auf Dauer</option>
            <option value="range">Zeitraum (Von–Bis)</option>
          </select>
        </label>
        <label className="hh-field"><span className="hh-sronly">Häufigkeit</span>
          <select value={frequency} onChange={e => setFrequency(e.target.value)} aria-label="Häufigkeit">
            {MED_FREQUENCIES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
          </select>
        </label>
        <label className="hh-field"><span className="hh-sronly">Einnahmezeit</span>
          <select value={zeit} onChange={e => setZeit(e.target.value)} aria-label="Einnahmezeit">
            {DAYPARTS.map(p => <option key={p} value={p}>{p}</option>)}
            <option value="__times__">Genaue Uhrzeiten…</option>
          </select>
        </label>
      </div>
      {durationMode === 'range' && <label className="hh-field"><span className="hh-sronly">Zeitraum</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <input type="date" value={startDay} onChange={e => setStartDay(e.target.value)} aria-label="Von" />
          <input type="date" value={endDay} onChange={e => setEndDay(e.target.value)} aria-label="Bis" />
        </span>
      </label>}
      {zeit === '__times__' && <label className="hh-field"><span className="hh-sronly">Genaue Uhrzeiten</span>
        <input value={timesText} onChange={e => setTimesText(e.target.value)}
          placeholder="Oder genaue Uhrzeiten (z. B. 08:00, 14:00)" aria-label="Genaue Uhrzeiten" />
      </label>}
      {customSchedule && <label className="hh-field"><span className="hh-sronly">Sonstige Zeitangabe</span>
        <input value={customSchedule} onChange={e => setCustomSchedule(e.target.value)} placeholder="Sonstige Zeitangabe" aria-label="Sonstige Zeitangabe" />
      </label>}
      {dose && <label className="hh-field"><span className="hh-sronly">Dosis (optional)</span>
        <input value={dose} onChange={e => setDose(e.target.value)} placeholder="Dosis (optional)" aria-label="Dosis (optional)" />
      </label>}
      {notes && <label className="hh-field"><span className="hh-sronly">Notiz (optional)</span>
        <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="Notiz (optional)" aria-label="Notiz (optional)" />
      </label>}
      <button type="button" className="hh-btn primary hh-entry-btn hh-med-save" disabled={busy} onClick={submit}>
        {busy ? 'Wird gespeichert…' : editingId ? 'Änderungen speichern' : 'Speichern'}
      </button>
      <button type="button" className="hh-btn secondary" disabled={busy} onClick={clearForm}>Abbrechen</button>
    </div>}
  </div>
}
