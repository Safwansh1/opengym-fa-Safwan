import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'health-hub-nutrition-'))
process.env.DATA_DIR = dir
process.env.HEALTH_HUB_UID = 'u1'
process.env.HEALTH_TZ = 'Europe/Berlin'

const calc = await import('../src/nutrition/calc.js')
const { FOOD_BY_ID, RECIPES } = await import('../src/nutrition/data.js')

test('gramsFor understands g, kg, ml, litre and pieces', () => {
  const egg = FOOD_BY_ID.get('egg')
  assert.equal(calc.gramsFor(200, 'g'), 200)
  assert.equal(calc.gramsFor(1, 'kg'), 1000)
  assert.equal(calc.gramsFor(1, 'Liter'), 1000)
  assert.equal(calc.gramsFor(2, 'Stück', egg), 110)
})

test('nutrientsOf prorates per 100 g and rounds', () => {
  const chicken = FOOD_BY_ID.get('chicken_breast')
  const n = calc.nutrientsOf(chicken, 150, 'g')
  assert.equal(n.kcal, 164) // 109 * 1.5 (BLS 4.0 chicken breast)
  assert.equal(n.protein_g, 34.7)
  assert.equal(n.grams, 150)
})

test('parseAmount reads fractions, commas and decimals', () => {
  assert.equal(calc.parseAmount('½'), 0.5)
  assert.equal(calc.parseAmount('1/2'), 0.5)
  assert.equal(calc.parseAmount('0,5'), 0.5)
  assert.equal(calc.parseAmount('1.5'), 1.5)
  assert.equal(calc.parseAmount(''), 0)
  assert.equal(calc.parseAmount('abc'), 0)
})

test('the ingredient builder sums to a meal and a half piece prorates', () => {
  const egg = FOOD_BY_ID.get('egg')
  const half = calc.nutrientsOf(egg, 0.5, 'Stück')
  const one = calc.nutrientsOf(egg, 1, 'Stück')
  assert.ok(Math.abs(half.kcal * 2 - one.kcal) <= 2)
  const total = calc.sumNutrients([one, calc.nutrientsOf(FOOD_BY_ID.get('banana'), 1, 'Stück')])
  assert.ok(total.kcal > 100)
  assert.ok(total.protein_g > 0)
})

test('the deficit gauge clamps to the semicircle and picks a tone', () => {
  assert.equal(calc.deficitGauge(1800, 2600).value, 800)
  assert.equal(calc.deficitGauge(1800, 2600).tone, 'deficit')
  assert.equal(calc.deficitGauge(4000, 2600).clamped, -1200)
  assert.equal(calc.deficitGauge(2800, 2600).tone, 'slight')
  assert.equal(calc.deficitGauge(3500, 2600).tone, 'surplus')
  const g = calc.deficitGauge(1800, 2600)
  assert.ok(g.pct > 0.5 && g.pct < 1)
})

test('the budget adds the training bonus and reports overage', () => {
  const b = calc.budgetModel({ basis: 2100, trainingBonus: 420, intake: 1546 })
  assert.equal(b.budget, 2520)
  assert.equal(b.free, 974)
  assert.equal(b.over, 0)
  const over = calc.budgetModel({ basis: 2100, trainingBonus: 0, intake: 2400 })
  assert.equal(over.free, -300)
  assert.equal(over.over, 300)
})

test('a recipe scales for people and for portions', () => {
  const recipe = RECIPES.find(r => r.id === 'r_chicken_bowl')
  const per = calc.recipeNutrition(recipe).perServing
  assert.ok(per.kcal > 0)
  const two = calc.portionNutrition(recipe, 2)
  assert.equal(two.kcal, Math.round(per.kcal * 2))
  const half = calc.portionNutrition(recipe, 0.5)
  assert.equal(half.kcal, Math.round(per.kcal * 0.5))
  const forFour = calc.scaledIngredients(recipe, 4)
  const forTwo = calc.scaledIngredients(recipe, 2)
  assert.ok(forFour[0].qty > forTwo[0].qty)
})

test('strict exclusions hide a recipe completely', () => {
  const vegetarian = calc.filterRecipes(RECIPES, { exclusions: ['vegetarian'] })
  assert.ok(!vegetarian.some(r => r.ingredients.some(i => ['chicken_breast', 'beef_mince', 'turkey_breast'].includes(i.foodId))))
  const noFish = calc.filterRecipes(RECIPES, { exclusions: ['fish'] })
  assert.ok(!noFish.some(r => r.id === 'r_salmon_potato'))
  const noGluten = calc.filterRecipes(RECIPES, { exclusions: ['gluten'] })
  assert.ok(!noGluten.some(r => r.id === 'r_turkey_pasta'))
  // Everything is still visible without an exclusion.
  assert.equal(calc.filterRecipes(RECIPES, {}).length, RECIPES.length)
})

test('a goal filter keeps only that goal and a text search narrows by title', () => {
  const cut = calc.filterRecipes(RECIPES, { goal: 'cut' })
  assert.ok(cut.length > 0 && cut.every(r => r.goals.includes('cut')))
  const curry = calc.filterRecipes(RECIPES, { q: 'curry' })
  assert.ok(curry.length >= 1 && curry.every(r => /curry/i.test(r.title)))
})

test('weekStartOf is the Monday of the week', () => {
  assert.equal(calc.weekStartOf('2026-12-12'), '2026-12-07')
  assert.equal(calc.weekStartOf('2026-12-07'), '2026-12-07')
  assert.equal(calc.addDays('2026-12-07', 7), '2026-12-14')
})

test.after(() => {
  fs.rmSync(dir, { recursive: true, force: true })
})
