/* The 5-step AI onboarding: body data & girths, figure type, job & mobility, nutrition &
 * period, then the prognosis report. It is a Health Hub view (tab "KI-Plan") and a route of
 * its own, reachable from Start and right after a registration.
 *
 * The arithmetic lives on the server (src/nutrition/onboarding.js): this file collects the
 * answers, shows the live preview and renders the saved report. The figure type is suggested
 * by the server from BMI and waist, so the picker and the report can never disagree. */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from '../../../frontend/src/store/useStore.js'
import { lastBW } from '../../../frontend/src/lib/history.js'
import { latestMeasurement, normalizeMeasurementEntry, normalizeMeasurementsState } from '../../../frontend/src/lib/measurements.js'
import { todayISO } from '../../../frontend/src/lib/format.js'
import AiHealthAnalysis from '../../../frontend/src/components/AiHealthAnalysis.jsx'

function apiBase() {
  const p = (typeof location !== 'undefined' ? location.pathname : '/').replace(/[\\/]+/g, '/')
  return (p.slice(0, p.lastIndexOf('/') + 1) || '/').replace(/\/$/, '')
}
async function getJson(path) {
  const res = await fetch(apiBase() + '/health-hub/api/' + path, { credentials: 'include', headers: { accept: 'application/json' } })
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

const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const cm = v => (v == null ? '-' : `${fmt(v, 1)} cm`)

const STEPS = [
  { id: 'body', title: 'Körperdaten & Umfänge', sub: 'Was du über deinen Körper schon weißt.' },
  { id: 'figure', title: 'Figurtyp', sub: '19 Typen pro Geschlecht, vorausgewählt aus BMI und Bauchumfang.' },
  { id: 'job', title: 'Beruf & Beweglichkeit', sub: 'Wie viel du dich außerhalb des Trainings bewegst.' },
  { id: 'food', title: 'Ernährung, Allergien & Zeitraum', sub: 'Ziel, Tempo und was nie auf den Teller kommt.' },
  { id: 'report', title: 'KI-Prognose', sub: 'Was realistisch zu erwarten ist, min bis max.' }
]

const defaultData = S => {
  const bw = (() => { try { return lastBW(S) } catch { return null } })()
  const latest = key => { try { return latestMeasurement(S, key)?.value ?? null } catch { return null } }
  const arms = [latest('upperArmLeft'), latest('upperArmRight')].filter(v => v != null)
  const legs = [latest('thighLeft'), latest('thighRight')].filter(v => v != null)
  const avg = list => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null)
  return {
    sex: S?.body === 'female' ? 'female' : 'male',
    age: Number(S?.birthYear) > 0 ? new Date().getFullYear() - Number(S.birthYear) : 30,
    heightCm: Number(S?.heightCm) > 0 ? Number(S.heightCm) : 175,
    weightKg: bw?.w ?? 80,
    targetWeightKg: Number(S?.targetW) > 0 ? Number(S.targetW) : null,
    bellyCm: latest('waist'), chestCm: latest('chest'),
    armCm: avg(arms), legCm: avg(legs),
    figureType: null, profession: 'mixed', mobility: 'beginner',
    goal: 'cut', periodWeeks: 12, rateKgWeek: 0.5, exclusions: []
  }
}

/* A friendly abstract silhouette. The widths grow with the type's index, so the picker reads
 * as one body becoming fuller rather than 19 identical squares. Not a medical drawing. */
export function FigureType({ index = 9, sex = 'male', size = 64, selected = false }) {
  const t = Math.max(0, Math.min(18, index)) / 18
  const female = sex === 'female'
  const shoulder = 30 + t * 16
  const waist = (female ? 17 : 19) + t * 24
  const hip = (female ? 31 : 26) + t * 19
  const torso = `M ${50 - shoulder / 2} 30 L ${50 + shoulder / 2} 30 L ${50 + waist / 2} 70 L ${50 + hip / 2} 90 L ${50 - hip / 2} 90 L ${50 - waist / 2} 70 Z`
  return <svg viewBox="0 0 100 160" width={size} height={size * 1.6} className={'hh-ob-figure' + (selected ? ' on' : '')} aria-hidden="true">
    <circle cx="50" cy="16" r="9.5" />
    <path d={torso} />
    <line x1={50 - shoulder / 2} y1="33" x2={50 - shoulder / 2 - 5} y2="76" />
    <line x1={50 + shoulder / 2} y1="33" x2={50 + shoulder / 2 + 5} y2="76" />
    <rect x={50 - hip / 4 - 5} y="90" width="10" height="52" rx="5" />
    <rect x={50 + hip / 4 - 5} y="90" width="10" height="52" rx="5" />
  </svg>
}

function StepDots({ step }) {
  return <div className="hh-ob-dots" aria-label={`Schritt ${step} von 5`}>
    {STEPS.map((s, i) => <span key={s.id} className={i + 1 === step ? 'on' : i + 1 < step ? 'done' : ''} />)}
  </div>
}

function Field({ label, children, hint }) {
  return <label className="hh-field"><span>{label}</span>{children}{hint && <small className="hh-ob-hint">{hint}</small>}</label>
}

export function OnboardingWizard({ onDone }) {
  const coreS = useStore(s => s.S)
  const update = useStore(s => s.update)
  const [options, setOptions] = useState(null)
  const [saved, setSaved] = useState(null)
  const [data, setData] = useState(null)
  const [step, setStep] = useState(1)
  const [preview, setPreview] = useState(null)
  const [done, setDone] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [aiBusy, setAiBusy] = useState(false)

  useEffect(() => {
    let alive = true
    getJson('nutrition/onboarding').then(d => {
      if (!alive) return
      setOptions(d.options)
      setSaved(d.saved)
      const base = defaultData(useStore.getState().S)
      const merged = { ...base, ...(d.saved?.data || {}) }
      if (!merged.figureType && d.saved?.suggestedFigure) merged.figureType = d.saved.suggestedFigure.id
      setData(merged)
      setStep(d.saved?.completedAt ? 5 : d.saved?.step || 1)
      if (d.saved?.report) setPreview(d.saved.report)
    }).catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])

  const set = patch => setData(d => ({ ...d, ...patch }))
  const figures = options?.figures?.[data?.sex === 'female' ? 'female' : 'male'] || []
  const suggestion = saved?.suggestedFigure?.id
  const bmi = data && data.heightCm > 0 ? Math.round((data.weightKg / ((data.heightCm / 100) ** 2)) * 10) / 10 : null

  const runPreview = useCallback(async (payload) => {
    setBusy(true); setError('')
    try {
      const out = await sendJson('nutrition/onboarding/preview', 'POST', payload)
      setPreview(out.report)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }, [])

  useEffect(() => {
    if (step === 5 && data && !preview) runPreview(data)
  }, [step, data, preview, runPreview])

  const go = async next => {
    if (!data) return
    // Leaving step 2 without a tap keeps the suggested type: it is preselected on screen.
    const payload = step === 2 && !data.figureType && suggestion ? { ...data, figureType: suggestion } : data
    if (payload !== data) setData(payload)
    setBusy(true); setError('')
    try {
      const out = await sendJson('nutrition/onboarding', 'PUT', { step: next, data: payload })
      setSaved(out.saved)
      setStep(next)
      if (next === 5) await runPreview(payload)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  const finish = async () => {
    setBusy(true); setError('')
    try {
      const out = await sendJson('nutrition/onboarding/complete', 'POST', { data })
      setSaved(out.saved)
      setPreview(out.report)
      setDone(true)
      writeCoreFacts()
      onDone?.(out)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  /* Target weight and the girths belong to the core profile and the body measurements, not to a
   * second copy in the module: one source of truth, so Start, Measurements and Statistik all
   * show the same numbers right away. */
  const writeCoreFacts = () => {
    const day = todayISO()
    const girths = {
      waist: data.bellyCm, chest: data.chestCm,
      upperArmLeft: data.armCm, upperArmRight: data.armCm,
      thighLeft: data.legCm, thighRight: data.legCm
    }
    const filled = Object.fromEntries(Object.entries(girths)
      .filter(([, v]) => v != null && v !== '' && Number(v) > 0)
      .map(([k, v]) => [k, Math.round(Number(v) * 10) / 10]))
    try {
      update(s => {
        if (Number(data.targetWeightKg) > 0) s.targetW = Number(data.targetWeightKg)
        if (!Object.keys(filled).length) return
        const existing = (s.measurements || []).find(e => e.d === day) || {}
        const merged = normalizeMeasurementEntry({
          ...existing, d: day, t: Date.now(), ...filled,
          note: existing.note || 'KI-Onboarding'
        }, s.customMeasurements || [])
        s.measurements = [...(s.measurements || []).filter(e => e.d !== day), merged]
        normalizeMeasurementsState(s)
      })
    } catch { /* the report is saved; the core write is best effort */ }
  }

  const askAi = async () => {
    setAiBusy(true); setAiNote('')
    try {
      const prompt = [
        'Ordne meine Onboarding-Prognose kurz ein und gib 3 konkrete Tipps für die erste Woche.',
        `Ziel: ${preview?.goalLabel}, Zeitraum ${preview?.periodWeeks} Wochen, ${preview?.rateKgWeek} kg/Woche.`,
        `Gewicht ${preview?.startWeightKg} kg, erwartet ${preview?.expected?.minWeightKg} bis ${preview?.expected?.maxWeightKg} kg.`,
        `Tagesziel ${preview?.targetKcal} kcal, ${preview?.proteinG} g Protein.`,
        `Beruf: ${data.profession}, Beweglichkeit: ${data.mobility}.`
      ].join('\n')
      const out = await sendJson('nutrition/coach', 'POST', { prompt, days: 1 })
      setAiNote(out.plan?.summary || out.text || 'Keine Antwort erhalten.')
    } catch (e) { setAiNote(`KI-Einordnung nicht möglich: ${e.message}`) } finally { setAiBusy(false) }
  }

  const toggleExclusion = id => setData(d => ({
    ...d, exclusions: d.exclusions.includes(id) ? d.exclusions.filter(x => x !== id) : [...d.exclusions, id]
  }))

  if (!data || !options) return <div className="hh-sf"><div className="hh-loading">KI-Plan wird vorbereitet…</div>
    {error && <div className="hh-error" role="alert">{error}</div>}</div>

  const current = STEPS[step - 1]
  return <div className="hh-sf hh-ob">
    <div className="hh-health-head">
      <div className="hh-titleblock">
        <div className="hh-titleline"><h1>✨ KI-Plan &amp; Onboarding</h1></div>
        <div className="hh-statusline">Schritt {step} von 5 · {current.title}</div>
      </div>
      <StepDots step={step} />
    </div>

    {error && <div className="hh-error" role="alert">{error}</div>}

    <div className="hh-card">
      <div className="hh-card-head"><div className="hh-card-title"><h2>{current.title}</h2><div className="hh-sub">{current.sub}</div></div></div>

      {step === 1 && <>
        <div className="hh-seg" role="group" aria-label="Geschlecht">
          {[['male', 'Männlich'], ['female', 'Weiblich']].map(([id, label]) =>
            <button key={id} type="button" className={'hh-seg-btn' + (data.sex === id ? ' on' : '')} onClick={() => set({ sex: id, figureType: null })}>{label}</button>)}
        </div>
        <div className="hh-form-row">
          <Field label="Alter (Jahre)"><input inputMode="numeric" value={data.age} onChange={e => set({ age: e.target.value })} /></Field>
          <Field label="Größe (cm)"><input inputMode="decimal" value={data.heightCm} onChange={e => set({ heightCm: e.target.value })} /></Field>
          <Field label="Gewicht (kg)"><input inputMode="decimal" value={data.weightKg} onChange={e => set({ weightKg: e.target.value })} /></Field>
          <Field label="Zielgewicht (kg)"><input inputMode="decimal" value={data.targetWeightKg ?? ''} placeholder="z. B. 75" onChange={e => set({ targetWeightKg: e.target.value })} /></Field>
        </div>
        <div className="hh-sf-calc-label">Umfänge (optional, aber besser für die Prognose)</div>
        <div className="hh-form-row">
          <Field label="Bauchumfang (cm)"><input inputMode="decimal" value={data.bellyCm ?? ''} onChange={e => set({ bellyCm: e.target.value })} /></Field>
          <Field label="Brustumfang (cm)"><input inputMode="decimal" value={data.chestCm ?? ''} onChange={e => set({ chestCm: e.target.value })} /></Field>
          <Field label="Armumfang (cm)"><input inputMode="decimal" value={data.armCm ?? ''} onChange={e => set({ armCm: e.target.value })} /></Field>
          <Field label="Beinumfang (cm)"><input inputMode="decimal" value={data.legCm ?? ''} onChange={e => set({ legCm: e.target.value })} /></Field>
        </div>
        <p className="hh-note">BMI {bmi ?? '-'} · Umfänge, die du in openGym schon gemessen hast, sind vorausgefüllt. Beim Abschluss wandern sie in deine Körpermaße.</p>
      </>}

      {step === 2 && <>
        <div className="hh-ob-figures">
          {figures.map((f, i) => <button key={f.id} type="button" className={'hh-ob-figurebtn' + ((data.figureType || suggestion) === f.id ? ' on' : '')}
            aria-pressed={(data.figureType || suggestion) === f.id} onClick={() => set({ figureType: f.id })}>
            <FigureType index={i} sex={data.sex} selected={(data.figureType || suggestion) === f.id} size={44} />
            <span>{i + 1}</span><small>{f.label}</small>
            {suggestion === f.id && <em>Vorschlag</em>}
          </button>)}
        </div>
        <p className="hh-note">Die Vorauswahl kommt aus deinem BMI ({bmi ?? '-'}) und deinem Bauchumfang. Du kannst sie jederzeit ändern; der Typ beschreibt nur eine Ausgangslage.</p>
      </>}

      {step === 3 && <>
        <div className="hh-ob-cards">
          {options.professions.map(p => <button key={p.id} type="button" className={'hh-ob-card' + (data.profession === p.id ? ' on' : '')}
            aria-pressed={data.profession === p.id} onClick={() => set({ profession: p.id })}>
            <b>{p.label}</b><small>{p.note}</small><span>PAL {p.pal}</span>
          </button>)}
        </div>
        <div className="hh-ob-cards">
          {options.mobility.map(m => <button key={m.id} type="button" className={'hh-ob-card' + (data.mobility === m.id ? ' on' : '')}
            aria-pressed={data.mobility === m.id} onClick={() => set({ mobility: m.id })}>
            <b>{m.label}</b><small>{m.note}</small>
          </button>)}
        </div>
      </>}

      {step === 4 && <>
        <div className="hh-sf-calc-label">Ziel</div>
        <div className="hh-chips" style={{ marginBottom: 10 }}>
          {options.goals.map(g => <button key={g.id} type="button" className={'hh-chip' + (data.goal === g.id ? ' on' : '')} onClick={() => set({ goal: g.id })}>{g.label}</button>)}
        </div>
        <div className="hh-sf-calc-label">Zeitraum</div>
        <div className="hh-chips" style={{ marginBottom: 10 }}>
          {options.periods.map(p => <button key={p.weeks} type="button" className={'hh-chip' + (Number(data.periodWeeks) === p.weeks ? ' on' : '')} onClick={() => set({ periodWeeks: p.weeks })}>{p.label}</button>)}
        </div>
        <Field label={`Wöchentliche Abnahmerate: ${data.rateKgWeek} kg / Woche`} hint={`Erlaubt sind 0,5 bis maximal ${options.maxRate} kg pro Woche.`}>
          <input type="range" min="0.5" max={options.maxRate} step="0.25" value={data.rateKgWeek} onChange={e => set({ rateKgWeek: Number(e.target.value) })} />
        </Field>
        <div className="hh-sf-calc-label">Strikte Ausschlüsse und Allergien</div>
        <div className="hh-chips">
          {options.exclusions.map(e => <button key={e.id} type="button" className={'hh-chip' + (data.exclusions.includes(e.id) ? ' on' : '')} onClick={() => toggleExclusion(e.id)}>{e.label}</button>)}
        </div>
      </>}

      {step === 5 && <>
        {!preview && <div className="hh-loading">{busy ? 'Prognose wird gerechnet…' : 'Noch keine Prognose.'}</div>}
        {preview && <PrognosisBody report={preview} />}
        {preview && <div className="hh-actions">
          {!done && <button type="button" className="hh-btn primary" disabled={busy} onClick={finish}>{busy ? 'Speichert…' : 'Bericht speichern & übernehmen'}</button>}
          <button type="button" className="hh-btn secondary" disabled={aiBusy} onClick={askAi}>{aiBusy ? 'KI denkt…' : '✨ KI-Einordnung'}</button>
        </div>}
        {aiNote && <p className="hh-note" role="status">{aiNote}</p>}
        {done && <div className="hh-callout" role="status">Gespeichert. Dein Kalorienziel, Proteinziel und die Ausschlüsse sind übernommen, und der Bericht steht in Statistik → Kombi &amp; Widgets.</div>}
      </>}
    </div>

    <div className="hh-ob-nav">
      <button type="button" className="hh-btn secondary" disabled={step === 1 || busy} onClick={() => setStep(s => Math.max(1, s - 1))}>Zurück</button>
      {step < 5
        ? <button type="button" className="hh-btn primary" disabled={busy} onClick={() => go(step + 1)}>{busy ? 'Speichert…' : 'Weiter'}</button>
        : <button type="button" className="hh-btn secondary" onClick={() => setStep(4)}>Angaben ändern</button>}
    </div>

    {/* The same anonymised analysis as in Statistik → Health, so the plan and the report are
        one place in the KI-Plan flow too. */}
    <AiHealthAnalysis id="ki-plan-health-analysis" />
  </div>
}

function PrognosisBody({ report }) {
  const e = report.expected || {}
  return <div className="hh-ob-report">
    <div className="hh-ob-hero">
      <div><span>Erwartete Veränderung</span><b>{e.direction > 0 ? '+' : e.direction < 0 ? '−' : '±'}{fmt(e.minKg, 1)} bis {fmt(e.maxKg, 1)} kg</b>
        <small>{report.periodWeeks} Wochen · {report.rateKgWeek} kg/Woche · Ziel {report.goalLabel}</small></div>
      <div><span>Gewicht danach</span><b>{fmt(e.minWeightKg, 1)} – {fmt(e.maxWeightKg, 1)} kg</b>
        <small>Start {fmt(report.startWeightKg, 1)} kg{e.weeksToTarget ? ` · Zielgewicht in ca. ${e.weeksToTarget} Wochen` : ''}</small></div>
    </div>
    <div className="hh-breakdown">
      <div><span>Tagesbedarf (Job + Alltag)</span><b>{fmt(report.energy?.tdee)} kcal</b></div>
      <div><span>Empfohlenes Tagesziel</span><b>{fmt(report.targetKcal)} kcal</b></div>
      <div><span>Proteinziel</span><b>{fmt(report.proteinG)} g</b></div>
      <div><span>Figurtyp</span><b>{report.figure?.label || '-'} ({report.figure?.id})</b></div>
    </div>
    <div className="hh-sf-calc-label" style={{ marginTop: 10 }}>Umfänge alle 14 Tage (Schätzung)</div>
    <div className="hh-ob-tablewrap">
      <table className="hh-ob-table">
        <thead><tr><th>Woche</th><th>Gewicht</th><th>Bauch</th><th>Brust</th><th>Arm</th><th>Bein</th></tr></thead>
        <tbody>{report.table.map(r => <tr key={r.week}>
          <td>{r.week === 0 ? 'Start' : r.week}</td>
          <td>{fmt(r.weightMin, 1)}–{fmt(r.weightMax, 1)} kg</td>
          <td>{cm(r.bellyCm)}</td><td>{cm(r.chestCm)}</td><td>{cm(r.armCm)}</td><td>{cm(r.legCm)}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="hh-sf-calc-label" style={{ marginTop: 10 }}>Automatische Steigerung</div>
    <ul className="hh-notes">{report.progression.slice(0, 8).map((p, i) => <li key={i}>Woche {p.fromWeek}–{p.toWeek}: {p.note}</li>)}{report.progression.length > 8 && <li>… insgesamt {report.progression.length} Stufen bis Woche {report.periodWeeks}.</li>}</ul>
    <ul className="hh-notes">{report.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
  </div>
}

/* Statistik → Kombi & Widgets: the saved report plus the real measurements since then. */
export function PrognosisCard({ onOpen }) {
  const coreS = useStore(s => s.S)
  const [saved, setSaved] = useState(null)
  useEffect(() => {
    let alive = true
    getJson('nutrition/onboarding').then(d => { if (alive) setSaved(d.saved) }).catch(() => { if (alive) setSaved(null) })
    return () => { alive = false }
  }, [])
  const report = saved?.report
  const actual = useMemo(() => {
    const latest = key => { try { return latestMeasurement(coreS, key)?.value ?? null } catch { return null } }
    const avg = list => { const v = list.filter(x => x != null); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null }
    return {
      belly: latest('waist'), chest: latest('chest'),
      arm: avg([latest('upperArmLeft'), latest('upperArmRight')]),
      leg: avg([latest('thighLeft'), latest('thighRight')])
    }
  }, [coreS])
  if (!report) return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Prognose &amp; Umfang</h2>
      <div className="hh-sub">Der 5-Schritte-Assistent schätzt deine Entwicklung und begleitet die Messungen.</div></div></div>
    <div className="hh-actions"><button type="button" className="hh-btn primary" onClick={() => onOpen?.()}>✨ KI-Plan &amp; Onboarding starten</button></div>
  </div>
  const start = report.circumferences?.start || {}
  const rows = [['Bauch', start.belly, actual.belly], ['Brust', start.chest, actual.chest], ['Arm', start.arm, actual.arm], ['Bein', start.leg, actual.leg]]
  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Prognose &amp; Umfang</h2>
      <div className="hh-sub">{report.goalLabel} · {report.periodWeeks} Wochen · gespeichert am {new Date(report.createdAt).toLocaleDateString()}</div></div>
      <div className="hh-card-right"><button type="button" className="hh-link" onClick={() => onOpen?.()}>Anpassen</button></div></div>
    <div className="hh-breakdown">
      <div><span>Erwartete Veränderung</span><b>{report.expected?.direction > 0 ? '+' : report.expected?.direction < 0 ? '−' : '±'}{fmt(report.expected?.minKg, 1)} bis {fmt(report.expected?.maxKg, 1)} kg</b></div>
      <div><span>Gewicht danach</span><b>{fmt(report.expected?.minWeightKg, 1)} – {fmt(report.expected?.maxWeightKg, 1)} kg</b></div>
      <div><span>Tagesziel · Protein</span><b>{fmt(report.targetKcal)} kcal · {fmt(report.proteinG)} g</b></div>
    </div>
    <div className="hh-ob-tablewrap" style={{ marginTop: 10 }}>
      <table className="hh-ob-table">
        <thead><tr><th>Umfang</th><th>Start</th><th>Prognose</th><th>Jetzt</th><th>Δ</th></tr></thead>
        <tbody>{rows.map(([label, from, now]) => {
          const delta = from != null && now != null ? Math.round((now - from) * 10) / 10 : null
          return <tr key={label}><td>{label}</td><td>{cm(from)}</td><td>{cm(report.circumferences?.end?.[label === 'Bauch' ? 'belly' : label === 'Brust' ? 'chest' : label === 'Arm' ? 'arm' : 'leg'])}</td>
            <td>{cm(now)}</td><td className={delta == null ? '' : delta < 0 ? 'good' : 'warn'}>{delta == null ? '-' : `${delta > 0 ? '+' : ''}${fmt(delta, 1)}`}</td></tr>
        })}</tbody>
      </table>
    </div>
    <p className="hh-note">„Jetzt" liest deine letzten Körpermaße aus openGym. Miss alle 14 Tage nach (Messband am Bauch, Brust, Arm, Bein), dann wird aus der Prognose eine echte Kurve.</p>
  </div>
}
