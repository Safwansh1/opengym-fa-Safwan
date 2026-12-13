import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-stayfit-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const store = await import('../src/nutrition/store.js')
const ai = await import('../src/nutrition/ai.js')
const summaryMod = await import('../src/nutrition/summary.js')
const { db } = await import('../src/db.js')

test('settings round-trip and clamp exclusions to the known list', () => {
  const saved = store.saveSettings('u1', {
    kcalTarget: 2200, proteinTargetG: 160, strictMode: true, photoProof: true,
    exclusions: ['nuts', 'lactose', 'not-a-thing'], preferredProteins: ['Skyr', 'Tofu', 'Bogus']
  })
  assert.equal(saved.kcalTarget, 2200)
  assert.equal(saved.proteinTargetG, 160)
  assert.equal(saved.strictMode, true)
  assert.deepEqual(saved.exclusions, ['nuts', 'lactose'])
  assert.deepEqual(saved.preferredProteins, ['Skyr', 'Tofu'])
  const again = store.getSettings('u1')
  assert.equal(again.photoProof, true)
})

test('the AI key is stored server side and only returned masked', () => {
  const saved = store.saveAiSettings('u1', { provider: 'openai', model: 'gpt-4o-mini', apiKey: 'sk-secret-123456' })
  assert.equal(saved.provider, 'openai')
  assert.equal(saved.hasKey, true)
  assert.ok(!JSON.stringify(saved).includes('123456'))
  assert.equal(saved.keyHint, 'sk-…456')
  const withKey = store.getAiSettings('u1', { includeKey: true })
  assert.equal(withKey.apiKey, 'sk-secret-123456')
  // An empty key field keeps the stored one; clearKey removes it.
  store.saveAiSettings('u1', { apiKey: '' })
  assert.equal(store.getAiSettings('u1').hasKey, true)
  store.saveAiSettings('u1', { clearKey: true })
  assert.equal(store.getAiSettings('u1').hasKey, false)
})

test('custom foods join the search and can be removed', () => {
  const food = store.createFood('u1', {
    name: 'Test-Quark', basis: 'g', kcal100: 70, protein100: 12, carbs100: 4, fat100: 1, gramsPerPiece: 250
  })
  const hits = store.searchFoods('u1', 'Test-Quark')
  assert.equal(hits[0].id, food.id)
  assert.equal(hits[0].gramsPerPiece, 250)
  assert.equal(store.deleteFood('u1', food.id), true)
  assert.equal(store.searchFoods('u1', 'Test-Quark').length, 0)
})

test('the ingredient builder saves a meal with its lines and totals', () => {
  const out = store.createMeal('u1', {
    day: '2026-12-12', slot: 'lunch', source: 'builder',
    items: [
      { foodId: 'chicken_breast', qty: 150, unit: 'g' },
      { foodId: 'rice', qty: 80, unit: 'g' },
      { foodId: 'egg', qty: 0.5, unit: 'Stück' }
    ]
  })
  assert.ok(out.kcal > 200)
  assert.equal(out.items.length, 3)
  assert.equal(out.slot, 'lunch')
  const list = store.listMeals('u1', '2026-12-12')
  assert.equal(list.meals.length, 1)
  assert.equal(list.totals.kcal, out.kcal)
})

test('a meal without calories is refused and one account cannot delete another s', () => {
  assert.throws(() => store.createMeal('u1', { day: '2026-12-12', kcal: 0 }), /Kalorien|calories|needs/i)
  const meal = store.createMeal('u1', { day: '2026-12-12', slot: 'snack', kcal: 120, name: 'Apfel' })
  assert.equal(store.deleteMeal('u2', meal.id), null)
  assert.equal(store.deleteMeal('u1', meal.id).id, meal.id)
})

test('a recipe portion is logged into the diary with its own lines', () => {
  const meal = store.logRecipe('u1', 'r_chicken_bowl', { day: '2026-12-12', slot: 'dinner', portions: 1.5 })
  assert.ok(meal.kcal > 0)
  assert.ok(meal.items.length >= 3)
  assert.match(meal.name, /Hähnchen-Reis-Bowl/)
  // Half a portion is roughly half the calories of a whole one.
  const half = store.logRecipe('u1', 'r_chicken_bowl', { day: '2026-12-13', portions: 0.5 })
  const whole = store.logRecipe('u1', 'r_chicken_bowl', { day: '2026-12-14', portions: 1 })
  assert.ok(Math.abs(half.kcal * 2 - whole.kcal) <= 4)
})

test('recipe search honours exclusions and the portion calculator is consistent', () => {
  store.saveSettings('u1', { exclusions: ['lactose'] })
  const recipes = store.listRecipes('u1', {})
  assert.ok(!recipes.some(r => r.id === 'r_skyr_bowl'))
  assert.ok(recipes.length > 0)
  const one = store.getRecipe('u1', 'r_chicken_bowl')
  assert.ok(one.perServing.kcal > 0)
  assert.equal(one.lines.length, one.ingredients.length)
  store.saveSettings('u1', { exclusions: [] })
})

test('shopping items toggle, export as text and clear when checked', () => {
  const list = store.listShopping('u1', { week: '2026-12-07' })
  assert.equal(list.items.length, 0)
  const item = store.addShoppingItem('u1', { week: '2026-12-07', name: 'Haferflocken', amount: 500, unit: 'g' })
  assert.equal(item.checked, false)
  const checked = store.updateShoppingItem('u1', item.id, { checked: true })
  assert.equal(checked.checked, true)
  const afterAdd = store.addRecipeToShopping('u1', 'r_chicken_bowl', { week: '2026-12-07', people: 4 })
  assert.ok(afterAdd.items.length > 1)
  assert.equal(store.clearCheckedShopping('u1', '2026-12-07'), 1)
  assert.ok(store.listShopping('u1', { week: '2026-12-07' }).items.every(i => !i.checked))
  assert.equal(store.deleteShoppingItem('u1', item.id), false)
})

test('photo proof is one per day and deletion returns the file name', () => {
  assert.equal(store.getPhotoProof('u1', '2026-12-12'), null)
  store.savePhotoProof('u1', '2026-12-12', 'u1-proof-a.jpg', 'Mittag')
  store.savePhotoProof('u1', '2026-12-12', 'u1-proof-b.jpg', 'Abend')
  assert.equal(store.getPhotoProof('u1', '2026-12-12').filename, 'u1-proof-b.jpg')
  const gone = store.deletePhotoProof('u1', '2026-12-12')
  assert.equal(gone.filename, 'u1-proof-b.jpg')
})

test('provider requests carry the right shape and refuse a missing key', () => {
  const base = { provider: 'gemini', model: 'gemini-3.8-flash', apiKey: 'k' }
  const gem = ai.providerRequest(base, { system: 'sys', text: 'hi' })
  assert.match(gem.url, /generativelanguage.*gemini-3\.8-flash/)
  assert.match(gem.url, /key=k/)
  assert.equal(gem.body.contents[0].parts[0].text, 'hi')
  assert.equal(gem.body.systemInstruction.parts[0].text, 'sys')

  const oa = ai.providerRequest({ ...base, provider: 'openai' }, { text: 'hi' })
  assert.equal(oa.url, 'https://api.openai.com/v1/chat/completions')
  assert.equal(oa.headers.authorization, 'Bearer k')
  assert.equal(oa.body.messages.at(-1).content, 'hi')

  const an = ai.providerRequest({ ...base, provider: 'anthropic' }, { text: 'hi', image: { mime: 'image/jpeg', base64: 'AAA' } })
  assert.equal(an.url, 'https://api.anthropic.com/v1/messages')
  assert.equal(an.headers['x-api-key'], 'k')
  assert.equal(an.body.messages[0].content[1].source.data, 'AAA')

  const custom = ai.providerRequest({ ...base, provider: 'custom', baseUrl: 'https://my.ai/v1/' }, { text: 'hi' })
  assert.equal(custom.url, 'https://my.ai/v1/chat/completions')

  assert.throws(() => ai.providerRequest({ ...base, apiKey: '' }, { text: 'hi' }), /API-Schlüssel/)
})

test('the AI answer parser survives prose and code fences', () => {
  assert.deepEqual(ai.parseAiJson('{"a":1}'), { a: 1 })
  assert.deepEqual(ai.parseAiJson('```json\n{"a":2}\n```'), { a: 2 })
  assert.deepEqual(ai.parseAiJson('Here you go: {"a":3} hope it helps'), { a: 3 })
  assert.equal(ai.parseAiJson('no json at all'), null)
  assert.equal(ai.extractText('openai', { choices: [{ message: { content: 'x' } }] }), 'x')
  assert.equal(ai.extractText('anthropic', { content: [{ text: 'y' }] }), 'y')
  assert.equal(ai.extractText('gemini', { candidates: [{ content: { parts: [{ text: 'z' }] } }] }), 'z')
})

test('the coach prompt names the goal, exclusions and the JSON shape', () => {
  const text = ai.coachPrompt({
    settings: { goalMode: 'cut', exclusions: ['nuts'], preferredProteins: ['Skyr'] },
    summary: { target: { kcal: 2100, protein_g: 150 }, energy: { weightKg: 80 }, trainingBonus: 300 },
    profile: { sex: 'male', birthYear: 1996, heightCm: 180 },
    prompt: 'Mehr Fisch', days: 7
  })
  assert.match(text, /Abnehmen/)
  assert.match(text, /nuts/)
  assert.match(text, /Skyr/)
  assert.match(text, /"shopping"/)
  assert.match(text, /Mehr Fisch/)
})

test('a photo estimate is normalised and a bad one is refused', async () => {
  const fake = async () => ({
    ok: true,
    json: async () => ({ choices: [{ message: { content: '{"dish":"Pasta","kcal":640,"protein_g":28,"confidence":"hoch"}' } }] })
  })
  const out = await ai.analyzeMealPhoto({ ai: { provider: 'openai', apiKey: 'k' }, image: { base64: 'AAA', mime: 'image/jpeg' }, slot: 'lunch', fetchImpl: fake })
  assert.equal(out.estimate.dish, 'Pasta')
  assert.equal(out.estimate.kcal, 640)
  assert.equal(out.estimate.confidence, 'hoch')

  const useless = async () => ({ ok: true, json: async () => ({ choices: [{ message: { content: '{"dish":"X","kcal":0}' } }] }) })
  await assert.rejects(ai.analyzeMealPhoto({ ai: { provider: 'openai', apiKey: 'k' }, image: { base64: 'AAA', mime: 'image/jpeg' }, fetchImpl: useless }), /Kalorien/)
})

test('a retired Gemini model falls back to the next one instead of failing', async () => {
  assert.equal(ai.DEFAULT_MODELS.gemini, 'gemini-3.8-flash')
  assert.deepEqual(ai.MODEL_FALLBACKS.gemini, ['gemini-3.8-flash', 'gemini-2.5-flash'])
  // A whole 7-day program needs room to finish, not a 12 s cut-off.
  assert.equal(ai.AI_TIMEOUT_MS, 25_000)
  const seen = []
  const fetchImpl = async (url) => {
    seen.push(url)
    if (url.includes('gemini-3.8-flash')) {
      return { ok: false, status: 404, json: async () => ({ error: { message: 'This model models/gemini-3.8-flash is no longer available. Please update your code to use models/gemini-2.5-flash.' } }) }
    }
    return { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] }) }
  }
  const out = await ai.callProvider({ provider: 'gemini', apiKey: 'k' }, { text: 'hi' }, fetchImpl)
  assert.equal(out.text, 'ok')
  assert.equal(out.model, 'gemini-2.5-flash')
  assert.equal(seen.length, 2)
  // A key error is not retried on another model.
  const denied = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) })
  await assert.rejects(ai.callProvider({ provider: 'gemini', apiKey: 'k' }, { text: 'hi' }, denied), /bad key/)
})

test('a provider error becomes a readable message, not a crash', async () => {
  const denied = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'bad key' } }) })
  await assert.rejects(ai.callProvider({ provider: 'openai', apiKey: 'k' }, { text: 'hi' }, denied), /abgelehnt.*bad key/)
})

test('the live buffer adds today s training and subtracts the food log', () => {
  const st = {
    body: 'male', birthYear: 1996, heightCm: 180,
    bodyweight: [{ d: '2026-12-01', w: 80 }],
    workouts: [{ id: 'w1', d: '2026-12-12', start: 1000, end: 1000 + 60 * 60000, name: 'Push', entries: [] }]
  }
  const before = summaryMod.nutritionBuffer({ uid: 'u1', day: '2026-12-12', st })
  assert.ok(before.trainingBonus > 0)
  assert.equal(before.budget, before.basisTarget + before.trainingBonus)
  store.createMeal('u1', { day: '2026-12-12', slot: 'snack', kcal: 300, name: 'Riegel' })
  const after = summaryMod.nutritionBuffer({ uid: 'u1', day: '2026-12-12', st })
  assert.ok(after.intake >= 300)
  assert.equal(after.free, after.budget - after.intake)
  assert.ok(after.free < before.free)
  // No training that day means no bonus, and the basis is what is left.
  const rest = summaryMod.nutritionBuffer({ uid: 'u1', day: '2026-12-10', st })
  assert.equal(rest.trainingBonus, 0)
  assert.equal(rest.budget, rest.basisTarget)
  // The Stats tab asks for a longer window; a day exactly is the anchor.
  const long = summaryMod.nutritionSummary({ uid: 'u1', day: '2026-12-12', st, from: '2026-11-13' })
  assert.equal(long.series.length, 30)
  assert.equal(long.series[0].day, '2026-11-13')
  assert.equal(long.series.at(-1).day, '2026-12-12')
  // A window that makes no sense falls back to the seven days.
  assert.equal(summaryMod.nutritionSummary({ uid: 'u1', day: '2026-12-12', st, from: '2001-01-01' }).series.length, 7)
})

test.after(() => {
  db.close()
  fs.rmSync(dir, { recursive: true, force: true })
})
