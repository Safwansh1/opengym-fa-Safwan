/* Stay Fit storage: nutrition settings, the meal log with its ingredient lines, custom foods,
 * recipes (built-ins from data.js plus imported ones), shopping lists, photo proofs and the AI
 * runs. All rows are scoped to the signed-in account. Secrets (the AI key) stay in the module's
 * database and are only ever returned masked. */
import { all, get, run, nowIso } from '../db.js'
import { FOODS, RECIPES, FOOD_BY_ID, EXCLUSIONS, PROTEIN_SOURCES, RECIPE_GOALS } from './data.js'
import { parseFoodCsv } from './bls.js'
import {
  normaliseUnit, nutrientsOf, sumNutrients, mealTotals, recipeNutrition, portionNutrition,
  scaledIngredients, filterRecipes, recipeContains, weekStartOf, slotLabel
} from './calc.js'

const bad = msg => {
  const err = new Error(msg)
  err.status = 400
  return err
}
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
const SLOT_IDS = ['breakfast', 'lunch', 'dinner', 'snack']
export const PROVIDERS = ['gemini', 'openai', 'anthropic', 'custom']
const numOrNull = (v, min, max) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) && n >= min && n <= max ? n : null
}
const cleanList = (value, allowed = null, max = 30) => {
  if (!Array.isArray(value)) return []
  const out = [...new Set(value.map(v => String(v).trim()).filter(Boolean))]
  return (allowed ? out.filter(v => allowed.includes(v)) : out).slice(0, max)
}
const dayOrToday = (value, fallback) => (DAY_RE.test(String(value || '')) ? value : fallback)
const todayIn = () => new Date().toISOString().slice(0, 10)

function ensureProfileRow(uid) {
  if (!get('SELECT uid FROM profiles WHERE uid = ?', uid)) {
    run('INSERT INTO profiles (uid, focus, created_at, updated_at) VALUES (?, ?, ?, ?)',
      uid, 'maintain', nowIso(), nowIso())
  }
}

/* ---------------------------------------------------------------- settings */

const parseJson = (text, fallback) => {
  try { const v = JSON.parse(text || ''); return Array.isArray(v) ? v : fallback } catch { return fallback }
}

export function getSettings(uid) {
  ensureProfileRow(uid)
  const r = get('SELECT * FROM profiles WHERE uid = ?', uid) || {}
  return {
    kcalTarget: r.nutrition_kcal_target ?? null,
    proteinTargetG: r.nutrition_protein_target_g ?? null,
    strictMode: !!r.nutrition_strict_mode,
    photoProof: !!r.nutrition_photo_proof,
    exclusions: parseJson(r.nutrition_exclusions, []),
    customExclusions: parseJson(r.nutrition_custom_exclusions, []),
    preferredProteins: parseJson(r.nutrition_preferred_proteins, []),
    options: { exclusions: EXCLUSIONS, proteinSources: PROTEIN_SOURCES, recipeGoals: RECIPE_GOALS }
  }
}

/* The last meal plan built for this account, with the week it belongs to. It lives beside the
 * settings so every device sees the same week: Monday turns it over, not the device that
 * happens to open Plan first. */
const parseObject = text => {
  try { const v = JSON.parse(text || ''); return v && typeof v === 'object' && !Array.isArray(v) ? v : null } catch { return null }
}

export function getMealPlan(uid) {
  ensureProfileRow(uid)
  const r = get('SELECT nutrition_meal_plan FROM profiles WHERE uid = ?', uid) || {}
  return parseObject(r.nutrition_meal_plan)
}

export function saveMealPlan(uid, plan) {
  ensureProfileRow(uid)
  run('UPDATE profiles SET nutrition_meal_plan = ?, updated_at = ? WHERE uid = ?',
    JSON.stringify(plan || null), nowIso(), uid)
  return plan || null
}

export function saveSettings(uid, body = {}) {
  ensureProfileRow(uid)
  const has = key => Object.prototype.hasOwnProperty.call(body, key)
  const kcal = has('kcalTarget') ? numOrNull(body.kcalTarget, 500, 12000) : undefined
  const protein = has('proteinTargetG') ? numOrNull(body.proteinTargetG, 0, 500) : undefined
  const sets = []
  const values = []
  if (kcal !== undefined) { sets.push('nutrition_kcal_target = ?'); values.push(kcal) }
  if (protein !== undefined) { sets.push('nutrition_protein_target_g = ?'); values.push(protein) }
  if (has('strictMode')) { sets.push('nutrition_strict_mode = ?'); values.push(body.strictMode ? 1 : 0) }
  if (has('photoProof')) { sets.push('nutrition_photo_proof = ?'); values.push(body.photoProof ? 1 : 0) }
  if (has('exclusions')) {
    sets.push('nutrition_exclusions = ?')
    values.push(JSON.stringify(cleanList(body.exclusions, EXCLUSIONS.map(e => e.id), 20)))
  }
  if (has('preferredProteins')) {
    sets.push('nutrition_preferred_proteins = ?')
    values.push(JSON.stringify(cleanList(body.preferredProteins, PROTEIN_SOURCES, 20)))
  }
  if (has('customExclusions')) {
    sets.push('nutrition_custom_exclusions = ?')
    values.push(JSON.stringify(cleanList(body.customExclusions, null, 30).map(x => x.slice(0, 40))))
  }
  if (sets.length) run(`UPDATE profiles SET ${sets.join(', ')}, updated_at = ? WHERE uid = ?`, ...values, nowIso(), uid)
  return getSettings(uid)
}

/* --------------------------------------------------------------- AI settings */

export function getAiSettings(uid, { includeKey = false } = {}) {
  let row = get('SELECT * FROM ai_settings WHERE uid = ?', uid)
  if (!row) {
    run(`INSERT INTO ai_settings (uid, provider, model, api_key, base_url, goal_mode, updated_at)
         VALUES (?, 'gemini', '', '', '', 'recomposition', ?)`, uid, nowIso())
    row = get('SELECT * FROM ai_settings WHERE uid = ?', uid)
  }
  const out = {
    provider: row.provider || 'gemini',
    model: row.model || '',
    baseUrl: row.base_url || '',
    goalMode: row.goal_mode || 'recomposition',
    hasKey: !!row.api_key,
    keyHint: row.api_key ? `${row.api_key.slice(0, 3)}…${row.api_key.slice(-3)}` : ''
  }
  if (includeKey) out.apiKey = row.api_key || ''
  return out
}

export function saveAiSettings(uid, body = {}) {
  const current = getAiSettings(uid, { includeKey: true })
  const provider = PROVIDERS.includes(body.provider) ? body.provider : current.provider
  const model = body.model === undefined ? current.model : String(body.model || '').trim().slice(0, 120)
  const baseUrl = body.baseUrl === undefined ? current.baseUrl : String(body.baseUrl || '').trim().slice(0, 300)
  const goalMode = ['cut', 'bulk', 'recomposition', 'wellbeing'].includes(body.goalMode) ? body.goalMode : current.goalMode
  let key = current.apiKey
  if (body.clearKey) key = ''
  else if (body.apiKey !== undefined && String(body.apiKey).trim()) key = String(body.apiKey).trim().slice(0, 400)
  run(`UPDATE ai_settings SET provider = ?, model = ?, api_key = ?, base_url = ?, goal_mode = ?, updated_at = ?
       WHERE uid = ?`, provider, model, key, baseUrl, goalMode, nowIso(), uid)
  return getAiSettings(uid)
}

/* -------------------------------------------------------------------- foods */

const shapeCustom = r => ({
  id: r.id, name: r.name, brand: r.brand || '', basis: r.basis === 'ml' ? 'ml' : 'g',
  category: r.category || '', kcal100: Number(r.kcal_100), protein100: Number(r.protein_100),
  carbs100: Number(r.carbs_100), fat100: Number(r.fat_100), fiber100: Number(r.fiber_100 || 0),
  saturated100: r.saturated_100 == null ? null : Number(r.saturated_100),
  sugar100: r.sugar_100 == null ? null : Number(r.sugar_100),
  salt100: r.salt_100 == null ? null : Number(r.salt_100),
  gramsPerPiece: r.grams_per_piece == null ? null : Number(r.grams_per_piece),
  pieceLabel: r.piece_label || 'Stück',
  exampleGrams: r.example_grams == null ? null : Number(r.example_grams),
  exampleLabel: r.example_label || '',
  source: r.source || 'custom', custom: true
})

export function listCustomFoods(uid) {
  return all('SELECT * FROM foods WHERE uid = ? ORDER BY name', uid).map(shapeCustom)
}

export function allFoods(uid) {
  return [...listCustomFoods(uid), ...FOODS]
}

export function searchFoods(uid, query, limit = 40) {
  const q = String(query || '').trim().toLowerCase()
  const rows = allFoods(uid)
  const hit = q ? rows.filter(f => `${f.name} ${f.brand || ''}`.toLowerCase().includes(q)) : rows
  return hit.slice(0, Math.max(1, Math.min(100, Number(limit) || 40)))
}

export function createFood(uid, body = {}) {
  const name = String(body.name || '').trim().slice(0, 120)
  if (!name) throw bad('name is required')
  const kcal = numOrNull(body.kcal100, 0, 1000)
  if (kcal == null) throw bad('kcal per 100 g/ml is required')
  const protein = numOrNull(body.protein100, 0, 100) ?? 0
  const carbs = numOrNull(body.carbs100, 0, 100) ?? 0
  const fat = numOrNull(body.fat100, 0, 100) ?? 0
  const fiber = numOrNull(body.fiber100, 0, 100) ?? 0
  const saturated = numOrNull(body.saturated100, 0, 100)
  const sugar = numOrNull(body.sugar100, 0, 100)
  const salt = numOrNull(body.salt100, 0, 100)
  const piece = numOrNull(body.gramsPerPiece, 1, 5000)
  const example = numOrNull(body.exampleGrams, 1, 5000)
  const res = run(`INSERT INTO foods (uid, name, brand, basis, category, kcal_100, protein_100, carbs_100,
       fat_100, fiber_100, saturated_100, sugar_100, salt_100, grams_per_piece, piece_label,
       example_grams, example_label, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, name, String(body.brand || '').trim().slice(0, 80), body.basis === 'ml' ? 'ml' : 'g',
    String(body.category || '').trim().slice(0, 60), kcal, protein, carbs, fat, fiber,
    saturated, sugar, salt,
    piece, String(body.pieceLabel || 'Stück').trim().slice(0, 30), example,
    String(body.exampleLabel || '').trim().slice(0, 80), 'custom', nowIso())
  return shapeCustom(get('SELECT * FROM foods WHERE id = ?', Number(res.lastInsertRowid)))
}

/** A CSV import is an upsert by name: importing the same table twice refreshes the values
 * instead of filling the search with duplicates. The rows stay in the account's own `foods`. */
export function importFoods(uid, text) {
  const { foods, skipped } = parseFoodCsv(text)
  let imported = 0
  for (const f of foods) {
    const existing = get("SELECT id FROM foods WHERE uid = ? AND name = ? AND source = 'csv'", uid, f.name)
    if (existing) {
      run(`UPDATE foods SET category = ?, kcal_100 = ?, protein_100 = ?, carbs_100 = ?, fat_100 = ?,
           fiber_100 = ?, example_grams = ?, example_label = ? WHERE id = ? AND uid = ?`,
      f.category, f.kcal100, f.protein100, f.carbs100, f.fat100, f.fiber100,
      f.exampleGrams, f.exampleLabel, existing.id, uid)
    } else {
      run(`INSERT INTO foods (uid, name, brand, basis, category, kcal_100, protein_100, carbs_100,
           fat_100, fiber_100, grams_per_piece, piece_label, example_grams, example_label, source, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      uid, f.name, '', 'g', f.category, f.kcal100, f.protein100, f.carbs100, f.fat100, f.fiber100,
        null, 'Stück', f.exampleGrams, f.exampleLabel, 'csv', nowIso())
    }
    imported += 1
  }
  return { imported, skipped }
}

export function deleteFood(uid, id) {
  const res = run('DELETE FROM foods WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

/* -------------------------------------------------------------------- meals */

const shapeMeal = r => ({
  id: r.id, day: r.day, slot: r.slot, name: r.name, kcal: Number(r.kcal),
  protein_g: Number(r.protein_g), carbs_g: Number(r.carbs_g), fat_g: Number(r.fat_g),
  source: r.source, photoFile: r.photo_file, notes: r.notes || '', createdAt: r.created_at,
  items: []
})

export function listMeals(uid, day) {
  const rows = all('SELECT * FROM meals WHERE uid = ? AND day = ? AND deleted_at IS NULL ORDER BY id', uid, day)
  const meals = rows.map(shapeMeal)
  if (meals.length) {
    const ids = meals.map(m => m.id)
    const items = all(`SELECT * FROM meal_items WHERE uid = ? AND meal_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, uid, ...ids)
    const byMeal = new Map(meals.map(m => [m.id, m]))
    for (const it of items) {
      const meal = byMeal.get(it.meal_id)
      if (meal) meal.items.push({
        id: it.id, name: it.name, qty: Number(it.qty), unit: it.unit, grams: Number(it.grams),
        kcal: Number(it.kcal), protein_g: Number(it.protein_g), carbs_g: Number(it.carbs_g),
        fat_g: Number(it.fat_g), fiber_g: Number(it.fiber_g || 0),
        saturated_g: Number(it.saturated_g || 0), sugar_g: Number(it.sugar_g || 0),
        salt_g: Number(it.salt_g || 0)
      })
    }
  }
  return { day, meals, totals: mealTotals(meals) }
}

function resolveIngredient(uid, item, custom) {
  const qty = numOrNull(item.qty ?? item.amount, 0.01, 100000)
  if (qty == null) throw bad('each ingredient needs an amount')
  const unit = normaliseUnit(item.unit)
  let food = item.foodId != null ? custom.find(f => String(f.id) === String(item.foodId)) || FOOD_BY_ID.get(item.foodId) : null
  // A line that already carries its nutrients (a recipe portion, a saved meal being copied)
  // is kept as it is instead of being re-derived from a per-100 value it does not have.
  if (!food && item.kcal != null && item.kcal100 == null) {
    return {
      name: String(item.name || 'Zutat').slice(0, 120), qty, unit,
      grams: numOrNull(item.grams, 0, 100000) ?? 0,
      kcal: Math.round(Number(item.kcal) || 0),
      protein_g: numOrNull(item.protein_g, 0, 1000) ?? 0,
      carbs_g: numOrNull(item.carbs_g, 0, 1500) ?? 0,
      fat_g: numOrNull(item.fat_g, 0, 500) ?? 0,
      fiber_g: numOrNull(item.fiber_g, 0, 500) ?? 0,
      saturated_g: numOrNull(item.saturated_g, 0, 500) ?? 0,
      sugar_g: numOrNull(item.sugar_g, 0, 500) ?? 0,
      salt_g: numOrNull(item.salt_g, 0, 100) ?? 0
    }
  }
  if (!food && item.name) {
    food = {
      name: String(item.name).trim().slice(0, 120),
      kcal100: numOrNull(item.kcal100, 0, 1000) ?? 0,
      protein100: numOrNull(item.protein100, 0, 100) ?? 0,
      carbs100: numOrNull(item.carbs100, 0, 100) ?? 0,
      fat100: numOrNull(item.fat100, 0, 100) ?? 0,
      fiber100: numOrNull(item.fiber100, 0, 100) ?? 0,
      saturated100: numOrNull(item.saturated100, 0, 100),
      sugar100: numOrNull(item.sugar100, 0, 100),
      salt100: numOrNull(item.salt100, 0, 100),
      gramsPerPiece: numOrNull(item.gramsPerPiece, 1, 5000)
    }
  }
  if (!food) throw bad('unknown ingredient')
  const n = nutrientsOf(food, qty, unit)
  return { name: food.name, qty, unit, ...n }
}

/** Save a meal. `items` is the ingredient builder's result; without items the caller may hand
 * over ready totals (a photo estimate, a recipe) and `source` says where it came from. */
export function createMeal(uid, body = {}) {
  const day = dayOrToday(body.day, todayIn())
  const slot = SLOT_IDS.includes(body.slot) ? body.slot : 'snack'
  const custom = listCustomFoods(uid)
  const items = Array.isArray(body.items) && body.items.length
    ? body.items.map(i => resolveIngredient(uid, i, custom))
    : []
  const direct = {
    kcal: numOrNull(body.kcal, 0, 12000) ?? 0,
    protein_g: numOrNull(body.protein_g, 0, 1000) ?? 0,
    carbs_g: numOrNull(body.carbs_g, 0, 1500) ?? 0,
    fat_g: numOrNull(body.fat_g, 0, 500) ?? 0
  }
  const totals = items.length ? sumNutrients(items) : direct
  const name = String(body.name || '').trim().slice(0, 160)
    || (items.length === 1 ? items[0].name : slotLabel(slot))
  if (!(totals.kcal > 0)) throw bad('a meal needs calories')
  const source = ['manual', 'builder', 'photo', 'recipe', 'coach'].includes(body.source) ? body.source : (items.length ? 'builder' : 'manual')
  const stamp = nowIso()
  const res = run(`INSERT INTO meals (uid, day, slot, name, kcal, protein_g, carbs_g, fat_g, source,
       photo_file, notes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, day, slot, name, totals.kcal, totals.protein_g, totals.carbs_g, totals.fat_g, source,
    body.photoFile ? String(body.photoFile).slice(0, 200) : null,
    String(body.notes || '').trim().slice(0, 500), stamp, stamp)
  const mealId = Number(res.lastInsertRowid)
  for (const it of items) {
    run(`INSERT INTO meal_items (uid, meal_id, name, qty, unit, grams, kcal, protein_g, carbs_g,
         fat_g, fiber_g, saturated_g, sugar_g, salt_g)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, uid, mealId, it.name, it.qty, it.unit,
      it.grams, it.kcal, it.protein_g, it.carbs_g, it.fat_g, it.fiber_g || 0,
      it.saturated_g || 0, it.sugar_g || 0, it.salt_g || 0)
  }
  return listMeals(uid, day).meals.find(m => m.id === mealId)
}

export function deleteMeal(uid, id) {
  const existing = get('SELECT id, day FROM meals WHERE id = ? AND uid = ?', id, uid)
  if (!existing) return null
  run('DELETE FROM meal_items WHERE meal_id = ? AND uid = ?', id, uid)
  run('DELETE FROM meals WHERE id = ? AND uid = ?', id, uid)
  return { id, day: existing.day }
}

/** Intake per day for a range, one row per day that has meals. */
export function intakeByDay(uid, from, to) {
  const rows = all(`SELECT day, SUM(kcal) AS kcal, SUM(protein_g) AS protein_g,
       SUM(carbs_g) AS carbs_g, SUM(fat_g) AS fat_g, SUM(fiber_g) AS fiber_g, COUNT(*) AS meals
       FROM meals WHERE uid = ? AND day BETWEEN ? AND ? AND deleted_at IS NULL GROUP BY day ORDER BY day`, uid, from, to)
  return rows.map(r => ({
    day: r.day, kcal: Math.round(Number(r.kcal) || 0), protein_g: Math.round(Number(r.protein_g) || 0),
    carbs_g: Math.round(Number(r.carbs_g) || 0), fat_g: Math.round(Number(r.fat_g) || 0),
    fiber_g: Math.round(Number(r.fiber_g) || 0),
    meals: Number(r.meals) || 0
  }))
}

/* ------------------------------------------------------------------ recipes */

const shapeRecipe = r => ({
  id: r.id, title: r.title, goals: parseJson(r.goals, []), contains: parseJson(r.contains, []),
  tags: parseJson(r.tags, []), servings: Number(r.servings) || 2,
  ingredients: parseJson(r.ingredients, []), steps: parseJson(r.steps, []),
  timeMin: r.time_min == null ? null : Number(r.time_min), custom: true,
  imageUrl: r.image_url || null, source: r.source || 'import'
})

const allRecipes = uid => [...RECIPES, ...all('SELECT * FROM recipes WHERE uid = ? ORDER BY id', uid).map(shapeRecipe)]

export function listRecipes(uid, { q = '', goal = '', days = 0 } = {}) {
  const settings = getSettings(uid)
  const foods = listCustomFoods(uid)
  const pool = allRecipes(uid)
  const filtered = filterRecipes(pool, { q, goal, exclusions: settings.exclusions, customExclusions: settings.customExclusions, foods })
  return filtered.map(r => {
    const nutrition = recipeNutrition(r, foods)
    return {
      ...r,
      contains: [...recipeContains(r, foods)],
      perServing: nutrition.perServing,
      total: nutrition.total
    }
  })
}

export function getRecipe(uid, id) {
  const recipe = allRecipes(uid).find(r => String(r.id) === String(id))
  if (!recipe) return null
  const foods = listCustomFoods(uid)
  const nutrition = recipeNutrition(recipe, foods)
  return { ...recipe, lines: nutrition.lines, total: nutrition.total, perServing: nutrition.perServing, servings: nutrition.servings }
}

export function createRecipe(uid, body = {}) {
  const title = String(body.title || '').trim().slice(0, 160)
  if (!title) throw bad('title is required')
  const servings = Math.max(1, Math.min(20, Number(body.servions) || 2))
  const ingredients = (Array.isArray(body.ingredients) ? body.ingredients : []).slice(0, 40).map(i => {
    const qty = numOrNull(i.qty ?? i.amount, 0.01, 100000)
    if (qty == null) throw bad('each ingredient needs an amount')
    const unit = normaliseUnit(i.unit)
    const food = i.foodId != null ? FOOD_BY_ID.get(i.foodId) || listCustomFoods(uid).find(f => String(f.id) === String(i.foodId)) : null
    return {
      foodId: i.foodId ?? null, name: String(i.name || food?.name || 'Zutat').slice(0, 120), qty, unit,
      kcal100: food ? undefined : numOrNull(i.kcal100, 0, 1000) ?? 0,
      protein100: food ? undefined : numOrNull(i.protein100, 0, 100) ?? 0,
      carbs100: food ? undefined : numOrNull(i.carbs100, 0, 100) ?? 0,
      fat100: food ? undefined : numOrNull(i.fat100, 0, 100) ?? 0,
      gramsPerPiece: food ? undefined : numOrNull(i.gramsPerPiece, 1, 5000)
    }
  })
  if (!ingredients.length) throw bad('a recipe needs ingredients')
  const res = run(`INSERT INTO recipes (uid, title, goals, contains, tags, servings, ingredients, steps, time_min, image_url, source, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  uid, title, JSON.stringify(cleanList(body.goals, ['cut', 'bulk', 'recomp', 'wellbeing'], 4)),
    JSON.stringify(cleanList(body.contains, EXCLUSIONS.map(e => e.id), 20)),
    JSON.stringify(cleanList(body.tags, null, 12)), servings,
    JSON.stringify(ingredients), JSON.stringify(cleanSteps(body.steps)),
    numOrNull(body.timeMin, 1, 600),
    String(body.imageUrl || '').trim().slice(0, 500) || null,
    ['gemini', 'openai', 'anthropic', 'custom', 'import'].includes(String(body.source || '')) ? String(body.source) : 'import',
    nowIso())
  return getRecipe(uid, Number(res.lastInsertRowid))
}

/** A step is a string (a short instruction) or an object with a title, a desc and
 * an optional img: recipes from external sources (Ernaehrungs-Docs, TK, an API)
 * and from the AI carry the photos per step. Both shapes are kept; strings have no
 * img, objects keep it. */
export function cleanSteps(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 40).map(x => {
    if (typeof x === 'string') return x.trim().slice(0, 300)
    if (!x || typeof x !== 'object') return null
    const title = String(x.title || '').trim().slice(0, 120)
    if (!title) return null
    return { title, desc: String(x.desc || '').trim().slice(0, 300), img: String(x.img || '').trim().slice(0, 500) || null }
  }).filter(Boolean)
}

/** Create recipes from an external payload (Ernaehrungs-Docs, TK Rezepte, a recipe
 * API, an Open Food Facts style response or an AI answer): the dish photo
 * (imageUrl) and the step photos ({ title, desc, img }) come along. Ingredients
 * are optional here; without them the recipe keeps no line data but the
 * pictures. Returns the created recipes. */
export function importRecipes(uid, list = []) {
  const out = []
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object') continue
    const title = String(raw.title || '').trim().slice(0, 160)
    if (!title) continue
    const res = run(`INSERT INTO recipes (uid, title, goals, contains, tags, servings, ingredients, steps, time_min, image_url, source, created_at)
         VALUES (?, ?, '[]', '[]', '[]', 1, '[]', ?, NULL, ?, ?, ?)`,
    uid, title,
    JSON.stringify(cleanSteps(raw.steps)),
    String(raw.imageUrl || '').trim().slice(0, 500) || null,
    ['gemini', 'openai', 'anthropic', 'custom', 'import'].includes(String(raw.source || '')) ? String(raw.source) : 'import',
    nowIso())
    out.push(getRecipe(uid, Number(res.lastInsertRowid)))
  }
  return out
}

/** Book a recipe portion into the diary. The saved meal carries its own ingredient lines so a
 * later edit to the recipe never rewrites history. */
export function logRecipe(uid, recipeId, body = {}) {
  const recipe = getRecipe(uid, recipeId)
  if (!recipe) return null
  const day = dayOrToday(body.day, todayIn())
  const slot = SLOT_IDS.includes(body.slot) ? body.slot : 'dinner'
  const portions = numOrNull(body.portions, 0.1, 10) ?? 1
  const custom = listCustomFoods(uid)
  const factor = portions / (recipe.servings || 1)
  const items = recipe.lines.map(l => {
    const qty = Math.round(l.qty * factor * 10) / 10
    return {
      name: l.name, qty, unit: l.unit,
      grams: Math.round(l.grams * factor * 10) / 10,
      kcal: Math.round(l.kcal * factor),
      protein_g: Math.round(l.protein_g * factor * 10) / 10,
      carbs_g: Math.round(l.carbs_g * factor * 10) / 10,
      fat_g: Math.round(l.fat_g * factor * 10) / 10
    }
  })
  const nutrition = portionNutrition(recipe, portions, custom)
  return createMeal(uid, {
    day, slot, name: `${recipe.title}${portions === 1 ? '' : ` · ${portions} Portionen`}`,
    source: 'recipe', items, kcal: nutrition.kcal, protein_g: nutrition.protein_g,
    carbs_g: nutrition.carbs_g, fat_g: nutrition.fat_g
  })
}

/* ----------------------------------------------------------------- shopping */

const shapeShopping = r => ({
  id: r.id, weekStart: r.week_start, day: r.day, name: r.name,
  amount: r.amount == null ? null : Number(r.amount), unit: r.unit, checked: !!r.checked
})

export function listShopping(uid, { week, day = null } = {}) {
  const weekStart = weekStartOf(DAY_RE.test(String(week || '')) ? week : todayIn())
  const rows = day
    ? all('SELECT * FROM shopping_items WHERE uid = ? AND week_start = ? AND day = ? ORDER BY checked, id', uid, weekStart, day)
    : all('SELECT * FROM shopping_items WHERE uid = ? AND week_start = ? ORDER BY checked, id', uid, weekStart)
  return { weekStart, items: rows.map(shapeShopping) }
}

export function addShoppingItem(uid, body = {}) {
  const name = String(body.name || '').trim().slice(0, 160)
  if (!name) throw bad('name is required')
  const weekStart = weekStartOf(DAY_RE.test(String(body.week || body.weekStart || '')) ? (body.week || body.weekStart) : todayIn())
  const day = DAY_RE.test(String(body.day || '')) ? body.day : null
  const amount = numOrNull(body.amount, 0, 100000)
  const res = run(`INSERT INTO shopping_items (uid, week_start, day, name, amount, unit, checked, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, uid, weekStart, day, name, amount,
    String(body.unit || '').trim().slice(0, 20), body.checked ? 1 : 0, nowIso())
  return shapeShopping(get('SELECT * FROM shopping_items WHERE id = ?', Number(res.lastInsertRowid)))
}

export function updateShoppingItem(uid, id, body = {}) {
  const row = get('SELECT * FROM shopping_items WHERE id = ? AND uid = ?', id, uid)
  if (!row) return null
  const sets = []
  const values = []
  if (Object.prototype.hasOwnProperty.call(body, 'checked')) { sets.push('checked = ?'); values.push(body.checked ? 1 : 0) }
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    const name = String(body.name || '').trim().slice(0, 160)
    if (!name) throw bad('name is required')
    sets.push('name = ?'); values.push(name)
  }
  if (Object.prototype.hasOwnProperty.call(body, 'amount')) { sets.push('amount = ?'); values.push(numOrNull(body.amount, 0, 100000)) }
  if (Object.prototype.hasOwnProperty.call(body, 'unit')) { sets.push('unit = ?'); values.push(String(body.unit || '').trim().slice(0, 20)) }
  if (sets.length) run(`UPDATE shopping_items SET ${sets.join(', ')} WHERE id = ? AND uid = ?`, ...values, id, uid)
  return shapeShopping(get('SELECT * FROM shopping_items WHERE id = ?', id))
}

export function deleteShoppingItem(uid, id) {
  const res = run('DELETE FROM shopping_items WHERE id = ? AND uid = ?', id, uid)
  return Number(res.changes || 0) > 0
}

export function clearCheckedShopping(uid, week) {
  const weekStart = weekStartOf(DAY_RE.test(String(week || '')) ? week : todayIn())
  const res = run('DELETE FROM shopping_items WHERE uid = ? AND week_start = ? AND checked = 1', uid, weekStart)
  return Number(res.changes || 0)
}

/** Add a recipe's scaled ingredients to a week (optionally a day). */
export function addRecipeToShopping(uid, recipeId, body = {}) {
  const recipe = getRecipe(uid, recipeId)
  if (!recipe) return null
  const people = numOrNull(body.people, 0.1, 50) ?? recipe.servings
  const week = weekStartOf(DAY_RE.test(String(body.week || '')) ? body.week : todayIn())
  const day = DAY_RE.test(String(body.day || '')) ? body.day : null
  const lines = scaledIngredients(recipe, people, listCustomFoods(uid))
  for (const l of lines) {
    run(`INSERT INTO shopping_items (uid, week_start, day, name, amount, unit, checked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`, uid, week, day, l.name, l.qty, l.unit, nowIso())
  }
  return listShopping(uid, { week, day })
}

export function addPlanToShopping(uid, body = {}) {
  const week = weekStartOf(DAY_RE.test(String(body.week || '')) ? body.week : todayIn())
  const items = Array.isArray(body.items) ? body.items.slice(0, 100) : []
  for (const i of items) {
    const name = String(i.name || i.item || '').trim().slice(0, 160)
    if (!name) continue
    run(`INSERT INTO shopping_items (uid, week_start, day, name, amount, unit, checked, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, ?)`, uid, week, DAY_RE.test(String(i.day || '')) ? i.day : null,
      name, numOrNull(i.amount ?? i.qty, 0, 100000), String(i.unit || '').trim().slice(0, 20), nowIso())
  }
  return listShopping(uid, { week })
}

/* --------------------------------------------------------------- photo proof */

export function getPhotoProof(uid, day) {
  const row = get('SELECT * FROM photo_proofs WHERE uid = ? AND day = ?', uid, day)
  return row ? { day: row.day, filename: row.filename, note: row.note, createdAt: row.created_at } : null
}

export function savePhotoProof(uid, day, filename, note = '') {
  run(`INSERT INTO photo_proofs (uid, day, filename, note, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (uid, day) DO UPDATE SET filename = excluded.filename, note = excluded.note,
         created_at = excluded.created_at`, uid, day, filename, String(note || '').slice(0, 300), nowIso())
  return getPhotoProof(uid, day)
}

export function deletePhotoProof(uid, day) {
  const row = get('SELECT * FROM photo_proofs WHERE uid = ? AND day = ?', uid, day)
  if (!row) return null
  run('DELETE FROM photo_proofs WHERE uid = ? AND day = ?', uid, day)
  return row
}

/* ------------------------------------------------------------------ AI runs */

export function saveCoachRun(uid, { provider = '', model = '', request = '', plan = '', status = 'ok', error = null } = {}) {
  const res = run(`INSERT INTO coach_runs (uid, provider, model, request, plan, status, error, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, uid, provider, model, String(request).slice(0, 8000),
    String(plan).slice(0, 60000), status, error ? String(error).slice(0, 1000) : null, nowIso())
  return get('SELECT id, provider, model, request, plan, status, error, created_at FROM coach_runs WHERE id = ?', Number(res.lastInsertRowid))
}

export function latestCoachRun(uid) {
  return get('SELECT id, provider, model, request, plan, status, error, created_at FROM coach_runs WHERE uid = ? ORDER BY id DESC LIMIT 1', uid) || null
}
