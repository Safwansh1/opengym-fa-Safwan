/* The two extra Plan views behind the AI program: the 7-day meal plan it brought over and the
 * checkable shopping list. They sit beside the existing training plan (Plan.jsx), not in place
 * of it. German labels like the Health Hub feature they belong to. */
import { useEffect, useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { ShoppingList } from '../../../modules/health_hub/ui/StayFit.jsx'
import { CookAssistant } from './CookAssistant.jsx'
import { aiProgramSheet } from './AiProgramStudio.jsx'
import './PlanNutrition.css'

const WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
const WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
export const SLOT_LABEL = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen' }
const fmt = (v, digits = 0) => (v == null || !Number.isFinite(Number(v)) ? '-' : Number(v).toLocaleString(undefined, { maximumFractionDigits: digits }))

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
  const toast = useUI(s => s.toast)
  const [open, setOpen] = useState(null)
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
        setOpen(null)
        toast('Neue Gerichte für diese Woche, Einkaufsliste aktualisiert')
      }
    } catch (e) { toast(e.message) } finally { setLoading(false) }
  }

  const days = Array.isArray(plan?.days) ? plan.days : []
  if (!days.length) {
    return <div className="card plan-ai-empty">
      <div className="muted small">Noch kein KI-Ernährungsplan. Erstelle ein Programm, dann steht hier Frühstück, Mittagessen und Abendessen für Mo–So.</div>
      <button type="button" className="ai-pill" style={{ marginTop: 10 }} onClick={() => aiProgramSheet()}>✨ Mit KI Programm erstellen</button>
    </div>
  }
  const dayKcal = d => (d.meals || []).reduce((a, m) => a + (Number(m.kcal) || 0), 0)
  const dayProtein = d => (d.meals || []).reduce((a, m) => a + (Number(m.protein_g) || 0), 0)
  const avgKcal = Math.round(days.reduce((a, d) => a + dayKcal(d), 0) / days.length)

  const addMissing = async ingredients => {
    for (const i of ingredients) {
      await sendJson('nutrition/shopping', 'POST', {
        week: todayISO(), name: i.name, amount: i.qty, unit: i.unit
      })
    }
  }
  const log = async (meal, key) => {
    setBusy(key)
    try {
      await logPlannedMeal(meal)
      toast(`${SLOT_LABEL[meal.slot] || 'Mahlzeit'} in Stay Fit eingetragen`)
    } catch (e) { toast(e.message) } finally { setBusy('') }
  }

  return <div className="plan-ai">
    <div className="plan-ai-head">
      <div>
        <b>Ernährungsplan Mo–So</b>
        <div className="muted small">Ø {fmt(avgKcal)} kcal pro Tag · {plan.note || 'aus deinem KI-Programm'}</div>
      </div>
      <div className="plan-ai-actions">
        <button type="button" className="ai-pill" disabled={loading} onClick={reroll}>
          {loading ? 'Würfelt…' : '🔄 Neue Gerichte für diese Woche würfeln'}
        </button>
        <button type="button" className="btn" onClick={() => aiProgramSheet()}>✨ Anpassen</button>
      </div>
    </div>
    {days.map((d, di) => {
      const weekday = Math.max(1, Math.min(7, Math.round(Number(d.weekday) || di + 1)))
      return <div key={weekday} className="card plan-ai-day">
        <div className="plan-ai-day-head">
          <b>{WEEKDAYS_SHORT[weekday - 1]} · {WEEKDAYS[weekday - 1]}</b>
          <span className="muted small">{fmt(dayKcal(d))} kcal · P {fmt(dayProtein(d))} g</span>
        </div>
        {(d.meals || []).map((m, mi) => {
          const key = `${weekday}-${m.slot}-${mi}`
          return <div key={key} className="plan-ai-meal">
            <button type="button" className="plan-ai-meal-head" onClick={() => setOpen(open === key ? null : key)} aria-expanded={open === key}>
              <span className="plan-ai-slot">{SLOT_LABEL[m.slot] || 'Mahlzeit'}</span>
              <span className="plan-ai-title">{m.title}</span>
              <span className="plan-ai-kcal">{fmt(m.kcal)} kcal</span>
              <span aria-hidden="true">{open === key ? '▾' : '›'}</span>
            </button>
            {open === key && <div className="plan-ai-detail">
              {m.imageUrl ? <div className="plan-ai-meal-img"><img src={m.imageUrl} alt={m.title} /></div> : null}
              <div className="muted small">P {fmt(m.protein_g, 1)} g · KH {fmt(m.carbs_g, 1)} g · F {fmt(m.fat_g, 1)} g{typeof m.fiber_g === 'number' ? ` · Ballaststoffe ${fmt(m.fiber_g, 1)} g` : ''}</div>
              {(m.ingredients || []).length > 0 && <ul className="plan-ai-ing">
                {m.ingredients.map((i, k) => <li key={k}><span>{i.name}</span><span>{fmt(i.qty, 1)} {i.unit}</span></li>)}
              </ul>}
              {m.timeMin ? <div className="plan-ai-time">⏱️ Zubereitungszeit: {fmt(m.timeMin)} Min.</div> : null}
              {(m.steps || []).length > 0 && <div className="plan-ai-recipe">
                <b>👨‍🍳 So kochst du es</b>
                <ol className="plan-ai-steps">{m.steps.map((step, k) => <li key={k}>
                  <span>Schritt {k + 1}</span>
                  {typeof step === 'string' ? step : (step.title ? `${step.title}${step.desc ? ' — ' + step.desc : ''}` : '')}
                </li>)}</ol>
              </div>}
              <div className="plan-ai-detail-actions">
                <button type="button" className="btn" onClick={() => setCookMeal(open === key ? null : m)}>👨‍🍳 Schritt-für-Schritt Zubereitung starten</button>
                <button type="button" className="btn primary" disabled={!!busy} onClick={() => log(m, key)}>
                  {busy === key ? 'Eintragen…' : '+ In Stay Fit für heute eintragen'}
                </button>
                <a className="plan-ai-weblink" href={webRecipeUrl(m.title)} target="_blank" rel="noopener noreferrer">
                  🌐 Ähnliches Rezept im Web öffnen
                </a>
              </div>
            </div>}
          </div>
        })}
      </div>
    })}
    {cookMeal && <CookAssistant
      meal={cookMeal}
      onClose={() => setCookMeal(null)}
      onAddMissing={addMissing}
      onEnter={async portion => {
        try {
          await logPlannedMeal({ ...cookMeal, portions: portion })
          setCook(null)
          toast('Gericht in Stay Fit eingetragen')
        } catch (e) { toast(e.message) }
      }}
    />}
  </div>
}

export function PlanShoppingView() {
  return <ShoppingList withDays />
}
