// Pure helpers for Plan's overview tiles, day-centric meal cards and shopping groups.
// Everything reads from S and returns plain values or an updated plan; nothing writes to the
// store, so the Plan screen and its unit tests share the same rules.
import { daySessionsStatus } from './day-sessions.js'
import { nextTrainingDay } from './history.js'
import { windowForDay, windowLabel } from './training-window.js'
import { deriveSessionName } from './session-merge.js'

/* Indexed by Date.getDay() (0 = Sunday). */
export const DE_DAYS_SHORT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa']
export const DE_DAYS = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag']
/* Indexed by ISO weekday (1 = Monday .. 7 = Sunday), i.e. `wd - 1`. */
export const DE_WEEKDAYS_SHORT = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']
export const DE_WEEKDAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag']
export const MEAL_SLOTS = ['breakfast', 'lunch', 'dinner']
export const SLOT_LABEL = { breakfast: 'Frühstück', lunch: 'Mittagessen', dinner: 'Abendessen' }
export const SLOT_ICON = { breakfast: '🍳', lunch: '🍲', dinner: '🍽️' }

const fmtInt = n => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('de-DE', { maximumFractionDigits: 0 }) : '0')
const weekdayOf = iso => new Date(iso + 'T12:00:00').getDay()
const weekdayNumber = iso => weekdayOf(iso) || 7

/** The next session to show on the Trainingsplan overview tile: today's, else the next planned day. */
export function nextTrainingSummary(S, today) {
  const todaySession = daySessionsStatus(S, today).find(s => !s.done && s.routines.some(r => (r.ex || []).length))
  const pick = todaySession || nextTrainingDay(S, today)
  if (!pick) return null
  const iso = todaySession ? today : pick.iso
  const routines = pick.routines || [pick.routine]
  const name = deriveSessionName(routines.filter(Boolean).map(r => r.name))
  const win = windowForDay(S, iso, today)
  return {
    iso,
    name,
    weekday: DE_DAYS_SHORT[weekdayOf(iso)],
    window: win ? `${windowLabel(win)} Uhr` : '',
    text: [name, DE_DAYS_SHORT[weekdayOf(iso)], win ? `${windowLabel(win)} Uhr` : ''].filter(Boolean).join(' · '),
  }
}

/** Today's kcal and dish count from the AI meal plan for the Ernährung overview tile. */
export function dayNutritionSummary(S, today) {
  const wd = weekdayNumber(today)
  const day = (S?.aiMealPlan?.days || []).find(d => Number(d.weekday) === wd)
  const meals = day?.meals || []
  const kcal = meals.reduce((a, m) => a + (Number(m.kcal) || 0), 0)
  return {
    kcal,
    dishes: meals.length,
    text: `${fmtInt(kcal)} kcal · ${meals.length} ${meals.length === 1 ? 'Gericht' : 'Gerichte'} heute`,
  }
}

/* A small fallback pool per slot when the generated week repeats the same recipe every day:
 * the ↻ button still has to give a different dish, with full macros, ingredients and steps. */
const SWAP_FALLBACKS = {
  breakfast: [
    { title: 'Skyr-Bowl mit Beeren & Nüssen', kcal: 460, protein_g: 34, carbs_g: 42, fat_g: 14,
      ingredients: [{ name: 'Skyr', qty: 250, unit: 'g' }, { name: 'Beeren', qty: 100, unit: 'g' }, { name: 'Mandeln', qty: 20, unit: 'g' }],
      steps: ['Skyr in eine Schale füllen.', 'Mit Beeren und gehackten Mandeln toppen.'] },
    { title: 'Vollkorn-Toast mit Ei & Avocado', kcal: 540, protein_g: 28, carbs_g: 48, fat_g: 24,
      ingredients: [{ name: 'Vollkornbrot', qty: 2, unit: 'Scheibe' }, { name: 'Eier', qty: 2, unit: 'Stück' }, { name: 'Avocado', qty: 80, unit: 'g' }],
      steps: ['Brot rösten und Avocado zerdrücken.', 'Eier braten und alles belegen.'] },
  ],
  lunch: [
    { title: 'Linsen-Bowl mit Ofengemüse', kcal: 690, protein_g: 36, carbs_g: 82, fat_g: 20,
      ingredients: [{ name: 'Linsen', qty: 180, unit: 'g' }, { name: 'Zucchini', qty: 150, unit: 'g' }, { name: 'Olivenöl', qty: 10, unit: 'ml' }],
      steps: ['Linsen kochen.', 'Gemüse im Ofen rösten und mit Linsen servieren.'] },
    { title: 'Puten-Reispfanne mit Brokkoli', kcal: 660, protein_g: 48, carbs_g: 72, fat_g: 16,
      ingredients: [{ name: 'Pute', qty: 180, unit: 'g' }, { name: 'Reis', qty: 120, unit: 'g' }, { name: 'Brokkoli', qty: 150, unit: 'g' }],
      steps: ['Reis kochen und Pute würfeln.', 'Pute mit Brokkoli anbraten und mit Reis mischen.'] },
  ],
  dinner: [
    { title: 'Lachs mit Quinoa & Spargel', kcal: 720, protein_g: 44, carbs_g: 62, fat_g: 28,
      ingredients: [{ name: 'Lachs', qty: 160, unit: 'g' }, { name: 'Quinoa', qty: 90, unit: 'g' }, { name: 'Spargel', qty: 150, unit: 'g' }],
      steps: ['Quinoa kochen und Spargel garen.', 'Lachs braten und alles anrichten.'] },
    { title: 'Tofu-Gemüse-Pfanne mit Reis', kcal: 620, protein_g: 32, carbs_g: 74, fat_g: 20,
      ingredients: [{ name: 'Tofu', qty: 180, unit: 'g' }, { name: 'Paprikas', qty: 150, unit: 'g' }, { name: 'Reis', qty: 110, unit: 'g' }],
      steps: ['Tofu würfeln und knusprig braten.', 'Gemüse dazu und mit Reis servieren.'] },
  ],
}

/**
 * Swaps one meal for another from the same slot elsewhere in the week. No backend endpoint
 * replaces a single meal, so the week's own recipes are the pool; if the week repeats one recipe
 * in every slot, the fallback pool above supplies a different dish with intact macros and steps.
 */
export function swapMealInPlan(plan, weekday, slot) {
  const days = plan?.days || []
  const current = (days.find(d => Number(d.weekday) === Number(weekday))?.meals || []).find(m => m.slot === slot)
  if (!current) return plan
  const key = m => String(m.title || m.recipeId || '').trim().toLowerCase()
  const currentKey = key(current)
  const pool = days.flatMap(d => (d.meals || []).filter(m => m.slot === slot && key(m) !== currentKey))
  const fallback = (SWAP_FALLBACKS[slot] || []).find(m => key(m) !== currentKey)
  const next = pool.length ? pool[0] : fallback
  if (!next) return plan
  return {
    ...plan,
    days: days.map(d => Number(d.weekday) === Number(weekday)
      ? { ...d, meals: (d.meals || []).map(m => m.slot === slot ? { ...next, slot, label: SLOT_LABEL[slot] } : m) }
      : d),
  }
}

/**
 * Which meal a shopping item belongs to. Quick-add items carry their chosen slot in `overrides`;
 * plan items are matched by ingredient name against the day's meals. Unmatched items land in
 * Mittagessen so every item appears in one of the three groups.
 */
export function slotForShoppingItem(item, day, plan, overrides = {}) {
  if (overrides[item.id]) return overrides[item.id]
  const wd = weekdayNumber(day)
  const meals = (plan?.days || []).find(d => Number(d.weekday) === wd)?.meals || []
  const name = String(item?.name || '').trim().toLowerCase()
  if (name) {
    for (const m of meals) {
      if ((m.ingredients || []).some(i => String(i.name || '').trim().toLowerCase() === name)) return m.slot
    }
  }
  return 'lunch'
}

/** Moves a day's weekday routines onto another weekday, keeping double bookings on the target. */
export function moveWeekdayTo(s, fromDow, toDow, fromIso, toIso) {
  if (fromDow === toDow) return false
  const fromIds = [].concat(s.week?.[fromDow] || []).filter(Boolean)
  if (!fromIds.length) return false
  if (!s.week) s.week = {}
  const toIds = [].concat(s.week[toDow] || []).filter(Boolean)
  s.week[toDow] = [...new Set([...toIds, ...fromIds])]
  s.week[fromDow] = []
  if (!s.dayPlan) s.dayPlan = {}
  s.dayPlan[fromIso] = 'rest'
  if (s.dayPlan[toIso] === 'rest') delete s.dayPlan[toIso]
  return true
}
