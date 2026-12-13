/* ⏰ Tagesablauf & Kalender, one Konto section of the Health Hub.
 *
 * It writes two synced fields of the core document through the openGym store: `schedule` (the
 * work day, lib/dayflow.js) and `calendar` (the imported .ics events). Everything else on the
 * screen is derived: the training windows Plan and Home show, the step goal the Health Hub
 * keeps and the optional morning, midday and evening impulses, which this screen creates as
 * real Health Hub tasks so skipping one never touches the training streak.
 *
 * German labels on purpose: the Health Hub's own UI is German-only. */
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../../frontend/src/store/useStore.js'
import {
  normaliseSchedule, mobilityImpulses, stepGoalFor,
  parseIcs, addDaysIso, weekdayOf, scheduleTime, calendarWindowFor, calendarNote,
} from '../../../frontend/src/lib/dayflow.js'
import { planWindow } from '../../../frontend/src/lib/training-window.js'
import { autoMovesForWeek, applyAutoMoves, movesSummary } from '../../../frontend/src/lib/calendar-plan.js'
import { exportPlanIcs, GOOGLE_CALENDAR_IMPORT_URL, ICS_FILE_NAME } from '../../../frontend/src/lib/calendar-export.js'

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]
const DAY_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
const ACTIVITY = [
  { value: 'computer', label: 'Sitzend / Bildschirm', note: 'Büro, Schreibtisch, viel Sitzen' },
  { value: 'mixed', label: 'Gemischt', note: 'Stehen, Gehen und Sitzen im Wechsel' },
  { value: 'physical', label: 'Körperlich', note: 'Handwerk, Pflege, Lager, Baustelle' },
]
const EMPLOYMENT = [
  { value: 'none', label: 'Keine feste Arbeit', note: 'Ganzer Tag flexibel frei' },
  { value: 'work', label: 'Berufstätig', note: 'Feste Arbeitszeiten' },
]

const hhmm = v => scheduleTime(v)

function apiUrl(path) {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  const root = p.slice(0, p.lastIndexOf('/') + 1) || '/'
  return root.replace(/\/$/, '') + '/health-hub/api/' + path
}

const feedLink = token => (typeof location !== 'undefined' ? location.origin : '') +
  apiUrl('calendar/feed.ics') + '?token=' + encodeURIComponent(token)

async function getJson(path) {
  const res = await fetch(apiUrl(path), { credentials: 'include', headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
  return body
}

async function sendJson(path, method, body) {
  const res = await fetch(apiUrl(path), {
    method, credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body || {}),
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

function Card({ title, sub, right, children }) {
  return <section className="hh-card">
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

function Field({ label, children }) {
  return <label className="hh-field"><span>{label}</span>{children}</label>
}

function Segmented({ options, value, onChange, label }) {
  return <div className="hh-seg" role="group" aria-label={label}>
    {options.map(o => <button key={o.value} type="button" className={'hh-seg-btn' + (o.value === value ? ' on' : '')}
      onClick={() => onChange(o.value)}>{o.label}</button>)}
  </div>
}

const mergeEvents = (mine, incoming) => {
  const byId = new Map()
  for (const e of [...(mine || []), ...(incoming || [])]) if (e?.id) byId.set(e.id, e)
  const cutoff = addDaysIso(new Date().toISOString().slice(0, 10), -2)
  return [...byId.values()]
    .filter(e => (e.end || e.start || '') >= cutoff)
    .sort((a, b) => String(a.start).localeCompare(String(b.start)))
    .slice(0, 900)
}

export default function DayflowPanel({ today }) {
  const S = useStore(s => s.S)
  const update = useStore(s => s.update)
  const schedule = normaliseSchedule(S?.schedule)
  const events = S?.calendar?.events || []
  const feedToken = S?.calendar?.feedToken || null
  const [url, setUrl] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState('')
  const [avgSteps, setAvgSteps] = useState(0)
  const fileRef = useRef(null)

  // The .ics writer only needs the plan, so that is all that leaves the app for the feed.
  const planPayload = () => ({
    routines: S?.routines, week: S?.week, dayPlan: S?.dayPlan,
    trainWindow: S?.trainWindow, schedule: S?.schedule,
    calendar: { events: S?.calendar?.events || [] },
  })
  const planStamp = JSON.stringify(planPayload())

  useEffect(() => {
    let live = true
    getJson(`overview?from=${addDaysIso(today, -29)}&to=${today}`)
      .then(ov => {
        if (!live) return
        const rows = Array.isArray(ov.daily) ? ov.daily : []
        const steps = rows.map(r => Number(r.steps) || 0)
        setAvgSteps(steps.length ? steps.reduce((a, b) => a + b, 0) / steps.length : 0)
      })
      .catch(() => {})
    return () => { live = false }
  }, [today])

  // An active feed keeps its snapshot aimed at the plan as it is now: a changed work time or a
  // new calendar import reaches the subscribed app on its next refresh, without another button.
  useEffect(() => {
    if (!feedToken) { setFeedUrl(''); return }
    setFeedUrl(feedLink(feedToken))
    const timer = setTimeout(() => {
      sendJson('calendar/feed', 'PUT', { state: planPayload() }).catch(() => {})
    }, 900)
    return () => clearTimeout(timer)
  }, [feedToken, planStamp]) // eslint-disable-line react-hooks/exhaustive-deps

  const setSchedule = patch => update(s => {
    s.schedule = { ...normaliseSchedule(s.schedule), ...patch }
  })

  const preview = useMemo(() => WEEK_ORDER.map(d => {
    const iso = addDaysIso(today, (d - weekdayOf(today) + 7) % 7)
    const workday = schedule.employment === 'work' && schedule.workdays.includes(d)
    const base = anyScheduledRoutine(S, iso)
      ? calendarWindowFor(S.schedule, S.calendar?.events, iso, planWindow(S, iso))
      : null
    return { d, iso, workday, window: base, note: calendarNote(base, iso) }
  }), [S, schedule, today])

  // Midday is a workday impulse, so ask the schedule about a workday rather than about today:
  // the task is weekly and repeats on every workday anyway.
  const impulses = useMemo(
    () => mobilityImpulses(schedule, schedule.workdays[0] ?? 1),
    [schedule])
  const stepGoal = stepGoalFor({ activity: schedule.activity, avgSteps })
  const activity = ACTIVITY.find(a => a.value === schedule.activity) || ACTIVITY[1]
  const nextEvent = events.find(e => (e.end || e.start) >= today)

  const importText = (text, source) => {
    const parsed = parseIcs(text)
    if (!parsed.length) { setMsg('Keine Termine in dieser Datei gefunden.'); return 0 }
    const merged = mergeEvents(events, parsed)
    // A day the calendar just filled moves its session (lib/calendar-plan.js): first inside the
    // same day, and when the whole day is gone, to the next free weekday. Written in the same
    // update as the events, so the plan and the imported calendar never disagree.
    let moved = []
    useStore.getState().update(s => {
      s.calendar = { events: merged, lastSync: new Date().toISOString(), source: source || s.calendar?.source || null }
      moved = applyAutoMoves(s, autoMovesForWeek(s, today), today)
    })
    setMsg(`${parsed.length} Termin(e) aus ${source || 'dem Kalender'} übernommen.` + (moved.length ? ' ' + movesSummary(moved) : ''))
    return parsed.length
  }

  const loadUrl = async () => {
    if (!url.trim()) { setMsg('Bitte eine Kalender-Adresse (https://…) einfügen.'); return }
    setBusy('url'); setMsg('')
    try {
      const out = await sendJson('calendar/fetch', 'POST', { url: url.trim() })
      importText(out.text, 'der Kalender-Adresse')
    } catch (e) { setMsg(`Kalender konnte nicht geladen werden: ${e.message}`) }
    finally { setBusy('') }
  }

  const pickFile = async e => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try { importText(await file.text(), file.name) }
    catch (err) { setMsg(`Datei konnte nicht gelesen werden: ${err.message}`) }
  }

  const writeStepGoal = async () => {
    setBusy('steps'); setMsg('')
    try {
      await sendJson('health-goals', 'PUT', { stepsDaily: stepGoal })
      setMsg(`Schrittziel ${stepGoal.toLocaleString('de-DE')} pro Tag im Health Hub gespeichert.`)
    } catch (e) { setMsg(`Schrittziel konnte nicht gespeichert werden: ${e.message}`) }
    finally { setBusy('') }
  }

  const addImpulses = async () => {
    setBusy('impulses'); setMsg('')
    const labels = {
      morning: { kind: 'training', title: 'Morgen-Aktivierung', details: '5–10 Min. nach dem Aufwachen: Schultern, Hüfte und Rücken mobilisieren.' },
      midday: { kind: 'training', title: 'Büro-Impuls für Schultern & Nacken', details: 'Kurze Pause am Arbeitsplatz: Nacken lockern, Brust öffnen, aufstehen.' },
      evening: { kind: 'relax', title: 'Abend-Reset für Rücken & Nacken', details: '10–15 Min. vor dem Schlafen: sanft dehnen und herunterkommen.' },
    }
    try {
      // Never duplicate a task: an impulse created before is updated in place, so changing the
      // wake or lunch time moves the existing task instead of adding a second one.
      const existing = await getJson('health-tasks').then(out => out.tasks || []).catch(() => [])
      const byTitle = new Map(existing.map(t => [t.title, t]))
      let n = 0
      for (const imp of impulses) {
        const meta = labels[imp.id]
        if (!meta) continue
        const body = {
          kind: meta.kind, title: meta.title, details: meta.details,
          rhythm: imp.day === 'workdays' ? 'weekly' : 'daily',
          perDay: 1, weekdays: imp.day === 'workdays' ? schedule.workdays : [],
          startTime: scheduleTime(imp.start), endTime: scheduleTime(imp.end),
          intervalHours: 0,
        }
        const found = byTitle.get(meta.title)
        if (found?.id != null) await sendJson(`health-tasks/${found.id}`, 'PUT', body)
        else await sendJson('health-tasks', 'POST', body)
        n++
      }
      update(s => { s.schedule = { ...normaliseSchedule(s.schedule), impulses: true } })
      setMsg(`${n} Tagesablauf-Impulse unter Aufgaben, Medikamente & Ziele ${existing.length ? 'aktualisiert' : 'angelegt'}.`)
    } catch (e) { setMsg(`Impulse konnten nicht angelegt werden: ${e.message}`) }
    finally { setBusy('') }
  }

  const exportGoogle = () => {
    exportPlanIcs(S)
    if (typeof window !== 'undefined') window.open(GOOGLE_CALENDAR_IMPORT_URL, '_blank', 'noopener')
    setMsg('Kalenderdatei gespeichert. Wähle sie auf der Google-Importseite aus.')
  }
  const activateFeed = async () => {
    setBusy('feed'); setMsg('')
    try {
      const out = await sendJson('calendar/feed', 'PUT', { state: planPayload() })
      update(s => { s.calendar = { ...s.calendar, feedToken: out.token } })
      setFeedUrl(feedLink(out.token))
      setMsg('Kalender-Feed aktiv. Kopiere den Link und abonniere ihn in Google, Apple oder Outlook.')
    } catch (e) { setMsg(`Feed konnte nicht angelegt werden: ${e.message}`) }
    finally { setBusy('') }
  }
  const copyFeed = async () => {
    if (!feedUrl) { setMsg('Aktiviere zuerst den Kalender-Feed.'); return }
    try { await navigator.clipboard.writeText(feedUrl); setMsg('Feed-Link kopiert. In Google, Apple oder Outlook als Kalender-Abo einfügen.') }
    catch { setMsg(`Feed-Link: ${feedUrl}`) }
  }
  const disableFeed = async () => {
    setBusy('feed'); setMsg('')
    try {
      await sendJson('calendar/feed', 'DELETE')
      update(s => { s.calendar = { ...s.calendar, feedToken: null } })
      setFeedUrl('')
      setMsg('Kalender-Feed beendet. Der alte Link funktioniert nicht mehr.')
    } catch (e) { setMsg(`Feed konnte nicht beendet werden: ${e.message}`) }
    finally { setBusy('') }
  }
  const downloadFeed = () => {
    exportPlanIcs(S)
    setMsg(`Dein Plan wurde als ${ICS_FILE_NAME} gespeichert.`)
  }

  const toggleDay = d => setSchedule({
    workdays: schedule.workdays.includes(d)
      ? schedule.workdays.filter(x => x !== d)
      : [...schedule.workdays, d].sort((a, b) => a - b),
  })

  return <>
    <Card title="Beruf & Arbeitszeiten"
      sub={schedule.employment === 'none'
        ? 'Ohne feste Arbeit bleibt der ganze Tag flexibel. Dein bisheriges Trainingsfenster gilt weiter.'
        : 'Deine Trainingsfenster richten sich automatisch nach den freien Zeiten. Kalendertermine verschieben sie bei Bedarf.'}>
      <Field label="Tagesablauf">
        <Segmented options={EMPLOYMENT} value={schedule.employment} label="Tagesablauf"
          onChange={v => setSchedule({ employment: v })} />
      </Field>
      {schedule.employment === 'work' && <>
        <Field label="Art der Arbeit">
          <Segmented options={ACTIVITY} value={schedule.activity} label="Art der Arbeit"
            onChange={v => setSchedule({ activity: v })} />
        </Field>
        <p className="hh-note">{activity.note}</p>
        <div className="hh-row"><span>Arbeitstage</span>
          <span className="hh-daydots">
            {WEEK_ORDER.map(d => <button key={d} type="button" className={'hh-seg-btn' + (schedule.workdays.includes(d) ? ' on' : '')}
              aria-pressed={schedule.workdays.includes(d)} onClick={() => toggleDay(d)}>{DAY_SHORT[d]}</button>)}
          </span>
        </div>
        <Field label="Aufwachen"><input type="time" value={schedule.wake} onChange={e => e.target.value && setSchedule({ wake: e.target.value })} /></Field>
        <Field label="Schlafen gehen"><input type="time" value={schedule.sleep} onChange={e => e.target.value && setSchedule({ sleep: e.target.value })} /></Field>
        <Field label="Losfahren zur Arbeit"><input type="time" value={schedule.leave} onChange={e => e.target.value && setSchedule({ leave: e.target.value })} /></Field>
        <Field label="Arbeitsbeginn"><input type="time" value={schedule.workStart} onChange={e => e.target.value && setSchedule({ workStart: e.target.value })} /></Field>
        <Field label="Arbeitsende"><input type="time" value={schedule.workEnd} onChange={e => e.target.value && setSchedule({ workEnd: e.target.value })} /></Field>
        <Field label="Wieder zu Hause"><input type="time" value={schedule.home} onChange={e => e.target.value && setSchedule({ home: e.target.value })} /></Field>
        <div className="hh-row" style={{ alignItems: 'center' }}>
          <span>Mittagspause</span>
          <span className="hh-timerow">
            <input type="time" aria-label="Mittagspause ab" value={schedule.lunchFrom} onChange={e => e.target.value && setSchedule({ lunchFrom: e.target.value })} />
            <span>bis</span>
            <input type="time" aria-label="Mittagspause bis" value={schedule.lunchTo} onChange={e => e.target.value && setSchedule({ lunchTo: e.target.value })} />
          </span>
        </div>
      </>}
    </Card>

    <Card title="Trainingsfenster" sub="Aus deinen freien Zeiten berechnet. Eine Routine mit eigenem Fenster behält ihres.">
      {preview.map(({ d, workday, window, note }) => <div key={d} className="hh-row">
        <span>{DAY_SHORT[d]}<small className="hh-blocksub">{workday ? 'Arbeitstag' : 'frei'}</small></span>
        <span>{window ? `${hhmm(window.start)}–${hhmm(window.end)}` : 'flexibel'}{note ? <small className="hh-blocksub">{note}</small> : null}</span>
      </div>)}
    </Card>

    <Card title="Kalender" sub="Google, Apple und Outlook: als Adresse abonnieren oder eine .ics-Datei importieren.">
      <Field label="Kalender-Adresse">
        <span className="hh-inline">
          <input value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…/basic.ics" aria-label="Kalender-Adresse" />
          <button type="button" className="hh-btn primary" disabled={busy === 'url'} onClick={loadUrl}>{busy === 'url' ? 'Lädt…' : 'Laden'}</button>
        </span>
      </Field>
      <div className="hh-row"><span>.ics-Datei importieren<small className="hh-blocksub">Aus Google, Apple oder Outlook exportiert.</small></span>
        <button type="button" className="hh-btn secondary" onClick={() => fileRef.current?.click()}>Datei wählen</button>
        <input ref={fileRef} type="file" accept=".ics,text/calendar" hidden onChange={pickFile} />
      </div>
      <div className="hh-row"><span>Importierte Termine<small className="hh-blocksub">{nextEvent ? `Nächster: ${nextEvent.summary} · ${nextEvent.start}` : 'Noch keine Termine importiert.'}</small></span>
        <span>{events.length}</span>
      </div>
      <div className="hh-row"><span>Kalender-Abo (Feed)<small className="hh-blocksub">
        {feedUrl ? 'Privater Link. Er zeigt Arbeitszeiten und verschobene Termine.' : 'Für Google, Apple und Outlook: einmal aktivieren, dann den Link abonnieren.'}
      </small></span>
        {feedUrl
          ? <span className="hh-inline">
            <button type="button" className="hh-btn primary" onClick={copyFeed}>Link kopieren</button>
            <button type="button" className="hh-btn secondary" disabled={busy === 'feed'} onClick={disableFeed}>Beenden</button>
          </span>
          : <button type="button" className="hh-btn primary" disabled={busy === 'feed'} onClick={activateFeed}>
            {busy === 'feed' ? 'Aktiviert…' : 'Feed aktivieren'}
          </button>}
      </div>
      <div className="hh-actions">
        <button type="button" className="hh-btn primary" onClick={exportGoogle}>In Google Kalender importieren</button>
        <button type="button" className="hh-btn secondary" onClick={downloadFeed}>Plan als .ics</button>
        {events.length > 0 && <button type="button" className="hh-btn secondary"
          onClick={() => update(s => { s.calendar = { ...s.calendar, events: [], lastSync: null } })}>Kalender leeren</button>}
      </div>
      <p className="hh-note">Termine bleiben auf diesem Server. Der Feed-Link enthält einen eigenen Schlüssel: wer ihn hat, sieht nur deinen Trainingsplan, sonst nichts.</p>
    </Card>

    <Card title="Schritte & Alltagsimpulse"
      sub="Impulse sind freiwillig. Lässt du einen aus, zählt das nie als verpasstes Training.">
      <div className="hh-row"><span>Schrittziel aus dem Tagesablauf<small className="hh-blocksub">{stepGoal.toLocaleString('de-DE')} Schritte pro Tag · {activity.label}{avgSteps ? ` · Ø ${Math.round(avgSteps).toLocaleString('de-DE')} in 30 Tagen` : ''}</small></span>
        <button type="button" className="hh-btn primary" disabled={busy === 'steps'} onClick={writeStepGoal}>
          {busy === 'steps' ? 'Speichert…' : 'Im Health Hub speichern'}
        </button>
      </div>
      <div className="hh-row"><span>Alltagsimpulse vorschlagen<small className="hh-blocksub">{impulses.map(i => `${i.id === 'morning' ? 'Morgen' : i.id === 'midday' ? 'Mittag' : 'Abend'} ${hhmm(i.start)}`).join(' · ')}</small></span>
        <button type="button" className="hh-btn secondary" disabled={busy === 'impulses'} onClick={addImpulses}>
          {busy === 'impulses' ? 'Legt an…' : 'Im Health Hub anlegen'}
        </button>
      </div>
      {schedule.impulses && <p className="hh-note" role="status">Impulse sind angelegt. Du findest sie unter Aufgaben, Medikamente & Ziele.</p>}
    </Card>

    {msg && <p className="hh-note" role="status">{msg}</p>}
  </>
}

/** Whether the fixed plan puts anything on that date, enough to know whether a window exists. */
function anyScheduledRoutine(S, iso) {
  const d = new Date(iso + 'T12:00:00').getDay()
  const ov = S?.dayPlan?.[iso]
  if (ov === 'rest') return false
  if (ov && typeof ov === 'string' && S?.routines?.some?.(r => r.id === ov)) return true
  return [].concat(S?.week?.[d] || []).some(id => S?.routines?.some?.(r => r.id === id))
}
