/* ✨ Mit KI Programm erstellen: the studio behind the lime pill on Start and Plan.
 *
 * Step 1 lists everything the app already knows (the KI-Daten-Snapshot from
 * /health-hub/api/ai/context) with a green check per area, and lets the few values be adjusted.
 * Step 2 picks one of the 19 figure types per sex, with fat zones (red) and muscle zones (green).
 * Step 3 asks the everyday questions: job, sport level, period and weekly rate. Step 4 generates
 * the complete program (the configured AI, or the rules when no key is set) and applies it:
 * the routines are written into the core Plan here, the nutrition and steps targets and the
 * prognosis report are stored by the server.
 *
 * German labels like the rest of the Health Hub feature (modules/health_hub). */
import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { applyProgramToState } from '../lib/ai-program.js'
import './AiProgramStudio.css'

const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))

async function getJson(path) {
  const res = await fetch('/health-hub/api/' + path, { credentials: 'include', headers: { accept: 'application/json' } })
  const body = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`)
  return body
}
async function sendJson(path, method, body) {
  const res = await fetch('/health-hub/api/' + path, {
    method, credentials: 'include',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body)
  })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

const num = v => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const PROFESSIONS = [['desk', 'Sitzend'], ['mixed', 'Gemischt'], ['active', 'Aktiver Job'], ['site', 'Baustelle']]
const SPORT_LEVELS = [['none', 'Noch keinen Sport'], ['beginner', 'Wenig beweglich'], ['active', 'Sportlich aktiv']]
const PERIODS = [[4, '4 Wochen'], [6, '6 Wochen'], [12, '3 Monate'], [32, '8 Monate']]
const GOALS = [['cut', 'Abnehmen'], ['recomp', 'Muskelaufbau + Fettabbau'], ['bulk', 'Muskelaufbau'], ['wellbeing', 'Gesundheit & Stimmung']]
const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
// The work day's activity answers the studio's profession question when one is stored.
const PROFESSION_OF = { computer: 'desk', mixed: 'mixed', physical: 'active' }
const FIGURE_NAMES = {
  male: ['Sehr schlank', 'Schlank', 'Leicht gebaut', 'Sportlich', 'Athletisch', 'Muskulös', 'Kräftig', 'Normal', 'Robust', 'Breit', 'Stämmig', 'Wohlgenährt', 'Rundlich', 'Kräftig rund', 'Voll', 'Sehr voll', 'Massiv', 'Schwer', 'Sehr schwer'],
  female: ['Sehr schlank', 'Schlank', 'Zierlich', 'Sportlich', 'Athletisch', 'Muskulös', 'Kurvig', 'Normal', 'Kräftig', 'Breit', 'Stämmig', 'Wohlgenährt', 'Rundlich', 'Kräftig rund', 'Voll', 'Sehr voll', 'Massiv', 'Schwer', 'Sehr schwer']
}

/** A figure with its zones: fat in red (belly & core, flanks), muscle in green (shoulders &
 *  chest, quads). The widths grow with the type, so #1 is slim and #19 is full. */
export function FigureZones({ index = 9, sex = 'male', size = 54, selected = false }) {
  const tt = Math.max(0, Math.min(18, Number(index))) / 18
  const female = sex === 'female'
  const shoulder = 30 + tt * 16
  const waist = (female ? 17 : 19) + tt * 24
  const hip = (female ? 31 : 26) + tt * 19
  const torso = `M ${50 - shoulder / 2} 30 L ${50 + shoulder / 2} 30 L ${50 + waist / 2} 70 L ${50 + hip / 2} 92 L ${50 - hip / 2} 92 L ${50 - waist / 2} 70 Z`
  return <svg viewBox="0 0 100 160" width={size} height={size * 1.55}
    className={'aip-figure' + (selected ? ' on' : '')} aria-hidden="true">
    <circle cx="50" cy="16" r="9.5" className="aip-body" />
    <path d={torso} className="aip-body" />
    <line x1={50 - shoulder / 2} y1="33" x2={50 - shoulder / 2 - 5} y2="76" className="aip-body" />
    <line x1={50 + shoulder / 2} y1="33" x2={50 + shoulder / 2 + 5} y2="76" className="aip-body" />
    <rect x={50 - hip / 4 - 5} y="92" width="10" height="52" rx="5" className="aip-body" />
    <rect x={50 + hip / 4 - 5} y="92" width="10" height="52" rx="5" className="aip-body" />
    {/* muscle: shoulders, chest and quads */}
    <ellipse cx={50 - shoulder / 2 + 2} cy="36" rx="6.5" ry="5" className="aip-muscle" />
    <ellipse cx={50 + shoulder / 2 - 2} cy="36" rx="6.5" ry="5" className="aip-muscle" />
    <ellipse cx="50" cy="45" rx={Math.min(14, shoulder / 2 - 2)} ry="6" className="aip-chest" />
    <ellipse cx={50 - hip / 4} cy="108" rx="4.5" ry="14" className="aip-muscle" />
    <ellipse cx={50 + hip / 4} cy="108" rx="4.5" ry="14" className="aip-muscle" />
    {/* fat: belly & core, flanks */}
    <ellipse cx="50" cy="72" rx={Math.max(5, waist / 2 - 1)} ry={Math.max(4, 5 + tt * 8)} className="aip-fat" />
    <ellipse cx={50 - waist / 2 + 3} cy="62" rx={Math.max(2, 2.5 + tt * 3)} ry={Math.max(3, 4 + tt * 5)} className="aip-flank" />
    <ellipse cx={50 + waist / 2 - 3} cy="62" rx={Math.max(2, 2.5 + tt * 3)} ry={Math.max(3, 4 + tt * 5)} className="aip-flank" />
  </svg>
}

function Stepper({ value, onChange, min = -100, max = 100, step = 1, suffix = '' }) {
  return <div className="aip-stepper">
    <button type="button" onClick={() => onChange(Math.max(min, Number(value || 0) - step))} aria-label="Weniger">−</button>
    <b>{value == null || value === '' ? '-' : fmt(value, 1)}{suffix}</b>
    <button type="button" onClick={() => onChange(Math.min(max, Number(value || 0) + step))} aria-label="Mehr">+</button>
  </div>
}

function StepDots({ step }) {
  return <div className="aip-dots" aria-label={`Schritt ${step} von 4`}>
    {[1, 2, 3, 4].map(i => <span key={i} className={i === step ? 'on' : i < step ? 'done' : ''} />)}
  </div>
}

function AiProgramStudio({ close }) {
  const [step, setStep] = useState(1)
  const [ctx, setCtx] = useState(null)
  const [options, setOptions] = useState({ exclusions: [], proteinSources: [] })
  const [form, setForm] = useState(null)
  const [choices, setChoices] = useState({ goal: 'cut', periodWeeks: 12, rateKgWeek: 0.5, profession: 'mixed', sportLevel: 'beginner', mode: 'both', exclusions: [], customExclusions: [] })
  const [program, setProgram] = useState(null)
  const [newAllergy, setNewAllergy] = useState('')
  const [newExclusion, setNewExclusion] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  useEffect(() => {
    let alive = true
    Promise.all([getJson(`ai/context?day=${todayISO()}`), getJson('nutrition/settings').catch(() => null)])
      .then(([data, settings]) => {
        if (!alive) return
        setCtx(data)
        setOptions(settings?.settings?.options || { exclusions: [], proteinSources: [] })
        setForm({
          sex: data.body?.sex || 'male', age: data.body?.age ?? 30, heightCm: data.body?.heightCm ?? 175,
          weightKg: data.body?.weightKg ?? 80, targetWeightKg: data.body?.targetWeightKg ?? null,
          bellyCm: data.body?.measurements?.bellyCm ?? null, chestCm: data.body?.measurements?.chestCm ?? null,
          armCm: data.body?.measurements?.armCm ?? null, legCm: data.body?.measurements?.legCm ?? null,
          figureType: data.body?.figureType || 'm5'
        })
        setChoices(c => ({ ...c, exclusions: data.nutrition?.exclusions || [],
          profession: data.schedule?.employment === 'work' ? (PROFESSION_OF[data.schedule.activity] || c.profession) : c.profession }))
      })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [])

  const figures = useMemo(() => {
    const list = FIGURE_NAMES[form?.sex === 'female' ? 'female' : 'male']
    return list.map((label, i) => ({ index: i, label, id: `${form?.sex === 'female' ? 'w' : 'm'}${i + 1}` }))
  }, [form?.sex])
  const selectedIndex = Math.max(0, figures.findIndex(f => f.id === form?.figureType))

  const generate = async () => {
    setBusy('generate'); setError(''); setMsg('')
    try {
      const out = await sendJson('ai/program', 'POST', {
        day: todayISO(),
        choices: {
          ...choices,
          ...form,
          mobility: choices.sportLevel === 'active' ? 'athletic' : 'beginner',
          figureType: form.figureType
        }
      })
      setProgram(out.program)
      setStep(4)
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const apply = async () => {
    if (!program) return
    setBusy('apply'); setError(''); setMsg('')
    try {
      const out = await sendJson('ai/program/apply', 'POST', { program, choices })
      let added = []
      useStore.getState().update(S => {
        added = applyProgramToState(S, out.training)
        if (out.mealPlan?.days?.length) S.aiMealPlan = { ...out.mealPlan, _ts: Date.now() }
      })
      const names = added.map(a => `${WEEKDAYS[a.weekday - 1]} · ${a.routine.name}`).join(', ')
      useUI.getState().toast?.(`KI-Programm übernommen: ${names || 'keine neuen Routinen'}`)
      setMsg(`Übernommen: ${names || 'keine Routinen'}. ${out.applied?.join(' · ') || ''}`)
      close?.()
    } catch (e) { setError(e.message) } finally { setBusy('') }
  }

  const addCustom = (field, value, clear) => {
    const v = String(value || '').trim().slice(0, 40)
    if (!v) return
    setChoices(c => ({ ...c, customExclusions: [...new Set([...(c.customExclusions || []), v])] }))
    clear('')
  }
  const checklist = ctx?.checklist || []
  return <div className="aip" role="dialog" aria-modal="true" aria-label="KI-Programm-Studio">
    <div className="aip-head">
      <div>
        <h3>✨ KI-Programm-Studio</h3>
        <div className="aip-sub">{['Deine Daten', 'Figurtyp', 'Ziel & Zeitraum', 'Dein KI-Programm'][step - 1]}</div>
      </div>
      <div className="aip-head-right">
        <StepDots step={step} />
        <button type="button" className="iconbtn" onClick={close} aria-label="Schließen">✕</button>
      </div>
    </div>

    {error && <div className="aip-error" role="alert">{error}</div>}
    {!ctx && !error && <div className="aip-loading">Lade Profil, Health Hub und Statistik…</div>}

    {ctx && step === 1 && form && <>
      <div className="aip-checklist">
        <b>📊 Diese Daten hat die KI aus deinem Profil, Health Hub &amp; Statistik geladen</b>
        <ul>
          {checklist.map(item => <li key={item.id} className={item.ok ? 'ok' : ''}>
            <span aria-hidden="true">{item.ok ? '✓' : '○'}</span>
            <span>{item.label}</span>
            <small>{item.detail}</small>
          </li>)}
        </ul>
      </div>
      <div className="aip-grid">
        <label className="aip-field"><span>Geschlecht</span>
          <select value={form.sex} onChange={e => setForm({ ...form, sex: e.target.value, figureType: `${e.target.value === 'female' ? 'w' : 'm'}${selectedIndex + 1}` })}>
            <option value="male">Männlich</option><option value="female">Weiblich</option>
          </select></label>
        <label className="aip-field"><span>Alter</span>
          <input inputMode="numeric" value={form.age} onChange={e => setForm({ ...form, age: e.target.value })} /></label>
        <label className="aip-field"><span>Größe (cm)</span>
          <input inputMode="decimal" value={form.heightCm} onChange={e => setForm({ ...form, heightCm: e.target.value })} /></label>
        <label className="aip-field"><span>Gewicht (kg)</span>
          <input inputMode="decimal" value={form.weightKg} onChange={e => setForm({ ...form, weightKg: e.target.value })} /></label>
        <label className="aip-field"><span>Zielgewicht (kg)</span>
          <input inputMode="decimal" value={form.targetWeightKg ?? ''} onChange={e => setForm({ ...form, targetWeightKg: e.target.value })} /></label>
        <label className="aip-field"><span>Bauch (cm)</span>
          <input inputMode="decimal" value={form.bellyCm ?? ''} onChange={e => setForm({ ...form, bellyCm: e.target.value })} /></label>
        <label className="aip-field"><span>Brust (cm)</span>
          <input inputMode="decimal" value={form.chestCm ?? ''} onChange={e => setForm({ ...form, chestCm: e.target.value })} /></label>
        <label className="aip-field"><span>Arm (cm)</span>
          <input inputMode="decimal" value={form.armCm ?? ''} onChange={e => setForm({ ...form, armCm: e.target.value })} /></label>
        <label className="aip-field"><span>Bein (cm)</span>
          <input inputMode="decimal" value={form.legCm ?? ''} onChange={e => setForm({ ...form, legCm: e.target.value })} /></label>
      </div>
      <button type="button" className="btn primary aip-next" onClick={() => setStep(2)}>Weiter → Figurtyp &amp; Ziel</button>
    </>}

    {ctx && step === 2 && form && <>
      <div className="aip-figures">
        {figures.map(f => <button key={f.id} type="button" className={'aip-figurebtn' + (form.figureType === f.id ? ' on' : '')}
          aria-pressed={form.figureType === f.id} onClick={() => setForm({ ...form, figureType: f.id })}>
          <FigureZones index={f.index} sex={form.sex} selected={form.figureType === f.id} size={40} />
          <span>#{f.index + 1}</span>
          <small>{f.label}</small>
        </button>)}
      </div>
      <div className="aip-legend">
        <span><i className="muscle" />Muskel-Zonen (Schultern, Brust, Beine)</span>
        <span><i className="fat" />Fett-Zonen (Bauch, Core, Flanken)</span>
      </div>
      <div className="aip-note">Vorausgewählt aus deinen Körperdaten{ctx.body?.bmi ? ` (BMI ${fmt(ctx.body.bmi, 1)})` : ''}. Du kannst jeden Typ wählen.</div>
      <div className="aip-nav"><button type="button" className="btn" onClick={() => setStep(1)}>Zurück</button>
        <button type="button" className="btn primary" onClick={() => setStep(3)}>Weiter → Ziel &amp; Zeitraum</button></div>
    </>}

    {ctx && step === 3 && <>
      <div className="aip-label">Was soll die KI erstellen?</div>
      <div className="aip-chips">{[['both', 'Trainingsplan + Ernährungsplan (Frühstück, Mittagessen, Abendessen)'], ['training', 'Nur Trainingsplan'], ['nutrition', 'Nur Ernährungsplan']].map(([id, label]) =>
        <button key={id} type="button" className={'aip-chip' + (choices.mode === id ? ' on' : '')} onClick={() => setChoices({ ...choices, mode: id })}>{label}</button>)}</div>
      <div className="aip-label">Ziel</div>
      <div className="aip-chips">{GOALS.map(([id, label]) =>
        <button key={id} type="button" className={'aip-chip' + (choices.goal === id ? ' on' : '')} onClick={() => setChoices({ ...choices, goal: id })}>{label}</button>)}</div>
      <div className="aip-label">Alltagstätigkeit</div>
      <div className="aip-chips">{PROFESSIONS.map(([id, label]) =>
        <button key={id} type="button" className={'aip-chip' + (choices.profession === id ? ' on' : '')} onClick={() => setChoices({ ...choices, profession: id })}>{label}</button>)}</div>
      <div className="aip-note">
        {ctx.schedule
          ? `Tagesablauf: ${ctx.schedule.employment === 'work' ? `Arbeit ${ctx.schedule.workStart || '?'}–${ctx.schedule.workEnd || '?'}` : 'keine feste Arbeit'}. Training kommt in die freie Zeit.`
          : 'Noch kein Tagesablauf hinterlegt.'}{' '}
        <a href="#/health-hub/account?sub=tagesablauf" onClick={() => {
          close?.()
          if (typeof window !== 'undefined') window.location.hash = '#/health-hub/account?sub=tagesablauf'
        }}>⏰ Tagesablauf &amp; Kalender</a>
      </div>
      <div className="aip-label">Sport-Level</div>
      <div className="aip-chips">{SPORT_LEVELS.map(([id, label]) =>
        <button key={id} type="button" className={'aip-chip' + (choices.sportLevel === id ? ' on' : '')} onClick={() => setChoices({ ...choices, sportLevel: id })}>{label}</button>)}</div>
      <div className="aip-note">„Noch keinen Sport" und „Wenig beweglich" starten sanft; Schritte und Gewichte steigen automatisch alle 2–4 Wochen.</div>
      <div className="aip-label">Zeitraum</div>
      <div className="aip-chips">{PERIODS.map(([weeks, label]) =>
        <button key={weeks} type="button" className={'aip-chip' + (Number(choices.periodWeeks) === weeks ? ' on' : '')} onClick={() => setChoices({ ...choices, periodWeeks: weeks })}>{label}</button>)}</div>
      <div className="aip-label">Wöchentliche Abnahme: <b>{choices.rateKgWeek} kg</b></div>
      <input type="range" min="0.5" max="2" step="0.25" value={choices.rateKgWeek} onChange={e => setChoices({ ...choices, rateKgWeek: Number(e.target.value) })} aria-label="Wöchentliche Abnahme" />
      <div className="aip-label">Strikte Ausschlüsse &amp; Allergien</div>
      <div className="aip-chips">{(options.exclusions || []).map(e =>
        <button key={e.id} type="button" className={'aip-chip' + (choices.exclusions.includes(e.id) ? ' on' : '')}
          onClick={() => setChoices({ ...choices, exclusions: choices.exclusions.includes(e.id) ? choices.exclusions.filter(x => x !== e.id) : [...choices.exclusions, e.id] })}>{e.label}</button>)}</div>
      {(choices.customExclusions || []).length > 0 && <div className="aip-chips">
        {choices.customExclusions.map(x => <button key={x} type="button" className="aip-chip on" aria-label={`${x} entfernen`}
          onClick={() => setChoices(c => ({ ...c, customExclusions: c.customExclusions.filter(v => v !== x) }))}>{x} ✕</button>)}
      </div>}
      <div className="aip-addrows">
        <div className="aip-addrow">
          <input value={newAllergy} onChange={e => setNewAllergy(e.target.value)} placeholder="Eigene Allergie, z. B. Haselnüsse"
            onKeyDown={e => { if (e.key === 'Enter') addCustom('allergy', newAllergy, setNewAllergy) }} maxLength={40} />
          <button type="button" onClick={() => addCustom('allergy', newAllergy, setNewAllergy)}>+ Hinzufügen</button>
        </div>
        <div className="aip-addrow">
          <input value={newExclusion} onChange={e => setNewExclusion(e.target.value)} placeholder="Weiterer Ausschluss, z. B. Lamm, Pilze"
            onKeyDown={e => { if (e.key === 'Enter') addCustom('exclusion', newExclusion, setNewExclusion) }} maxLength={40} />
          <button type="button" onClick={() => addCustom('exclusion', newExclusion, setNewExclusion)}>+ Hinzufügen</button>
        </div>
      </div>
      <div className="aip-nav"><button type="button" className="btn" onClick={() => setStep(2)}>Zurück</button>
        <button type="button" className="btn primary" disabled={!!busy} onClick={generate}>{busy === 'generate' ? 'KI erstellt dein Programm…' : '✨ KI-Programm erstellen'}</button></div>
    </>}

    {ctx && step === 4 && program && <>
      <div className="aip-program">
        {program.transformation && <div className="aip-transform">
          <b>🚀 Dein KI-Transformations- &amp; Prognose-Bericht</b>
          <p>{program.transformation}</p>
        </div>}
        <p className="aip-summary">{program.summary}</p>
        {program.note && <div className="aip-note">{program.note}</div>}
        <div className="aip-section">
          <b>🏋️ Trainingswoche</b>
          {(program.training || []).map(d => <div key={d.weekday + d.name} className="aip-day">
            <div className="aip-day-head"><b>{WEEKDAYS[d.weekday - 1] || '?'} · {d.name}</b><small>{d.focus}</small></div>
            <ul>{d.exercises.map((e, i) => <li key={i}>
              <span>{e.name}</span>
              <span>{e.sets}×{e.reps} {e.unit === 's' ? 's' : e.unit === 'min' ? 'Min' : e.startWeightKg > 0 ? `· ${fmt(e.startWeightKg, 1)} kg` : ''}</span>
            </li>)}</ul>
            {d.exercises[0]?.progression && <small className="aip-prog">↗ {d.exercises[0].progression}</small>}
          </div>)}
        </div>
        {program.mealPlan?.days?.length > 0 && <div className="aip-section">
          <b>🍽️ 7-Tage-Ernährungsplan (Mo–So)</b>
          {program.mealPlan.days.map(d => <div key={d.weekday} className="aip-mealday">
            <div className="aip-day-head"><b>{WEEKDAYS[d.weekday - 1]}</b>
              <small>{fmt((d.meals || []).reduce((a, m) => a + (Number(m.kcal) || 0), 0))} kcal</small></div>
            {(d.meals || []).map((m, k) => <div key={k} className="aip-mealrow">
              <span className="aip-mealslot">{{ breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen' }[m.slot] || m.slot}</span>
              <span className="aip-mealtitle">{m.title}</span>
              <span className="aip-mealkcal">{fmt(m.kcal)} kcal{m.timeMin ? ` · ${fmt(m.timeMin)} Min.` : ''}</span>
            </div>)}
          </div>)}
          {program.mealPlan.note && <small className="aip-note">{program.mealPlan.note}</small>}
        </div>}

        <div className="aip-section">
          <b>🥗 Ernährung &amp; Schritte</b>
          <div className="aip-macros">
            <span><b>{fmt(program.nutrition?.kcal)}</b> kcal</span>
            <span><b>{fmt(program.nutrition?.protein_g)}</b> g Protein</span>
            <span><b>{fmt(program.nutrition?.carbs_g)}</b> g KH</span>
            <span><b>{fmt(program.nutrition?.fat_g)}</b> g Fett</span>
            <span><b>{fmt(program.nutrition?.stepsGoal)}</b> Schritte</span>
          </div>
          {program.nutrition?.note && <div className="aip-note">{program.nutrition.note}</div>}
          {program.nutrition?.recipes?.length > 0 && <div className="aip-recipes">Passende Rezepte: {program.nutrition.recipes.map(r => r.title).join(' · ')}</div>}
        </div>
        {program.prognosis && <div className="aip-section">
          <b>📈 Prognose · {program.prognosis.periodWeeks} Wochen</b>
          <div className="aip-prog-line">
            Erwartet: <b>{program.prognosis.expected?.direction > 0 ? '+' : program.prognosis.expected?.direction < 0 ? '−' : '±'}{fmt(program.prognosis.expected?.minKg, 1)} bis {fmt(program.prognosis.expected?.maxKg, 1)} kg</b>
            {' '}· Gewicht danach {fmt(program.prognosis.expected?.minWeightKg, 1)}–{fmt(program.prognosis.expected?.maxWeightKg, 1)} kg
          </div>
        </div>}
        {program.coaching?.length > 0 && <ul className="aip-coaching">{program.coaching.map((c, i) => <li key={i}>{c}</li>)}</ul>}
      </div>
      {msg && <div className="aip-ok" role="status">{msg}</div>}
      <div className="aip-nav">
        <button type="button" className="btn" onClick={() => setStep(3)}>Zurück</button>
        <button type="button" className="btn primary" disabled={!!busy} onClick={apply}>
          {busy === 'apply' ? 'Übernimmt…' : '✓ Dieses KI-Programm jetzt übernehmen'}
        </button>
      </div>
    </>}
  </div>
}

export const aiProgramSheet = () => useUI.getState().openSheet(close => <AiProgramStudio close={close} />)
