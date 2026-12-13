/* The two extra Plan views behind the AI program: the 7-day meal plan it brought over and the
 * checkable shopping list. They sit beside the existing training plan (Plan.jsx), not in place
 * of it. German labels like the Health Hub feature they belong to. */
import { useState } from 'react'
import { useStore } from '../store/useStore.js'
import { useUI } from '../store/useUI.js'
import { todayISO } from '../lib/format.js'
import { ShoppingList } from '../../../modules/health_hub/ui/StayFit.jsx'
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

/** Book one planned meal into Stay Fit for today. A recipe goes through the recipe log (so its
 * ingredients are kept); an AI-written meal is saved with its own numbers. */
export async function logPlannedMeal(meal, day = todayISO()) {
  if (meal?.recipeId) {
    return sendJson(`nutrition/recipes/${encodeURIComponent(meal.recipeId)}/log`, 'POST', { day, slot: meal.slot, portions: 1 })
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
  const [busy, setBusy] = useState('')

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
      <button type="button" className="ai-pill" onClick={() => aiProgramSheet()}>✨ Anpassen</button>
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
              <div className="muted small">P {fmt(m.protein_g, 1)} g · KH {fmt(m.carbs_g, 1)} g · F {fmt(m.fat_g, 1)} g</div>
              {(m.ingredients || []).length > 0 && <ul className="plan-ai-ing">
                {m.ingredients.map((i, k) => <li key={k}><span>{i.name}</span><span>{fmt(i.qty, 1)} {i.unit}</span></li>)}
              </ul>}
              <button type="button" className="btn primary" disabled={!!busy} onClick={() => log(m, key)}>
                {busy === key ? 'Eintragen…' : '+ In Stay Fit für heute eintragen'}
              </button>
            </div>}
          </div>
        })}
      </div>
    })}
  </div>
}

export function PlanShoppingView() {
  return <ShoppingList withDays />
}
