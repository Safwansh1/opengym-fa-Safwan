import test from 'node:test'
import assert from 'node:assert/strict'

const {
  mapOffProduct, mapOffSearch, exclusionWarnings,
  searchOpenFoodFacts, fetchOpenFoodFactsBarcode, clearOpenFoodFactsCache
} = await import('../src/nutrition/openfoodfacts.js')

const skyr = {
  code: '4008400404122',
  product_name_de: 'Bio Skyr Vanille',
  brands: 'REWE Bio, REWE',
  image_small_url: 'https://images.example/skyr.jpg',
  nutriscore_grade: 'a',
  quantity: '150 g',
  nutriments: {
    'energy-kcal_100g': 63.2, proteins_100g: 9.8, carbohydrates_100g: 4.1,
    sugars_100g: 3.9, fat_100g: 0.2, 'saturated-fat_100g': 0.1,
    fiber_100g: 0.1, salt_100g: 0.1
  },
  ingredients_text_de: 'Milch, Milchsäurekulturen, Vanillezucker',
  allergens_tags: ['en:milk'],
  categories_tags: ['en:dairies']
}

test('a product maps to per-100 g values and keeps the nutriscore', () => {
  const p = mapOffProduct(skyr)
  assert.equal(p.id, 'off_4008400404122')
  assert.equal(p.name, 'Bio Skyr Vanille')
  assert.equal(p.brand, 'REWE Bio')
  assert.equal(p.kcal100, 63.2)
  assert.equal(p.protein100, 9.8)
  assert.equal(p.sugar100, 3.9)
  assert.equal(p.saturated100, 0.1)
  assert.equal(p.fiber100, 0.1)
  assert.equal(p.salt100, 0.1)
  assert.equal(p.nutriscore, 'a')
  assert.equal(p.basis, 'g')
  assert.equal(p.packageGrams, 150)
  assert.equal(p.source, 'off')
})

test('a drink reads its package in millilitres, a pack size wins over a serving size', () => {
  const cola = mapOffProduct({ code: '5', product_name: 'Cola', quantity: '1,5 l', nutriments: { 'energy-kcal_100g': 42 } })
  assert.equal(cola.basis, 'ml')
  assert.equal(cola.packageGrams, 1500)
  const bar = mapOffProduct({ code: '6', product_name: 'Riegel', product_quantity: 45, serving_size: '1 Riegel (45 g)' })
  assert.equal(bar.packageGrams, 45)
  assert.equal(bar.basis, 'g')
})

test('kilojoule-only products still show kcal', () => {
  const p = mapOffProduct({ code: '1', product_name: 'Test', nutriments: { energy_100g: 418.4 } })
  assert.equal(p.kcal100, 100)
})

test('the exclusion check names lactose, gluten, nuts, pork and custom entries', () => {
  const settings = { exclusions: ['lactose', 'gluten', 'nuts'], customExclusions: [] }
  const milk = exclusionWarnings(mapOffProduct(skyr), settings)
  assert.deepEqual(milk.map(w => w.id), ['lactose'])
  assert.equal(milk[0].label, 'Keine Laktose')

  const baked = mapOffProduct({
    code: '2', product_name: 'Nussschnecke',
    ingredients_text_de: 'Weizenmehl, Haselnüsse, Schweinegelatine, Milch',
    allergens_tags: ['en:gluten', 'en:nuts', 'en:milk']
  })
  const hits = exclusionWarnings(baked, {
    exclusions: ['gluten', 'nuts', 'pork', 'vegetarian'],
    customExclusions: ['Haselnuss']
  })
  const ids = hits.map(w => w.id)
  assert.ok(ids.includes('gluten'))
  assert.ok(ids.includes('nuts'))
  assert.ok(ids.includes('pork'))
  assert.ok(ids.includes('vegetarian'))
  assert.ok(ids.includes('custom'))
})

test('a clean product and an empty setting produce no warning', () => {
  const water = mapOffProduct({ code: '3', product_name: 'Mineralwasser', ingredients_text_de: 'Wasser' })
  assert.deepEqual(exclusionWarnings(water, { exclusions: ['lactose', 'gluten'] }), [])
  assert.deepEqual(exclusionWarnings(water, {}), [])
})

test('the search request carries the query and filters unusable rows', async () => {
  clearOpenFoodFactsCache()
  const calls = []
  const fetchImpl = async url => {
    calls.push(url)
    return { ok: true, json: async () => ({ products: [skyr, { code: '4', product_name: '' }] }) }
  }
  const rows = await searchOpenFoodFacts('rewe skyr', { fetchImpl })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].name, 'Bio Skyr Vanille')
  assert.match(calls[0], /search_terms=rewe%20skyr/)
  assert.match(calls[0], /de\.openfoodfacts\.org/)
})

test('a barcode is read through the product endpoint; a malformed code never calls out', async () => {
  clearOpenFoodFactsCache()
  const calls = []
  const fetchImpl = async url => {
    calls.push(url)
    return { ok: true, json: async () => ({ status: 1, product: skyr }) }
  }
  const hit = await fetchOpenFoodFactsBarcode('4008400404122', { fetchImpl })
  assert.equal(hit.name, 'Bio Skyr Vanille')
  assert.match(calls[0], /\/api\/v2\/product\/4008400404122\.json/)
  assert.equal(await fetchOpenFoodFactsBarcode('abc', { fetchImpl }), null)
  assert.equal(calls.length, 1)
})

test('an unknown barcode reads as not found, not as an exception', async () => {
  clearOpenFoodFactsCache()
  const fetchImpl = async () => ({ ok: true, json: async () => ({ status: 0 }) })
  assert.equal(await fetchOpenFoodFactsBarcode('9999999999999', { fetchImpl }), null)
})
