/* Stay Fit: the Huawei-style calorie counter, the ingredient builder, the recipe browser with
 * its portion calculator, the meal-photo scan, the shopping list and the AI coach settings.
 * It is one file of small views; HealthHub.jsx mounts StayFitView in a tab and the Konto
 * center mounts the three panels (AI settings, nutrition settings, shopping list).
 *
 * Every number comes from the module's own API: /nutrition/summary is the day model (target,
 * training bonus, intake, buffer), so this screen and Start's card can never disagree. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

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
const signed = (v, digits = 0) => (num(v) == null ? '-' : `${num(v) > 0 ? '+' : ''}${fmt(v, digits)}`)
const dayLabel = d => (d ? new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '')
const SLOTS = [
  { id: 'breakfast', label: 'Frühstück', icon: '🌅' },
  { id: 'lunch', label: 'Mittagessen', icon: '☀️' },
  { id: 'dinner', label: 'Abendessen', icon: '🌙' },
  { id: 'snack', label: 'Snack', icon: '🍎' }
]
const slotLabel = id => SLOTS.find(s => s.id === id)?.label || 'Snack'

const unitOptions = food => {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [base, base === 'ml' ? 'Liter' : 'kg']
  if (Number(food?.gramsPerPiece) > 0) out.push(food.pieceLabel || 'Stück')
  return [...new Set(out)]
}
/** The one-tap amounts the builder offers: half a piece, a whole one, 100/250 g, 100 ml, 1 litre. */
const amountPresets = food => {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = []
  if (Number(food?.gramsPerPiece) > 0) {
    const label = food.pieceLabel || 'Stück'
    out.push([0.5, label, `½ ${label}`], [1, label, `1 ${label}`])
  }
  if (base === 'ml') out.push([100, 'ml', '100 ml'], [1, 'Liter', '1 Liter'])
  else out.push([100, 'g', '100 g'], [250, 'g', '250 g'])
  return out
}
const gramsOf = (qty, unit, food) => {
  const n = Math.max(0, Number(qty) || 0)
  const u = String(unit || 'g').toLowerCase()
  if (u === 'kg' || u === 'l' || u === 'liter') return n * 1000
  if (u === 'stück' || u === 'stk' || u === 'piece' || u === (food?.pieceLabel || '').toLowerCase()) return n * (Number(food?.gramsPerPiece) || 100)
  return n
}
const lineNutrients = (food, qty, unit) => {
  const f = gramsOf(qty, unit, food) / 100
  return {
    grams: Math.round(gramsOf(qty, unit, food) * 10) / 10,
    kcal: Math.round((Number(food?.kcal100) || 0) * f),
    protein_g: Math.round((Number(food?.protein100) || 0) * f * 10) / 10,
    carbs_g: Math.round((Number(food?.carbs100) || 0) * f * 10) / 10,
    fat_g: Math.round((Number(food?.fat100) || 0) * f * 10) / 10
  }
}
const sumLines = lines => lines.reduce((s, l) => ({
  kcal: s.kcal + (Number(l.kcal) || 0), protein_g: s.protein_g + (Number(l.protein_g) || 0),
  carbs_g: s.carbs_g + (Number(l.carbs_g) || 0), fat_g: s.fat_g + (Number(l.fat_g) || 0)
}), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 })

/* ------------------------------------------------------------------ gauge */

/** Huawei's semicircle: a deficit on the left (green), eating over on the right (amber), a
 * needle that moves with the day. -1200 … +1200, 0 at the top. */
export function SemiGauge({ gauge }) {
  const g = gauge || { pct: 0.5, value: 0, tone: 'deficit' }
  const angle = -180 + g.pct * 180
  const rad = (deg) => (deg * Math.PI) / 180
  const polar = (r, deg) => [100 + r * Math.cos(rad(deg)), 110 + r * Math.sin(rad(deg))]
  const arc = (r, from, to) => {
    const [x1, y1] = polar(r, from)
    const [x2, y2] = polar(r, to)
    return `M ${x1} ${y1} A ${r} ${r} 0 ${Math.abs(to - from) > 180 ? 1 : 0} 1 ${x2} ${y2}`
  }
  const needle = polar(74, angle)
  const color = g.tone === 'deficit' ? '#34D399' : g.tone === 'slight' ? '#FBBF24' : '#FB923C'
  return <div className="hh-sf-gauge" role="img" aria-label={`${g.value <= 0 ? 'Defizit' : 'Überschuss'} ${fmt(Math.abs(g.value))} kcal`}>
    <svg viewBox="0 0 200 120" aria-hidden="true">
      <path d={arc(78, -180, 180)} className="hh-sf-gauge-track" />
      <path d={arc(78, 0, 180)} className="hh-sf-gauge-surplus" />
      <path d={arc(78, -180, 0)} className="hh-sf-gauge-deficit" />
      <line x1="100" y1="110" x2={needle[0]} y2={needle[1]} stroke={color} strokeWidth="4" strokeLinecap="round" />
      <circle cx="100" cy="110" r="6" fill={color} />
    </svg>
    <div className="hh-sf-gauge-text">
      <strong style={{ color }}>{signed(g.value)} kcal</strong>
      <span>{g.value <= 0 ? 'Defizit heute' : 'Überschuss heute'}</span>
    </div>
    <div className="hh-sf-gauge-scale"><span>−1200</span><span>0</span><span>+1200</span></div>
  </div>
}

/* ---------------------------------------------------------------- macros */

const MACROS = [
  { key: 'protein', label: 'Protein', color: '#34D399' },
  { key: 'carbs', label: 'Kohlenhydrate', color: '#60A5FA' },
  { key: 'fat', label: 'Gesunde Fette', color: '#FBBF24' }
]

export function MacroRing({ macros }) {
  const consumed = macros?.consumed || {}
  const parts = [
    { key: 'protein', color: '#34D399', value: Math.max(0, Number(consumed.protein_g) || 0) },
    { key: 'carbs', color: '#60A5FA', value: Math.max(0, Number(consumed.carbs_g) || 0) },
    { key: 'fat', color: '#FBBF24', value: Math.max(0, Number(consumed.fat_g) || 0) }
  ]
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  const r = 34, c = 2 * Math.PI * r
  let offset = 0
  return <div className="hh-sf-ring">
    <svg viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r={r} className="hh-sf-ring-bg" />
      {parts.map(p => {
        const len = (p.value / total) * c
        const el = <circle key={p.key} cx="42" cy="42" r={r} fill="none" stroke={p.color} strokeWidth="9"
          strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-offset} transform="rotate(-90 42 42)" />
        offset += len
        return el
      })}
    </svg>
    <div className="hh-sf-ring-center"><strong>{fmt(consumed.kcal)}</strong><span>kcal</span></div>
  </div>
}

export function MacroBars({ macros }) {
  const target = macros?.target || {}
  const consumed = macros?.consumed || {}
  return <div className="hh-sf-macros">
    {MACROS.map(m => {
      const key = m.key === 'protein' ? 'protein_g' : m.key === 'carbs' ? 'carbs_g' : 'fat_g'
      const goal = num(target[key]) || 0
      const have = num(consumed[key]) || 0
      const pct = goal > 0 ? Math.min(100, Math.round((have / goal) * 100)) : 0
      return <div key={m.key} className="hh-sf-macro">
        <div className="hh-sf-macro-head"><span>{m.label}</span><b>{fmt(have)} / {fmt(goal)} g</b></div>
        <div className="hh-bar"><span style={{ width: pct + '%', background: m.color }} /></div>
      </div>
    })}
  </div>
}

/* -------------------------------------------------------------- week bars */

function WeekBars({ series, unit = 'kcal' }) {
  const rows = Array.isArray(series) ? series : []
  if (!rows.length) return <div className="hh-empty-chart">Noch keine Woche</div>
  const max = Math.max(1, ...rows.map(r => Math.max(Number(r.intake) || 0, (Number(r.rest) || 0) + (Number(r.activity) || 0) + (Number(r.training) || 0))))
  const avg = (key) => Math.round(rows.reduce((a, r) => a + (Number(r[key]) || 0), 0) / rows.length)
  return <div className="hh-sf-week">
    <div className="hh-sf-week-bars" role="img" aria-label="Woche: Verbrauch und Aufnahme">
      {rows.map(r => {
        const rest = Number(r.rest) || 0, act = Number(r.activity) || 0, train = Number(r.training) || 0
        const h = v => Math.max(0, Math.min(100, (v / max) * 100))
        const intake = Number(r.intake) || 0
        return <div key={r.day} className="hh-sf-week-col">
          <div className="hh-sf-week-stack">
            <span className="base" style={{ height: h(rest) + '%' }} title={`Ruhe ${fmt(rest)}`} />
            <span className="act" style={{ height: h(act) + '%' }} title={`Aktivität ${fmt(act)}`} />
            <span className="train" style={{ height: h(train) + '%' }} title={`Training ${fmt(train)}`} />
            {intake > 0 && <i className="intake" style={{ bottom: h(intake) + '%' }} title={`Gegessen ${fmt(intake)}`} />}
          </div>
          <span className="hh-sf-week-day">{new Date(r.day + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' })}</span>
        </div>
      })}
    </div>
    <div className="hh-sf-week-legend">
      <span><i className="base" />Ruhe</span><span><i className="act" />Aktivität</span>
      <span><i className="train" />Training</span><span><i className="intake" />Gegessen</span>
    </div>
    <div className="hh-sf-week-avg">
      <div><span>Ø Defizit</span><b>{signed(avg('deficit'))} {unit}</b></div>
      <div><span>Ø Aufnahme</span><b>{fmt(avg('intake'))} {unit}</b></div>
      <div><span>Ø Verbraucht</span><b>{fmt(avg('rest') + avg('activity') + avg('training'))} {unit}</b></div>
    </div>
  </div>
}

/* ------------------------------------------------------------ meal entries */

function MealEntry({ day, slot = 'snack', defaultKcal = 0, onClose, onSaved }) {
  const [mode, setMode] = useState(defaultKcal > 0 ? 'quick' : 'search')
  const [query, setQuery] = useState('')
  const [foods, setFoods] = useState([])
  const [lines, setLines] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [quick, setQuick] = useState({ name: '', kcal: defaultKcal > 0 ? String(Math.round(defaultKcal)) : '', protein: '', carbs: '', fat: '' })
  const [mealSlot, setMealSlot] = useState(slot)
  const searchTimer = useRef(null)

  useEffect(() => {
    clearTimeout(searchTimer.current)
    searchTimer.current = setTimeout(() => {
      getJson(`nutrition/foods?q=${encodeURIComponent(query)}`).then(d => setFoods(d.foods || [])).catch(e => setError(e.message))
    }, 180)
    return () => clearTimeout(searchTimer.current)
  }, [query])

  const addFood = food => {
    setLines(ls => {
      const hit = ls.find(l => String(l.food.id) === String(food.id) && l.unit === unitOptions(food)[0])
      if (hit) return ls.map(l => (l === hit ? { ...l, qty: (Number(l.qty) || 0) + 100 } : l))
      return [...ls, { food, qty: 100, unit: unitOptions(food)[0] }]
    })
  }
  const setLine = (idx, patch) => setLines(ls => ls.map((l, i) => (i === idx ? { ...l, ...patch } : l)))
  const removeLine = idx => setLines(ls => ls.filter((_, i) => i !== idx))
  const computed = lines.map(l => ({ ...l, ...lineNutrients(l.food, l.qty, l.unit) }))
  const totals = sumLines(computed)

  const save = async () => {
    setError('')
    setBusy(true)
    try {
      if (mode === 'quick') {
        await sendJson('nutrition/meals', 'POST', {
          day, slot: mealSlot, name: quick.name || slotLabel(mealSlot), source: 'manual',
          kcal: Number(String(quick.kcal).replace(',', '.')) || 0,
          protein_g: Number(String(quick.protein).replace(',', '.')) || 0,
          carbs_g: Number(String(quick.carbs).replace(',', '.')) || 0,
          fat_g: Number(String(quick.fat).replace(',', '.')) || 0
        })
      } else {
        if (!lines.length) throw new Error('Noch keine Zutat.')
        await sendJson('nutrition/meals', 'POST', {
          day, slot: mealSlot, source: 'builder',
          items: lines.map(l => ({ foodId: l.food.id, qty: Number(l.qty) || 0, unit: l.unit }))
        })
      }
      onSaved?.()
      onClose?.()
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }

  return <div className="hh-sheet-back" onClick={onClose}>
    <div className="hh-sheet hh-sf-sheet" role="dialog" aria-modal="true" aria-label="Mahlzeit eintragen" onClick={e => e.stopPropagation()}>
      <div className="hh-sheet-head">
        <h2>Mahlzeit eintragen</h2>
        <button type="button" className="hh-iconbtn" onClick={onClose} aria-label="Schließen">✕</button>
      </div>
      <div className="hh-seg" role="group" aria-label="Eingabeart">
        {[['search', 'Zutaten'], ['quick', 'Schnell']].map(([id, label]) =>
          <button key={id} type="button" className={'hh-seg-btn' + (mode === id ? ' on' : '')} onClick={() => setMode(id)}>{label}</button>)}
      </div>
      <div className="hh-form-row" style={{ marginTop: 8 }}>
        <label className="hh-field"><span>Mahlzeit</span>
          <select value={mealSlot} onChange={e => setMealSlot(e.target.value)}>
            {SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <label className="hh-field"><span>Tag</span><input type="date" value={day} readOnly /></label>
      </div>

      {mode === 'search' ? <>
        <label className="hh-field"><span>Lebensmittel suchen</span>
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="z. B. Hähnchen, Hafer, Skyr" />
        </label>
        <div className="hh-sf-foodlist">
          {foods.slice(0, 24).map(f => <button key={f.id} type="button" className="hh-sf-food" onClick={() => addFood(f)}>
            <span>{f.name}{f.brand ? <small> · {f.brand}</small> : ''}</span>
            <small>{fmt(f.kcal100)} kcal / 100 {f.basis === 'ml' ? 'ml' : 'g'}</small>
          </button>)}
        </div>
        {lines.length > 0 && <div className="hh-sf-lines">
          {computed.map((l, i) => <div key={i} className="hh-sf-line">
            <div className="hh-sf-line-main">
              <div className="hh-sf-line-name">{l.food.name}</div>
              <div className="hh-sf-presets">{amountPresets(l.food).map(([qty, unit, label]) =>
                <button key={label} type="button" className="hh-chip" onClick={() => setLine(i, { qty, unit })}>{label}</button>)}
              </div>
            </div>
            <input className="hh-sf-qty" inputMode="decimal" value={l.qty} aria-label={`Menge ${l.food.name}`}
              onChange={e => setLine(i, { qty: e.target.value })} />
            <select value={l.unit} aria-label={`Einheit ${l.food.name}`} onChange={e => setLine(i, { unit: e.target.value })}>
              {unitOptions(l.food).map(u => <option key={u} value={u}>{u}</option>)}
            </select>
            <b>{fmt(l.kcal)} kcal</b>
            <button type="button" className="hh-iconbtn" onClick={() => removeLine(i)} aria-label={`${l.food.name} entfernen`}>✕</button>
          </div>)}
        </div>}
        {lines.length > 0 && <div className="hh-sf-totals">
          <b>{fmt(totals.kcal)} kcal</b>
          <span>P {fmt(totals.protein_g)} g · KH {fmt(totals.carbs_g)} g · F {fmt(totals.fat_g)} g</span>
        </div>}
      </> : <div className="hh-form-row" style={{ flexWrap: 'wrap' }}>
        <label className="hh-field" style={{ flex: '1 1 100%' }}><span>Name</span><input value={quick.name} onChange={e => setQuick({ ...quick, name: e.target.value })} placeholder="z. B. Puffer-Mahlzeit" /></label>
        <label className="hh-field"><span>Kalorien</span><input inputMode="decimal" value={quick.kcal} onChange={e => setQuick({ ...quick, kcal: e.target.value })} /></label>
        <label className="hh-field"><span>Protein (g)</span><input inputMode="decimal" value={quick.protein} onChange={e => setQuick({ ...quick, protein: e.target.value })} /></label>
        <label className="hh-field"><span>Kohlenhydrate (g)</span><input inputMode="decimal" value={quick.carbs} onChange={e => setQuick({ ...quick, carbs: e.target.value })} /></label>
        <label className="hh-field"><span>Fett (g)</span><input inputMode="decimal" value={quick.fat} onChange={e => setQuick({ ...quick, fat: e.target.value })} /></label>
      </div>}

      {error && <div className="hh-error small" role="alert">{error}</div>}
      <button type="button" className="hh-btn primary hh-sheet-save" disabled={busy} onClick={save}>{busy ? 'Speichert…' : 'Eintragen'}</button>
    </div>
  </div>
}

/* ---------------------------------------------------------------- recipes */

function RecipeDetail({ recipe, day, onLogged, onClose }) {
  const [portions, setPortions] = useState(1)
  const [people, setPeople] = useState(recipe.servings || 2)
  const [slot, setSlot] = useState('dinner')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const per = recipe.perServing || {}
  const mine = {
    kcal: Math.round((per.kcal || 0) * portions), protein_g: Math.round((per.protein_g || 0) * portions * 10) / 10,
    carbs_g: Math.round((per.carbs_g || 0) * portions * 10) / 10, fat_g: Math.round((per.fat_g || 0) * portions * 10) / 10
  }
  const run = async (fn, ok) => {
    setBusy(true); setMsg('')
    try { await fn(); setMsg(ok) } catch (e) { setMsg(e.message) } finally { setBusy(false) }
  }
  return <div className="hh-sf-recipe-detail">
    <div className="hh-row"><b>{recipe.title}</b><button type="button" className="hh-link" onClick={onClose}>Schließen</button></div>
    <div className="hh-sub">{[recipe.servings ? `Rezept für ${recipe.servings}` : '', recipe.timeMin ? `${recipe.timeMin} Min` : '', ...(recipe.tags || [])].filter(Boolean).join(' · ')}</div>
    <div className="hh-sf-totals">
      <b>{fmt(per.kcal)} kcal / Portion</b>
      <span>P {fmt(per.protein_g, 1)} g · KH {fmt(per.carbs_g, 1)} g · F {fmt(per.fat_g, 1)} g</span>
    </div>
    {recipe.lines?.length > 0 && <ul className="hh-sf-ingredients">
      {recipe.lines.map((l, i) => <li key={i}><span>{l.name}</span><span>{fmt(l.qty, 1)} {l.unit}</span></li>)}
    </ul>}
    {recipe.steps?.length > 0 && <ol className="hh-sf-steps">{recipe.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>}

    <div className="hh-sf-calc">
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">Für wie viele Personen kochen?</span>
        <div className="hh-sf-stepper">
          <button type="button" onClick={() => setPeople(p => Math.max(1, p - 1))} aria-label="Weniger Personen">−</button>
          <b>{people}</b>
          <button type="button" onClick={() => setPeople(p => Math.min(20, p + 1))} aria-label="Mehr Personen">+</button>
        </div>
        <button type="button" className="hh-btn secondary" disabled={busy} onClick={() => run(
          () => sendJson(`nutrition/recipes/${encodeURIComponent(recipe.id)}/shopping`, 'POST', { week: day, people }),
          'Zutaten auf der Einkaufsliste.')}>Zutaten auf die Einkaufsliste</button>
      </div>
      <div className="hh-sf-calc-block">
        <span className="hh-sf-calc-label">Wie viel isst DU?</span>
        <div className="hh-seg" role="group" aria-label="Portionen">
          {[0.5, 1, 1.5, 2].map(p => <button key={p} type="button" className={'hh-seg-btn' + (portions === p ? ' on' : '')} onClick={() => setPortions(p)}>{p === 0.5 ? '½' : p} Portion{p === 1 ? '' : 'en'}</button>)}
        </div>
        <div className="hh-sf-totals"><b>{fmt(mine.kcal)} kcal</b><span>P {fmt(mine.protein_g, 1)} g · KH {fmt(mine.carbs_g, 1)} g · F {fmt(mine.fat_g, 1)} g</span></div>
        <div className="hh-form-row">
          <label className="hh-field"><span>Als</span>
            <select value={slot} onChange={e => setSlot(e.target.value)}>{SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
          </label>
          <button type="button" className="hh-btn primary" disabled={busy} onClick={() => run(
            () => sendJson(`nutrition/recipes/${encodeURIComponent(recipe.id)}/log`, 'POST', { day, slot, portions }),
            'Im Tagebuch gespeichert.')}>Ins Tagebuch</button>
        </div>
      </div>
    </div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

function RecipeBrowser({ day, settings, onLogged }) {
  const [q, setQ] = useState('')
  const [goal, setGoal] = useState('')
  const [recipes, setRecipes] = useState(null)
  const [open, setOpen] = useState(null)
  const [error, setError] = useState('')
  const goals = settings?.options?.recipeGoals || []

  useEffect(() => {
    let alive = true
    getJson(`nutrition/recipes?q=${encodeURIComponent(q)}&goal=${encodeURIComponent(goal)}`)
      .then(d => { if (alive) setRecipes(d.recipes || []) })
      .catch(e => { if (alive) setError(e.message) })
    return () => { alive = false }
  }, [q, goal])

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Rezepte</h2>
      <div className="hh-sub">Gefiltert nach deinen Ausschlüssen. Nicht passende Gerichte werden ausgeblendet.</div></div></div>
    <label className="hh-field"><span>Suchen</span><input value={q} onChange={e => setQ(e.target.value)} placeholder="Gericht oder Zutat" /></label>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      <button type="button" className={'hh-chip' + (goal === '' ? ' on' : '')} onClick={() => setGoal('')}>Alle</button>
      {goals.map(g => <button key={g.id} type="button" className={'hh-chip' + (goal === g.id ? ' on' : '')} onClick={() => setGoal(g.id)}>{g.label}</button>)}
    </div>
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {!recipes && <div className="hh-loading">Rezepte laden…</div>}
    {recipes && recipes.length === 0 && <div className="hh-empty">Kein Rezept passt zu Filter und Ausschlüssen.</div>}
    <div className="hh-sf-recipelist">
      {recipes && recipes.map(r => <div key={r.id} className="hh-sf-recipe">
        <button type="button" className="hh-sf-recipe-head" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
          <span>
            <b>{r.title}</b>
            <small>{fmt(r.perServing?.kcal)} kcal · P {fmt(r.perServing?.protein_g, 1)} g{r.timeMin ? ` · ${r.timeMin} Min` : ''}</small>
          </span>
          <span className="hh-tile-go" aria-hidden="true">{open === r.id ? '▾' : '›'}</span>
        </button>
        <div className="hh-sf-tags">{(r.tags || []).map(tag => <span key={tag} className="hh-tag">{tag}</span>)}</div>
        {open === r.id && <RecipeDetail recipe={r} day={day} onLogged={onLogged} onClose={() => setOpen(null)} />}
      </div>)}
    </div>
  </div>
}

/* -------------------------------------------------------------- photo scan */

function PhotoScan({ day, onLogged }) {
  const [slot, setSlot] = useState('lunch')
  const [note, setNote] = useState('')
  const [log, setLog] = useState(true)
  const [preview, setPreview] = useState(null)
  const [estimate, setEstimate] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const fileRef = useRef(null)

  const readFile = file => new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
    reader.onerror = () => reject(new Error('Foto konnte nicht gelesen werden.'))
    reader.readAsDataURL(file)
  })

  const scan = async file => {
    if (!file) return
    setError(''); setEstimate(null); setBusy(true)
    try {
      const dataBase64 = await readFile(file)
      setPreview(URL.createObjectURL(file))
      const out = await sendJson('nutrition/photo-scan', 'POST', {
        day, slot, note, log, dataBase64, mime: file.type || 'image/jpeg'
      })
      setEstimate(out.estimate)
      if (out.meal) onLogged?.()
    } catch (e) { setError(e.message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Foto-Scan</h2>
      <div className="hh-sub">Ein Foto vom Teller, die KI schätzt Gericht, Kalorien und Makros.</div></div></div>
    <div className="hh-form-row">
      <label className="hh-field"><span>Mahlzeit</span>
        <select value={slot} onChange={e => setSlot(e.target.value)}>{SLOTS.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select>
      </label>
      <label className="hh-field"><span>Hinweis (optional)</span>
        <input value={note} onChange={e => setNote(e.target.value)} placeholder="z. B. mit extra Öl" />
      </label>
    </div>
    <label className="hh-check"><input type="checkbox" checked={log} onChange={e => setLog(e.target.checked)} /> Schätzung direkt ins Tagebuch eintragen</label>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => scan(e.target.files?.[0])} />
    {busy && <div className="hh-note">Foto wird geschätzt…</div>}
    {preview && <img className="hh-sf-photo" src={preview} alt="Dein Essensfoto" />}
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {estimate && <div className="hh-sf-estimate">
      <b>{estimate.dish}</b>
      <div className="hh-sf-totals"><b>{fmt(estimate.kcal)} kcal</b>
        <span>P {fmt(estimate.protein_g)} g · KH {fmt(estimate.carbs_g)} g · F {fmt(estimate.fat_g)} g · Sicherheit {estimate.confidence}</span></div>
      {estimate.items?.length > 0 && <ul className="hh-sf-ingredients">{estimate.items.map((i, n) => <li key={n}><span>{i.name}</span><span>{fmt(i.kcal)} kcal</span></li>)}</ul>}
      {estimate.notes && <p className="hh-note">{estimate.notes}</p>}
    </div>}
  </div>
}

/* ------------------------------------------------------------- shopping */

export function ShoppingList({ day = todayISO() }) {
  const [week, setWeek] = useState(() => {
    const d = new Date(day + 'T12:00:00Z')
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
    return d.toISOString().slice(0, 10)
  })
  const [scope, setScope] = useState('week')
  const [items, setItems] = useState([])
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState('g')
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    try {
      const q = scope === 'day' ? `&day=${day}` : ''
      const out = await getJson(`nutrition/shopping?week=${week}${q}`)
      setItems(out.items || [])
    } catch (e) { setError(e.message) }
  }, [week, scope, day])
  useEffect(() => { load() }, [load])

  const toggle = async item => {
    try {
      await sendJson(`nutrition/shopping/${item.id}`, 'PUT', { checked: !item.checked })
      setItems(list => list.map(i => (i.id === item.id ? { ...i, checked: !i.checked } : i)))
    } catch (e) { setError(e.message) }
  }
  const remove = async item => {
    try {
      await sendJson(`nutrition/shopping/${item.id}`, 'DELETE', {})
      setItems(list => list.filter(i => i.id !== item.id))
    } catch (e) { setError(e.message) }
  }
  const add = async () => {
    const n = name.trim()
    if (!n) return
    try {
      const out = await sendJson('nutrition/shopping', 'POST', {
        week, day: scope === 'day' ? day : null, name: n,
        amount: amount === '' ? null : Number(String(amount).replace(',', '.')), unit
      })
      setItems(list => [...list, out.item]); setName(''); setAmount('')
    } catch (e) { setError(e.message) }
  }
  const clearChecked = async () => {
    try {
      await sendJson(`nutrition/shopping/checked?week=${week}`, 'DELETE', {})
      setItems(list => list.filter(i => !i.checked))
    } catch (e) { setError(e.message) }
  }
  const exportList = async () => {
    setMsg('')
    try {
      const out = await getJson(`nutrition/shopping/export?week=${week}`)
      if (navigator.share) {
        await navigator.share({ title: 'Einkaufsliste', text: out.text }).catch(() => {})
        setMsg('Geteilt.')
        return
      }
      const blob = new Blob([out.text], { type: 'text/plain;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = `einkaufsliste-${week}.txt`; a.click()
      URL.revokeObjectURL(url)
      setMsg('Einkaufsliste gespeichert.')
    } catch (e) { setError(e.message) }
  }
  const open = items.filter(i => !i.checked).length

  return <div className="hh-card">
    <div className="hh-card-head">
      <div className="hh-card-title"><h2>Einkaufsliste</h2><div className="hh-sub">Woche ab {dayLabel(week)} · {open} offen</div></div>
      <div className="hh-card-right"><button type="button" className="hh-link" onClick={exportList}>Exportieren</button></div>
    </div>
    <div className="hh-row" style={{ gap: 6, marginBottom: 10 }}>
      <button type="button" className="hh-iconbtn" aria-label="Vorige Woche" onClick={() => setWeek(w => addDays(w, -7))}>‹</button>
      <div className="hh-seg" role="group" aria-label="Umfang" style={{ flex: 1 }}>
        {[['week', 'Woche'], ['day', 'Tag']].map(([id, label]) =>
          <button key={id} type="button" className={'hh-seg-btn' + (scope === id ? ' on' : '')} onClick={() => setScope(id)}>{label}</button>)}
      </div>
      <button type="button" className="hh-iconbtn" aria-label="Nächste Woche" onClick={() => setWeek(w => addDays(w, 7))}>›</button>
    </div>
    <div className="hh-form-row">
      <label className="hh-field" style={{ flex: '2 1 120px' }}><span>Artikel</span>
        <input value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }} placeholder="z. B. Haferflocken" /></label>
      <label className="hh-field" style={{ flex: '1 1 60px' }}><span>Menge</span>
        <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label className="hh-field" style={{ flex: '1 1 60px' }}><span>Einheit</span>
        <select value={unit} onChange={e => setUnit(e.target.value)}>{['g', 'kg', 'ml', 'Liter', 'Stück', 'Packung'].map(u => <option key={u} value={u}>{u}</option>)}</select></label>
      <button type="button" className="hh-btn primary" style={{ alignSelf: 'flex-end' }} onClick={add}>+</button>
    </div>
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {items.length === 0 && <div className="hh-empty">Noch nichts auf der Liste. Rezepte oder der KI-Coach füllen sie.</div>}
    <ul className="hh-sf-shoplist">
      {items.map(i => <li key={i.id} className={i.checked ? 'done' : ''}>
        <label className="hh-check">
          <input type="checkbox" checked={i.checked} onChange={() => toggle(i)} />
          <span>{i.amount != null ? `${fmt(i.amount, 1)} ${i.unit} ` : ''}{i.name}</span>
        </label>
        <button type="button" className="hh-iconbtn" aria-label={`${i.name} löschen`} onClick={() => remove(i)}>✕</button>
      </li>)}
    </ul>
    {items.some(i => i.checked) && <button type="button" className="hh-btn secondary" onClick={clearChecked}>Erledigte löschen</button>}
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

/* ------------------------------------------------------------ AI settings */

const PROVIDERS = [['gemini', 'Gemini'], ['openai', 'OpenAI'], ['anthropic', 'Anthropic'], ['custom', 'Eigener']]
const GOAL_MODES = [['cut', 'Abnehmen'], ['bulk', 'Muskelaufbau'], ['recomposition', 'Rekomposition'], ['wellbeing', 'Wohlbefinden']]

export function AiSettingsPanel() {
  const [ai, setAi] = useState(null)
  const [form, setForm] = useState({ provider: 'gemini', model: '', apiKey: '', baseUrl: '', goalMode: 'recomposition' })
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('nutrition/ai-settings').then(d => {
      setAi(d.ai)
      setForm(f => ({ ...f, provider: d.ai.provider, model: d.ai.model, baseUrl: d.ai.baseUrl, goalMode: d.ai.goalMode }))
    }).catch(e => setError(e.message))
  }, [])

  const save = async () => {
    setMsg(''); setError('')
    try {
      const out = await sendJson('nutrition/ai-settings', 'PUT', {
        provider: form.provider, model: form.model, baseUrl: form.baseUrl, goalMode: form.goalMode,
        ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {})
      })
      setAi(out.ai); setForm(f => ({ ...f, apiKey: '' }))
      setMsg('Gespeichert.')
    } catch (e) { setError(e.message) }
  }
  const clearKey = async () => {
    try {
      const out = await sendJson('nutrition/ai-settings', 'PUT', { clearKey: true })
      setAi(out.ai); setMsg('Schlüssel entfernt.')
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Einstellungen</h2>
      <div className="hh-sub">Für Foto-Scan und KI-Coach. Der Schlüssel bleibt auf deinem Server und wird nie an die App ausgeliefert.</div></div></div>
    <div className="hh-seg" role="group" aria-label="Anbieter" style={{ marginBottom: 10 }}>
      {PROVIDERS.map(([id, label]) => <button key={id} type="button" className={'hh-seg-btn' + (form.provider === id ? ' on' : '')} onClick={() => setForm({ ...form, provider: id })}>{label}</button>)}
    </div>
    <label className="hh-field"><span>Modell</span>
      <input value={form.model} onChange={e => setForm({ ...form, model: e.target.value })}
        placeholder={form.provider === 'gemini' ? 'gemini-2.0-flash' : form.provider === 'anthropic' ? 'claude-3-5-haiku-latest' : 'gpt-4o-mini'} /></label>
    <label className="hh-field"><span>Persönlicher API-Schlüssel</span>
      <input type="password" value={form.apiKey} onChange={e => setForm({ ...form, apiKey: e.target.value })}
        placeholder={ai?.hasKey ? `gespeichert: ${ai.keyHint}` : 'noch keiner gespeichert'} autoComplete="off" /></label>
    {form.provider === 'custom' && <label className="hh-field"><span>Basis-URL</span>
      <input value={form.baseUrl} onChange={e => setForm({ ...form, baseUrl: e.target.value })} placeholder="https://…/v1" /></label>}
    <span className="hh-sf-calc-label">Coach-Ziel</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {GOAL_MODES.map(([id, label]) => <button key={id} type="button" className={'hh-chip' + (form.goalMode === id ? ' on' : '')} onClick={() => setForm({ ...form, goalMode: id })}>{label}</button>)}
    </div>
    <div className="hh-actions">
      <button type="button" className="hh-btn primary" onClick={save}>Speichern</button>
      {ai?.hasKey && <button type="button" className="hh-btn secondary" onClick={clearKey}>Schlüssel entfernen</button>}
    </div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </div>
}

/* ------------------------------------------------------- nutrition settings */

export function NutritionSettingsPanel({ day = todayISO(), onSaved }) {
  const [settings, setSettings] = useState(null)
  const [form, setForm] = useState(null)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    getJson('nutrition/settings').then(d => {
      setSettings(d.settings)
      setForm({
        kcalTarget: d.settings.kcalTarget ?? '', proteinTargetG: d.settings.proteinTargetG ?? '',
        strictMode: d.settings.strictMode, photoProof: d.settings.photoProof,
        exclusions: d.settings.exclusions || [], preferredProteins: d.settings.preferredProteins || []
      })
    }).catch(e => setError(e.message))
  }, [])

  if (!form) return <div className="hh-card"><div className="hh-loading">Einstellungen laden…</div>{error && <div className="hh-error small">{error}</div>}</div>
  const toggleIn = (key, value) => setForm(f => ({
    ...f, [key]: f[key].includes(value) ? f[key].filter(v => v !== value) : [...f[key], value]
  }))
  const save = async () => {
    setMsg(''); setError('')
    try {
      const out = await sendJson('nutrition/settings', 'PUT', {
        kcalTarget: form.kcalTarget === '' ? null : Number(form.kcalTarget),
        proteinTargetG: form.proteinTargetG === '' ? null : Number(form.proteinTargetG),
        strictMode: form.strictMode, photoProof: form.photoProof,
        exclusions: form.exclusions, preferredProteins: form.preferredProteins
      })
      setSettings(out.settings)
      setMsg('Gespeichert.')
      onSaved?.(out.settings)
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>Ernährungseinstellung</h2>
      <div className="hh-sub">Ziele und was auf deinem Teller nie vorkommt.</div></div></div>
    <div className="hh-form-row">
      <label className="hh-field"><span>Tagesziel (kcal, leer = berechnet)</span>
        <input inputMode="decimal" value={form.kcalTarget} onChange={e => setForm({ ...form, kcalTarget: e.target.value })} placeholder="z. B. 2100" /></label>
      <label className="hh-field"><span>Proteinziel (g)</span>
        <input inputMode="decimal" value={form.proteinTargetG} onChange={e => setForm({ ...form, proteinTargetG: e.target.value })} placeholder="z. B. 160" /></label>
    </div>
    <label className="hh-check"><input type="checkbox" checked={form.strictMode} onChange={e => setForm({ ...form, strictMode: e.target.checked })} /> Strenger Abnehm-Modus</label>
    <label className="hh-check"><input type="checkbox" checked={form.photoProof} onChange={e => setForm({ ...form, photoProof: e.target.checked })} /> Täglicher Mahlzeiten-Foto-Nachweis</label>
    <span className="hh-sf-calc-label" style={{ marginTop: 10 }}>Ausschlüsse & Allergien (strikt)</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {(settings?.options?.exclusions || []).map(e => <button key={e.id} type="button" className={'hh-chip' + (form.exclusions.includes(e.id) ? ' on' : '')} onClick={() => toggleIn('exclusions', e.id)}>{e.label}</button>)}
    </div>
    <span className="hh-sf-calc-label">Bevorzugte Proteinquellen</span>
    <div className="hh-chips" style={{ marginBottom: 10 }}>
      {(settings?.options?.proteinSources || []).map(p => <button key={p} type="button" className={'hh-chip' + (form.preferredProteins.includes(p) ? ' on' : '')} onClick={() => toggleIn('preferredProteins', p)}>{p}</button>)}
    </div>
    <div className="hh-actions"><button type="button" className="hh-btn primary" onClick={save}>Speichern</button></div>
    {msg && <p className="hh-note" role="status">{msg}</p>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </div>
}

/* ------------------------------------------------------------- AI coach */

function AiCoach({ day, settings }) {
  const [prompt, setPrompt] = useState('')
  const [days, setDays] = useState(7)
  const [plan, setPlan] = useState(null)
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const generate = async () => {
    setError(''); setMsg(''); setPlan(null); setBusy(true)
    try {
      const out = await sendJson('nutrition/coach', 'POST', { day, prompt, days })
      setPlan(out.plan)
      setText(out.plan ? '' : out.text)
    } catch (e) { setError(e.message) } finally { setBusy(false) }
  }
  const toShopping = async () => {
    const items = (plan?.shopping || []).map(i => ({ name: i.name, amount: i.amount, unit: i.unit }))
    if (!items.length) { setMsg('Der Plan enthält keine Einkaufsliste.'); return }
    try {
      await sendJson('nutrition/shopping/from-plan', 'POST', { week: day, items })
      setMsg(`${items.length} Zutaten auf der Einkaufsliste.`)
    } catch (e) { setError(e.message) }
  }

  return <div className="hh-card">
    <div className="hh-card-head"><div className="hh-card-title"><h2>KI-Coach</h2>
      <div className="hh-sub">Ein abgestimmter Ernährungs- und Trainingsplan, mit deinen Ausschlüssen und deinem Ziel.</div></div></div>
    <label className="hh-field"><span>Wunsch (optional)</span>
      <textarea value={prompt} onChange={e => setPrompt(e.target.value)} rows={2} placeholder="z. B. abwechslungsreich, viel Fisch, 20 Min Frühstück" /></label>
    <div className="hh-form-row">
      <label className="hh-field"><span>Zeitraum</span>
        <select value={days} onChange={e => setDays(Number(e.target.value))}>{[1, 3, 7, 14].map(d => <option key={d} value={d}>{d} Tag{d === 1 ? '' : 'e'}</option>)}</select></label>
      <button type="button" className="hh-btn primary" style={{ alignSelf: 'flex-end' }} disabled={busy} onClick={generate}>{busy ? 'Denkt…' : 'Plan erstellen'}</button>
    </div>
    {settings?.exclusions?.length > 0 && <div className="hh-note">Beachtet: {(settings.options.exclusions || []).filter(e => settings.exclusions.includes(e.id)).map(e => e.label).join(', ')}.</div>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
    {plan?.summary && <p className="hh-sf-coach-summary">{plan.summary}</p>}
    {plan?.days?.length > 0 && <div className="hh-sf-coach-days">
      {plan.days.map((d, i) => <div key={i} className="hh-sf-coach-day">
        <b>{d.day || `Tag ${i + 1}`}</b>
        {d.training && <small>{d.training}</small>}
        <ul>{...(d.meals || []).map((m, n) => <li key={n}><span>{slotLabel(m.slot)} · {m.name}</span><span>{fmt(m.kcal)} kcal</span></li>)}</ul>
      </div>)}
    </div>}
    {plan?.shopping?.length > 0 && <>
      <span className="hh-sf-calc-label" style={{ marginTop: 10 }}>Einkaufsliste</span>
      <ul className="hh-sf-ingredients">{(plan.shopping || []).map((i, n) => <li key={n}><span>{i.name}</span><span>{i.amount != null ? `${fmt(i.amount, 1)} ${i.unit || ''}` : ''}</span></li>)}</ul>
      <button type="button" className="hh-btn secondary" onClick={toShopping}>Alles auf die Einkaufsliste</button>
    </>}
    {plan?.notes?.length > 0 && <ul className="hh-notes">{plan.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
    {text && <pre className="hh-preview">{text.slice(0, 4000)}</pre>}
    {msg && <p className="hh-note" role="status">{msg}</p>}
  </div>
}

/* --------------------------------------------------------------- the view */

export function StayFitView({ day, onDay }) {
  const [summary, setSummary] = useState(null)
  const [error, setError] = useState('')
  const [entry, setEntry] = useState(null)
  const [panel, setPanel] = useState('day')

  const load = useCallback(async () => {
    try {
      setSummary(await getJson(`nutrition/summary?day=${day}`))
      setError('')
    } catch (e) { setError(e.message) }
  }, [day])
  useEffect(() => { load() }, [load])

  const settings = summary?.settings || {}
  const totalKcal = Number(summary?.totals?.kcal) || 0
  const bySlot = useMemo(() => {
    const map = Object.fromEntries(SLOTS.map(s => [s.id, { kcal: 0, meals: [] }]))
    for (const m of summary?.meals || []) {
      const row = map[m.slot] || map.snack
      row.kcal += Number(m.kcal) || 0
      row.meals.push(m)
    }
    return map
  }, [summary])

  const removeMeal = async meal => {
    try {
      await sendJson(`nutrition/meals/${meal.id}`, 'DELETE', {})
      load()
    } catch (e) { setError(e.message) }
  }

  const free = summary ? Math.round(summary.free) : 0
  const proof = summary?.photoProof

  return <div className="hh-sf">
    <div className="hh-health-head">
      <div className="hh-titleblock">
        <div className="hh-titleline"><h1>Stay Fit</h1><span className="hh-probadge">Huawei Health Pro</span></div>
        <div className="hh-statusline">{dayLabel(day)} · Kalorien, Makros und Trainingspuffer</div>
      </div>
      <div className="hh-head-actions">
        <button type="button" className="hh-iconbtn" aria-label="Voriger Tag" onClick={() => onDay?.(addDays(day, -1))}>‹</button>
        <button type="button" className="hh-iconbtn" aria-label="Nächster Tag" onClick={() => onDay?.(addDays(day, 1))}>›</button>
      </div>
    </div>

    {error && <div className="hh-error" role="alert">{error}</div>}
    {!summary && !error && <div className="hh-loading">Stay Fit laden…</div>}

    {summary && <>
      <div className={'hh-sf-buffer' + (free < 0 ? ' over' : '')}>
        <div>
          <strong>{free >= 0 ? `+${fmt(free)} kcal frei` : `${fmt(-free)} kcal über dem Ziel`}</strong>
          {summary.trainingBonus > 0 && <span> (inkl. +{fmt(summary.trainingBonus)} kcal Trainings-Bonus)</span>}
          <small>Ziel {fmt(summary.basisTarget)} + Training {fmt(summary.trainingBonus)} − gegessen {fmt(summary.intake)}</small>
        </div>
        <button type="button" className="hh-btn primary" onClick={() => setEntry({ slot: 'snack', defaultKcal: free > 0 ? free : 0 })}>+ Puffer-Mahlzeit</button>
      </div>
      {free < 0 && <div className="hh-note" style={{ color: 'var(--orange)' }}>
        {fmt(-free)} kcal über dem Ziel. Ein Spaziergang oder eine leichtere Mahlzeit am Abend gleicht das aus, kein Grund, heute streng zu sein.
      </div>}

      <div className="hh-card hh-sf-hero">
        <SemiGauge gauge={summary.deficit} />
        <div className="hh-sf-hero-row">
          <div><span>Verbrauch</span><b>{fmt(summary.consumption)}</b><small>Ruhe {fmt(summary.rest)} + Aktivität {fmt(summary.activity)}</small></div>
          <div><span>Aufgenommen</span><b>{fmt(summary.intake)}</b><small>Ziel {fmt(summary.target?.kcal)} kcal</small></div>
          <div><span>Training</span><b>{fmt(summary.training)}</b><small>Bonus heute</small></div>
        </div>
        <div className="hh-sf-hero-macros">
          <MacroRing macros={summary.macros} />
          <MacroBars macros={summary.macros} />
        </div>
      </div>

      <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Mahlzeiten</h2>
          <div className="hh-sub">{fmt(totalKcal)} kcal heute aus {summary.meals.length} Einträgen</div></div>
          <div className="hh-card-right"><button type="button" className="hh-link" onClick={() => setEntry({ slot: 'lunch' })}>+ Eintragen</button></div></div>
        <div className="hh-sf-meals">
          {SLOTS.map(s => <div key={s.id} className="hh-sf-meal">
            <div className="hh-sf-meal-head">
              <span><b>{s.icon} {s.label}</b><small>{fmt(bySlot[s.id]?.kcal)} kcal</small></span>
              <button type="button" className="hh-iconbtn" aria-label={`${s.label} hinzufügen`} onClick={() => setEntry({ slot: s.id })}>+</button>
            </div>
            {bySlot[s.id]?.meals.map(m => <div key={m.id} className="hh-sf-meal-row">
              <span>{m.name}</span>
              <span>{fmt(m.kcal)} kcal</span>
              <button type="button" className="hh-iconbtn" aria-label={`${m.name} löschen`} onClick={() => removeMeal(m)}>✕</button>
            </div>)}
          </div>)}
        </div>
      </div>

      {(settings.strictMode || settings.photoProof) && <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Foto-Nachweis</h2>
          <div className="hh-sub">{settings.strictMode ? 'Strenger Abnehm-Modus: ' : ''}Ein Foto pro Tag hält dich ehrlich.</div></div></div>
        {proof ? <div className="hh-row"><span>Heute hinterlegt · {new Date(proof.createdAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
          <a className="hh-link" href={proof.url} target="_blank" rel="noreferrer">Ansehen</a></div>
          : <PhotoProof day={day} onSaved={load} />}
      </div>}

      <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Woche</h2><div className="hh-sub">Verbrauch (gestapelt) und was du gegessen hast</div></div></div>
        <WeekBars series={summary.series} />
      </div>

      <div className="hh-seg" role="tablist" aria-label="Bereich" style={{ marginTop: 4 }}>
        {[['day', 'Heute'], ['recipes', 'Rezepte'], ['photo', 'Foto-Scan'], ['coach', 'KI-Coach'], ['shopping', 'Einkauf']].map(([id, label]) =>
          <button key={id} type="button" role="tab" aria-selected={panel === id} className={'hh-seg-btn' + (panel === id ? ' on' : '')} onClick={() => setPanel(id)}>{label}</button>)}
      </div>

      {panel === 'recipes' && <RecipeBrowser day={day} settings={settings} onLogged={load} />}
      {panel === 'photo' && <PhotoScan day={day} onLogged={load} />}
      {panel === 'coach' && <AiCoach day={day} settings={settings} />}
      {panel === 'shopping' && <ShoppingList day={day} />}
      {panel === 'day' && <div className="hh-card">
        <div className="hh-card-head"><div className="hh-card-title"><h2>Dein Tag</h2><div className="hh-sub">Ziel und Aufnahme, transparent gerechnet</div></div></div>
        <div className="hh-breakdown">
          <div><span>Grundumsatz</span><b>{fmt(summary.bmr)} kcal</b></div>
          <div><span>Ruhe + Alltag</span><b>{fmt(summary.rest)} kcal</b></div>
          <div><span>Aktivität (Huawei)</span><b>{fmt(summary.activity)} kcal</b></div>
          <div><span>openGym-Training</span><b>+{fmt(summary.training)} kcal</b></div>
          <div><span>Gesamtverbrauch</span><b>{fmt(summary.consumption)} kcal</b></div>
          <div><span>Kalorienziel</span><b>{fmt(summary.target?.kcal)} kcal</b></div>
          <div><span>Protein · KH · Fett</span><b>{fmt(summary.target?.protein_g)} · {fmt(summary.target?.carbs_g)} · {fmt(summary.target?.fat_g)} g</b></div>
        </div>
        <div className="hh-note">{summary.targetSource === 'custom'
          ? 'Dein eigenes Tagesziel aus den Ernährungseinstellungen wird verwendet.'
          : 'Das Ziel ist aus deinem Profil, Gewicht und Fokus berechnet. Eigene Ziele setzt du in Konto → Ernährung.'}</div>
      </div>}
    </>}

    {entry && <MealEntry day={day} slot={entry.slot} defaultKcal={entry.defaultKcal} onClose={() => setEntry(null)} onSaved={load} />}
  </div>
}

function PhotoProof({ day, onSaved }) {
  const fileRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const upload = async file => {
    if (!file) return
    setBusy(true); setError('')
    try {
      const dataBase64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '')
        reader.onerror = () => reject(new Error('Foto konnte nicht gelesen werden.'))
        reader.readAsDataURL(file)
      })
      await sendJson('nutrition/photo-proof', 'POST', { day, dataBase64, mime: file.type || 'image/jpeg' })
      onSaved?.()
    } catch (e) { setError(e.message) } finally { setBusy(false); if (fileRef.current) fileRef.current.value = '' }
  }
  return <>
    <input ref={fileRef} type="file" accept="image/*" capture="environment" disabled={busy} onChange={e => upload(e.target.files?.[0])} />
    {busy && <div className="hh-note">Foto wird gespeichert…</div>}
    {error && <div className="hh-error small" role="alert">{error}</div>}
  </>
}
