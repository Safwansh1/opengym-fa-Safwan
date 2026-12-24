/* Full-screen step-by-step cooking mode for one meal of the Ernährungsplan (#prep-view).
 * Step 1 is the ingredient checklist, then the recipe's own steps with their photos,
 * then "Guten Appetit!" with Abbrechen or logging the meal into Stay Fit. */
import { useMemo, useState } from 'react'
import './PlanNutrition.css'

const fmt = (v, digits = 1) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString('de-DE', { maximumFractionDigits: digits }))

export default function PlanPrepView({ meal, onClose, onAddMissing, onEnter }) {
  const [phase, setPhase] = useState('check')
  const [step, setStep] = useState(0)
  const [checked, setChecked] = useState(() => new Set())
  const [busy, setBusy] = useState(false)

  const ingredients = meal?.ingredients || []
  const steps = useMemo(() => (meal?.steps || []).map(s => typeof s === 'string' ? { title: s, desc: '', img: null } : s), [meal])
  const missing = ingredients.filter(i => !checked.has(i.name))
  const total = steps.length + 1
  const pct = phase === 'done' ? 100 : phase === 'check' ? Math.round(100 / total) : Math.round(((step + 2) / total) * 100)
  const current = steps[step]

  const leaveCheck = () => {
    if (missing.length) onAddMissing?.(missing)
    setPhase('step')
    setStep(0)
  }
  const finish = async () => {
    setBusy(true)
    try { await onEnter?.(1) } finally { setBusy(false) }
  }

  return <div id="prep-view" className="plan-prep" role="dialog" aria-modal="true" aria-label={`Rezept vorbereiten: ${meal?.title || ''}`}>
    <div className="plan-prep-head">
      <b>{phase === 'check' ? 'Checkliste' : phase === 'done' ? 'Guten Appetit!' : `Schritt ${step + 1} von ${steps.length}`}</b>
      <button type="button" className="plan-prep-close" onClick={onClose}>✕ Schließen</button>
    </div>
    <div className="plan-prep-bar"><span style={{ width: `${pct}%` }} /></div>

    <div className="plan-prep-body">
      {phase === 'check' && <>
        <h2>Hast du alle Zutaten?</h2>
        <div className="plan-prep-sub">{meal?.title}</div>
        <ul className="plan-prep-ing">
          {ingredients.map((i, k) => <li key={k}>
            <label>
              <input type="checkbox" checked={checked.has(i.name)} onChange={e => setChecked(c => {
                const n = new Set(c); e.target.checked ? n.add(i.name) : n.delete(i.name); return n
              })} />
              <span>{i.name}</span>
            </label>
            <span>{i.qty != null ? `${fmt(i.qty, 1)} ${i.unit || ''}` : ''}</span>
          </li>)}
        </ul>
        <div className="plan-prep-actions">
          <button type="button" className="plan-prep-btn primary" onClick={leaveCheck} disabled={!steps.length}>Nächster Schritt ›</button>
        </div>
      </>}

      {phase === 'step' && current && <>
        {current.img && <div className="plan-prep-img"><img src={current.img} alt={current.title || `Schritt ${step + 1}`} /></div>}
        <h2>{current.title || `Schritt ${step + 1}`}</h2>
        {current.desc && <p className="plan-prep-desc">{current.desc}</p>}
        <div className="plan-prep-actions">
          <button type="button" className="plan-prep-btn" onClick={() => {
            if (step === 0) setPhase('check')
            else setStep(s => s - 1)
          }}>‹ Zurück</button>
          <button type="button" className="plan-prep-btn primary" onClick={() => {
            if (step >= steps.length - 1) setPhase('done')
            else setStep(s => s + 1)
          }}>{step >= steps.length - 1 ? 'Abschließen ›' : 'Nächster Schritt ›'}</button>
        </div>
      </>}

      {phase === 'done' && <>
        <div className="plan-prep-done-emoji">🍽️</div>
        <h2>Guten Appetit!</h2>
        <div className="plan-prep-sub">{meal?.title}</div>
        <div className="plan-prep-macros">{fmt(meal?.kcal, 0)} kcal · P {fmt(meal?.protein_g)} g · KH {fmt(meal?.carbs_g)} g · F {fmt(meal?.fat_g)} g</div>
        <div className="plan-prep-actions">
          <button type="button" className="plan-prep-btn" onClick={onClose}>Abbrechen</button>
          <button type="button" className="plan-prep-btn primary" disabled={busy} onClick={finish}>
            + In Stay Fit eintragen &amp; schließen
          </button>
        </div>
      </>}
    </div>
  </div>
}
