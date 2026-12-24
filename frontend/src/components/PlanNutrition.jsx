/* The Ernährungsplan and Einkaufsliste tabs under Plan.
 * German labels on purpose: they belong to the Health Hub nutrition feature the same way
 * the Plan's indoor routines do. Every existing option (week reroll, Anpassen, exclusions,
 * export, checked clearing, ingredient missing-list) stays reachable. */
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { isoOf, startOfWeek, todayISO } from '../lib/format.js'
import { addDaysIso } from '../lib/dayflow.js'
import {
  DE_WEEKDAYS, DE_WEEKDAYS_SHORT, MEAL_SLOTS, SLOT_LABEL, SLOT_ICON,
  dayNutritionSummary, slotForShoppingItem, swapMealInPlan,
} from '../lib/plan-overview.js'
import { aiProgramSheet } from './AiProgramStudio.jsx'
import PlanPrepView from './PlanPrepView.jsx'
import './PlanNutrition.css'

export { SLOT_LABEL } from '../lib/plan-overview.js'
const SLOT_EMOJI = { breakfast: '🥣', lunch: '🍲', dinner: '🍽️' }
const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString('de-DE', { maximumFractionDigits: digits }))
const weekdayOf = iso => new Date(iso + 'T12:00:00').getDay() || 7
const mondayOf = iso => isoOf(startOfWeek(iso, 1))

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

async function getJson(path) {
  const res = await fetch('/health-hub/api/' + path, { credentials: 'include', headers: { accept: 'application/json' } })
  const out = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(out.error || `HTTP ${res.status}`)
  return out
}

const webRecipeUrl = title => `https://duckduckgo.com/?q=${encodeURIComponent(`Ernährungs-Docs oder TK Rezept ${title || ''}`)}`

/** Book one planned meal into Stay Fit for today. A recipe goes through the recipe log (so its
 * ingredients are kept); an AI-written meal is saved with its own numbers. */
export async function logPlannedMeal(meal, day = todayISO()) {
  if (meal?.recipeId) {
    return sendJson(`nutrition/recipes/${encodeURIComponent(meal.recipeId)}/log`, 'POST', { day, slot: meal.slot, portions: meal.portions || 1 })
  }
  return sendJson('nutrition/meals', 'POST', {
    day, slot: meal?.slot || 'lunch', name: meal?.title || 'Mahlzeit', source: 'coach',
    kcal: Number(meal?.kcal) || 0, protein_g: Number(meal?.protein_g) || 0,
    carbs_g: Number(meal?.carbs_g) || 0, fat_g: Number(meal?.fat_g) || 0
  })
}

export function NutritionPlanView() {
  const plan = useStore(s => s.S.aiMealPlan)
  const update = useStore(s => s.update)
  const toast = useUI(s => s.toast)
  const [weekOffset, setWeekOffset] = useState(0)
  const [selWeekday, setSelWeekday] = useState(() => weekdayOf(todayISO()))
  const [openKey, setOpenKey] = useState(null)
  const [cookMeal, setCookMeal] = useState(null)
  const [busy, setBusy] = useState('')
  const [loading, setLoading] = useState(false)

  // The server owns the current week. Opening Plan in a new week turns the menu over (new
  // recipes, new shopping list) without touching the training plan; the button below can do it
  // any time.
  useEffect(() => {
    let alive = true
    const ask = async () => {
      try {
        const out = await getJson(`nutrition/meal-plan?day=${todayISO()}`)
        if (!alive || !out.mealPlan?.days?.length) return
        const current = useStore.getState().S.aiMealPlan
        if (current?.week === out.mealPlan.week && JSON.stringify(current.days) === JSON.stringify(out.mealPlan.days)) return
        useStore.getState().update(S => { S.aiMealPlan = { ...out.mealPlan, _ts: Date.now() } })
        if (out.rotated) toast('Neue Woche, neue Gerichte: der Ernährungsplan wurde gedreht')
      } catch { /* no health hub session: the plan already in the core stays */ }
    }
    ask()
    return () => { alive = false }
  }, [toast])

  const reroll = async () => {
    setLoading(true)
    try {
      const out = await sendJson('nutrition/meal-plan/reroll', 'POST', { day: todayISO() })
      if (out.mealPlan?.days?.length) {
        useStore.getState().update(S => { S.aiMealPlan = { ...out.mealPlan, _ts: Date.now() } })
        setOpenKey(null)
        toast('Neue Gerichte für diese Woche, Einkaufsliste aktualisiert')
      }
    } catch (e) { toast(e.message) } finally { setLoading(false) }
  }

  const days = Array.isArray(plan?.days) ? plan.days : []
  const monday = addDaysIso(mondayOf(todayISO()), weekOffset * 7)
  const selectedIso = addDaysIso(monday, selWeekday - 1)
  const today = todayISO()
  const day = days.find(d => Number(d.weekday) === selWeekday)
  const meals = (day?.meals || []).slice().sort((a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot))
  const kcal = meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0)
  const avgKcal = days.length ? Math.round(days.reduce((a, d) => a + (d.meals || []).reduce((x, m) => x + (Number(m.kcal) || 0), 0), 0) / days.length) : 0
  const summary = dayNutritionSummary(useStore.getState().S, today)

  const addMissing = async ingredients => {
    for (const i of ingredients) {
      await sendJson('nutrition/shopping', 'POST', {
        week: monday, name: i.name, amount: i.qty, unit: i.unit
      })
    }
  }
  const swapOne = slot => {
    update(S => { S.aiMealPlan = swapMealInPlan(S.aiMealPlan, selWeekday, slot) })
    toast(`${SLOT_LABEL[slot]}: neues Gericht`)
  }
  const log = async (meal, key) => {
    setBusy(key)
    try {
      await logPlannedMeal(meal)
      toast(`${SLOT_LABEL[meal.slot] || 'Mahlzeit'} in Stay Fit eingetragen`)
    } catch (e) { toast(e.message) } finally { setBusy('') }
  }
  const stepWeek = delta => {
    const next = weekOffset + delta
    setWeekOffset(next)
    if (delta > 0 && selWeekday === 7) setSelWeekday(1)
    if (delta < 0 && selWeekday === 1) setSelWeekday(7)
  }
  const openMeal = meals.find(m => `${selWeekday}-${m.slot}` === openKey) || null

  if (!days.length) {
    return <div className="card plan-ai-empty">
      <div className="muted small">Noch kein KI-Ernährungsplan. Erstelle ein Programm, dann steht hier Frühstück, Mittagessen und Abendessen für Mo–So.</div>
      <button type="button" className="ai-pill" onClick={() => aiProgramSheet()}>✨ Mit KI Programm erstellen</button>
    </div>
  }

  return <div className="plan-nutrition">
    <div className="plan-nut-head">
      <div>
        <h3>Ernährungsplan (Mo–So)</h3>
        <div className="plan-nut-sub">Ø {fmt(avgKcal)} kcal pro Tag · {plan.note || 'aus deinem KI-Programm'}</div>
      </div>
      <div className="plan-nut-kcal"><b>{fmt(kcal)} kcal</b><small>{DE_WEEKDAYS[selWeekday - 1]}{selectedIso === today ? ' (Heute)' : ''}</small></div>
    </div>

    <div className="plan-daynav">
      <button type="button" className="plan-arrow" aria-label="Vorherige Woche" onClick={() => stepWeek(-1)}><IconChevron left /></button>
      <div className="plan-daystrip" role="tablist" aria-label="Wochentag">
        {DE_WEEKDAYS_SHORT.map((label, i) => {
          const wd = i + 1
          const dIso = addDaysIso(monday, i)
          return <button key={label} type="button" role="tab" aria-selected={selWeekday === wd}
            className={'plan-daychip' + (selWeekday === wd ? ' on' : '') + (dIso === today ? ' today' : '')}
            onClick={() => { setSelWeekday(wd); setOpenKey(null) }}>
            <span>{label}</span><small>{dIso.slice(8)}.</small>
            {dIso === today && <i className="plan-today-mark" aria-label="Heute" />}
          </button>
        })}
      </div>
      <button type="button" className="plan-arrow" aria-label="Nächste Woche" onClick={() => stepWeek(1)}><IconChevron /></button>
    </div>

    <div className="plan-nut-actions">
      <button type="button" className="plan-pill" disabled={loading} onClick={reroll}>
        {loading ? 'Würfelt…' : '🔄 Woche würfeln'}
      </button>
      <button type="button" className="plan-pill" onClick={() => aiProgramSheet()}>✨ Anpassen</button>
      <button type="button" className="plan-textlink" onClick={() => aiProgramSheet()}>Ausschlüsse</button>
      <span className="plan-nut-summary">{summary.text}</span>
    </div>

    <div className="plan-meal-list">
      {meals.map(m => {
        const key = `${selWeekday}-${m.slot}`
        return <div key={key} className="plan-meal-card card tap-host">
          <button type="button" className="plan-meal-main tap-main" onClick={() => setOpenKey(openKey === key ? null : key)}>
            <div className="plan-meal-img">
              {m.imageUrl ? <img src={m.imageUrl} alt={m.title} /> : <span aria-hidden="true">{SLOT_EMOJI[m.slot] || '🍽️'}</span>}
            </div>
            <div className="plan-meal-text">
              <div className="plan-meal-slot">{SLOT_LABEL[m.slot] || 'Mahlzeit'}</div>
              <div className="plan-meal-title">{m.title}</div>
              <div className="plan-meal-macros">{fmt(m.kcal)} kcal · P {fmt(m.protein_g)} g · KH {fmt(m.carbs_g)} g · F {fmt(m.fat_g)} g</div>
            </div>
          </button>
          <button type="button" className="plan-meal-swap" title="Gericht tauschen" aria-label={`${SLOT_LABEL[m.slot] || 'Mahlzeit'} tauschen`}
            onClick={() => swapOne(m.slot)}>↻</button>
        </div>
      })}
    </div>

    {openMeal && <div className="plan-modal-backdrop" onClick={() => setOpenKey(null)}>
      <div className="plan-recipe-modal" role="dialog" aria-modal="true" aria-label={openMeal.title} onClick={e => e.stopPropagation()}>
        <button type="button" className="plan-modal-close" aria-label="Schließen" onClick={() => setOpenKey(null)}>✕ Schließen</button>
        {openMeal.imageUrl && <div className="plan-recipe-img"><img src={openMeal.imageUrl} alt={openMeal.title} /></div>}
        <div className="plan-recipe-head">
          <span className="plan-recipe-slot">{SLOT_LABEL[openMeal.slot] || 'Mahlzeit'}</span>
          <h2>{openMeal.title}</h2>
          <div className="plan-recipe-macros">{fmt(openMeal.kcal)} kcal · P {fmt(openMeal.protein_g)} g · KH {fmt(openMeal.carbs_g)} g · F {fmt(openMeal.fat_g)} g</div>
          {openMeal.timeMin ? <div className="plan-recipe-time">⏱️ Zubereitungszeit: {fmt(openMeal.timeMin)} Min.</div> : null}
        </div>
        {(openMeal.ingredients || []).length > 0 && <div className="plan-recipe-block">
          <h4>Zutaten</h4>
          <ul className="plan-recipe-ing">
            {openMeal.ingredients.map((i, k) => <li key={k}><span>{i.name}</span><span>{fmt(i.qty, 1)} {i.unit}</span></li>)}
          </ul>
        </div>}
        {(openMeal.steps || []).length > 0 && <div className="plan-recipe-block">
          <h4>So kochst du es</h4>
          <ol className="plan-recipe-steps">
            {openMeal.steps.map((step, k) => <li key={k}>
              <b>Schritt {k + 1}</b>
              <span>{typeof step === 'string' ? step : (step.title ? `${step.title}${step.desc ? ' — ' + step.desc : ''}` : '')}</span>
            </li>)}
          </ol>
        </div>}
        <div className="plan-recipe-actions">
          <button type="button" className="plan-prep-btn primary"
            onClick={() => { setOpenKey(null); setCookMeal(openMeal) }}>
            👨‍🍳 Rezept vorbereiten (Schritt für Schritt)
          </button>
          <a className="plan-ai-weblink" href={webRecipeUrl(openMeal.title)} target="_blank" rel="noopener noreferrer">
            🌐 Ähnliches Rezept im Web öffnen
          </a>
        </div>
        {busy && <div className="muted small">{busy}</div>}
      </div>
    </div>}

    {cookMeal && <PlanPrepView
      meal={cookMeal}
      onClose={() => setCookMeal(null)}
      onAddMissing={addMissing}
      onEnter={async () => {
        try {
          await logPlannedMeal({ ...cookMeal, portions: 1 })
          setCookMeal(null)
          toast('Gericht in Stay Fit eingetragen')
        } catch (e) { toast(e.message) }
      }}
    />}
  </div>
}

const IconChevron = ({ left = false }) => <span aria-hidden="true">{left ? '‹' : '›'}</span>

export function PlanShoppingView({ onOpenCount }) {
  const plan = useStore(s => s.S.aiMealPlan)
  const [week, setWeek] = useState(() => mondayOf(todayISO()))
  const [scope, setScope] = useState('day')
  const [selDay, setSelDay] = useState(todayISO)
  const [items, setItems] = useState([])
  const [slotMap, setSlotMap] = useState({})
  const [name, setName] = useState('')
  const [slot, setSlot] = useState('breakfast')
  const [amount, setAmount] = useState('')
  const [unit, setUnit] = useState('g')
  const [showExtra, setShowExtra] = useState(false)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  const load = async () => {
    try {
      const q = scope === 'day' ? `&day=${selDay}` : ''
      const out = await getJson(`nutrition/shopping?week=${week}${q}`)
      setItems(Array.isArray(out.items) ? out.items : [])
    } catch (e) { setError(e.message) }
  }
  useEffect(() => { load() }, [week, scope, selDay])
  useEffect(() => { onOpenCount?.(items.filter(i => !i.checked).length) }, [items, onOpenCount])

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
        week, day: scope === 'day' ? selDay : null, name: n,
        amount: amount === '' ? null : Number(String(amount).replace(',', '.')), unit
      })
      setSlotMap(m => ({ ...m, [out.item.id]: slot }))
      setItems(list => [...list, out.item]); setName(''); setAmount(''); setMsg('')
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
  const groups = MEAL_SLOTS.map(s => ({
    slot: s,
    items: items.filter(i => slotForShoppingItem(i, i.day || selDay, plan, slotMap) === s),
  }))

  return <div className="plan-shopping">
    <div className="plan-nut-head">
      <div>
        <h3>Einkaufsliste</h3>
        <div className="plan-nut-sub">{scope === 'day' ? DE_WEEKDAYS[weekdayOf(selDay) - 1] : 'Alle Tage'} · {open} offen</div>
      </div>
      <button type="button" className="plan-textlink" onClick={exportList}>Exportieren</button>
    </div>

    <div className="plan-daynav">
      <button type="button" className="plan-arrow" aria-label="Vorherige Woche" onClick={() => setWeek(w => addDaysIso(w, -7))}><IconChevron left /></button>
      <div className="plan-daystrip" role="tablist" aria-label="Tag">
        {DE_WEEKDAYS_SHORT.map((label, i) => {
          const d = addDaysIso(week, i)
          return <button key={d} type="button" role="tab" aria-selected={scope === 'day' && selDay === d}
            className={'plan-daychip' + (scope === 'day' && selDay === d ? ' on' : '') + (d === todayISO() ? ' today' : '')}
            onClick={() => { setScope('day'); setSelDay(d) }}>
            <span>{label}</span><small>{d.slice(8)}.</small>
            {d === todayISO() && <i className="plan-today-mark" aria-label="Heute" />}
          </button>
        })}
      </div>
      <button type="button" className="plan-arrow" aria-label="Nächste Woche" onClick={() => setWeek(w => addDaysIso(w, 7))}><IconChevron /></button>
    </div>
    <div className="plan-shopping-scope">
      <button type="button" className={'plan-pill' + (scope === 'all' ? ' on' : '')} onClick={() => setScope('all')}>Alle Tage</button>
      <button type="button" className={'plan-pill' + (scope === 'day' ? ' on' : '')} onClick={() => setScope('day')}>Nach Mahlzeiten</button>
    </div>

    <div className="plan-shopping-form card">
      <div className="plan-shopping-inputrow">
        <input type="text" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add() }}
          placeholder="Zutat hinzufügen..." aria-label="Zutat hinzufügen" />
        <select value={slot} onChange={e => setSlot(e.target.value)} aria-label="Mahlzeit">
          {MEAL_SLOTS.map(s => <option key={s} value={s}>{SLOT_LABEL[s]}</option>)}
        </select>
        <button type="button" className="plan-add-btn" aria-label="Zutat hinzufügen" onClick={add}>+</button>
      </div>
      <button type="button" className="plan-textlink" aria-expanded={showExtra} onClick={() => setShowExtra(v => !v)}>
        {showExtra ? 'Menge & Einheit ausblenden' : '+ Menge & Einheit'}
      </button>
      {showExtra && <div className="plan-shopping-extra">
        <label>Menge <input inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} placeholder="z. B. 200" /></label>
        <label>Einheit <select value={unit} onChange={e => setUnit(e.target.value)}>
          {['g', 'kg', 'ml', 'Liter', 'Stück', 'Packung'].map(u => <option key={u} value={u}>{u}</option>)}
        </select></label>
      </div>}
    </div>

    {error && <div className="plan-shopping-error" role="alert">{error}</div>}
    {msg && <div className="plan-shopping-note" role="status">{msg}</div>}
    {items.length === 0 && <div className="card plan-shopping-empty">Noch nichts auf der Liste. Rezepte oder der KI-Coach füllen sie.</div>}

    {groups.map(g => <div key={g.slot} className="plan-shopping-group">
      <h4>{SLOT_ICON[g.slot]} {SLOT_LABEL[g.slot]} ({g.items.length})</h4>
      {g.items.length > 0 && <ul className="plan-shopping-items">
        {g.items.map(i => <li key={i.id} className={'plan-shopping-item' + (i.checked ? ' done' : '')}>
          <label>
            <input type="checkbox" checked={i.checked} onChange={() => toggle(i)} />
            <span>{i.amount != null ? `${fmt(i.amount, 1)} ${i.unit || ''} ` : ''}{i.name}</span>
          </label>
          <button type="button" className="plan-shopping-del" aria-label={`${i.name} löschen`} onClick={() => remove(i)}>✕</button>
        </li>)}
      </ul>}
    </div>)}

    {items.some(i => i.checked) && <button type="button" className="plan-pill" onClick={clearChecked}>Erledigte löschen</button>}
  </div>
}
