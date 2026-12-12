/* Recipes on Start: a compact sheet over Health Hub's Stay Fit recipe library, filtered by the
 * account's strict exclusions. Two calculators live here: "for how many people" (what to buy)
 * and "how much do YOU eat" (what lands in the diary). The per-serving numbers come from the
 * module's API, so this sheet never re-derives nutrition from ingredients.
 *
 * German labels on purpose, like the whole Health Hub feature (modules/health_hub). */
import { useEffect, useMemo, useState } from 'react'
import { useUI } from '../store/useUI.js'
import { Button } from './ui.jsx'
import { todayISO } from '../lib/format.js'
import './StayFitBuffer.css'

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

const SLOTS = [['breakfast', 'Frühstück'], ['lunch', 'Mittag'], ['dinner', 'Abend'], ['snack', 'Snack']]
const PORTIONS = [0.5, 1, 1.5, 2]
const portionLabel = p => (p === 0.5 ? '½' : p) + ' Portion' + (p === 1 ? '' : 'en')

function RecipeSheet({ close, day = todayISO(), onSaved }) {
  const [settings, setSettings] = useState(null)
  const [q, setQ] = useState('')
  const [goal, setGoal] = useState('')
  const [recipes, setRecipes] = useState(null)
  const [detail, setDetail] = useState(null)
  const [portions, setPortions] = useState(1)
  const [slot, setSlot] = useState('dinner')
  const [people, setPeople] = useState(2)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getJson('nutrition/settings').then(d => setSettings(d.settings)).catch(() => {})
  }, [])
  useEffect(() => {
    let alive = true
    getJson(`nutrition/recipes?q=${encodeURIComponent(q)}&goal=${encodeURIComponent(goal)}`)
      .then(d => { if (alive) setRecipes(d.recipes || []) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [q, goal])

  const open = async id => {
    setDetail(null); setMsg(''); setPortions(1)
    try {
      const out = await getJson(`nutrition/recipes/${encodeURIComponent(id)}`)
      setDetail(out.recipe)
      setPeople(out.recipe.servings || 2)
    } catch (e) { setError(e.message) }
  }
  const run = async (fn, ok) => {
    setBusy(true); setMsg(''); setError('')
    try { await fn(); setMsg(ok); onSaved?.() } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const per = detail?.perServing || {}
  const mine = useMemo(() => ({
    kcal: Math.round((per.kcal || 0) * portions),
    protein: Math.round((per.protein_g || 0) * portions * 10) / 10,
    carbs: Math.round((per.carbs_g || 0) * portions * 10) / 10,
    fat: Math.round((per.fat_g || 0) * portions * 10) / 10
  }), [per.kcal, per.protein_g, per.carbs_g, per.fat_g, portions])
  const goals = settings?.options?.recipeGoals || []

  return <>
    <h3>Rezepte &amp; Portionsrechner</h3>
    <div className="muted small">Gefiltert nach deinen Ausschlüssen. Was nicht passt, wird gar nicht erst gezeigt.</div>
    <div className="stayfit-field" style={{ marginTop: 10 }}><span>Suchen</span>
      <input className="field" value={q} onChange={e => setQ(e.target.value)} placeholder="Gericht oder Zutat" />
    </div>
    <div className="stayfit-goalchips">
      <button type="button" className={'stayfit-chip' + (goal === '' ? ' on' : '')} onClick={() => setGoal('')}>Alle</button>
      {goals.map(g => <button key={g.id} type="button" className={'stayfit-chip' + (goal === g.id ? ' on' : '')} onClick={() => setGoal(g.id)}>{g.label}</button>)}
    </div>
    {error && <div className="muted small" style={{ color: 'var(--red)', margin: '6px 0' }} role="alert">{error}</div>}
    {!recipes && <div className="muted small" style={{ padding: '10px 0' }}>Rezepte laden…</div>}
    {recipes && recipes.length === 0 && <div className="muted small" style={{ padding: '10px 0' }}>Kein Rezept passt zu Filter und Ausschlüssen.</div>}
    <div className="stayfit-recipes">
      {recipes && recipes.map(r => <div key={r.id} className="stayfit-recipe">
        <button type="button" className="stayfit-recipe-head" onClick={() => open(r.id)} aria-expanded={detail?.id === r.id}>
          <span><b>{r.title}</b><small>{fmt(r.perServing?.kcal)} kcal / Portion · P {fmt(r.perServing?.protein_g, 1)} g</small></span>
          <span aria-hidden="true">›</span>
        </button>
      </div>)}
    </div>

    {detail && <div className="stayfit-recipe-detail">
      <b>{detail.title}</b>
      <div className="muted small">{fmt(per.kcal)} kcal / Portion · P {fmt(per.protein_g, 1)} · KH {fmt(per.carbs_g, 1)} · F {fmt(per.fat_g, 1)} g</div>
      {detail.lines?.length > 0 && <ul className="stayfit-ingredients">
        {detail.lines.map((l, i) => <li key={i}><span>{l.name}</span><span>{fmt(l.qty, 1)} {l.unit}</span></li>)}
      </ul>}

      <div className="stayfit-calc">
        <div className="stayfit-calc-block">
          <span>Für wie viele Personen kochen?</span>
          <div className="stayfit-stepper">
            <button type="button" onClick={() => setPeople(p => Math.max(1, p - 1))} aria-label="Weniger Personen">−</button>
            <b>{people}</b>
            <button type="button" onClick={() => setPeople(p => Math.min(20, p + 1))} aria-label="Mehr Personen">+</button>
          </div>
          <Button size="sm" variant="tinted" disabled={busy} onClick={() => run(
            () => sendJson(`nutrition/recipes/${encodeURIComponent(detail.id)}/shopping`, 'POST', { week: day, people }),
            'Zutaten auf der Einkaufsliste.')}>Zutaten auf die Einkaufsliste</Button>
        </div>
        <div className="stayfit-calc-block">
          <span>Wie viel isst DU?</span>
          <div className="stayfit-portions">
            {PORTIONS.map(p => <button key={p} type="button" className={'stayfit-chip' + (portions === p ? ' on' : '')} onClick={() => setPortions(p)}>{portionLabel(p)}</button>)}
          </div>
          <div className="stayfit-mine"><b>{fmt(mine.kcal)} kcal</b><small>P {fmt(mine.protein, 1)} · KH {fmt(mine.carbs, 1)} · F {fmt(mine.fat, 1)} g</small></div>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            <select className="field" value={slot} onChange={e => setSlot(e.target.value)} aria-label="Mahlzeit" style={{ flex: '1 1 90px' }}>
              {SLOTS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <Button size="sm" variant="primary" disabled={busy} onClick={() => run(
              () => sendJson(`nutrition/recipes/${encodeURIComponent(detail.id)}/log`, 'POST', { day, slot, portions }),
              'Im Tagebuch gespeichert.')}>Ins Tagebuch</Button>
          </div>
        </div>
      </div>
      {msg && <div className="muted small" style={{ marginTop: 6 }} role="status">{msg}</div>}
    </div>}
    <div style={{ height: 10 }} />
    <Button variant="ghost" className="dim" onClick={close}>Schließen</Button>
  </>
}

export const stayFitRecipeSheet = (opts = {}) => useUI.getState().openSheet(close => <RecipeSheet close={close} {...opts} />)
