/* Nutrition arithmetic as pure functions: unit conversion, per-100 g/ml proration, recipe
 * portions, the deficit gauge and the strict recipe filter. No database, no fetch, so the
 * ingredient builder can be tested without a server. */

import { FOOD_BY_ID } from './data.js'

export const round = (n, digits = 0) => {
  const f = 10 ** digits
  return Math.round(Number(n) * f) / f
}
const positive = n => {
  const v = Number(n)
  return Number.isFinite(v) && v > 0 ? v : 0
}

const UNIT_ALIASES = new Map([
  ['g', 'g'], ['gramm', 'g'], ['gram', 'g'], ['grams', 'g'],
  ['ml', 'ml'], ['milliliter', 'ml'], ['millilitre', 'ml'],
  ['l', 'l'], ['liter', 'l'], ['litre', 'l'], ['liters', 'l'],
  ['kg', 'kg'], ['kilogramm', 'kg'],
  ['stück', 'piece'], ['stueck', 'piece'], ['stk', 'piece'], ['stk.', 'piece'],
  ['piece', 'piece'], ['pieces', 'piece'], ['scheibe', 'piece'], ['scheiben', 'piece'],
  ['portion', 'portion'], ['portionen', 'portion']
])

export function normaliseUnit(unit) {
  const key = String(unit || '').trim().toLowerCase()
  return UNIT_ALIASES.get(key) || 'g'
}

/** The units the builder offers for a food: g/ml, kilogram/litre and a piece when known. */
export function unitsFor(food) {
  const base = food?.basis === 'ml' ? 'ml' : 'g'
  const out = [base, base === 'ml' ? 'l' : 'kg', base === 'ml' ? 'Liter' : 'kg']
  if (Number(food?.gramsPerPiece) > 0) out.push(food.pieceLabel || 'Stück')
  return [...new Set(out)]
}

/** Grams (or millilitres) an amount represents. A piece uses the food's average weight; a
 * litre and a kilogram are 1000 base units. Density is assumed 1 for drinks. */
export function gramsFor(qty, unit, food) {
  const amount = positive(qty)
  if (!amount) return 0
  switch (normaliseUnit(unit)) {
    case 'kg': return amount * 1000
    case 'l': return amount * 1000
    case 'piece': return amount * positive(food?.gramsPerPiece || 100)
    default: return amount
  }
}

/** Nutrients of one ingredient line. `food` needs kcal100/protein100/carbs100/fat100 and,
 * for pieces, gramsPerPiece. Saturated fat, sugar and salt follow the same factor. */
export function nutrientsOf(food, qty, unit = 'g') {
  const grams = gramsFor(qty, unit, food)
  const factor = grams / 100
  return {
    grams: round(grams, 1),
    kcal: round(positive(food?.kcal100) * factor),
    protein_g: round(positive(food?.protein100) * factor, 1),
    carbs_g: round(positive(food?.carbs100) * factor, 1),
    fat_g: round(positive(food?.fat100) * factor, 1),
    fiber_g: round(positive(food?.fiber100) * factor, 1),
    saturated_g: round(positive(food?.saturated100) * factor, 1),
    sugar_g: round(positive(food?.sugar100) * factor, 1),
    salt_g: round(positive(food?.salt100) * factor, 2)
  }
}

export function sumNutrients(parts = []) {
  const total = parts.reduce((s, p) => ({
    kcal: s.kcal + positive(p?.kcal),
    protein_g: s.protein_g + positive(p?.protein_g),
    carbs_g: s.carbs_g + positive(p?.carbs_g),
    fat_g: s.fat_g + positive(p?.fat_g),
    fiber_g: s.fiber_g + positive(p?.fiber_g),
    saturated_g: s.saturated_g + positive(p?.saturated_g),
    sugar_g: s.sugar_g + positive(p?.sugar_g),
    salt_g: s.salt_g + positive(p?.salt_g),
    grams: s.grams + positive(p?.grams)
  }), { kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0, fiber_g: 0, saturated_g: 0, sugar_g: 0, salt_g: 0, grams: 0 })
  return {
    kcal: round(total.kcal), protein_g: round(total.protein_g, 1),
    carbs_g: round(total.carbs_g, 1), fat_g: round(total.fat_g, 1),
    fiber_g: round(total.fiber_g, 1), saturated_g: round(total.saturated_g, 1),
    sugar_g: round(total.sugar_g, 1), salt_g: round(total.salt_g, 2),
    grams: round(total.grams, 1)
  }
}

/** Find a built-in or custom food by id. Custom rows use `id` numbers, built-ins strings. */
export function foodById(id, custom = []) {
  return custom.find(f => String(f.id) === String(id)) || FOOD_BY_ID.get(id) || null
}

export function foodSearch(foods, query, limit = 30) {
  const q = String(query || '').trim().toLowerCase()
  if (!q) return foods.slice(0, limit)
  return foods.filter(f => `${f.name} ${f.brand || ''}`.toLowerCase().includes(q)).slice(0, limit)
}

const POULTRY = new Set(['chicken_breast', 'turkey_breast'])
const BEEF = new Set(['beef_mince', 'beef_steak'])
const FISH = new Set(['salmon', 'tuna_can', 'salmon_wild'])
const MEAT = new Set([...POULTRY, ...BEEF, ...FISH])
const ANIMAL = new Set([...MEAT, 'egg', 'greek_yogurt', 'skyr', 'quark', 'cheese', 'feta', 'milk', 'whey', 'honey'])
const FRUIT = new Set(['banana', 'apple', 'blueberries', 'orange'])

/* A free-text exclusion ("Keine Haselnüsse", "Kein Lamm") read as stems: the leading kein/
 * keine/ohne and the German plural ending are dropped, then any word of the ingredient or
 * dish name that starts with a stem counts as a match. Not a dictionary: an exotic synonym
 * (Pilze vs. Champignons) needs the word the user's own ingredient list uses. */
export function exclusionStems(term) {
  return String(term || '').toLowerCase()
    .replace(/^(kein|keine|keinen|keiner|ohne)\s+/, '')
    .split(/[^a-zäöüß0-9]+/)
    .map(w => w.replace(/(en|er|es|e|n|s)$/, ''))
    .filter(w => w.length >= 3)
}
export function matchesExclusion(name, term) {
  const hay = String(name || '').toLowerCase()
  return exclusionStems(term).some(stem => hay.includes(stem))
}

/** What a recipe actually contains, combining its own `contains` list with its ingredients.
 * A strict exclusion can therefore hide a pork dish without every recipe author remembering
 * to tag it. */
export function recipeContains(recipe, foods = []) {
  const out = new Set(recipe?.contains || [])
  for (const i of recipe?.ingredients || []) {
    const id = String(i.foodId || '')
    const food = foodById(i.foodId, foods) || i
    if (FISH.has(id)) { out.add('fish'); out.add('shellfish') }
    if (POULTRY.has(id)) out.add('poultry')
    if (BEEF.has(id)) out.add('beef')
    if (FRUIT.has(id)) out.add('fruit')
    if (MEAT.has(id)) out.add('vegetarian')
    if (ANIMAL.has(id)) out.add('vegan')
    if (id === 'egg') out.add('egg')
    if (['milk', 'greek_yogurt', 'skyr', 'quark', 'cheese', 'feta'].includes(id)) out.add('lactose')
    if (['oats', 'pasta', 'wholegrain_bread', 'couscous'].includes(id)) out.add('gluten')
    if (['almonds', 'walnuts', 'peanut_butter'].includes(id)) out.add('nuts')
    if (['tofu', 'soy_sauce'].includes(id)) out.add('soy')
    if (id === 'honey') out.add('added_sugar')
    if (food && id === 'beef_mince' && String(food.name || '').toLowerCase().includes('schwein')) out.add('pork')
  }
  return out
}

export function recipeMatches(recipe, { exclusions = [], customExclusions = [], goal = '', q = '', foods = [] } = {}) {
  if (goal && !(recipe.goals || []).includes(goal)) return false
  const query = String(q || '').trim().toLowerCase()
  if (query && !`${recipe.title} ${(recipe.tags || []).join(' ')}`.toLowerCase().includes(query)) return false
  const contains = recipeContains(recipe, foods)
  if (exclusions.some(e => contains.has(e))) return false
  // Free-text allergies: any ingredient or the dish name matching a stem hides the recipe.
  if (customExclusions.length) {
    const names = [recipe.title, ...(recipe.ingredients || []).map(i => i.name || foodById(i.foodId, foods)?.name || '')]
    if (customExclusions.some(term => names.some(name => matchesExclusion(name, term)))) return false
  }
  return true
}

export function filterRecipes(recipes, options = {}) {
  return recipes.filter(r => recipeMatches(r, options))
}

/** Total and per-serving nutrition of a recipe. Ingredients may point at a food or carry
 * their own per-100 values (a custom recipe), so both work. */
export function recipeNutrition(recipe, foods = []) {
  const lines = (recipe?.ingredients || []).map(i => {
    const food = foodById(i.foodId, foods) || i
    const n = nutrientsOf(food, i.qty, i.unit)
    return { ...i, name: i.name || food?.name || 'Zutat', ...n }
  })
  const total = sumNutrients(lines)
  const servings = positive(recipe?.servings) || 1
  return {
    lines,
    total,
    servings,
    perServing: {
      kcal: round(total.kcal / servings),
      protein_g: round(total.protein_g / servings, 1),
      carbs_g: round(total.carbs_g / servings, 1),
      fat_g: round(total.fat_g / servings, 1),
      fiber_g: round(total.fiber_g / servings, 1),
      saturated_g: round(total.saturated_g / servings, 1),
      sugar_g: round(total.sugar_g / servings, 1),
      salt_g: round(total.salt_g / servings, 2)
    }
  }
}

/** Shopping quantities for `people` eaters; the recipe is written for `servings`. */
export function scaledIngredients(recipe, people = recipe?.servings || 1, foods = []) {
  const factor = positive(people) / (positive(recipe?.servings) || 1)
  return recipeNutrition(recipe, foods).lines.map(l => ({
    ...l,
    qty: round(positive(l.qty) * factor, 1),
    grams: round(positive(l.grams) * factor, 1),
    kcal: round(positive(l.kcal) * factor),
    protein_g: round(positive(l.protein_g) * factor, 1),
    carbs_g: round(positive(l.carbs_g) * factor, 1),
    fat_g: round(positive(l.fat_g) * factor, 1),
    fiber_g: round(positive(l.fiber_g) * factor, 1),
    saturated_g: round(positive(l.saturated_g) * factor, 1),
    sugar_g: round(positive(l.sugar_g) * factor, 1),
    salt_g: round(positive(l.salt_g) * factor, 2)
  }))
}

/** What one person eats for `portions` servings (½, 1, 1.5, 2). */
export function portionNutrition(recipe, portions = 1, foods = []) {
  const per = recipeNutrition(recipe, foods).perServing
  const f = positive(portions)
  return {
    portions: f,
    kcal: round(per.kcal * f),
    protein_g: round(per.protein_g * f, 1),
    carbs_g: round(per.carbs_g * f, 1),
    fat_g: round(per.fat_g * f, 1),
    fiber_g: round((per.fiber_g || 0) * f, 1),
    saturated_g: round((per.saturated_g || 0) * f, 1),
    sugar_g: round((per.sugar_g || 0) * f, 1),
    salt_g: round((per.salt_g || 0) * f, 2)
  }
}

/** The semicircle gauge: burned minus eaten, clamped to the -1200…+1200 scale. Positive is a
 * deficit (green, right), negative is eating over (red, left), matching Huawei's Stay Fit. */
export const GAUGE_LIMIT = 1200
export function deficitGauge(intake, burn) {
  const value = Math.round((positive(burn) || 0) - (positive(intake) || 0))
  const clamped = Math.max(-GAUGE_LIMIT, Math.min(GAUGE_LIMIT, value))
  return {
    value,
    clamped,
    pct: (clamped + GAUGE_LIMIT) / (GAUGE_LIMIT * 2),
    tone: value >= 300 ? 'deficit' : value <= -300 ? 'surplus' : 'slight'
  }
}

/** The live food budget. `basis` is the calorie target without training, `trainingBonus` is
 * what today's completed training added; free may go negative and is then reported as over. */
export function budgetModel({ basis = 0, trainingBonus = 0, intake = 0 } = {}) {
  const budget = Math.round((positive(basis) || 0) + (positive(trainingBonus) || 0))
  const eaten = Math.round(positive(intake) || 0)
  const free = budget - eaten
  return { budget, intake: eaten, free, over: free < 0 ? -free : 0, trainingBonus: Math.round(positive(trainingBonus) || 0) }
}

export function mealTotals(meals = []) {
  const total = sumNutrients(meals)
  return { ...total, count: meals.length }
}

export const SLOTS = [
  { id: 'breakfast', label: 'Frühstück', icon: '🌅' },
  { id: 'lunch', label: 'Mittagessen', icon: '☀️' },
  { id: 'dinner', label: 'Abendessen', icon: '🌙' },
  { id: 'snack', label: 'Snack', icon: '🍎' }
]

export const slotLabel = id => SLOTS.find(s => s.id === id)?.label || 'Snack'

/** Monday of the week containing `day`, as YYYY-MM-DD. */
export function weekStartOf(day) {
  const d = new Date(`${day}T12:00:00Z`)
  if (Number.isNaN(d.getTime())) return ''
  const offset = (d.getUTCDay() + 6) % 7
  d.setUTCDate(d.getUTCDate() - offset)
  return d.toISOString().slice(0, 10)
}

export function addDays(day, n) {
  const d = new Date(`${day}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + Number(n || 0))
  return d.toISOString().slice(0, 10)
}

/** "½", "1/2", "0,5" and "1.5" all become 0.5 / 1.5, so the ingredient builder can be typed
 * the way a recipe reads. */
export function parseAmount(value) {
  const s = String(value ?? '').trim().replace(',', '.')
  if (!s) return 0
  const fractions = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125 }
  if (fractions[s] != null) return fractions[s]
  if (/^\d+\s*\/\s*\d+$/.test(s)) {
    const [a, b] = s.split('/').map(Number)
    return b ? a / b : 0
  }
  const n = Number(s)
  return Number.isFinite(n) && n > 0 ? n : 0
}
