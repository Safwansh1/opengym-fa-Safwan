/* Open Food Facts (DE) for the supermarket tab of the ingredient builder.
 *
 * The browser cannot call openfoodfacts.org directly (CORS), so the Health Hub proxies the two
 * read-only lookups: a product search and one barcode. Nothing is stored and no account is sent.
 * The free API asks for a descriptive User-Agent and a modest rate; the small in-memory cache
 * keeps a repeated search or a rescanned barcode from spending another request.
 *
 * The exclusion check is the same list the recipe filter uses. A packaged product names its
 * ingredients and allergens as text, so the check reads those words and returns a visible
 * warning instead of silently adding an allergen to the diary.
 */
import { EXCLUSIONS } from './data.js'
import { matchesExclusion } from './calc.js'

const SEARCH_URL = 'https://de.openfoodfacts.org/cgi/search.pl'
const PRODUCT_URL = 'https://world.openfoodfacts.org/api/v2/product'
const FIELDS = [
  'code', 'product_name', 'product_name_de', 'brands', 'image_small_url', 'image_front_small_url',
  'nutriscore_grade', 'nutrition_grades', 'nutriments', 'ingredients_text_de', 'ingredients_text',
  'allergens_tags', 'categories_tags', 'quantity', 'product_quantity', 'serving_size', 'serving_quantity'
].join(',')
const USER_AGENT = 'openGym Health Hub/1.0 (self-hosted; https://github.com/DuarteSantos8/openGym)'
const TTL = 10 * 60 * 1000
const cache = new Map()

const LABELS = Object.fromEntries(EXCLUSIONS.map(e => [e.id, e.label]))
const num = value => {
  const n = Number(value)
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null
}

/** Meat, fish, dairy and the other animal words behind vegetarian/vegan. */
const ANIMAL = {
  meat: ['schwein', 'pork', 'rind', 'beef', 'kalb', 'veal', 'huhn', 'hähnchen', 'haehnchen',
    'pute', 'geflügel', 'gefluegel', 'chicken', 'turkey', 'lamm', 'lamb', 'wild', 'wurst',
    'schinken', 'salami', 'speck', 'gelatine', 'gelatin'],
  fish: ['fisch', 'fish', 'lachs', 'salmon', 'thunfisch', 'tuna', 'hering', 'forelle',
    'meeresfrüchte', 'meeresfruechte', 'garnele', 'shrimp', 'krabbe', 'muschel', 'shellfish'],
  dairy: ['milch', 'milk', 'molke', 'whey', 'laktose', 'lactose', 'butter', 'sahne', 'cream',
    'käse', 'kaese', 'cheese', 'joghurt', 'yogurt', 'quark', 'casein', 'kasein'],
  egg: ['eigelb', 'eiklar', 'hühnerei', 'huehnerei', 'vollei', 'egg white', 'egg yolk', 'eggs'],
  honey: ['honig', 'honey']
}

const KEYWORDS = {
  pork: ['schwein', 'pork', 'gelatine', 'gelatin', 'schinken', 'speck'],
  beef: ['rind', 'beef', 'kalb', 'veal'],
  poultry: ['huhn', 'hähnchen', 'haehnchen', 'pute', 'geflügel', 'gefluegel', 'chicken', 'turkey', 'poultry'],
  fish: ANIMAL.fish,
  shellfish: ['meeresfrüchte', 'meeresfruechte', 'garnele', 'shrimp', 'krabbe', 'muschel', 'shellfish', 'crustacean'],
  nuts: ['nut', 'nuts', 'nuss', 'nüsse', 'nuesse', 'mandel', 'haselnuss', 'walnuss', 'cashew', 'erdnuss',
    'peanut', 'pistazie', 'paranuss', 'macadamia'],
  lactose: ANIMAL.dairy,
  gluten: ['weizen', 'wheat', 'gluten', 'gerste', 'barley', 'roggen', 'rye', 'dinkel', 'emmer',
    'kamut', 'malz', 'malt'],
  fruit: ['obst', 'frucht', 'fruit', 'apfel', 'banane', 'beere', 'orange', 'zitrone', 'traube'],
  added_sugar: ['zucker', 'sugar', 'sirup', 'syrup', 'glukose', 'glucose', 'fruktose',
    'fructose', 'saccharose', 'dextrose', 'malzextrakt'],
  egg: ANIMAL.egg,
  soy: ['soja', 'soy', 'tofu', 'sojabohne']
}

const haystackOf = product => [
  product?.name, product?.brand, product?.ingredientsText,
  ...(Array.isArray(product?.allergens) ? product.allergens : []),
  ...(Array.isArray(product?.categories) ? product.categories : [])
].filter(Boolean).join(' ').toLowerCase()

/** "Haselnüsse" and "Haselnuss" must find each other, so the umlauts fold before comparing. */
const fold = value => String(value || '').toLowerCase()
  .replace(/ä/g, 'a').replace(/ö/g, 'o').replace(/ü/g, 'u').replace(/ß/g, 'ss')

const contains = (hay, words) => words.find(word => hay.includes(fold(word)))

/**
 * The exclusions the account selected, read against the product text. A hit is returned with
 * the stored id so the UI can name it; a free-text blacklist entry uses its own term.
 */
export function exclusionWarnings(product, settings = {}) {
  const hay = fold(haystackOf(product))
  if (!hay) return []
  const out = []
  const selected = Array.isArray(settings.exclusions) ? settings.exclusions : []
  for (const id of selected) {
    if (id === 'vegetarian') {
      const hit = contains(hay, ANIMAL.meat) || contains(hay, ANIMAL.fish)
      if (hit) out.push({ id, label: LABELS.vegetarian || 'Vegetarisch', hit })
      continue
    }
    if (id === 'vegan') {
      const hit = contains(hay, ANIMAL.meat) || contains(hay, ANIMAL.fish)
        || contains(hay, ANIMAL.dairy) || contains(hay, ANIMAL.egg) || contains(hay, ANIMAL.honey)
      if (hit) out.push({ id, label: LABELS.vegan || 'Vegan', hit })
      continue
    }
    const words = KEYWORDS[id]
    if (!words) continue
    const hit = contains(hay, words)
    if (hit) out.push({ id, label: LABELS[id] || id, hit })
  }
  for (const term of Array.isArray(settings.customExclusions) ? settings.customExclusions : []) {
    if (matchesExclusion(hay, fold(term))) out.push({ id: 'custom', label: term, hit: term })
  }
  return out
}

/** The package weight in g or ml, from the product quantity ("185 g", "1,5 l") or the
 * numeric product_quantity. A serving size is only a fallback; it is one portion, not the
 * whole pack. */
export function packageAmount(product = {}) {
  const direct = Number(product.packageGrams ?? product.product_quantity ?? product.package_quantity)
  if (Number.isFinite(direct) && direct > 0) return Math.round(direct * 10) / 10
  const raw = String(product.quantity || product.serving_size || '').trim()
  const hit = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|cl)\b/i.exec(raw)
  if (!hit) return null
  const amount = Number(hit[1].replace(',', '.'))
  if (!Number.isFinite(amount) || amount <= 0) return null
  const unit = hit[2].toLowerCase()
  const factor = unit === 'kg' || unit === 'l' ? 1000 : unit === 'cl' ? 10 : 1
  return Math.round(amount * factor * 10) / 10
}

/** A drink is measured in millilitres; everything else in grams. */
export function basisOf(product = {}) {
  const raw = String(product.quantity || product.serving_size || '').toLowerCase()
  return /\d\s*(ml|l|cl)\b/.test(raw) && !/\d\s*kg\b/.test(raw) ? 'ml' : 'g'
}

/** One Open Food Facts product in the builder's shape, per 100 g. */
export function mapOffProduct(product = {}) {
  const n = product.nutriments || {}
  const code = String(product.code || product._id || '').trim()
  const kcal = num(n['energy-kcal_100g']) ?? (num(n.energy_100g) == null ? null : Math.round(num(n.energy_100g) / 4.184))
  const name = String(product.product_name_de || product.product_name || '').trim()
  return {
    id: code ? `off_${code}` : '',
    barcode: code,
    name,
    brand: String(product.brands || '').split(',')[0].trim(),
    image: product.image_small_url || product.image_front_small_url || '',
    nutriscore: String(product.nutriscore_grade || product.nutrition_grades || '').toLowerCase() || null,
    basis: basisOf(product),
    packageGrams: packageAmount(product),
    kcal100: kcal,
    protein100: num(n.proteins_100g),
    carbs100: num(n.carbohydrates_100g),
    sugar100: num(n.sugars_100g),
    fat100: num(n.fat_100g),
    saturated100: num(n['saturated-fat_100g']),
    fiber100: num(n.fiber_100g),
    salt100: num(n.salt_100g),
    ingredientsText: String(product.ingredients_text_de || product.ingredients_text || '').trim(),
    allergens: Array.isArray(product.allergens_tags) ? product.allergens_tags : [],
    categories: Array.isArray(product.categories_tags) ? product.categories_tags : [],
    source: 'off'
  }
}

export function mapOffSearch(payload = {}) {
  const rows = Array.isArray(payload.products) ? payload.products : []
  return rows.map(mapOffProduct).filter(p => p.name && p.kcal100 != null)
}

async function requestJson(url, { fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(url, {
      headers: { accept: 'application/json', 'user-agent': USER_AGENT },
      signal: controller.signal
    })
    if (!res.ok) throw new Error(`Open Food Facts antwortet ${res.status}`)
    return await res.json()
  } finally {
    clearTimeout(timer)
  }
}

function cached(key, loader) {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < TTL) return hit.value
  const value = loader()
  cache.set(key, { at: Date.now(), value })
  // A failed request should not poison the cache.
  value.catch(() => cache.delete(key))
  return value
}

/** Search German supermarket products ("REWE Bio Skyr", "Milbona Quark"). */
export function searchOpenFoodFacts(query, options = {}) {
  const term = String(query || '').trim().slice(0, 120)
  if (term.length < 2) return Promise.resolve([])
  const url = `${SEARCH_URL}?search_terms=${encodeURIComponent(term)}&search_simple=1&action=process&json=1&page_size=24&fields=${FIELDS}`
  return cached(`q:${term.toLowerCase()}`, () => requestJson(url, options).then(mapOffSearch))
}

/** One barcode (EAN-8/13, UPC-A/E). An unknown code reads as null, not an error. */
export function fetchOpenFoodFactsBarcode(code, options = {}) {
  const value = String(code || '').trim()
  if (!/^\d{6,14}$/.test(value)) return Promise.resolve(null)
  const url = `${PRODUCT_URL}/${value}.json?fields=${FIELDS}`
  return cached(`b:${value}`, () => requestJson(url, options).then(payload => {
    if (!payload || Number(payload.status) === 0 || !payload.product) return null
    const product = mapOffProduct(payload.product)
    return product.name ? product : null
  }))
}

/** A test seam: the cache must not hide a changed fixture between two assertions. */
export function clearOpenFoodFactsCache() {
  cache.clear()
}
