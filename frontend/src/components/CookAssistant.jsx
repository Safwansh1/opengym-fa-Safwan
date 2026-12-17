/* The Schritt-für-Schritt cook assistant for one meal of the Ernährungsplan (Mo–So).
 * Three steps: 1. Zutaten-Check, 2. die Arbeitsschritte nacheinander with their step
 * photos, 3. the last step shows the meal's own numbers for the chosen portion and
 * enters it into Stay Fit. Pure UI state over props; the store is not touched. */
import { useMemo, useState } from 'react'
import { Button } from './ui.jsx'
import './PlanNutrition.css'

const PORTIONS = [0.5, 1, 1.5, 2]
const PEOPLE = [1, 2, 3, 4, 5, 6]

const fmt = (v, digits = 1) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))
const round1 = v => Math.round(v * 10) / 10

export function CookAssistant({ meal, onClose, onAddMissing, onEnter }) {
  const servings = Number(meal?.recipe?.servings) || 1
  const [people, setPeople] = useState(1)
  const [portion, setPortion] = useState(1)
  const [checked, setChecked] = useState(() => new Set())
  const [phase, setPhase] = useState('check')
  const [step, setStep] = useState(0)

  const scale = people / servings
  const ingredients = useMemo(() => (meal?.ingredients || []).map(i => ({ ...i, qty: round1(Number(i.qty) || 0) * scale })), [meal, scale])
  const missing = ingredients.filter(i => !checked.has(i.name))
  const steps = meal?.steps || []
  const per = meal?.perServing || {}
  const own = {
    kcal: Math.round((per.kcal || 0) * portion),
    protein: Math.round((per.protein_g || 0) * portion * 10) / 10,
    carbs: Math.round((per.carbs_g || 0) * portion * 10) / 10,
    fat: Math.round((per.fat_g || 0) * portion * 10) / 10,
    fiber: Math.round((per.fiber_g || 0) * portion * 10) / 10
  }

  if (!steps.length) return null
  const current = steps[Math.min(step, steps.length - 1)]

  const checkAll = () => setChecked(new Set(ingredients.map(i => i.name)))
  const openPrep = () => {
    if (missing.length) onAddMissing(missing)
    setPhase('prep')
  }

  return <div className="cook-assistant">
    <h3>👨‍🍳 Schritt-für-Schritt: {meal?.title || 'Mahlzeit'}</h3>
    <div className="muted small">
      Koch für {people} {people === 1 ? 'Person' : 'Personen'}
      {servings > 1 ? ` · Rezept für ${servings} Personen` : ''} · Du isst {portion === 1 ? '1' : portion} Portion{portion === 1 ? '' : 'en'}
    </div>
    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
      <span>Koch-Personen:</span>
      {PEOPLE.map(n => <button key={n} type="button" className={'stayfit-chip' + (n === people ? ' on' : '')} onClick={() => setPeople(n)}>{n}</button>)}
      <span style={{ marginLeft: 10 }}>Deine Portion:</span>
      {PORTIONS.map(p => <button key={p} type="button" className={'stayfit-chip' + (p === portion ? ' on' : '')} onClick={() => setPortion(p)}>{p === 1 ? '1' : p}</button>)}
    </div>

    {phase === 'check' && <>
      <ul className="plan-ai-ing">
        {ingredients.map((i, k) => (
          <li key={k}>
            <span>
              <input type="checkbox" checked={checked.has(i.name)} onChange={e => setChecked(c => {
                const n = new Set(c); e.target.checked ? n.add(i.name) : n.delete(i.name); return n
              })} />
              {i.name} · {fmt(i.qty, 1)} {i.unit}
            </span>
            <span>{checked.has(i.name) ? '✓' : '✗'}</span>
          </li>
        ))}
      </ul>
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" onClick={checkAll}>✓ Alles einchecken</button>
        <Button size="sm" onClick={openPrep} disabled={phase !== 'check'}>Weiter zur Vorbereitung</Button>
      </div>
    </>}

    {phase === 'prep' && <>
      <div className="plan-ai-step">
        <div className="plan-ai-step-head">
          <b>Schritt {step + 1} von {steps.length}</b>
          <span className="row" style={{ gap: 6 }}>
            <button type="button" className="btn" disabled={step === 0} onClick={() => setStep(step - 1)}>Zurück</button>
            <button type="button" className="btn" disabled={step >= steps.length - 1} onClick={() => setStep(step + 1)}>Weiter</button>
          </span>
        </div>
        {current.img ? <img className="cook-step-img" src={current.img} alt={current.title || `Schritt ${step + 1}`} /> : null}
        <div>{typeof current === 'string' ? current : (current.title ? <div><b>{current.title}</b>{current.desc ? ` — ${current.desc}` : ''}</div> : '')}</div>
        {step === steps.length - 1 && <>
          <div className="plan-ai-detail">
            <b>Deine {portion === 1 ? '1 Portion' : `${portion} Portionen`}:</b>
            <div>{fmt(own.kcal)} kcal · P {fmt(own.protein)} g · KH {fmt(own.carbs)} g · F {fmt(own.fat)} g · Ballaststoffe {fmt(own.fiber)} g</div>
            <button type="button" className="btn primary" onClick={() => onEnter(portion)}>✓ Abschließen & in Stay Fit für heute eintragen</button>
          </div>
        </>}
      </div>
    </>}
    <button type="button" className="btn ghost" onClick={onClose}>Schließen</button>
  </div>
}
